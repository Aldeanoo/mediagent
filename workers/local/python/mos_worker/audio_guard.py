# adapted from the author's earlier production pipeline
"""Check that source words survive trimming, mixing, and AAC encoding."""

import hashlib
from pathlib import Path

import numpy as np

from . import audio_pipeline, narration_guard, subtitle_layout


def digest(path):
    with Path(path).open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def rms(samples):
    return float(np.sqrt(np.mean(np.square(samples, dtype=np.float64)))) if len(samples) else 0.


def similarity(a, b):
    """Mean-centered waveform correlation, allowing 15 ms of resampling/AAC jitter."""
    n = min(len(a), len(b))
    if n < 80:
        return 0.
    a = a[:n].astype(np.float64)
    b = b[:n].astype(np.float64)
    a -= a.mean()
    b -= b.mean()
    denominator = np.linalg.norm(a) * np.linalg.norm(b)
    if denominator < 1e-12:
        return 0.
    size = 1 << (2 * n - 1).bit_length()
    cc = np.fft.irfft(np.fft.rfft(a, size) * np.conj(np.fft.rfft(b, size)), size)
    lag = min(n - 1, round(.015 * audio_pipeline.RATE))
    return float(max(np.max(cc[:lag + 1]), np.max(cc[-lag:])) / denominator)


def section(samples, start, end):
    return samples[max(0, round(start * audio_pipeline.RATE)):max(0, round(end * audio_pipeline.RATE))]


def validate(data):
    path = Path(data["outputPath"])
    expected = narration_guard.number(data["durationSec"], "durationSec")
    content = narration_guard.number(data["contentDurationSec"], "contentDurationSec")
    if not 0 < content <= expected:
        raise ValueError("Duración inválida en el manifiesto.")
    sha256 = digest(path)
    checks, mapped = narration_guard.validate(data["clips"], content)
    check = narration_guard.check
    try:
        encoded = audio_pipeline.pcm(path)
        seconds = len(encoded) / audio_pipeline.RATE
        checks.append(check("audio_decoded_duration", abs(seconds - expected) <= .06,
                            f"{seconds:.3f} s decodificados; {expected:.3f} s esperados."))
        checks.append(check("audio_finite_samples", np.isfinite(encoded).all()))
        present, gap = audio_pipeline.packet_gaps(path)
        checks.append(check("audio_packet_continuity", present and gap < .04,
                            f"Hueco máximo entre paquetes: {gap:.4f} s."))
    except (OSError, ValueError, RuntimeError, KeyError) as error:
        return checks + [check("audio_decode", False, str(error))], sha256

    failures = []
    tested = 0
    for clip, words in mapped:
        if not words:
            continue
        try:
            reference = audio_pipeline.pcm(clip["inputPath"], start=clip["sourceStart"],
                                           end=clip["sourceEnd"], speed=clip["speed"])
        except (OSError, RuntimeError) as error:
            checks.append(check("audio_reference", False, str(error)))
            continue
        offset = clip["timelineStart"]
        for start, end, text in words:
            ref = section(reference, start, end)
            actual = section(encoded, offset + start, offset + end)
            if len(ref) < 80:
                failures.append(f"{text} ({offset + start:.2f} s, referencia incompleta)")
                continue
            tested += 1
            corr = similarity(ref, actual)
            if len(actual) < len(ref) * .9 or corr < .50 or rms(actual) < max(.0001, rms(ref) * .1):
                failures.append(f"{text} ({offset + start:.2f} s, correlación {corr:.2f})")
    checks.append(check("audio_encoded_words", tested > 0 and not failures,
                        f"{tested} comparaciones; {len(failures)} fallos." +
                        (" " + ", ".join(failures[:8]) if failures else "")))
    try:
        metrics = audio_pipeline.measure(path)
        loudness, peak = float(metrics["input_i"]), float(metrics["input_tp"])
        checks.append(check("audio_loudness", -16 <= loudness <= -12,
                            f"{loudness:.1f} LUFS integrados; objetivo −14 LUFS.", "warning"))
        checks.append(check("audio_true_peak", peak <= -.3, f"Pico real: {peak:.1f} dBTP."))
    except (ValueError, KeyError, RuntimeError) as error:
        checks.append(check("audio_loudness", False, str(error), "warning"))
    if data.get("subtitlePath"):
        checks.extend(subtitle_layout.validate(data["subtitlePath"], content))
    return checks, sha256
