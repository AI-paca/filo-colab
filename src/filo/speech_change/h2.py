"""Describe whole dialogues and select directions on the discovery half only."""

from hashlib import sha256

import numpy as np
from scipy.stats import rankdata

from filo.segmentation.vocabulary import POS13

POS_GROUPS = {"cnt_pos_" + key: tuple("cnt_pos_" + p for p in parts) for key, parts in POS13.items()}
# The morphological schema determines the test family, independently of H1 selection.
PRESENCE = frozenset(
    {
        "cnt_pos_intj",
        "cnt_pos_grnd",
        "cnt_pos_participle",
        "cnt_verb_impr",
        "cnt_verb_impr_sing",
        "cnt_verb_2p",
        "cnt_pron_1p",
        "cnt_pron_2p",
        "cnt_qmark",
        "cnt_prcl_neg",
        "cnt_excl",
    }
)
MIN_WORDS = 3


def measure(key):
    return "presence" if key in PRESENCE else "rate"


def spearman(values):
    """Spearman against original turn order, using all eligible turns and midranks."""
    rho = np.full(values.shape[1], np.nan)
    if len(values) >= 3:
        # Rows stay in original turn order. Omitting an ineligible turn leaves the ranks in this order.
        t = np.arange(len(values), dtype=float) - (len(values) - 1) / 2
        ranks = rankdata(values, axis=0)
        ranks -= (len(values) + 1) / 2
        den = np.sqrt((t @ t) * np.sum(ranks**2, axis=0))
        np.divide(t @ ranks, den, out=rho, where=den > 0)
    return rho


def order_key(seed, dialog):
    return sha256(f"H2-H3/{seed}/{dialog}".encode()).digest(), dialog


def adjust(p):
    p = np.asarray(p, float)
    order = np.argsort(p)
    corrected = p[order] * len(p) / np.arange(1, len(p) + 1)
    answer = np.empty_like(p)
    answer[order] = np.minimum(1, np.minimum.accumulate(corrected[::-1])[::-1])
    return answer
