"""Калибровка расстояний на отрывках одинаковой длины."""

import numpy as np

from .reference_chunks import CHUNK_WORDS


def matched_radii(db, mapping, metric, styles, device):
    """95th percentile of distance to the center excluding the entire parent reference block."""
    result = np.full((CHUNK_WORDS + 1, len(styles)), np.nan)
    index = {field: i for i, parts in enumerate(mapping.values()) for field in parts}
    for col, style in enumerate(styles):
        blocks = db.execute(
            "select words from s12_register_comparison.reference_words where style=? order by chunk",
            [style],
        ).fetchall()
        n = len(blocks)
        if n < 2:
            raise ValueError("Нужны два родительских отрезка на стиль")
        words = np.zeros((n, CHUNK_WORDS + 1, len(mapping)), dtype=np.int16)
        for i, (block,) in enumerate(blocks):
            if len(block) != CHUNK_WORDS:
                raise ValueError("Неверный размер блока")
            for j, fields in enumerate(block, 1):
                for field in fields:
                    if field in index:
                        words[i, j, index[field]] += 1
        np.cumsum(words, axis=1, out=words)
        counts = words[:, -1].astype(float)
        centers = (counts.sum(axis=0) - counts) / ((n - 1) * CHUNK_WORDS)
        for size in range(2, CHUNK_WORDS + 1):
            # Deterministically stagger unused edges across blocks, without overlapping within a block.
            m = CHUNK_WORDS // size
            offsets = np.arange(n)[:, None] % (1 + CHUNK_WORDS - m * size) + np.arange(m) * size
            idx = np.arange(n)[:, None]
            parts = (words[idx, offsets + size] - words[idx, offsets]) / size
            dist = np.linalg.norm(parts - centers[:, None, :], ord=1 if metric == "L1" else 2, axis=2)
            result[size, col] = np.quantile(dist, 0.95)
    return result
