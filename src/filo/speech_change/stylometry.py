"""Corpus-driven stylometry. The search has no input from the predictive models."""

from collections import defaultdict
from dataclasses import dataclass, field
from itertools import groupby

import numpy as np
from scipy.stats import binom

from filo.progress import Bar
from filo.segmentation.profiles import dictionary, word_offsets
from filo.segmentation.vocabulary import POS13, REQUEST_FEATURES, b_category
from filo.stability import nested_samples

from .h2 import adjust


def vocabulary(patterns):
    """One column per distinct linguistic event on the actual Russian word vocabulary."""
    signatures = defaultdict(set)
    for p, fields in patterns.items():
        if "ru_words" not in fields:
            continue
        for name in fields:
            if name in REQUEST_FEATURES:
                continue
            if name.startswith("cnt_") or name in ("ru_oov_words", "total_content_words"):
                signatures[name].add(p)
        signatures["b_" + b_category(fields)].add(p)
        for group, parts in POS13.items():
            if any("cnt_pos_" + k in fields for k in parts):
                signatures["pos_" + group].add(p)
    unique = {}
    catalog = []
    keys = []
    for name, events in sorted(
        signatures.items(), key=lambda pair: (not pair[0].startswith("cnt_"), pair[0])
    ):
        signature = tuple(sorted(events))
        if signature not in unique:
            unique[signature] = name
            keys.append(name)
        catalog.append(dict(feature=name, canonical=unique[signature], patterns=len(events)))
    coding = np.zeros((max(patterns) + 1, len(keys)), np.int8)
    for j, name in enumerate(keys):
        coding[list(signatures[name]), j] = 1
    return keys, coding, catalog


def endpoints(db, source, seed, *, all_turns=False, stage="H2"):
    turns = (
        "m.dialog_total_turns >= 4"
        if all_turns
        else "m.dialog_total_turns > 1 and m.turn_index in (1,2,m.dialog_total_turns)"
    )
    if source == "agent":
        query = """join (select message_id,list([char_start,char_end] order by ordinal) spans
            from s04_annotation.agent_spans anti join s04_annotation.agent_withheld using(message_id,ordinal)
            where role='user' group by 1) s using(message_id)"""
    elif source == "human":
        query = """join s04_annotation.human_messages h using(record_id)
          join (select record_id,list([char_start,char_end] order by ordinal) spans from s04_annotation.human_spans
          where role='user' group by 1) s using(record_id)"""
    elif source == "bio":
        query = "join (select message_id,context_spans spans from s02_cleaning.bio) s using(message_id)"
    else:
        raise ValueError(source)
    guard = (
        "not h.cleaning_error and h.text_sha256=sha256(m.text_raw)"
        if source == "human"
        else """exists(
        select 1 from s04_annotation.agent a where a.message_id=m.message_id and a.cleaning_error=false)"""
    )
    population = f"""from selected m join s03_segmentation.profiles p using(message_id) {query}
        where m.eligible and {turns} and {guard}"""
    bar = Bar(
        f"{stage} · чтение авторских ходов", db.sql("select count(*) " + population).fetchone()[0], "ходов"
    )
    rows = db.execute(
        f"""select m.dialog_id,m.dialog_total_turns,m.turn_index,m.text_raw,p.pattern_ids,s.spans
        {population} order by sha256(?||m.dialog_id),m.dialog_id,m.turn_index""",
        [f"H2-H3/{seed}/"],
    )
    while batch := rows.fetchmany(512):
        yield from batch
        bar.advance(len(batch))


@dataclass
class Corpus:
    keys: list
    coding: np.ndarray
    catalog: list
    first: list
    last: list
    second_pairs: list = field(default_factory=list)
    boundary: str | None = None

    def after_first(self):
        return Corpus(
            self.keys,
            self.coding,
            self.catalog,
            [r[1] for r in self.second_pairs],
            [r[2] for r in self.second_pairs],
        )

    def common_pairs(self):
        """Sensitivity check on the same dialogues with all three required original turns."""
        common = [r for r in self.second_pairs if r[0] is not None]
        ends = [r[2] for r in common]
        return {
            k: Corpus(self.keys, self.coding, self.catalog, [r[k - 1] for r in common], ends)
            for k in (1, 2)
        }

    def longest(self):
        return max((len(row) for group in (self.first, self.last) for row in group), default=0)

    def counts(self, documents, t):
        if not documents:
            return np.zeros((0, len(self.keys)), int), np.zeros(0, int)
        lengths = np.fromiter((min(t, len(r)) for r in documents), int, len(documents))
        counts = np.empty((len(documents), len(self.keys)), np.int32)
        for start in range(0, len(documents), 512):
            chunk = documents[start : start + 512]
            ids = np.concatenate([r[:t] for r in chunk])
            offsets = np.r_[0, np.cumsum(lengths[start : start + len(chunk)])[:-1]]
            counts[start : start + len(chunk)] = np.add.reduceat(
                self.coding[ids], offsets, axis=0, dtype=np.int32
            )
        return counts, lengths

    def paired(self, t):
        if type(t) is not int or t < 1:
            raise ValueError("T должно быть положительным целым")
        x, n = self.counts(self.first, t)
        y, m = self.counts(self.last, t)
        signs = np.sign(y * n[:, None] - x * m[:, None]).astype(np.int8)
        delta = t * (y / m[:, None] - x / n[:, None])
        return signs, delta


# Count actual punctuation in the author's fragments. No fitted list enters this vocabulary.
SIGNS = (
    "raw_comma",
    "raw_punctuation",
    "raw_question",
    "raw_colon",
    "raw_quotes",
    "raw_period",
    "raw_exclamation",
)


def marked_words(text, ids, spans, rus, source):
    from filo.annotation.surface import PUNCT, QUOTES

    if source == "bio":
        boundaries = [0, *(v for span in spans for v in span), len(text)]
        spans = list(zip(boundaries[::2], boundaries[1::2]))
    words = word_offsets(text)
    j = 0
    for a, b in spans:
        while j < len(words) and words[j][0] < a:
            j += 1
        group = []
        while j < len(words) and words[j][0] < b:
            if words[j][1] <= b and ids[j] in rus:
                group.append((words[j][0], ids[j]))
            j += 1
        for i, (start, p) in enumerate(group):
            end = group[i + 1][0] if i + 1 < len(group) else b
            part = text[start if i else a : end]
            if PUNCT.search(part):
                yield (
                    p,
                    part.count(","),
                    len(PUNCT.findall(part)),
                    part.count("?"),
                    part.count(":"),
                    len(QUOTES.findall(part)),
                    part.count("."),
                    part.count("!"),
                )
            else:
                yield p


def _mark_batch(rows, rus, source, minimum):
    result = []
    for dialog, length, turn, text, ids, spans in rows:
        if len(ids) < minimum:
            continue
        words = list(marked_words(text, ids, spans, rus, source))
        if len(words) >= minimum:
            result.append((dialog, length, turn, words))
    return result


def word_batches(rows, rus, source, minimum, workers):
    from collections import deque
    from concurrent.futures import ProcessPoolExecutor
    from itertools import islice
    from multiprocessing import get_context

    if workers == 1:
        for row in rows:
            yield from _mark_batch([row], rus, source, minimum)
        return
    with ProcessPoolExecutor(workers, mp_context=get_context("spawn")) as pool:
        queue = deque()
        while batch := list(islice(rows, 256)):
            queue.append(pool.submit(_mark_batch, batch, rus, source, minimum))
            if len(queue) >= 2 * workers:
                yield from queue.popleft().result()
        while queue:
            yield from queue.popleft().result()


def collect_pairs(corpus, rows):
    """Keep the original hash boundary even when turn one is missing from a second-turn pair."""
    tail_counts = []
    for dialog, group in groupby(rows, key=lambda r: r[0]):
        turns = {}
        for _, length, turn, words in group:
            turns[turn] = words
        if length == 1:
            continue
        if length not in turns:
            continue
        if length > 2 and 2 in turns:
            corpus.second_pairs.append((turns.get(1), turns[2], turns[length]))
        if 1 in turns:
            corpus.first.append(turns[1])
            corpus.last.append(turns[length])
            tail_counts.append((len(corpus.second_pairs), dialog))
    cut = (len(corpus.first) + 1) // 2
    del corpus.first[cut:]
    del corpus.last[cut:]
    # Both comparisons stop at the same dialogue, before the half reserved for H3.
    second_cut = (len(corpus.second_pairs) + 1) // 2
    if cut:
        second_cut, corpus.boundary = tail_counts[cut - 1]
    del corpus.second_pairs[second_cut:]


def discover(db, source, seed, minimum=3, workers=1):
    patterns = dictionary(db)
    rus = {p for p, fields in patterns.items() if "ru_words" in fields}
    corpus = Corpus(*vocabulary(patterns), [], [])
    marked = {}
    n = len(corpus.coding)
    rows = endpoints(db, source, seed)

    def encoded():
        for dialog, length, turn, words in word_batches(rows, rus, source, minimum, workers):
            ids = [p if isinstance(p, int) else marked.setdefault(p, n + len(marked)) for p in words]
            yield dialog, length, turn, np.asarray(ids, np.int32)

    collect_pairs(corpus, encoded())
    coding = np.zeros((n + len(marked), len(corpus.keys) + len(SIGNS)), np.int32)
    coding[:n, : len(corpus.keys)] = corpus.coding
    for (pattern, *counts), row in marked.items():
        coding[row, : len(corpus.keys)] = corpus.coding[pattern]
        coding[row, len(corpus.keys) :] = counts
    corpus.coding = coding
    corpus.keys.extend(SIGNS)
    corpus.catalog.extend(dict(feature=k, canonical=k, patterns=None) for k in SIGNS)
    return corpus


def matched_prefixes(corpus, t):
    """Control for rare events disappearing when the last message is shorter."""
    pairs = list(zip(corpus.first, corpus.last, strict=True))
    lengths = [min(len(a), len(b), t) for a, b in pairs]
    first = [a[:k] for (a, b), k in zip(pairs, lengths)]
    last = [b[:k] for (a, b), k in zip(pairs, lengths)]
    paired = Corpus(corpus.keys, corpus.coding, corpus.catalog, first, last)
    return paired.paired(t)


def sign_probabilities_bh(up, down):
    p = np.minimum(1, 2 * binom.cdf(np.minimum(up, down), up + down, 0.5))
    return p, adjust(p)


def paired_sign_test_bh(keys, signs, delta=None):
    """Exact paired sign test, two sided. A tie contributes to neither tail."""
    if not len(signs):
        return []
    up = (signs > 0).sum(axis=0)
    down = (signs < 0).sum(axis=0)
    p, q = sign_probabilities_bh(up, down)
    effect = np.mean(delta, axis=0) if delta is not None else [None] * len(keys)
    return [
        dict(
            feature=k,
            n=len(signs),
            up=int(up[i]),
            down=int(down[i]),
            ties=int(len(signs) - up[i] - down[i]),
            direction=int(np.sign(up[i] - down[i])),
            delta=effect[i],
            p=float(p[i]),
            q_discovery=float(q[i]),
        )
        for i, k in enumerate(keys)
    ]


def full_test(corpus, test=paired_sign_test_bh):
    """Use every word in each original turn. Report the rate difference per word."""
    t = corpus.longest()
    if not t:
        return [], []
    signs, delta = corpus.paired(t)
    raw = test(corpus.keys, signs, delta / t)
    signs, delta = matched_prefixes(corpus, t)
    matched = test(corpus.keys, signs, delta / t)
    return raw, matched


def ranked_screen(rows, matched, fdr):
    """Order the entire BH family, including null results."""
    controls = {r["feature"]: r["direction"] for r in matched if r["q_discovery"] < fdr}
    order = sorted(rows, key=lambda r: (r["q_discovery"], r["p"], r["feature"]))
    return [
        dict(
            r,
            rank=i,
            significant=r["q_discovery"] < fdr,
            matched=controls.get(r["feature"]) == r["direction"],
        )
        for i, r in enumerate(order, 1)
    ]


def shared_ranks(screens):
    indexes = [{r["feature"]: r for r in screens[k] if r["significant"]} for k in (1, 2)]
    a, b = indexes
    records = [
        dict(
            feature=f,
            rank_1=a[f]["rank"],
            rank_2=b[f]["rank"],
            q_1=a[f]["q_discovery"],
            q_2=b[f]["q_discovery"],
            sign_1=a[f]["direction"],
            sign_2=b[f]["direction"],
        )
        for f in a.keys() & b.keys()
    ]
    records.sort(key=lambda r: (max(r["q_1"], r["q_2"]), r["rank_1"], r["rank_2"]))
    return [dict(rank=i, **r) for i, r in enumerate(records, 1)]


def prefix_statistics(corpus, minimum):
    """Update paired signs only for dialogues that acquired a word at this length."""
    n, width = len(corpus.first), len(corpus.keys)
    left, right = corpus.first, corpus.last
    a = np.array(list(map(len, left)), dtype=np.int64)
    b = np.array(list(map(len, right)), dtype=np.int64)
    x = np.zeros((n, width), dtype=np.int64)
    y = np.zeros_like(x)
    signs = np.zeros((n, width), dtype=np.int8)
    up, down = np.zeros((2, width), dtype=np.int64)
    longest = np.maximum(a, b)
    for t in range(1, corpus.longest() + 1):
        idx = np.flatnonzero(longest >= t)
        for docs, lengths, counts in ((left, a, x), (right, b, y)):
            active = idx[lengths[idx] >= t]
            ids = np.fromiter((docs[i][t - 1] for i in active), np.int64, len(active))
            counts[active] += corpus.coding[ids]
        previous = signs[idx]
        current = np.sign(y[idx] * np.minimum(a[idx], t)[:, None] - x[idx] * np.minimum(b[idx], t)[:, None])
        up += (current > 0).sum(axis=0) - (previous > 0).sum(axis=0)
        down += (current < 0).sum(axis=0) - (previous < 0).sum(axis=0)
        signs[idx] = current
        if t >= minimum:
            p, q = sign_probabilities_bh(up, down)
            yield t, up.copy(), down.copy(), p, q


def prefix_sets(corpus, minimum, alpha):
    for _, _, _, _, q in prefix_statistics(corpus, minimum):
        yield frozenset(k for k, value in zip(corpus.keys, q, strict=True) if value < alpha)


def choose_t(comparisons, screens, minimum, alpha):
    """First T from which both lists agree with their own full-text reference at every larger T."""
    if type(minimum) is not int or minimum < 1:
        raise ValueError("Минимальное число слов должно быть положительным целым")
    if any(not screens[start] for start in (1, 2)):
        return None, []
    sizes = {k: comparisons[k].longest() for k in (1, 2)}
    if min(sizes.values()) < minimum:
        return None, []
    reference = {k: {r["feature"] for r in screens[k] if r["q_discovery"] < alpha} for k in (1, 2)}
    scans = {k: prefix_sets(comparisons[k], minimum, alpha) for k in (1, 2)}
    rows = []
    for t in range(minimum, max(sizes.values()) + 1):
        row = dict(t=t)
        for k in (1, 2):
            found = next(scans[k]) if t <= sizes[k] else reference[k]
            if t == sizes[k] and found != reference[k]:
                raise ValueError("На всех словах результаты двух расчётов разошлись")
            row[f"changed_{k}"] = len(found)
            row[f"lost_{k}"] = len(reference[k] - found)
            row[f"added_{k}"] = len(found - reference[k])
        rows.append(row)
    stable = True
    for r in reversed(rows):
        stable = stable and not any(r[key] for key in ("lost_1", "added_1", "lost_2", "added_2"))
        r["stable"] = stable
    return next(r["t"] for r in rows if r["stable"]), rows


def growth(corpus, seed, minimum, points, repeats, checks, test, alpha):
    """Hold the complete turns fixed and vary only the random sample of dialogue pairs."""
    if not corpus.first:
        return []
    signs, _ = corpus.paired(corpus.longest())
    rows = []
    for repeat, idx in nested_samples(len(signs), seed, minimum, points, repeats):
        result = test(corpus.keys, signs[idx])
        h0, h1 = checks(result)
        selected = [r["feature"] for r in result if r["q_discovery"] < alpha]
        rows.append(dict(n=len(idx), repeat=repeat, h0=h0, h1=h1, changed=len(selected), selected=selected))
    return rows
