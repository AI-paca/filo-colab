"""Local window features, interval predictions, and H1 training entry points."""

from collections import Counter
from itertools import groupby

import numpy as np

from filo.segmentation.profiles import events
from filo.segmentation.vocabulary import POS13, has_code_block

ROLES = ["user", "context", "other"]
MORPH_PREFIXES = (
    "cnt_pos_",
    "cnt_verb_",
    "cnt_infn_",
    "cnt_prtf_",
    "cnt_grnd_",
    "cnt_adj_",
    "cnt_pron_",
    "cnt_noun_",
    "cnt_advb_",
    "cnt_prcl_",
    "cnt_impr_",
)


def colours(text, spans):
    out = np.full(len(text), 2, dtype="int8")
    for a, b, role in spans:
        out[a:b] = ROLES.index(role)
    return out


def bio_spans(text, intervals):
    cursor = 0
    spans = []
    for a, b in intervals:
        if cursor < a:
            spans.append((cursor, a, "user"))
        spans.append((a, b, "context"))
        cursor = b
    if cursor < len(text):
        spans.append((cursor, len(text), "user"))
    return spans


def annotation(db, mid, text, source):
    if source == "bio":
        r = db.execute("select context_spans from s02_cleaning.bio where message_id=?", [mid]).fetchone()
        if r is None:
            return None
        return bio_spans(text, r[0])
    if source == "agent":
        if not db.execute("select 1 from s04_annotation.agent where message_id=?", [mid]).fetchone():
            return None
        return db.execute(
            "select char_start,char_end,role from s04_annotation.agent_spans where message_id=? order by ordinal",
            [mid],
        ).fetchall()
    if source == "human":
        row = db.execute(
            """select h.record_id from s04_annotation.human_messages h join s02_cleaning.messages m using(record_id)
             where m.message_id=? and not h.cleaning_error and h.text_sha256=sha256(m.text_raw)""",
            [mid],
        ).fetchone()
        if not row:
            return None
        return db.execute(
            "select char_start,char_end,role from s04_annotation.human_spans where record_id=? order by ordinal",
            row,
        ).fetchall()
    raise ValueError(source)


def window_vector(counts, raw):
    denom = max(1, counts["ru_words"])
    vec = {"has_code_block": float(has_code_block(raw))}
    vec["non_ru_share"] = counts["non_ru_words"] / max(1, counts["total_words"])
    for key, pos in POS13.items():
        vec["pos_" + key] = sum(counts["cnt_pos_" + p] for p in pos) / denom
    for key, value in counts.items():
        if key.startswith((*MORPH_PREFIXES, "b_")):
            vec[key] = value / denom
    return vec


def blocks(text, features, step):
    if step < 1:
        raise ValueError("T_STEP должен быть положительным")
    seq = events(text, features, include_polite=False)
    for _, chunk in groupby(seq, lambda row: (row[0] - 1) // step):
        units = list(chunk)
        counts = Counter()
        for _, a, b, inc in units:
            counts.update(inc)
        vec = window_vector(counts, text[units[0][1] : units[-1][2]])
        yield units[0][1], units[-1][2], vec
