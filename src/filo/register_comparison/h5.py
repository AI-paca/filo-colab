"""Distances to published reference texts and transitions within the same dialog."""

import hashlib

import numpy as np
from scipy.stats import binom, chi2_contingency, chisquare, norm

from filo.progress import Bar
from filo.segmentation.vocabulary import POS13
from filo.speech_change.h2 import MIN_WORDS, adjust

from .reference_chunks import CHUNK_WORDS

STYLES = ["ref_business", "ref_spoken", "ref_fiction", "ref_science", "ref_journalism"]
BOOTSTRAP_DRAWS = 5000


def coordinates(db, space):
    if space == "POS13":
        return {k: ["cnt_pos_" + s for s in parts] for k, parts in POS13.items()}
    if space == "without_pos13":
        if not db.sql("""select count(*) from information_schema.tables where table_schema='s12_register_comparison'
                         and table_name='reference_coordinates'""").fetchone()[0]:
            raise ValueError("Для H5 нужны образцы пяти стилей. Выполните study.references(db, LABELS).")
        return {
            k: [k]
            for (k,) in db.sql(
                "select feature from s12_register_comparison.reference_coordinates order by feature"
            ).fetchall()
        }
    raise ValueError(space)


def _dist(points, centers, metric, device):
    if device == "cuda":
        import torch

        refs = torch.as_tensor(centers, device="cuda", dtype=torch.float64)
        chunks = []
        for i in range(0, len(points), 2048):
            delta = (
                torch.as_tensor(points[i : i + 2048], device="cuda", dtype=torch.float64)[:, None, :] - refs
            )
            val = delta.abs().sum(2) if metric == "L1" else delta.square().sum(2).sqrt()
            chunks.append(val.cpu().numpy())
        return np.concatenate(chunks) if chunks else np.empty((0, len(centers)))
    delta = points[:, None, :] - centers
    return np.linalg.norm(delta, ord=1 if metric == "L1" else 2, axis=2)


def _tests(matrix):
    mask = matrix.sum(1) > 0
    cols = matrix.sum(0) > 0
    active = matrix[np.ix_(mask, cols)]
    expected = np.outer(matrix.sum(1), matrix.sum(0)) / max(1, matrix.sum())
    test = {}
    if min(active.shape) >= 2:
        chi, p, df, exp = chi2_contingency(active, correction=False)
        usable = bool((exp >= 5).all())
        test = dict(
            chi2=float(chi),
            df=int(df),
            p=float(p) if usable else None,
            min_expected=float(exp.min()),
            cramers_v=float(np.sqrt(chi / (active.sum() * min(active.shape[0] - 1, active.shape[1] - 1)))),
        )
    cells = []
    uniform = []
    for i, start in enumerate(STYLES):
        n = int(matrix[i].sum())
        if n:
            stat, p = chisquare(matrix[i])
            uniform.append(
                dict(start=start, n=n, chi2=float(stat), df=4, p=float(p) if n / 5 >= 5 else None)
            )
        for j, end in enumerate(STYLES):
            k = int(matrix[i, j])
            e = float(expected[i, j])
            total = max(1, matrix.sum())
            var = e * (1 - n / total) * (1 - matrix[:, j].sum() / total)
            z = (k - e) / np.sqrt(var) if var > 0 and test.get("p") is not None else None
            cells.append(
                dict(
                    start=start,
                    end=end,
                    count=k,
                    n=n,
                    share=k / n if n else None,
                    expected=e,
                    residual=float(z) if z is not None else None,
                    p=float(2 * norm.sf(abs(z))) if z is not None else None,
                )
            )
    for family in (cells, uniform):
        valid = [r for r in family if r["p"] is not None]
        for r, p in zip(valid, adjust([r["p"] for r in valid])):
            r["p_fdr"] = float(p)
    return cells, test, uniform


def _sign_probability(scores):
    """Exact two-sided paired randomisation test with integer weights.

    After clearing the pooled denominator, nonzero magnitudes can only be
    pooled hits, misses or their sum. Condition on the two smaller groups
    and evaluate the largest group's two binomial tails analytically.
    """
    threshold = abs(int(scores.sum()))
    if not threshold:
        return 1.0
    values, sizes = np.unique(np.abs(scores[scores != 0]), return_counts=True)
    groups = sorted(zip(sizes, values), reverse=True)
    n, weight = groups[0]
    offsets = np.array([0], dtype=np.int64)
    probs = np.array([1.0])
    for size, value in groups[1:]:
        indices = np.arange(size + 1)
        offsets = (offsets[:, None] + value * (2 * indices - size)).ravel()
        probs = (probs[:, None] * binom.pmf(indices, size, 0.5)).ravel()
    # Sign symmetry gives identical lower and upper tails for threshold > 0.
    cut = (n * weight - threshold - offsets) // (2 * weight)
    return min(1.0, 2 * float((probs * binom.cdf(cut, n, 0.5)).sum()))


def _orient(start, end):
    gain = start - end
    unique = np.isclose(start, start.min(1)[:, None], rtol=0, atol=1e-12).sum(1) == 1
    initial = np.where(unique, start.argmin(1), -1)
    peak = gain.max(1)
    clear = np.isclose(gain, peak[:, None], rtol=0, atol=1e-12).sum(1) == 1
    target = np.where(peak <= 1e-12, 5, np.where(clear, gain.argmax(1), 6))
    return initial, target


def _effect_interval(forward, reverse, hits, reverse_hits, rng):
    """Resample dialogs, jointly retaining membership and outcome in both orientations."""
    if min(forward.sum(), reverse.sum()) < 2:
        return None, None
    # In each orientation the dialog is outside the start group, a miss, or a hit.
    f = forward.astype(int) + hits
    r = reverse.astype(int) + reverse_hits
    counts = np.bincount(3 * f + r, minlength=9)
    draws = rng.multinomial(len(f), counts / len(f), size=BOOTSTRAP_DRAWS).reshape(-1, 3, 3)
    n = draws[:, 1:, :].sum(axis=(1, 2))
    nr = draws[:, :, 1:].sum(axis=(1, 2))
    k = draws[:, 2, :].sum(axis=1)
    kr = draws[:, :, 2].sum(axis=1)
    ok = (n > 0) & (nr > 0)
    if ok.mean() < 0.975:
        return None, None
    delta = k[ok] / n[ok] - (k[ok] + kr[ok]) / (n[ok] + nr[ok])
    return tuple(np.quantile(100 * delta, [0.025, 0.975]).tolist())


def _time_reversal(scope, x, y, seed=1049, *, bootstrap=True):
    """Reverse each dialog as a unit, reselecting both initial category and target."""
    first, goal = _orient(x, y)
    last, reverse_goal = _orient(y, x)
    rng = np.random.default_rng(seed)
    for i, start in enumerate([*STYLES, "all"]):
        forward = first == i if start != "all" else np.ones(len(x), bool)
        reverse = last == i if start != "all" else np.ones(len(x), bool)
        n, nr = int(forward.sum()), int(reverse.sum())
        for j, target in enumerate([*STYLES, "no_approach", "tie"]):
            matches = forward & (goal == j)
            rev_matches = reverse & (reverse_goal == j)
            k, kr = int(matches.sum()), int(rev_matches.sum())
            expected = (k + kr) / (n + nr) if n + nr else None
            # Under exchangeability each dialog independently contributes ±score.
            # The sum is 2*(n+nr)*(k - expected*n), allowing start membership to change.
            scores = (n + nr) * (matches.astype(np.int64) - rev_matches)
            scores -= (k + kr) * (forward.astype(np.int64) - reverse)
            variance = np.square(scores.astype(float))
            defined = n and nr and variance.any()
            low, high = (
                _effect_interval(forward, reverse, matches, rev_matches, rng) if bootstrap else (None, None)
            )
            yield dict(
                scope=scope,
                start=start,
                target=target,
                count=k,
                n=n,
                share=k / n if n else None,
                reverse_count=kr,
                reverse_n=nr,
                reverse_share=kr / nr if nr else None,
                expected_share=expected,
                delta_pp=100 * (k / n - expected) if n else None,
                ci_low_pp=low,
                ci_high_pp=high,
                null_se_pp=float(50 * np.sqrt(variance.sum()) / (n * (n + nr))) if n else None,
                effective_pairs=float(variance.sum() ** 2 / np.square(variance).sum())
                if variance.any()
                else 0.0,
                p=_sign_probability(scores) if defined else None,
                p_fdr=None,
            )


def _paired_windows(first, second, last, seed):
    """Contrast 2→T and 1→T on the same dialogs with all three word counts equal."""
    rng = np.random.default_rng(seed)
    f1 = _orient(first, last)[1]
    r1 = _orient(last, first)[1]
    f2 = _orient(second, last)[1]
    r2 = _orient(last, second)[1]
    n = len(last)
    for j, target in enumerate(STYLES):
        a = (f1 == j).astype(int) - (r1 == j)
        b = (f2 == j).astype(int) - (r2 == j)
        row = dict(
            target=target,
            n=n,
            first_delta_pp=None,
            second_delta_pp=None,
            difference_pp=None,
            ci_low_pp=None,
            ci_high_pp=None,
        )
        if n:
            row.update(
                first_delta_pp=50 * a.mean(),
                second_delta_pp=50 * b.mean(),
                difference_pp=50 * (b - a).mean(),
            )
        if n >= 2:
            counts = np.bincount(b - a + 2, minlength=5)
            draws = rng.multinomial(n, counts / n, size=BOOTSTRAP_DRAWS)
            low, high = np.quantile(50 * (draws @ np.arange(-2, 3)) / n, [0.025, 0.975])
            row.update(ci_low_pp=float(low), ci_high_pp=float(high))
        yield row


def _length_coverage(lengths, x, y, radii, calibrated):
    take = (lengths.min(1) >= 2) & (lengths.max(1) <= 50)
    result = dict(length_n=int(take.sum()))
    for i, (name, distances) in enumerate((("first", x), ("last", y))):
        subset = distances[take]
        result["fixed_outside_" + name] = int((subset > radii).all(1).sum())
        result["length_outside_" + name] = None
        if calibrated is not None:
            limits = calibrated[lengths[take, i]]
            if not np.isfinite(limits).all():
                raise ValueError("Нет радиуса для наблюдаемой длины реплики")
            result["length_outside_" + name] = int((subset > limits).all(1).sum())
    return result


def run(
    db,
    source,
    *,
    seed=1049,
    step=12,
    model=None,
    observations,
    device="cpu",
    min_words=MIN_WORDS,
    metrics=("L1", "L2"),
    units=None,
):
    mappings = {s: coordinates(db, s) for s in ("POS13", "without_pos13")}
    keys = sorted({k for m in mappings.values() for kk in m.values() for k in kk})

    def vector(counts, n):
        return [counts.get(k, 0) / n for k in keys]

    starts = []
    ends = []
    lengths = []
    folds = []
    second_starts, second_ends = [], []
    common_main, common_tail = [], []
    tail_eligible = 0
    for dialog, rows in observations:
        first = second = last = None
        for _, length, t, _, _, counts in rows:
            words = counts.get("ru_words", 0)
            if length <= 1 or words < min_words:
                continue
            if t == 1:
                first = (words, vector(counts, words))
            if t == 2 and length >= 3:
                second = (words, vector(counts, words))
            if t == length:
                last = (words, vector(counts, words))
        if first is not None and last is not None:
            starts.append(first[1])
            ends.append(last[1])
            lengths.append((first[0], last[0]))
            folds.append(hashlib.sha256(f"{seed}/{dialog}".encode()).digest()[0] % 2)
        if second is not None and last is not None:
            tail_eligible += 1
            if second[0] == last[0] <= CHUNK_WORDS:
                if first is not None and first[0] == last[0]:
                    common_main.append(len(starts) - 1)
                    common_tail.append(len(second_starts))
                second_starts.append(second[1])
                second_ends.append(last[1])
    a = np.asarray(starts).reshape(-1, len(keys))
    b = np.asarray(ends).reshape(-1, len(keys))
    lens = np.asarray(lengths, dtype=int).reshape(-1, 2)
    folds = np.asarray(folds, dtype=int)
    tail_a = np.asarray(second_starts).reshape(-1, len(keys))
    tail_b = np.asarray(second_ends).reshape(-1, len(keys))
    refs = db.sql(
        "select style,ru_words,counts from s12_register_comparison.reference_chunks order by style,chunk"
    ).fetchall()
    if not refs or {r[1] for r in refs} != {CHUNK_WORDS}:
        raise ValueError("Требуются равнодлинные референсные чанки")
    refstyle = np.array([s for s, _, _ in refs])
    refvec = np.array([vector(c, n) for _, n, c in refs])
    matched = lens.max(axis=1) <= 1.25 * lens.min(axis=1)
    scopes = {
        "all": np.ones(len(lens), dtype=bool),
        "matched25": matched,
        "matched40_60": matched & (lens.min(axis=1) >= 40) & (lens.max(axis=1) <= 60),
    }
    scopes["equal_length"] = (lens[:, 0] == lens[:, 1]) & (lens[:, 0] <= 50)
    has_words = db.sql("""select count(*) from information_schema.tables
        where table_schema='s12_register_comparison' and table_name='reference_words'""").fetchone()[0]
    outputs = {}
    bar = Bar(f"H5 · расстояния · {device}", len(mappings) * len(metrics), "вариантов")
    for space, mapping in mappings.items():
        projection = np.array([[int(k in kk) for kk in mapping.values()] for k in keys], float)
        first = a @ projection
        last = b @ projection
        reference = refvec @ projection
        second, tail_last = tail_a @ projection, tail_b @ projection
        centers = np.array([reference[refstyle == s].mean(axis=0) for s in STYLES])
        for metric in metrics:
            radii = []
            reference_rows = []
            for i, s in enumerate(STYLES):
                rr = reference[refstyle == s]
                n = len(rr)
                if n < 2:
                    raise ValueError("Недостаточно референсных чанков " + s)
                dist = _dist(rr, centers[i : i + 1], metric, device)[:, 0] * n / (n - 1)
                radii.append(float(np.quantile(dist, 0.95)))
                for key, v in zip(mapping, centers[i]):
                    reference_rows.append(
                        dict(
                            style=s,
                            n_chunks=n,
                            words_per_chunk=CHUNK_WORDS,
                            feature=key,
                            center=float(v),
                            radius95=radii[-1],
                        )
                    )
            d0 = _dist(first, centers, metric, device)
            d1 = _dist(last, centers, metric, device)
            out = dict(
                reference_centers=reference_rows,
                coverage=[],
                transitions=[],
                independence=[],
                uniformity=[],
                approach=[],
                direction=[],
                outcomes=[],
                style_distances=[],
            )
            out["time_reversal"] = []
            tail_start_dist = _dist(second, centers, metric, device)
            tail_last_dist = _dist(tail_last, centers, metric, device)
            out["coverage_after_first"] = [
                dict(
                    start_turn=2,
                    min_words=min_words,
                    eligible_pairs=tail_eligible,
                    equal_length=len(second),
                    common_dialogs=len(common_main),
                )
            ]
            if units is not None and (space, metric) == ("POS13", "L1"):
                units["time_reversal"] = (d0[matched], d1[matched], scopes["equal_length"][matched])
                units["time_reversal_after_first"] = (tail_start_dist, tail_last_dist, None)
            out["time_reversal_after_first"] = list(
                _time_reversal("equal_length", tail_start_dist, tail_last_dist, seed)
            )
            out["paired_windows"] = list(
                _paired_windows(d0[common_main], tail_start_dist[common_tail], d1[common_main], seed)
            )
            calibrated = None
            if has_words:
                from .length_control import matched_radii

                calibrated = matched_radii(db, mapping, metric, STYLES, device)
                np.testing.assert_allclose(calibrated[CHUNK_WORDS], radii, atol=1e-12)
                out["length_radii"] = [
                    dict(style=style, words=size, radius95=float(calibrated[size, i]))
                    for i, style in enumerate(STYLES)
                    for size in range(2, CHUNK_WORDS + 1)
                ]
            for scope, take in scopes.items():
                x = d0[take]
                y = d1[take]
                growth = x - y
                n = len(x)
                length_check = _length_coverage(lens[take], x, y, radii, calibrated)
                if scope in ("matched25", "equal_length"):
                    out["time_reversal"].extend(_time_reversal(scope, x, y, seed))
                if not n:
                    out["coverage"].append(dict(scope=scope, n=0, min_words=min_words, **length_check))
                    continue
                initial = x.argmin(1)
                final = y.argmin(1)
                dest = growth.argmax(1)
                first_unique = np.isclose(x, x.min(1)[:, None], rtol=0, atol=1e-12).sum(1) == 1
                last_unique = np.isclose(y, y.min(1)[:, None], rtol=0, atol=1e-12).sum(1) == 1
                has_gain = growth.max(1) > 1e-12
                unique = np.isclose(growth, growth.max(1)[:, None], rtol=0, atol=1e-12).sum(1) == 1
                valid = first_unique & last_unique
                matrix = np.zeros((5, 5), int)
                np.add.at(matrix, (initial[valid], final[valid]), 1)
                cells, test, uniform = _tests(matrix)
                out["transitions"].extend(dict(scope=scope, **r) for r in cells)
                if test:
                    out["independence"].append(dict(scope=scope, **test))
                out["uniformity"].extend(dict(scope=scope, **r) for r in uniform)
                near0 = (x <= radii).any(1)
                near1 = (y <= radii).any(1)
                away_all = (growth < -1e-12).all(1)
                # Each dialog is scored against final turns from the other half of this scope.
                empirical = np.full(n, np.nan)
                for fold in (0, 1):
                    held = folds[take] == fold
                    if held.any() and (~held).any():
                        center = last[take][~held].mean(0, keepdims=True)
                        empirical[held] = (
                            _dist(first[take][held], center, metric, device)
                            - _dist(last[take][held], center, metric, device)
                        )[:, 0]
                known = np.isfinite(empirical)
                out["coverage"].append(
                    dict(
                        scope=scope,
                        n=n,
                        min_words=min_words,
                        unique_endpoints=int(valid.sum()),
                        **length_check,
                        median_words_first=float(np.median(lens[take, 0])),
                        median_words_last=float(np.median(lens[take, 1])),
                        outside_first=int((~near0).sum()),
                        outside_last=int((~near1).sum()),
                        newly_outside=int((near0 & ~near1).sum()),
                        away_from_all=int(away_all.sum()),
                        empirical_n=int(known.sum()),
                        toward_empirical=int((empirical > 1e-12).sum()),
                        outside_and_toward_empirical=int((~near1 & (empirical > 1e-12)).sum()),
                        empirical_median_gain=float(np.median(empirical[known])) if known.any() else None,
                    )
                )
                target = np.where(~has_gain, 5, np.where(unique, dest, 6))
                for i, s in enumerate([*STYLES, "all"]):
                    mask = np.ones(n, bool) if s == "all" else first_unique & (initial == i)
                    denom = int(mask.sum())
                    for j, label in enumerate([*STYLES, "no_approach", "tie"]):
                        k = int((mask & (target == j)).sum())
                        out["approach"].append(
                            dict(
                                scope=scope,
                                start=s,
                                target=label,
                                count=k,
                                n=denom,
                                share=k / denom if denom else None,
                            )
                        )
                oriented = has_gain & unique & first_unique
                directions = {
                    "toward_initial": oriented & (dest == initial),
                    "toward_other": oriented & (dest != initial),
                    "no_approach": ~has_gain,
                    "tie": has_gain & ~unique,
                    "ambiguous_start": has_gain & unique & ~first_unique,
                }
                for label, mask in directions.items():
                    out["direction"].append(
                        dict(
                            scope=scope, outcome=label, count=int(mask.sum()), n=n, share=float(mask.mean())
                        )
                    )
                categories = {
                    "same_nearest": valid & (initial == final),
                    "other_nearest": valid & (initial != final),
                    "ambiguous_nearest": ~valid,
                }
                for label, mask in categories.items():
                    out["outcomes"].append(
                        dict(
                            scope=scope, outcome=label, count=int(mask.sum()), n=n, share=float(mask.mean())
                        )
                    )
                for j, s in enumerate(STYLES):
                    out["style_distances"].append(
                        dict(
                            scope=scope,
                            style=s,
                            n=n,
                            median_delta=float(np.median(-growth[:, j])),
                            mean_delta=float(np.mean(-growth[:, j])),
                            toward=int((growth[:, j] > 1e-12).sum()),
                            away=int((growth[:, j] < -1e-12).sum()),
                        )
                    )
            # Keep the complete two-scope family for BH, including uninformative cells.
            for rows in (out["time_reversal"], out["time_reversal_after_first"]):
                for row, q in zip(rows, adjust([r["p"] if r["p"] is not None else 1.0 for r in rows])):
                    if row["p"] is not None:
                        row["p_fdr"] = float(q)
            outputs[space, metric] = out
            bar.advance(detail=metric)
    return outputs
