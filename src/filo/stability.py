"""Nested samples of whole dialogues, with an independent random order for each repeat."""

from math import ceil, log2

import numpy as np

from .verdicts import FDR


def log_sizes(total, minimum=16, points=7):
    if total < 0 or minimum < 1 or points < 2:
        raise ValueError("Проверьте размеры логарифмической сетки")
    if total <= 1:
        return [total] if total else []
    low = min(minimum, max(1, total // 2))
    count = min(points, 1 + ceil(log2(total / low)))
    return sorted(set(np.geomspace(low, total, count).round().astype(int).tolist()))


def nested_samples(total, seed, minimum, points, repeats):
    """Each order is sampled without replacement. Count the complete population once."""
    if repeats < 1:
        raise ValueError("Нужно хотя бы одно повторение")
    sizes = log_sizes(total, minimum, points)
    for repeat in range(repeats):
        order = np.random.default_rng([seed, repeat]).permutation(total)
        for n in sizes[:-1]:
            yield repeat + 1, order[:n]
    if total:
        yield 0, np.arange(total)


def stable_from(rows):
    """First unanimous size with two different non-census sizes or more remaining."""
    final = rows[-1]
    pair = final["h0"], final["h1"]
    if pair not in ((True, False), (False, True), ("True", "False"), ("False", "True")):
        return None
    sizes = sorted({int(r["n"]) for r in rows})
    return next(
        (n for n in sizes[:-2] if all((r["h0"], r["h1"]) == pair for r in rows if int(r["n"]) >= n)), None
    )


def time_reversal(units, window, seed, level=FDR, *, include_missing=False):
    from .register_comparison.h5 import STYLES, _time_reversal, adjust

    x, y, equal = units[window]
    ids = np.flatnonzero(equal) if equal is not None else np.arange(len(x))

    def measure(idx):
        rows = []
        if equal is not None:
            # Maintain the original two-scope BH family and the overlap of its samples.
            extra = np.flatnonzero(~equal)
            rng = np.random.default_rng([seed, int(idx[0])])
            control = rng.permutation(extra)[: round(len(extra) * len(idx) / len(ids))]
            idx = ids[idx]
            matched = np.concatenate([idx, control])
            rows.extend(_time_reversal("matched25", x[matched], y[matched], bootstrap=False))
        rows.extend(_time_reversal("equal_length", x[idx], y[idx], bootstrap=False))
        for r, q in zip(rows, adjust([r["p"] if r["p"] is not None else 1.0 for r in rows])):
            if r["p"] is not None:
                r["p_fdr"] = float(q)
        cells = [
            r
            for r in rows
            if r["scope"] == "equal_length"
            and r["start"] == "all"
            and r["target"] in STYLES
            and (include_missing or r["p_fdr"] is not None)
        ]
        hits = {
            r["target"]: int(np.sign(r["delta_pp"]))
            for r in cells
            if r["p_fdr"] is not None and r["p_fdr"] < level
        }
        return (cells,), len(hits) if cells else None, hits

    return len(ids), measure
