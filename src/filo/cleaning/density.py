"""Cluster repeat signatures within a release and label them with frequent terms."""

from collections import Counter

import numpy as np
import pandas as pd
from sklearn.cluster import DBSCAN
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.preprocessing import normalize
from threadpoolctl import threadpool_limits


def embed_frames(words):
    matrix = TfidfVectorizer(analyzer="char", ngram_range=(2, 4), dtype=np.float32).fit_transform(words)
    vectors = (
        TruncatedSVD(64, random_state=913).fit_transform(matrix)
        if min(matrix.shape) > 64
        else matrix.toarray()
    )
    return normalize(vectors)


@threadpool_limits.wrap(limits=2)
def discover(edges):
    groups = []
    for _, part in edges.groupby(["source_release", "side"], sort=True):
        vectors = embed_frames(part.edge.tolist())
        labels = DBSCAN(eps=0.20, min_samples=20, metric="cosine").fit_predict(
            vectors, sample_weight=part.frequency.to_numpy()
        )
        part = part.assign(topic=labels)
        names = {}
        for label, group in part[part.topic >= 0].groupby("topic"):
            terms = Counter(term for edge in group.edge for term in edge.split())
            names[label] = " ".join(sorted(terms, key=lambda t: (-terms[t], t))[:4])
        groups.append(part.assign(description=part.topic.map(names).fillna("")))
    return (
        pd.concat(groups, ignore_index=True)
        if groups
        else edges.assign(topic=-1, description="").astype(
            {c: "string" for c in ("side", "edge", "source_release", "description")}
        )
    )
