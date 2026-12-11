# adapted from the author's earlier production pipeline
"""Guard the caption timeline against dialogue during the closing card."""

from pathlib import Path

from .narration_guard import check


def _seconds(value):
    hours, minutes, seconds = value.split(":")
    return int(hours) * 3600 + int(minutes) * 60 + float(seconds)


def validate(path, closing_boundary):
    out_of_range = 0
    for line in Path(path).read_text(encoding="utf-8-sig").splitlines():
        if not line.startswith("Dialogue:"):
            continue
        fields = line.split(",", 9)
        if len(fields) != 10 or fields[3] != "Subtitles":
            continue
        start, end = _seconds(fields[1]), _seconds(fields[2])
        # ASS rounds to centiseconds. This tolerance is below one frame.
        if start < 0 or end <= start or end > closing_boundary + .0051:
            out_of_range += 1
    return [check("subtitle_timeline", out_of_range == 0,
                  f"{out_of_range} eventos fuera del intervalo de narración.")]
