# adapted from the author's earlier production pipeline
"""Local word-level Faster-Whisper with CUDA and CPU int8 fallback."""

from datetime import datetime, timezone
import gc
import json
import os
from pathlib import Path
import math
import secrets
import sys
import time


ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
CUDA_COMPUTE = "float16"
CPU_COMPUTE = "int8"


def iso_now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def asset_id():
    timestamp = time.time_ns() // 1_000_000
    encoded = "".join(ALPHABET[(timestamp >> shift) & 31] for shift in range(45, -1, -5))
    return "ast_" + encoded + "".join(secrets.choice(ALPHABET) for _ in range(16))


def progress(value, label):
    print("MOS_PROGRESS " + json.dumps({"progress": value, "label": label}), file=sys.stderr, flush=True)


def faster_whisper_engine(model, device, compute=None):
    from faster_whisper import BatchedInferencePipeline, WhisperModel

    compute = compute or (CUDA_COMPUTE if device == "cuda" else CPU_COMPUTE)
    engine = WhisperModel(model, device=device, compute_type=compute)
    return BatchedInferencePipeline(model=engine)


def release_engine(pipeline):
    """Free the CTranslate2 weights (VRAM or RAM) held by a pipeline."""
    whisper = getattr(getattr(pipeline, "model", None), "model", None)
    unload = getattr(whisper, "unload_model", None)
    if callable(unload):
        try:
            unload()
        except (RuntimeError, ValueError):
            pass
    del whisper, pipeline
    gc.collect()


def cuda_devices():
    import ctranslate2

    return ctranslate2.get_cuda_device_count()


def decode(pipeline, source, language, batch_size, report=progress):
    segments, info = pipeline.transcribe(
        str(source), language=language, beam_size=5, best_of=5, without_timestamps=False,
        word_timestamps=True, batch_size=batch_size, vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 500, "speech_pad_ms": 400},
    )
    words, rows = [], []
    for segment in segments:
        rows.append({"start": segment.start, "end": segment.end, "text": segment.text.strip()})
        for word in segment.words or []:
            text = word.word.strip()
            if text and math.isfinite(word.start) and math.isfinite(word.end) and word.end >= word.start:
                item = {"start": word.start, "end": word.end, "text": text}
                if word.probability is not None and math.isfinite(word.probability):
                    item["probability"] = word.probability
                words.append(item)
        if info.duration > 0:
            report(min(.99, .1 + .89 * segment.end / info.duration), "Transcribiendo palabras")
    return words, rows, info.language


def is_memory_error(error):
    message = str(error).lower()
    return "memory" in message or "alloc" in message


class OneShotModels:
    """Model source for the one-shot CLI: load on demand, release right after."""

    def __init__(self, factory=faster_whisper_engine):
        self.factory = factory

    def get(self, model, device, compute):
        return self.factory(model, device, compute)

    def drop(self, model, device, compute):
        gc.collect()


def run_transcription(models, source, language, model, identifier, report=progress,
                      log=lambda message: print(message, file=sys.stderr, flush=True),
                      cuda_count=cuda_devices, compute_type=None, device_override=None):
    """Transcribe with CUDA float16 first, then CPU int8. Returns (transcript, device)."""
    report(0, "Iniciando transcripción")
    result = None
    device = "cpu"
    cuda_compute = compute_type or CUDA_COMPUTE
    cpu_compute = compute_type or CPU_COMPUTE
    requested_device = device_override if device_override is not None else os.environ.get("MOS_WHISPER_DEVICE")
    if requested_device != "cpu":
        engine = None
        try:
            if cuda_count() >= 1:
                report(.06, "Cargando Faster-Whisper en CUDA")
                engine = models.get(model, "cuda", cuda_compute)
                for batch in (4, 2, 1):
                    try:
                        result = decode(engine, source, language, batch, report)
                        device = "cuda"
                        break
                    except RuntimeError as error:
                        if batch == 1 or not is_memory_error(error):
                            raise
                        gc.collect()
                engine = None
        except (RuntimeError, ValueError, OSError) as exc:
            engine = None
            log(f"Faster-Whisper CUDA no disponible; reintento CPU int8: {exc}")
            # Release the CUDA weights so the CPU retry and other GPU jobs get the memory back.
            models.drop(model, "cuda", cuda_compute)
            result = None
    if result is None:
        report(.06, "Cargando Faster-Whisper en CPU int8")
        result = decode(models.get(model, "cpu", cpu_compute), source, language, 1, report)
    words, segments, actual_language = result
    report(1, "Transcripción lista")
    return {
        "assetId": identifier, "language": actual_language or language or "und",
        "model": model, "words": words, "segments": segments, "createdAt": iso_now(),
    }, device


def transcribe_one(source: Path, language: str | None, model: str, identifier: str):
    transcript, _device = run_transcription(OneShotModels(), source, language, model, identifier)
    return transcript
