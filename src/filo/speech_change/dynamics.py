"""Confirm H2 directions on untouched dialogues and retain a panel of complete dialogues."""

from itertools import groupby

import numpy as np
from scipy.stats import binom

from filo.segmentation.profiles import dictionary
from filo.stability import nested_samples

from . import stylometry
from .h2 import adjust, order_key, spearman


def word_rates(words, coding, punctuation, t):
    """Truncate at a Russian word, retaining its punctuation within the author's span."""
    counts = np.zeros(coding.shape[1], dtype=np.int64)
    sample = words[:t]
    for word in sample:
        if isinstance(word, int):
            counts += coding[word]
        else:
            counts += coding[word[0]]
            for col, position in punctuation:
                counts[col] += word[position]
    return counts / len(sample)


def cohorts(rows, seed, boundary, width, *, panel_ids=None):
    """Identical dialogues in both tests. Endpoints must have their original numbers."""
    cut = order_key(seed, boundary)
    panel, endpoints, correlations = [], [], []
    for dialog, group in groupby(rows, key=lambda r: r[0]):
        turns = {}
        for _, length, turn, rates in group:
            turns[turn] = rates
        if length >= 5 and set(turns) == set(range(1, length + 1)):
            panel.append([turns[i] for i in range(1, length + 1)])
            if panel_ids is not None:
                panel_ids.append(dialog)
        if order_key(seed, dialog) <= cut or len(turns) < 4 or not {1, 2, length} <= turns.keys():
            continue
        values = np.stack([turns[i] for i in sorted(turns)])
        endpoints.append(np.sign(values[-1] - values[:2]))
        correlations.append([spearman(values), spearman(values[1:])])
    # NaN padding is outside the original dialogue and never counts as a turn.
    full = np.full((len(panel), max(map(len, panel), default=0), width), np.nan)
    for i, path in enumerate(panel):
        full[i, : len(path)] = path
    return (
        np.asarray(endpoints, dtype=np.int8).reshape(-1, 2, width),
        np.asarray(correlations, dtype=float).reshape(-1, 2, width),
        full,
    )


def measure(db, corpus, candidates, source, seed, minimum, t, workers=1, *, panel_ids=None):
    if not candidates or not t or corpus.boundary is None:
        return None, None, None
    keys = [r["feature"] for r in candidates]
    coding = corpus.coding[:, [corpus.keys.index(k) for k in keys]]
    punctuation = [(i, stylometry.SIGNS.index(k) + 1) for i, k in enumerate(keys) if k in stylometry.SIGNS]
    rus = {k for k, fields in dictionary(db).items() if "ru_words" in fields}
    stream = stylometry.endpoints(db, source, seed, all_turns=True, stage="H3")
    rows = (
        (d, n, i, word_rates(words, coding, punctuation, t))
        for d, n, i, words in stylometry.word_batches(stream, rus, source, minimum, workers)
    )
    return cohorts(rows, seed, corpus.boundary, len(keys), panel_ids=panel_ids)


def _one_sided(values, direction):
    positive = (values > 0).sum(axis=0)
    negative = (values < 0).sum(axis=0)
    wins = np.where(direction > 0, positive, negative)
    p = binom.sf(wins - 1, positive + negative, 0.5)
    return positive, negative, p, adjust(p)


def confirm(candidates, endpoints, correlations):
    if endpoints is None or not len(endpoints):
        return [], []
    comparisons = []
    for start in (1, 2):
        direction = np.array([r[f"sign_{start}"] for r in candidates])
        rho = correlations[:, start - 1]
        up, down, p, q = _one_sided(endpoints[:, start - 1], direction)
        pos, neg, p_rho, q_rho = _one_sided(rho, direction)
        records = []
        for i, r in enumerate(candidates):
            valid = rho[np.isfinite(rho[:, i]), i]
            records.append(
                dict(
                    feature=r["feature"],
                    rank=r["rank"],
                    start_turn=start,
                    n=len(rho),
                    direction=int(direction[i]),
                    up=int(up[i]),
                    down=int(down[i]),
                    p_endpoint=p[i],
                    q_endpoint=q[i],
                    positive=int(pos[i]),
                    negative=int(neg[i]),
                    rho_n=len(valid),
                    median_rho=np.median(valid) if len(valid) else None,
                    p_rho=p_rho[i],
                    q_rho=q_rho[i],
                )
            )
        comparisons.append(records)
    return comparisons


def growth(candidates, endpoints, correlations, seed, minimum, points, repeats, checks, confirmed):
    rows = []
    if endpoints is not None:
        for repeat, idx in nested_samples(len(endpoints), seed, minimum, points, repeats):
            a, b = confirm(candidates, endpoints[idx], correlations[idx])
            h0, h1 = checks(a, b)
            selected = sorted(k for k, _ in confirmed(a) & confirmed(b))
            rows.append(dict(n=len(idx), repeat=repeat, h0=h0, h1=h1, selected=selected))
    return rows
