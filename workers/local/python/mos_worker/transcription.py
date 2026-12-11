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


def iso_now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def asset_id():
    timestamp = time.time_ns() // 1_000_000
    encoded = "".join(ALPHABET[(timestamp >> shift) & 31] for shift in range(45, -1, -5))
    return "ast_" + encoded + "".join(secrets.choice(ALPHABET) for _ in range(16))


def progress(value, label):
    print("MOS_PROGRESS " + json.dumps({"progress": value, "label": label}), file=sys.stderr, flush=True)


def faster_whisper_engine(model, device):
    from faster_whisper import BatchedInferencePipeline, WhisperModel

    compute = "float16" if device == "cuda" else "int8"
    engine = WhisperModel(model, device=device, compute_type=compute)
    return BatchedInferencePipeline(model=engine)


def decode(pipeline, source, language, batch_size):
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
            progress(min(.99, .1 + .89 * segment.end / info.duration), "Transcribiendo palabras")
    return words, rows, info.language


def try_cuda(source, language, model):
    import ctranslate2

    if ctranslate2.get_cuda_device_count() < 1:
        return None
    progress(.06, "Cargando Faster-Whisper en CUDA")
    engine = faster_whisper_engine(model, "cuda")
    for batch in (4, 2, 1):
        try:
            return decode(engine, source, language, batch)
        except RuntimeError as error:
            message = str(error).lower()
            if batch == 1 or ("memory" not in message and "alloc" not in message):
                raise
            gc.collect()


def transcribe_one(source: Path, language: str | None, model: str, identifier: str):
    progress(0, "Iniciando transcripción")
    result = None
    if os.environ.get("MOS_WHISPER_DEVICE") != "cpu":
        try:
            result = try_cuda(source, language, model)
        except (RuntimeError, ValueError, OSError) as exc:
            print(f"Faster-Whisper CUDA no disponible; reintento CPU int8: {exc}", file=sys.stderr, flush=True)
            gc.collect()
    if result is None:
        progress(.06, "Cargando Faster-Whisper en CPU int8")
        result = decode(faster_whisper_engine(model, "cpu"), source, language, 1)
    words, segments, actual_language = result
    progress(1, "Transcripción lista")
    return {
        "assetId": identifier, "language": actual_language or language or "und",
        "model": model, "words": words, "segments": segments, "createdAt": iso_now(),
    }
