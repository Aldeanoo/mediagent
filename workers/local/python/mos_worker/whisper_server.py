"""Long-lived Faster-Whisper worker speaking JSON lines over stdin/stdout.

Requests (one JSON object per line on stdin):
  {"id": "1", "op": "transcribe", "input": "C:/clip.mov", "assetId": "ast_…", "language": "it", "model": "large-v3"}
  {"id": "2", "op": "stats"}      {"id": "3", "op": "unload"}      {"id": "4", "op": "shutdown"}

Responses (one JSON object per line on stdout; nothing else is written there):
  {"event": "ready", "pid": 123, "protocol": 1}
  {"id": "1", "event": "progress", "progress": 0.4, "label": "Transcribiendo palabras"}
  {"id": "1", "event": "result", "result": {…transcript…}, "stats": {…}}
  {"id": "1", "event": "error", "error": "…", "type": "RuntimeError", "stats": {…}}

Memory management: models load lazily and are cached per (model, device,
compute_type); at most MOS_WHISPER_MAX_MODELS stay resident (default 1, the
least recently used is released first). Models are released after
MOS_WHISPER_IDLE_UNLOAD_SEC without requests (default 300 s) and on "unload".
The process ends on "shutdown" or when stdin closes, so it never outlives its
parent. Recycling on job count, RSS or VRAM is decided by the Node client from
the stats attached to every response.
"""

from collections import OrderedDict
import gc
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import threading
import time

from .transcription import faster_whisper_engine, release_engine, run_transcription, cuda_devices

PROTOCOL = 1
ASSET_ID = re.compile(r"ast_[0-9A-HJKMNP-TV-Z]{26}")


def rss_mb():
    """Current and peak resident memory of this process in MiB (None if unknown)."""
    try:
        import psutil  # optional

        info = psutil.Process().memory_info()
        return round(info.rss / 2**20, 1), round(getattr(info, "peak_wset", info.rss) / 2**20, 1)
    except ImportError:
        pass
    if sys.platform == "win32":
        import ctypes
        import ctypes.wintypes as wt

        class Counters(ctypes.Structure):
            _fields_ = [("cb", wt.DWORD), ("PageFaultCount", wt.DWORD),
                        ("PeakWorkingSetSize", ctypes.c_size_t), ("WorkingSetSize", ctypes.c_size_t),
                        ("QuotaPeakPagedPoolUsage", ctypes.c_size_t), ("QuotaPagedPoolUsage", ctypes.c_size_t),
                        ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t), ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                        ("PagefileUsage", ctypes.c_size_t), ("PeakPagefileUsage", ctypes.c_size_t)]
        counters = Counters()
        counters.cb = ctypes.sizeof(counters)
        kernel32 = ctypes.WinDLL("kernel32")
        kernel32.GetCurrentProcess.restype = wt.HANDLE
        if kernel32.K32GetProcessMemoryInfo(kernel32.GetCurrentProcess(), ctypes.byref(counters), counters.cb):
            return round(counters.WorkingSetSize / 2**20, 1), round(counters.PeakWorkingSetSize / 2**20, 1)
        return None, None
    try:
        import resource

        with open("/proc/self/statm", encoding="ascii") as stream:
            current = int(stream.read().split()[1]) * os.sysconf("SC_PAGE_SIZE")
        peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * 1024
        return round(current / 2**20, 1), round(peak / 2**20, 1)
    except (OSError, ValueError, ImportError):
        return None, None


def gpu_memory_mb():
    """Device-wide (used, total) VRAM in MiB from nvidia-smi, or (None, None)."""
    try:
        out = subprocess.run(["nvidia-smi", "--query-gpu=memory.used,memory.total", "--format=csv,noheader,nounits"],
                             capture_output=True, text=True, timeout=5,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        used, total = (int(value) for value in out.stdout.splitlines()[0].split(","))
        return used, total
    except (OSError, ValueError, IndexError, subprocess.SubprocessError):
        return None, None


class ModelCache:
    """One resident engine per (model, device, compute_type), LRU-bounded."""

    def __init__(self, factory=faster_whisper_engine, release=release_engine, max_models=1, gpu=gpu_memory_mb):
        self.factory = factory
        self.release = release
        self.max_models = max(1, max_models)
        self.gpu = gpu
        self.models = OrderedDict()
        self.loads = 0
        self.vram_before_load = None

    def get(self, model, device, compute):
        key = (model, device, compute)
        if key in self.models:
            self.models.move_to_end(key)
            return self.models[key]
        while len(self.models) >= self.max_models:
            self.drop(*next(iter(self.models)))
        if device == "cuda" and not any(k[1] == "cuda" for k in self.models):
            self.vram_before_load = self.gpu()[0]
        engine = self.factory(model, device, compute)
        self.models[key] = engine
        self.loads += 1
        return engine

    def drop(self, model, device, compute):
        engine = self.models.pop((model, device, compute), None)
        if engine is not None:
            self.release(engine)
        else:
            gc.collect()
        if not any(k[1] == "cuda" for k in self.models):
            self.vram_before_load = None

    def clear(self):
        for key in list(self.models):
            self.drop(*key)

    def keys(self):
        return [{"model": m, "device": d, "computeType": c} for m, d, c in self.models]


class Server:
    def __init__(self, reader, writer, cache=None, cuda_count=cuda_devices,
                 idle_unload_sec=None, clock=time.monotonic, gpu=gpu_memory_mb):
        self.reader = reader
        self.writer = writer
        self.cache = cache or ModelCache(max_models=int(os.environ.get("MOS_WHISPER_MAX_MODELS", "1")), gpu=gpu)
        self.cuda_count = cuda_count
        self.idle_unload_sec = float(os.environ.get("MOS_WHISPER_IDLE_UNLOAD_SEC", "300")) \
            if idle_unload_sec is None else idle_unload_sec
        self.clock = clock
        self.gpu = gpu
        self.jobs = 0
        self.last_device = None
        self.last_activity = clock()
        self.lock = threading.Lock()
        self.model_lock = threading.Lock()
        self.idle_timer = None

    def _cancel_idle_timer(self):
        timer = self.idle_timer
        self.idle_timer = None
        if timer is not None:
            timer.cancel()

    def _arm_idle_timer(self):
        self._cancel_idle_timer()
        if self.idle_unload_sec > 0 and self.cache.models:
            timer = threading.Timer(self.idle_unload_sec, self._on_idle_timeout)
            timer.daemon = True
            self.idle_timer = timer
            timer.start()

    def _on_idle_timeout(self):
        with self.model_lock:
            if self.cache.models:
                print("Faster-Whisper inactivo; libero el modelo.", file=sys.stderr, flush=True)
                self.cache.clear()

    def send(self, message):
        with self.lock:
            self.writer.write(json.dumps(message, ensure_ascii=False, allow_nan=False) + "\n")
            self.writer.flush()

    def stats(self):
        rss, peak = rss_mb()
        stats = {"pid": os.getpid(), "jobs": self.jobs, "loads": self.cache.loads, "models": self.cache.keys(),
                 "rssMb": rss, "peakRssMb": peak, "lastDevice": self.last_device}
        if any(key["device"] == "cuda" for key in stats["models"]):
            used, total = self.gpu()
            stats["vramUsedMb"], stats["vramTotalMb"] = used, total
            before = self.cache.vram_before_load
            stats["vramModelMb"] = used - before if used is not None and before is not None else None
        return stats

    def transcribe(self, request):
        identifier = request.get("assetId")
        if not isinstance(identifier, str) or not ASSET_ID.fullmatch(identifier):
            raise ValueError("assetId no es un ID de recurso válido.")
        source = Path(request["input"])
        if not source.is_absolute():
            raise ValueError("Se requiere una ruta absoluta: " + str(source))
        if not source.is_file():
            raise FileNotFoundError("No existe el original: " + str(source))
        language = request.get("language") or None
        model = request.get("model") or "large-v3"
        compute_type = request.get("computeType") or None
        device_override = request.get("device") or None
        rid = request.get("id")

        def report(value, label):
            self.send({"id": rid, "event": "progress", "progress": value, "label": label})

        def log(message):
            print(message, file=sys.stderr, flush=True)

        transcript, device = run_transcription(self.cache, source, language, model, identifier,
                                               report=report, log=log, cuda_count=self.cuda_count,
                                               compute_type=compute_type, device_override=device_override)
        self.last_device = device
        return transcript

    def handle(self, request):
        rid = request.get("id")
        op = request.get("op")
        if op == "transcribe":
            try:
                result = self.transcribe(request)
            finally:
                self.jobs += 1
            self.send({"id": rid, "event": "result", "result": result, "stats": self.stats()})
        elif op == "stats" or op == "ping":
            self.send({"id": rid, "event": "result", "result": None, "stats": self.stats()})
        elif op == "unload":
            self.cache.clear()
            self.send({"id": rid, "event": "result", "result": None, "stats": self.stats()})
        elif op == "shutdown":
            self.cache.clear()
            self.send({"id": rid, "event": "result", "result": None, "stats": self.stats()})
            return False
        else:
            raise ValueError("Operación desconocida: " + str(op))
        return True

    def serve(self):
        # Read stdin on the main thread (never in a background thread before C-extension
        # imports): on Windows, a thread blocked in CRT stdin ReadFile deadlocks OpenBLAS/numpy
        # DLL initialization. Idle unload is handled by a cancelable threading.Timer instead.
        try:
            self.send({"event": "ready", "pid": os.getpid(), "protocol": PROTOCOL})
            while True:
                self._arm_idle_timer()
                try:
                    line = self.reader.readline()
                except (OSError, ValueError):
                    break
                finally:
                    self._cancel_idle_timer()
                if not line:
                    break
                line = line.strip()
                if not line:
                    continue
                self.last_activity = self.clock()
                try:
                    request = json.loads(line)
                    if not isinstance(request, dict):
                        raise ValueError("La petición debe ser un objeto JSON.")
                except ValueError as error:
                    self.send({"id": None, "event": "error", "error": str(error), "type": "ProtocolError"})
                    continue
                with self.model_lock:
                    try:
                        if not self.handle(request):
                            break
                    except BrokenPipeError:
                        break
                    except Exception as error:  # report every job failure and keep serving
                        self.send({"id": request.get("id"), "event": "error", "error": str(error),
                                   "type": type(error).__name__, "stats": self.stats()})
        except (BrokenPipeError, OSError):
            pass
        finally:
            self._cancel_idle_timer()
            with self.model_lock:
                self.cache.clear()


def protocol_stream():
    """Reserve the real stdout for protocol messages; route stray writes to stderr."""
    sys.stdout.flush()
    fd = os.dup(1)
    os.dup2(2, 1)
    sys.stdout = sys.stderr
    return os.fdopen(fd, "w", encoding="utf-8", newline="\n", buffering=1)


def main(factory=None):
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    writer = protocol_stream()
    cache = ModelCache(factory=factory, max_models=int(os.environ.get("MOS_WHISPER_MAX_MODELS", "1"))) \
        if factory else None
    kwargs = {}
    if factory is not None and hasattr(factory, "cuda_count"):
        kwargs["cuda_count"] = factory.cuda_count
    Server(sys.stdin, writer, cache=cache, **kwargs).serve()
    try:
        writer.flush()
    except (BrokenPipeError, OSError):
        pass


if __name__ == "__main__":
    main()
