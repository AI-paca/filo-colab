"""H5 in the current pipeline. Use H2's author boundaries and original turn indices."""

from collections import Counter
from itertools import groupby

import numpy as np
from scipy.stats import binomtest, false_discovery_control

from filo.findings import STYLES
from filo.segmentation.profiles import dictionary
from filo.speech_change.stylometry import endpoints, word_batches
from filo.stability import nested_samples, time_reversal

from . import h5
from .reference_chunks import CHUNK_WORDS

WINDOWS = {"time_reversal": "С первого хода", "time_reversal_after_first": "Со второго хода"}
OUTCOMES = {**STYLES, "no_approach": "Нет приближения", "tie": "Одинаковое сближение"}


def observations(db, source, seed, minimum, workers):
    """Read both halves of H2–H3. Exclude words spanning annotation boundaries."""
    vocab = {i: fields for i, fields in dictionary(db).items() if "ru_words" in fields}
    batches = word_batches(endpoints(db, source, seed, stage="H5"), set(vocab), source, minimum, workers)
    for dialog, group in groupby(batches, key=lambda r: r[0]):
        rows = []
        for _, length, turn, words in group:
            counts = Counter()
            for word in words:
                pattern = word if isinstance(word, int) else word[0]
                counts.update(vocab[pattern])
            if counts["ru_words"] != len(words):
                raise ValueError("Нарушен знаменатель частот H5")
            rows.append((dialog, length, turn, None, len(words), counts))
        yield dialog, rows


def reference_inventory(db):
    rows = db.sql("""
        with docs as (
            select style, count(*) documents, sum(ru_words) available
            from s12_register_comparison.reference_docs group by style
        )
        select style, documents, available, count(*) blocks, sum(ru_words) used_words
        from s12_register_comparison.reference_chunks join docs using(style)
        group by style,documents,available order by style""").fetchall()
    if {r[0] for r in rows} != set(h5.STYLES):
        raise ValueError("Нужны тексты всех пяти стилей")
    inventory = []
    for key, docs, available, blocks, used in rows:
        if used != blocks * CHUNK_WORDS or not 0 <= available - used < CHUNK_WORDS:
            raise ValueError(f"Проверьте разбиение образцов {key}")
        inventory.append(
            dict(
                style=key,
                label=STYLES[key].capitalize(),
                documents=docs,
                available=available,
                blocks=blocks,
                used=used,
                remainder=available - used,
            )
        )
    return inventory


def summary(result, window, scope="equal_length"):
    return [row for row in result[window] if row["start"] == "all" and row["scope"] == scope]


def tested(rows):
    return [r for r in rows if r["target"] in h5.STYLES and r["p_fdr"] is not None]


def outside_styles(row):
    """Последние ходы одной выборки при двух способах задать 95-й процентиль."""
    if row["scope"] != "equal_length" or row["length_n"] != row["n"]:
        raise ValueError("Для сравнения границ нужны одни и те же пары равной длины")
    n = row["length_n"]
    rows = []
    for key, label in [("fixed", f"По {CHUNK_WORDS} слов"), ("length", "По длине реплики")]:
        count = row[f"{key}_outside_last"]
        if count is None or not 0 <= count <= n:
            raise ValueError("Проверьте калибровку расстояний H5")
        rows.append(dict(reference=label, n=n, outside=count, pct=100 * count / n if n else None))
    return rows


def verify(result):
    """Cross-check unconditional reversal cells against exact discordant-pair tests."""
    for window in WINDOWS:
        family = result[window]
        adjusted = false_discovery_control([r["p"] if r["p"] is not None else 1.0 for r in family])
        for r, q in zip(family, adjusted, strict=True):
            if r["p"] is not None:
                np.testing.assert_allclose(q, r["p_fdr"], rtol=1e-9, atol=1e-14)
        for scope in ["matched25", "equal_length"] if window == "time_reversal" else ["equal_length"]:
            rows = summary(result, window, scope)
            if len(rows) != 7 or {r["target"] for r in rows} != set(OUTCOMES):
                raise ValueError("В H5 потерян исход")
            n = rows[0]["n"]
            if (
                sum(r["count"] for r in rows) != n
                or sum(r["reverse_count"] for r in rows) != n
                or any(r["n"] != n or r["reverse_n"] != n for r in rows)
            ):
                raise ValueError("Состав пар H5 изменился при обращении времени")
            if not n:
                continue
            for row in rows:
                a, b = row["count"], row["reverse_count"]
                np.testing.assert_allclose(row["delta_pp"], 50 * (a - b) / n, atol=1e-10)
                # The same style cannot be the unique positive winner in both directions.
                if row["target"] in h5.STYLES and a + b:
                    if a + b > n:
                        raise ValueError("Двойной учёт диалогов")
                    np.testing.assert_allclose(row["p"], binomtest(a, a + b).pvalue, rtol=1e-8, atol=1e-14)


def growth(units, window, checks, level, seed, minimum, points, repeats):
    size, estimate = time_reversal(units, window, seed, level, include_missing=True)
    rows = []
    for repeat, idx in nested_samples(size, seed, minimum, points, repeats):
        (styles,), _, hits = estimate(idx)
        h0, h1 = checks(styles)
        rows.append(
            dict(
                window=window,
                n=len(idx),
                repeat=repeat,
                h0=h0,
                h1=h1,
                higher=sorted(k for k, v in hits.items() if v > 0),
                lower=sorted(k for k, v in hits.items() if v < 0),
            )
        )
    return rows


def sensitivity(variants, level):
    def names(rows, direction):
        values = [STYLES[r["target"]] for r in rows if r["p_fdr"] < level and r["delta_pp"] * direction > 0]
        return ", ".join(values) or "—"

    for (space, metric), result in variants.items():
        for window, label in WINDOWS.items():
            for scope in ["equal_length", "matched25"] if window == "time_reversal" else ["equal_length"]:
                rows = summary(result, window, scope)
                selection = tested(rows)
                yield dict(
                    space=space,
                    metric=metric,
                    window=window,
                    start=label,
                    scope=scope,
                    n=rows[0]["n"],
                    tests=len(selection),
                    higher=names(selection, 1),
                    lower=names(selection, -1),
                )
