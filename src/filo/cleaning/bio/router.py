"""Whole-turn routing and span postprocessing in original Unicode coordinates."""

import re
from bisect import bisect_left
from functools import lru_cache

from razdel import sentenize

WORDS = re.compile(r"\S+")
TECH = re.compile(
    r"```|[│]|──|Traceback \(most recent|\b\w*(?:Error|Exception):|\bFile \".+?\", line \d+|(?m:^\s*(?:#include\b|(?:async\s+)?def\s+\w+\s*\(|from\s+\S+\s+import\b|import\s+[\w.]+|SELECT\s+.+?\s+FROM\b|\w+\s*=\s*[\[{]|if\s+.+:\s*$|<\w+[\s>]))",
    re.I,
)
EXPLICIT = re.compile(
    r"""(?:^|\n)\s*(?:print\s*\(|console\.log\s*\(|\w+[ \t]*=(?!=)[ \t]*(?:[0-9]|"|\x27)|\{\s*["\x27]\w+["\x27]\s*:|if\s*\(.+\)\s*\{)"""
)
INTRO = re.compile(
    r"^(?:вот\s+)?(?:пример|текст|код|цитата|вопрос|переведи|исправь|сократи|объясни)\s*[:：.!?]?$",
    re.I,
)


INSERT_MARK = re.compile(
    r"""[\n\r\v\f\x85\u2028\u2029:："'«»“”‘’„‹›`{}\[\];=<>\\]|://|\bwww\.|\b[\w-]+\.[a-z]{2,}(?:/|\b)|\b\w+\([^)]*\)""",
    re.I,
)


SHORT_CODE = re.compile(
    r"(?im)^\s*(?:select\s+(?:distinct\s+|\*|\d|@@)|return\s+[A-Za-z_]\w*|"
    r"(?:git|pip3?|npm|sudo|docker|curl|chmod|apt-get)\s+[-\w]|"
    r"#!|[$]\s+\S)|(?:==|=>|->|\|\||&&)"
)


def bypass(raw):
    return len(raw.split()) < 6 and not (
        INSERT_MARK.search(raw) or TECH.search(raw) or EXPLICIT.search(raw) or SHORT_CODE.search(raw)
    )


def spans_from_tags(raw, offsets, tags):
    spans = []
    start = None
    end = None
    for (a, b), tag in zip(offsets, tags, strict=True):
        if tag != 2 and start is not None:
            spans.append((start, end))
            start = None
        if tag and a < b:
            if start is None:
                start = a
            end = b
    if start is not None:
        spans.append((start, end))
    return spans


@lru_cache(maxsize=256)
def natural(raw):
    edges = set()
    for m in re.finditer(r"\r\n|[\r\n]", raw):
        edges.update((m.start(), m.end()))
    for s in sentenize(raw):
        edges.update((s.start, s.stop))
    return sorted(x for x in edges if 0 < x < len(raw)), [w.start() for w in WORDS.finditer(raw)]


def refine(raw, spans):
    """Snap within two words, preserve cue phrases, preserve short enclosed questions."""
    if not spans:
        return []
    edges, words = natural(raw)
    merged = []
    for a, b in spans:
        if merged and not raw[merged[-1][1] : a].strip():
            merged[-1] = (merged[-1][0], b)
        else:
            merged.append((a, b))
    parts = []
    for a, b in merged:
        if not parts and a:
            parts.append([0, a, False])
        elif parts and parts[-1][1] < a:
            parts.append([parts[-1][1], a, False])
        parts.append([a, b, True])
    if parts[-1][1] < len(raw):
        parts.append([parts[-1][1], len(raw), False])
    for i in range(1, len(parts)):
        left, right = parts[i - 1], parts[i]
        pos = right[0]
        j = bisect_left(edges, pos)
        candidates = sorted(edges[max(0, j - 1) : j + 1], key=lambda v: (abs(v - pos), v))
        if not candidates:
            continue
        target = candidates[0]
        if not left[0] < target < right[1]:
            continue
        if abs(bisect_left(words, pos) - bisect_left(words, target)) > 2:
            continue
        moved = raw[min(pos, target) : max(pos, target)].strip()
        if INTRO.fullmatch(moved) or "?" in moved:
            continue
        left[1] = right[0] = target
    # Remove one island at a time. Merge its two neighbors before inspecting the next.
    i = 1
    while i + 1 < len(parts):
        a, b, role = parts[i]
        island = raw[a:b].strip()
        if len(island.split()) < 4 and not INTRO.fullmatch(island) and (role or "?" not in island):
            parts[i - 1 : i + 2] = [[parts[i - 1][0], parts[i + 1][1], not role]]
            i = max(1, i - 1)
        else:
            i += 1
    return [(a, b) for a, b, role in parts if role and raw[a:b].strip()]
