import io
import json
import os
from pathlib import Path
import tempfile
import threading
import time
import unittest

from mos_worker.whisper_server import ModelCache, Server


class FakeWord:
    def __init__(self, start, end, word, probability=0.95):
        self.start = start
        self.end = end
        self.word = word
        self.probability = probability


class FakeSegment:
    def __init__(self, start, end, text, words):
        self.start = start
        self.end = end
        self.text = text
        self.words = words


class FakeInfo:
    def __init__(self, language="it", duration=2.0):
        self.language = language
        self.duration = duration


class FakePipeline:
    def __init__(self, key, fail_once=False, fail_always=False):
        self.key = key
        self.fail_once = fail_once
        self.fail_always = fail_always
        self.calls = 0

    def transcribe(self, source, language=None, **kwargs):
        self.calls += 1
        if self.fail_always:
            raise RuntimeError("CUDA out of memory")
        if self.fail_once and self.calls == 1:
            raise RuntimeError("CUDA alloc failed")
        word = FakeWord(0.1, 0.5, f"{self.key[0]}:{self.key[1]}:{Path(source).name}")
        return [FakeSegment(0.1, 0.5, word.word, [word])], FakeInfo(language=language or "it")


class WhisperServerTest(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.clip = Path(self.tmpdir.name) / "clip.mov"
        self.clip.write_bytes(b"fake-media")
        self.asset_id = "ast_" + "0" * 26

    def tearDown(self):
        self.tmpdir.cleanup()

    def _run_session(self, requests, factory, released, cuda_count=lambda: 1, max_models=1, idle_unload_sec=300):
        r_in, w_in = os.pipe()
        r_out, w_out = os.pipe()
        reader = os.fdopen(r_in, "r", encoding="utf-8")
        writer = os.fdopen(w_out, "w", encoding="utf-8", buffering=1)
        client_in = os.fdopen(w_in, "w", encoding="utf-8", buffering=1)
        client_out = os.fdopen(r_out, "r", encoding="utf-8")

        cache = ModelCache(factory=factory, release=lambda eng: released.append(eng.key),
                           max_models=max_models, gpu=lambda: (2048, 8192))
        server = Server(reader, writer, cache=cache, cuda_count=cuda_count,
                        idle_unload_sec=idle_unload_sec, gpu=lambda: (2048, 8192))
        thread = threading.Thread(target=server.serve, daemon=True)
        thread.start()

        events = [json.loads(client_out.readline())]
        for item in requests:
            if isinstance(item, float):
                time.sleep(item)
                continue
            client_in.write(json.dumps(item) + "\n")
            client_in.flush()
            while True:
                line = client_out.readline()
                if not line:
                    break
                msg = json.loads(line)
                events.append(msg)
                if msg.get("event") in ("result", "error"):
                    break
        client_in.close()
        thread.join(timeout=5)
        reader.close()
        writer.close()
        client_out.close()
        self.assertFalse(thread.is_alive())
        return events

    def test_lazy_load_reuse_and_lru_eviction(self):
        created = []
        released = []

        def factory(model, device, compute):
            key = (model, device, compute)
            created.append(key)
            return FakePipeline(key)

        events = self._run_session([
            {"id": "0", "op": "stats"},
            {"id": "1", "op": "transcribe", "input": str(self.clip), "assetId": self.asset_id, "language": "it", "model": "large-v3"},
            {"id": "2", "op": "transcribe", "input": str(self.clip), "assetId": self.asset_id, "language": "it", "model": "large-v3"},
            {"id": "3", "op": "transcribe", "input": str(self.clip), "assetId": self.asset_id, "language": "it", "model": "small"},
            {"id": "4", "op": "shutdown"},
        ], factory, released)

        self.assertEqual(events[0]["event"], "ready")
        results = {e["id"]: e for e in events if e.get("event") == "result"}
        # Lazy load: 0 models before first transcribe
        self.assertEqual(results["0"]["stats"]["loads"], 0)
        self.assertEqual(results["0"]["stats"]["models"], [])
        # Reused across job 1 and 2
        self.assertEqual(results["1"]["stats"]["loads"], 1)
        self.assertEqual(results["2"]["stats"]["loads"], 1)
        self.assertEqual(results["2"]["stats"]["jobs"], 2)
        # Switching model evicts previous LRU entry
        self.assertEqual(results["3"]["stats"]["loads"], 2)
        self.assertEqual(results["3"]["stats"]["models"], [{"model": "small", "device": "cuda", "computeType": "float16"}])
        self.assertEqual(created, [("large-v3", "cuda", "float16"), ("small", "cuda", "float16")])
        # Both models released (first on LRU eviction, second on shutdown)
        self.assertEqual(released, [("large-v3", "cuda", "float16"), ("small", "cuda", "float16")])

    def test_cuda_to_cpu_fallback_and_release(self):
        released = []

        def factory(model, device, compute):
            return FakePipeline((model, device, compute), fail_always=(device == "cuda"))

        events = self._run_session([
            {"id": "1", "op": "transcribe", "input": str(self.clip), "assetId": self.asset_id, "language": "it", "model": "small"},
            {"id": "2", "op": "shutdown"},
        ], factory, released)

        results = {e["id"]: e for e in events if e.get("event") == "result"}
        self.assertEqual(results["1"]["stats"]["lastDevice"], "cpu")
        self.assertEqual(results["1"]["result"]["words"][0]["text"], "small:cpu:clip.mov")
        self.assertIn(("small", "cuda", "float16"), released)
        self.assertIn(("small", "cpu", "int8"), released)

    def test_idle_timeout_unloads_model(self):
        released = []
        events = self._run_session([
            {"id": "1", "op": "transcribe", "input": str(self.clip), "assetId": self.asset_id, "language": "it", "model": "small"},
            0.2,
            {"id": "2", "op": "stats"},
            {"id": "3", "op": "shutdown"},
        ], lambda m, d, c: FakePipeline((m, d, c)), released, idle_unload_sec=0.05)

        results = {e["id"]: e for e in events if e.get("event") == "result"}
        self.assertEqual(results["1"]["stats"]["loads"], 1)
        self.assertEqual(results["2"]["stats"]["models"], [])
        self.assertEqual(released, [("small", "cuda", "float16")])

    def test_keeps_serving_after_job_error(self):
        released = []
        events = self._run_session([
            {"id": "1", "op": "transcribe", "input": str(self.clip.with_name("missing.mov")), "assetId": self.asset_id},
            {"id": "2", "op": "transcribe", "input": str(self.clip), "assetId": self.asset_id, "model": "small"},
            {"id": "3", "op": "shutdown"},
        ], lambda m, d, c: FakePipeline((m, d, c)), released)

        errors = [e for e in events if e.get("event") == "error"]
        results = {e["id"]: e for e in events if e.get("event") == "result"}
        self.assertEqual(len(errors), 1)
        self.assertEqual(errors[0]["id"], "1")
        self.assertEqual(results["2"]["result"]["assetId"], self.asset_id)


if __name__ == "__main__":
    unittest.main()
