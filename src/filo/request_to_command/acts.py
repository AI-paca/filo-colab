"""Tone, imperative reversals and adjacent speech acts on the same complete dialogues."""

from collections import defaultdict

import numpy as np
from scipy.stats import t


def equivalence(up, down, n, margin=15.0):
    """Paired TOST on 100 * sign(last - first), including ties in both moments."""
    if not 0 < margin < 100 or min(up, down) < 0 or up + down > n:
        raise ValueError("Проверьте число диалогов и границы эквивалентности")
    effect = 100 * (up - down) / n if n else None
    result = dict(
        delta_pp=effect,
        margin_pp=margin,
        lo95=None,
        hi95=None,
        lo90=None,
        hi90=None,
        p_lower=None,
        p_upper=None,
        p_tost=None,
    )
    spread = n * (up + down) - (up - down) ** 2
    if n < 2 or not spread:
        return result
    se = 100 * np.sqrt(spread / (n - 1)) / n
    a, b = t.ppf([0.975, 0.95], n - 1) * se
    lower = float(t.sf((effect + margin) / se, n - 1))
    upper = float(t.cdf((effect - margin) / se, n - 1))
    result.update(
        lo95=float(effect - a),
        hi95=float(effect + a),
        lo90=float(effect - b),
        hi90=float(effect + b),
        p_lower=lower,
        p_upper=upper,
        p_tost=max(lower, upper),
    )
    return result


def complete(panel, labels):
    dialogs = defaultdict(list)
    for r in panel:
        dialogs[r["dialog_id"]].append(r)
    for key in sorted(dialogs, key=str):
        rows = sorted(dialogs[key], key=lambda r: r["turn"])
        if [r["turn"] for r in rows] != list(range(1, rows[0]["length"] + 1)):
            raise ValueError("Нужны все исходные ходы диалога K")
        scores = [labels.get(r["record_id"]) for r in rows]
        if None not in scores:
            yield np.array(scores), np.array([r["imperatives"] for r in rows])


def growth(samples, hypothesis, checks):
    rows = []
    for source, series in samples.items():
        for rep, size, data in series:
            h0, h1 = checks(data[hypothesis])
            rows.append(dict(source=source, hypothesis=hypothesis, repeat=rep, n=size, h0=h0, h1=h1))
    return rows
