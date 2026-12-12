"""Deterministic analysis of a local video. FFmpeg never opens network inputs."""

import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import threading

import numpy as np


SIDE = 96
MAX_FRAMES = 36_001
AUDIO_RATE = 8_000
_process_lock = threading.Lock()
_processes = set()


@contextmanager
def child_process(command, **options):
    with _process_lock:
        process = subprocess.Popen(command, **options)
        _processes.add(process)
    try:
        yield process
    finally:
        if process.poll() is None:
            process.kill()
        process.wait()
        if process.stdout is not None:
            process.stdout.close()
        with _process_lock:
            _processes.discard(process)


def ffmpeg_output(command, timeout, **options):
    with child_process(command, stdout=subprocess.PIPE, **options) as process:
        stdout, _ = process.communicate(timeout=timeout)
        if process.returncode:
            raise subprocess.CalledProcessError(process.returncode, command)
        return stdout


def stop_with_parent():
    # The Node parent holds the pipe open for the life of this analysis.
    os.read(sys.stdin.fileno(), 1)
    with _process_lock:
        for process in _processes:
            process.kill()
        for process in _processes:
            process.wait()
        os._exit(130)


def rounded(value):
    return round(float(value), 5)


def ffmpeg(input_path):
    container = "matroska" if Path(input_path).suffix.lower() == ".webm" else "mov"
    return ["-hide_banner", "-nostdin", "-threads", "2", "-filter_threads", "1",
            "-protocol_whitelist", "file,pipe", "-f", container, "-i", input_path]


def run_video(binary, source, directory, hdr):
    color = (",zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,"
             "tonemap=mobius:param=0.3:desat=2,zscale=t=bt709:m=bt709:r=tv,format=yuv420p") if hdr else ""
    filters = (f"scale={SIDE}:{SIDE}:flags=area{color},setsar=1,scdet,signalstats,"
               r"metadata=print:file='pipe\:2',format=rgb24")
    size = SIDE * SIDE * 3
    previous = None
    weights = np.array([.213, .715, .072], dtype=np.float32)
    samples = []
    log_path = directory / "signals.txt"
    with log_path.open("wb") as log, child_process([binary, *ffmpeg(source), "-loglevel", "error", "-map", "0:V:0",
                        "-vf", filters, "-fps_mode", "passthrough", "-f", "rawvideo", "-"],
                       cwd=directory, stdout=subprocess.PIPE, stderr=log) as process:
        while raw := process.stdout.read(size):
            if len(raw) != size or len(samples) >= MAX_FRAMES:
                raise ValueError("El vídeo tiene demasiados fotogramas o está incompleto.")
            rgb = np.frombuffer(raw, dtype=np.uint8).reshape((SIDE, SIDE, 3))
            luma = (rgb @ weights) / 255
            delta = float(np.abs(luma - previous).mean()) if previous is not None else 0
            warmth = (rgb[:, :, 0].mean() - rgb[:, :, 2].mean()) / 255
            edge = np.abs(np.diff(luma, axis=1))
            vertical = np.abs(np.diff(luma, axis=0))
            # Short alternating edges distributed across a horizontal strip.
            dense = (edge[:, :-1] > .25) & (edge[:, 1:] > .25)
            stripe = (dense.mean(axis=1)[:-1] * (vertical > .22).mean(axis=1)) ** .5
            band_scores = np.max(stripe[:90].reshape(3, 10, 3).mean(axis=2), axis=1)
            samples.append((delta, warmth, band_scores, float(luma.mean())))
            previous = luma
        if process.wait():
            raise RuntimeError("FFmpeg no pudo decodificar la referencia.")
    metadata = []
    with log_path.open(encoding="utf-8", errors="replace") as file:
        for line in file:
            if line.startswith("frame:"):
                time = re.search(r"pts_time:\s*(\S+)", line)
                metadata.append({"time": float(time[1]), "reset": bool(metadata) and line.startswith("frame:0 ")})
            elif metadata and line.startswith("lavfi."):
                key, value = line.strip().rsplit("=", 1)
                metadata[-1][key.rsplit(".", 1)[-1]] = float(value)
    if not samples or len(metadata) != len(samples):
        raise ValueError("No se pudieron leer todos los fotogramas.")
    return samples, metadata


def boundaries(times, score, energy, brightness, resets):
    result = []
    for index in range(1, len(times)):
        changed_format = resets[index] and energy[index] > .055
        if not changed_format and score[index] < 9 and not (energy[index] > .29 and score[index] > 4):
            continue
        if result and times[index] - times[result[-1][0]] < .10:
            if score[index] > score[result[-1][0]]:
                result[-1] = (index, "cut")
            continue
        result.append((index, "cut"))

    # Gradual changes often have no scdet spike. Detect sustained directional luma movement.
    changes = np.diff(brightness, prepend=brightness[0])
    start = 1
    while start < len(times):
        end = start
        while end + 1 < len(times) and abs(changes[end + 1]) >= .008 and changes[end + 1] * changes[start] > 0:
            end += 1
        if (end - start >= 3 and times[end] - times[start] <= 1.2
                and abs(brightness[end] - brightness[start - 1]) >= .16
                and np.median(energy[start:end+1]) < .043):
            middle = (start + end) // 2
            if not any(abs(times[middle] - times[index]) < .30 for index, _ in result):
                kind = "fade" if min(brightness[start - 1], brightness[end]) < .1 else "dissolve"
                result.append((middle, kind))
        start = end + 1
    return sorted(result)


def motion_class(energy, brightness):
    if not len(energy) or float(np.mean(energy)) < .007:
        return "static"
    median = float(np.median(energy))
    if median > .07 or np.quantile(energy, .9) > .21:
        return "fast_action"
    if median > .019 and np.std(energy) < median * .55:
        horizontal = np.abs(np.diff(brightness)).mean() if len(brightness) > 1 else 0
        return "zoom_ish" if horizontal > .012 else "pan_tilt"
    return "handheld"


def beat_track(samples):
    # Work with a 10 ms onset envelope. Correlate a 55–190 BPM grid and
    # select the phase supported by the most repeated onsets.
    hop = AUDIO_RATE // 100
    count = len(samples) // hop
    if count < 180:
        return None, []
    rms = np.sqrt(np.square(samples[:count * hop].reshape(-1, hop)).mean(axis=1))
    envelope = np.maximum(0, np.diff(rms, prepend=rms[0]))
    if envelope.max() < .001:
        return None, []
    peaks = np.where((envelope[1:-1] >= envelope[:-2]) & (envelope[1:-1] > envelope[2:])
                     & (envelope[1:-1] > envelope.max() * .15))[0] + 1
    spaced = []
    for peak in peaks:
        if not spaced or peak - spaced[-1] > 7:
            spaced.append(peak)
        elif envelope[peak] > envelope[spaced[-1]]:
            spaced[-1] = peak
    peaks = np.array(spaced)
    if len(peaks) < 4:
        return None, []
    onset = np.zeros(count)
    onset[peaks] = envelope[peaks]
    correlation = np.fft.irfft(np.abs(np.fft.rfft(onset, n=2 * count)) ** 2)
    lags = np.arange(32, min(110, count // 2) + 1)
    scores = (correlation[lags - 1] + correlation[lags] * 2 + correlation[lags + 1]) / 2
    best = int(np.argmax(scores))
    if scores[best] < correlation[0] * .18:
        return None, []
    period = int(lags[best])
    for candidate in np.argsort(scores)[::-1]:
        lag = lags[candidate]
        if lag < period and abs(period / lag - round(period / lag)) < .045 and scores[candidate] >= scores[best] * .82:
            period = int(lag)
    differences = np.diff(peaks)
    near = differences[np.abs(differences - period) < 4]
    refined = float(near.mean()) if len(near) else period
    phase_scores = [np.sum(np.maximum(0, 1 - np.abs((peaks - phase + refined / 2) % refined - refined / 2) / 4))
                    for phase in range(period)]
    phase = int(np.argmax(phase_scores))
    return rounded(6000 / refined), [rounded(t / 100) for t in np.arange(phase, count, refined)]


def read_audio(binary, source, directory):
    with (directory / "loudness.txt").open("w+", encoding="utf-8") as log:
        output = ffmpeg_output([binary, *ffmpeg(source), "-vn", "-map", "0:a:0", "-t", "300",
                                "-af", "ebur128=framelog=verbose", "-ac", "1", "-ar", str(AUDIO_RATE),
                                "-f", "s16le", "-"], stderr=log, timeout=120)
        log.seek(0)
        matches = re.findall(r"I:\s*(-?\d+(?:\.\d+)?) LUFS", log.read())
    bpm, beat_times = beat_track(np.frombuffer(output, dtype="<i2").astype(np.float32) / 32768)
    metrics = {"beatTimesSec": beat_times}
    if bpm:
        metrics["bpm"] = bpm
    if matches and output:
        metrics["loudnessLufs"] = float(matches[-1])
    return metrics


def palette(pixels):
    if not len(pixels):
        return []
    unique, counts = np.unique(pixels, axis=0, return_counts=True)
    colors = unique[np.argsort(counts, kind="stable")[-5:]].astype(float)
    # Farthest-first centers avoid using all seeds on flat backgrounds.
    for index in range(1, len(colors)):
        distances = np.min(((unique[:, None] - colors[:index]) ** 2).sum(axis=2), axis=1)
        colors[index] = unique[np.argmax(distances * counts ** .4)]
    for _ in range(8):
        clusters = ((pixels[:, None] - colors) ** 2).sum(axis=2).argmin(axis=1)
        for index in range(len(colors)):
            mask = clusters == index
            if mask.any():
                colors[index] = pixels[mask].mean(axis=0)
    order = np.argsort(-np.bincount(clusters, minlength=len(colors)), kind="stable")
    return ["#%02x%02x%02x" % tuple(np.rint(colors[index]).astype(int)) for index in order]


def analyze(binary, source, directory, duration, hdr, audio, keyframes):
    samples, raw = run_video(binary, source, directory, hdr)
    pts = np.array([row["time"] for row in raw])
    times = pts - pts[0]
    frame_sec = float(np.median(np.diff(times))) if len(times) > 1 else duration
    duration = max(times[-1] + max(frame_sec, .001), duration if duration - times[-1] < .15 else 0)
    energy = np.array([row[0] for row in samples])
    brightness = np.array([row[3] for row in samples])
    scores = np.array([row.get("score", 0) for row in raw])
    cuts = boundaries(times, scores, energy, brightness, [row["reset"] for row in raw])
    if len(cuts) > 299:
        raise ValueError("La referencia contiene más de 300 planos. Usa un fragmento más corto.")
    starts = [(0, "unknown"), *cuts]
    stats = np.array([[row["YAVG"] / 255, (row["YHIGH"] - row["YLOW"]) / 255,
                       min(1, row["SATAVG"] / 128), sample[1]] for row, sample in zip(raw, samples)])
    names = ("brightness", "contrast", "saturation", "warmth")
    shots = []
    frames = {}
    for number, (start, transition) in enumerate(starts):
        end = (starts + [(len(times), None)])[number + 1][0]
        stop = times[end] if end < len(times) else duration
        if transition == "cut" and start >= 3 and energy[start-3:start].mean() > .11:
            transition = "whip"
        shots.append({"startSec": rounded(times[start]), "endSec": rounded(stop),
                      "durationSec": rounded(stop - times[start]), "transition": transition,
                      "motion": motion_class(energy[start+1:end], brightness[start:end]),
                      "signals": dict(zip(names, map(rounded, stats[start:end].mean(axis=0))))})
        mid = start + int(np.argmin(np.abs(times[start:end] - (times[start] + stop) / 2)))
        frames[mid] = (number, "shot")
    for time in np.arange(0, min(3, duration), .5):
        index = int(np.argmin(np.abs(times - time)))
        frames.setdefault(index, (sum(i <= index for i, _ in cuts), "hook"))
    regions = []
    for start in range(0, len(times), max(1, round(.65 / max(frame_sec, .001)))):
        end = min(len(times), start + max(1, round(.65 / max(frame_sec, .001))))
        values = np.array([row[2] for row in samples[start:end]])
        index, band = np.unravel_index(values.argmax(), values.shape)
        score = values[index, band]
        if score >= .095:
            index += start
            regions.append({"atSec": rounded(times[index]), "band": ("top", "middle", "bottom")[band],
                            "confidence": rounded(min(1, score * 3))})
            if len(regions) <= 24:
                frames.setdefault(index, (sum(i <= index for i, _ in cuts), "text"))
    frames = sorted(frames.items())
    color = dict(zip(names, map(rounded, stats.mean(axis=0))))
    color["description"] = ("desaturated" if color["saturation"] < .05 else
                            "warm" if color["warmth"] > .045 else "cool" if color["warmth"] < -.045 else "neutral")
    records = []
    if keyframes:
        def by_time(selected):
            # Filter graphs can be rebuilt at a resolution change. Input PTS stays continuous.
            return "+".join(f"lt(abs(t-({pts[index]})),0.001)" for index, _ in selected)

        select = by_time(frames)
        tonemap = (",zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,"
                   "tonemap=mobius:param=0.3:desat=2,zscale=t=bt709:m=bt709:r=tv,format=yuv420p") if hdr else ""
        ffmpeg_output([binary, *ffmpeg(source), "-loglevel", "error", "-y", "-map", "0:V:0",
                       "-vf", f"select='{select}',scale=480:480:force_original_aspect_ratio=decrease:force_divisible_by=2{tonemap},setsar=1,pad=480:480:(ow-iw)/2:(oh-ih)/2",
                       "-fps_mode", "passthrough", "-threads", "1", "-q:v", "3", "frame-%03d.jpg"],
                      cwd=directory, timeout=240)
        records = [{"path": f"frame-{sequence:03d}.jpg", "atSec": rounded(times[index]), "shotIndex": shot,
                    "reason": reason} for sequence, (index, (shot, reason)) in enumerate(frames, 1)]
        selected = frames[::max(1, len(frames) // 35)]
        filters = by_time(selected)
        pixels = ffmpeg_output([binary, *ffmpeg(source), "-loglevel", "error", "-map", "0:V:0",
                                          "-vf", f"select='{filters}',scale=16:16{tonemap},format=rgb24",
                                          "-fps_mode", "passthrough", "-f", "rawvideo", "-"], timeout=180)
        swatches = palette(np.frombuffer(pixels, dtype=np.uint8).reshape(-1, 3))
        color["palette"] = swatches
        if color["description"] == "neutral" and any(re.match("#[0-5][0-9a-f][6-9a-f][0-9a-f][6-9a-f]", s) for s in swatches) and any(
                re.match("#[8-9a-f][0-9a-f][3-9][0-9a-f][0-4]", s) for s in swatches):
            color["description"] = "teal-orange"
    durations = [shot["durationSec"] for shot in shots]
    first = times <= 3
    peak = np.argmax((energy + np.abs(np.diff(brightness, prepend=brightness[0])))[first])
    metrics = {
        "schemaVersion": 1, "shots": shots, "shotStats": {
            "count": len(shots), "cutsPerMin": rounded(len(cuts) * 60 / duration),
            "meanShotSec": rounded(np.mean(durations)), "medianShotSec": rounded(np.median(durations)),
            "p10ShotSec": rounded(np.quantile(durations, .1)), "p90ShotSec": rounded(np.quantile(durations, .9))},
        "color": color, "motion": {"energy": []},
        "hook": {"peakSec": rounded(times[peak])}, "textRegions": regions,
    }
    interval = max(1, round(.25 / max(frame_sec, .001)))
    metrics["motion"]["energy"] = [{"atSec": rounded(times[i]), "value": rounded(energy[i:i+interval].mean())}
                                  for i in range(0, len(times), interval)]
    if cuts:
        metrics["hook"]["firstCutSec"] = shots[1]["startSec"]
    if audio:
        sound = read_audio(binary, source, directory)
        if sound["beatTimesSec"] and cuts:
            sound["cutOnBeatRatio"] = rounded(np.mean([min(abs(times[i] - beat) for beat in sound["beatTimesSec"]) <= .08 for i, _ in cuts]))
        metrics["audio"] = sound
    return {"metrics": metrics, "keyframes": records}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("source")
    parser.add_argument("directory", type=Path)
    parser.add_argument("duration", type=float)
    parser.add_argument("--ffmpeg", required=True)
    parser.add_argument("--hdr", action="store_true")
    parser.add_argument("--audio", action="store_true")
    parser.add_argument("--keyframes", action="store_true")
    parser.add_argument("--watch-parent", action="store_true")
    args = parser.parse_args()
    if args.watch_parent:
        threading.Thread(target=stop_with_parent, daemon=True).start()
    result = analyze(args.ffmpeg, args.source, args.directory, args.duration, args.hdr, args.audio, args.keyframes)
    print(json.dumps(result, allow_nan=False))


if __name__ == "__main__":
    main()
