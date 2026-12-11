# adapted from the author's earlier production pipeline
"""Decode the actual export and prepare trimmed voice references for QA."""

import json
import os
import subprocess

import numpy as np


RATE = 16000
FF = os.environ.get("MOS_FFMPEG", "ffmpeg")
FP = os.environ.get("MOS_FFPROBE", "ffprobe")


def command(args):
    result = subprocess.run([str(x) for x in args], capture_output=True, check=False)
    if result.returncode:
        raise RuntimeError(result.stderr.decode("utf-8", "replace")[-3000:].strip())
    return result


def pcm(path, *, start=None, end=None, speed=1):
    args = [FF, "-v", "error", "-nostdin", "-xerror", "-threads", "2"]
    if start is not None:
        args += ["-ss", start, "-t", end - start]
    args += ["-protocol_whitelist", "file,pipe", "-i", path, "-map", "0:a:0", "-vn"]
    if start is not None:
        filters = ["aresample=48000:async=1:first_pts=0"]
        # Apply the same cascaded tempo correction used in the render.
        if speed < .5:
            filters += ["atempo=0.5", f"atempo={speed / .5}"]
        elif speed > 2:
            filters += ["atempo=2", f"atempo={speed / 2}"]
        elif speed != 1:
            filters += [f"atempo={speed}"]
        args += ["-af", ",".join(filters)]
    args += ["-ac", "1", "-ar", RATE, "-f", "f32le", "pipe:1"]
    return np.frombuffer(command(args).stdout, dtype="<f4")


def measure(path):
    result = command([
        FF, "-hide_banner", "-nostdin", "-threads", "2", "-protocol_whitelist", "file,pipe",
        "-i", path, "-map", "0:a:0", "-vn",
        "-af", "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-",
    ]).stderr.decode("utf-8", "replace")
    return json.loads(result[result.rfind("{"):result.rfind("}") + 1])


def packet_gaps(path):
    result = command([
        FP, "-v", "error", "-protocol_whitelist", "file,pipe", "-select_streams", "a:0",
        "-show_packets", "-show_entries", "packet=pts_time,duration_time", "-of", "json", "-i", path,
    ])
    packets = json.loads(result.stdout)["packets"]
    gaps = [
        float(following["pts_time"]) - float(previous["pts_time"]) - float(previous["duration_time"])
        for previous, following in zip(packets, packets[1:])
    ]
    return bool(packets), max(gaps, default=0)
