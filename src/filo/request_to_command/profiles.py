"""Within-dialogue association, full-dialogue frequency profiles and paired bootstrap."""

from itertools import combinations

import numpy as np
from scipy.cluster.hierarchy import fcluster, linkage
from scipy.spatial.distance import squareform
from scipy.stats import rankdata

from filo.speech_change.stylometry import SIGNS


def within_spearman(panel):
    """One rank vector per feature per dialogue. A constant vector has no correlation."""
    observed = np.isfinite(panel)
    ranks = rankdata(np.where(observed, panel, np.inf), axis=1)
    ranks -= (observed.sum(1, keepdims=True) + 1) / 2
    ranks[~observed] = 0
    norm = np.linalg.norm(ranks, axis=1, keepdims=True)
    np.divide(ranks, norm, out=ranks, where=norm > 0)
    valid = (norm[:, 0] > 0).astype(np.int64)
    n = valid.T @ valid
    flat = ranks.reshape(-1, ranks.shape[-1])
    matrix = np.divide(flat.T @ flat, n, where=n > 0, out=np.full(n.shape, np.nan))
    return np.clip(matrix, -1, 1), n, ranks


def associations(keys, panel):
    if panel is None or not len(panel) or not keys:
        return [], None
    matrix, n, ranks = within_spearman(panel)
    pairs = []
    for i, j in combinations(range(len(keys)), 2):
        rho = (ranks[:, :, i] * ranks[:, :, j]).sum(axis=1)
        pairs.append(
            dict(
                left=keys[i],
                right=keys[j],
                dialogs=int(n[i, j]),
                rho=matrix[i, j] if n[i, j] else None,
                positive=int((rho > 1e-12).sum()),
                negative=int((rho < -1e-12).sum()),
            )
        )
    return pairs, matrix


def cluster(keys, panel, directions, minimum=0.30):
    """Complete linkage. Every pair must share a direction and pass the signed threshold."""
    if not 0 < minimum <= 1:
        raise ValueError("Порог связи должен лежать в интервале (0, 1]")
    pairs, matrix = associations(keys, panel)
    if matrix is None:
        return pairs, []
    signs = np.array([directions[k] for k in keys])
    last = np.isfinite(panel[:, :, 0]).sum(1) - 1
    observed = np.sign(panel[np.arange(len(panel)), last].mean(axis=0) - panel[:, 0].mean(axis=0))
    same = (signs[:, None] == signs) & (observed[:, None] == observed)
    allowed = same & np.isfinite(matrix) & (matrix >= minimum) & (observed != 0) & (signs != 0)
    distances = np.where(allowed, 1 - matrix, 2.0)
    np.fill_diagonal(distances, 0.0)
    labels = np.ones(len(keys), dtype=int)
    if len(keys) > 1:
        tree = linkage(squareform(distances), method="complete")
        labels = fcluster(tree, t=1 - minimum, criterion="distance")
    groups = [np.flatnonzero(labels == label).tolist() for label in np.unique(labels)]
    # Number real clusters first, then keep a separate panel for each singleton.
    groups.sort(key=lambda g: (len(g) == 1, g[0]))
    members = []
    for number, idx in enumerate(groups, 1):
        values = [matrix[i, j] for i, j in combinations(idx, 2)]
        for i in idx:
            members.append(
                dict(
                    feature=keys[i],
                    cluster=number,
                    size=len(idx),
                    direction=int(signs[i]),
                    observed=int(observed[i]),
                    within_rho=float(np.mean(values)) if values else None,
                )
            )
    return pairs, members


def clean_series(keys, panel, corpus):
    """Keep narrower events. A large correlation alone never removes a feature."""
    if panel is None or not len(panel) or not keys:
        return [], None, []
    distinct, aliases = [], {}
    for i, key in enumerate(keys):
        duplicate = next(
            (j for j in distinct if np.array_equal(panel[:, :, i], panel[:, :, j], equal_nan=True)), None
        )
        if duplicate is None:
            distinct.append(i)
        else:
            aliases[key] = keys[duplicate]

    # Use the whole vocabulary of Russian word analyses, not a sample of five-turn counts.
    # The additional codes for words with punctuation repeat existing morphology.
    events = {
        k: set(np.flatnonzero(corpus.coding[:, corpus.keys.index(k)])) for k in keys if k not in SIGNS
    }

    def contains(broad, specific):
        if broad in SIGNS or specific in SIGNS:
            return broad == "raw_punctuation" and specific in SIGNS and specific != broad
        return bool(events[specific]) and events[specific] < events[broad]

    keep, audit = [], []
    for i, key in enumerate(keys):
        nested = [keys[j] for j in distinct if contains(key, keys[j])]
        if key in aliases:
            reason, related = "duplicate", [aliases[key]]
        elif nested:
            reason, related = "includes", nested
        else:
            reason, related = "keep", []
            keep.append(i)
        audit.append(dict(feature=key, reason=reason, related=related, retained=reason == "keep"))
    return [keys[i] for i in keep], panel[:, :, keep], audit
