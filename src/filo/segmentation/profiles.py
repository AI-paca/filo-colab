"""Sparse morphology by source word, projected onto visible word and symbol positions."""

import unicodedata
from collections import Counter

import regex

from . import morphology
from .vocabulary import b_category

UNITS = regex.compile(r"[\p{L}\p{M}]+|\p{Nd}+|\X")
METHOD = "stanza-syntagrus+pymorphy3/visible-v1"


def dictionary(db):
    return dict(db.sql("select pattern_id,features from s03_segmentation.patterns").fetchall())


def word_offsets(text):
    masked = morphology.MASK.sub(lambda m: " " * len(m[0]), text)
    offsets = []
    for chunk in morphology.word_chunks(masked):
        for word, a, b in chunk:
            first = next((i for i, c in enumerate(word) if c.isalnum()), None)
            if first is not None:
                offsets.append((a + first, b))
    return offsets


def events(text, features, *, include_polite=True):
    """Yield t, half-open source offsets, and additive coordinates. Spaces have no t."""
    offsets = word_offsets(text)
    if len(offsets) != len(features):
        raise ValueError(f"Разные числа исходных слов и профилей: {len(offsets)}/{len(features)}")
    visible = morphology.QUOTES.sub(
        lambda m: " " * len(m[0]), morphology.MASK.sub(lambda m: " " * len(m[0]), text)
    )
    polite = (
        (match.start() for match in morphology.POLITE.finditer(visible)) if include_polite else iter(())
    )
    next_polite = next(polite, None)
    words = iter(zip(offsets, features))
    current = next(words, None)
    t = 0
    for unit in UNITS.finditer(text):
        glyph = unit[0]
        if all(c.isspace() or unicodedata.category(c) == "Cf" for c in glyph):
            continue
        t += 1
        inc = Counter()
        while current and current[0][0] < unit.end():
            bounds, values = current
            if bounds[0] < unit.start():
                raise ValueError("Нарушен порядок исходных токенов")
            inc.update(values)
            category = b_category(values)
            if category:
                inc["b_" + category] += 1
            current = next(words, None)
        inc["visible_chars"] = len(glyph)
        if visible[unit.start() : unit.end()] == "?":
            inc["cnt_qmark"] = 1
        if visible[unit.start() : unit.end()] == "!":
            inc["cnt_excl"] = 1
        while next_polite is not None and next_polite < unit.end():
            inc["cnt_polite"] += 1
            next_polite = next(polite, None)
        if glyph.isdecimal():
            inc["number_token"] = 1
        if morphology.symbol_pattern().fullmatch(glyph):
            inc[morphology.symbol_category(glyph)] = 1
        yield t, unit.start(), unit.end(), dict(inc)
    if current:
        raise ValueError("Не удалось сопоставить исходное слово")
