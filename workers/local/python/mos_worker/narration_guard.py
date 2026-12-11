# adapted from the author's earlier production pipeline
"""Map source words to the output timeline and flag editorial cuts through speech."""

import math


def number(value, label):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError(f"{label} debe ser un número finito.")
    return float(value)


def merge(intervals):
    merged = []
    for start, end in sorted(intervals):
        if merged and start <= merged[-1][1] + 1e-6:
            merged[-1][1] = max(merged[-1][1], end)
        else:
            merged.append([start, end])
    return merged


def check(name, passed, detail=None, severity="blocker"):
    return {"name": name, "passed": bool(passed), "severity": severity, "detail": detail or ""}


def validate(clips, content_duration):
    checks = []
    mapped = []
    placed_intervals = []
    for index, clip in enumerate(clips, 1):
        a = number(clip["sourceStart"], "sourceStart")
        b = number(clip["sourceEnd"], "sourceEnd")
        offset = number(clip["timelineStart"], "timelineStart")
        stop = number(clip["timelineEnd"], "timelineEnd")
        speed = number(clip["speed"], "speed")
        if not (0 <= a < b and .25 <= speed <= 4 and 0 <= offset < stop <= content_duration + 1e-6):
            raise ValueError(f"El clip {index} no cabe en la línea de tiempo.")
        if not clip["hasAudio"]:
            continue
        words = clip.get("words")
        if words is None:
            if clip["keepAudio"]:
                checks.append(check("narration_transcript", False, f"Clip {index}: falta la transcripción del original."))
            continue

        cuts = []
        complete = []
        for word in words:
            start = number(word["start"], "word.start")
            end = number(word["end"], "word.end")
            if start < 0 or end < start:
                raise ValueError(f"Marca de palabra inválida en el clip {index}.")
            if end <= a or start >= b or end == start:
                continue
            if start < a - .02 or end > b + .02:
                cuts.append(f'{word["text"]} ({start:.2f}–{end:.2f} s)')
                continue
            left = max(0, (start - a) / speed)
            right = min(stop - offset, (end - a) / speed)
            if right > left:
                complete.append((left, right, word["text"]))
        checks.append(check("narration_source_cuts", not cuts,
                            f"Clip {index}: " + (", ".join(cuts[:6]) if cuts else "sin cortes dentro de palabras.")))
        if not clip["keepAudio"]:
            checks.append(check("narration_muted_words", not complete,
                                f"Clip {index}: {len(complete)} palabras completas en un tramo silenciado."))
            continue
        mapped.append((clip, complete))
        placed_intervals.extend((offset + left, offset + right) for left, right, _ in complete)

    checks.append(check("narration_words", bool(placed_intervals),
                        f"{len(placed_intervals)} palabras completas en el audio conservado."))
    intervals = merge(placed_intervals)
    if intervals:
        longest_gap = max((b[0] - a[1] for a, b in zip(intervals, intervals[1:])), default=0)
        checks.append(check("narration_pauses", longest_gap <= 1.6,
                            f"Pausa máxima entre palabras: {longest_gap:.2f} s.", severity="warning"))
    return checks, mapped
