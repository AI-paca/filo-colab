"""Broad parts of speech from Natasha (Slovnet), without syntax or dictionary enrichment."""

from bisect import bisect_right
from collections import Counter, deque
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache
from multiprocessing import get_context

import numpy as np

from filo.progress import Bar
from filo.segmentation import morphology
from filo.segmentation.profiles import word_offsets

from . import surface

TAGS = {
    "noun": ("NOUN", "PROPN"),
    "verb": ("VERB", "AUX"),
    "adj": ("ADJ",),
    "pron": ("PRON",),
    "det": ("DET",),
    "advb": ("ADV",),
    "numr": ("NUM",),
    "prep": ("ADP",),
    "conj": ("CCONJ", "SCONJ"),
    "prcl": ("PART",),
    "intj": ("INTJ",),
}
COLUMNS = tuple("fast_" + k for k in TAGS)
BY_TAG = {tag: "fast_" + k for k, tags in TAGS.items() for tag in tags}

# Correspondence of categories, not equality of two taggers' predictions.
EQUIVALENTS = {k: k for k in COLUMNS}
for _name in ("advb", "numr", "prep", "conj", "prcl", "intj"):
    EQUIVALENTS["cnt_pos_" + _name] = "fast_" + _name
    EQUIVALENTS["b_" + _name] = "fast_" + _name
EQUIVALENTS.update(
    cnt_adj_all="fast_adj", cnt_pron_all="fast_pron", cnt_pos_pron="fast_pron", cnt_pos_noun="fast_noun"
)


def subset(kernel):
    return list(dict.fromkeys(EQUIVALENTS[k] for k in kernel if k in EQUIVALENTS))


@lru_cache(maxsize=1)
def tagger():
    from natasha import NewsEmbedding, NewsMorphTagger

    return NewsMorphTagger(NewsEmbedding())


def extract(text, starts, *, classify=True):
    counts = [Counter() for _ in starts]
    if classify:
        masked = morphology.MASK.sub(lambda match: " " * len(match[0]), text)
        chunks = morphology.word_chunks(masked)
        parsed = tagger().map([[word for word, _, _ in chunk] for chunk in chunks])
        for chunk, tags in zip(chunks, parsed, strict=True):
            for (word, begin, _), token in zip(chunk, tags.tokens, strict=True):
                first = next((i for i, c in enumerate(word) if c.isalnum()), None)
                if first is None:
                    continue
                count = counts[bisect_right(starts, begin + first) - 1]
                count["total"] += 1
                if morphology.RUSSIAN_LETTER.search(word):
                    count["ru"] += 1
                    count[BY_TAG.get(token.pos)] += 1
    else:
        for a, b in word_offsets(text):
            count = counts[bisect_right(starts, a) - 1]
            count["total"] += 1
            count["ru"] += int(bool(morphology.RUSSIAN_LETTER.search(text[a:b])))
    return [
        dict(
            non_ru_share=(c["total"] - c["ru"]) / max(1, c["total"]),
            **{k: c[k] / max(1, c["ru"]) for k in COLUMNS if c[k]},
        )
        for c in counts
    ]


SIGNS = ("raw_period", "raw_exclamation")


def punctuation(raw, a, b):
    return raw.count(".", a, b), raw.count("!", a, b)


def _signs(items):
    rows, step = items
    vectors, sizes = [], []
    for mid, raw in rows:
        starts, _ = surface.extract(raw, step, ())
        sizes.append((mid, len(starts)))
        vectors.extend(punctuation(raw, a, b) for a, b in zip(starts, starts[1:] + [len(raw)]))
    return np.asarray(vectors, np.float32), sizes


def _batch(items):
    rows, step = items
    vectors, sizes = [], []
    for mid, raw in rows:
        starts, _ = surface.extract(raw, step, ())
        sizes.append((mid, len(starts)))
        for v in extract(raw, starts):
            vectors.append([v.get(k, 0) for k in COLUMNS])
    return np.asarray(vectors, np.float32), sizes


def matrix(db, folder, step, workers=None, *, signs=False):
    docs = np.memmap(folder / "docs", np.int64, mode="r").reshape(-1, 5)
    from filo import runtime

    workers = workers or runtime.workers(450 if signs else 720)
    file = folder / ("signs" if signs else "natasha")
    shape = (int(docs[:, 2].sum()), len(SIGNS if signs else COLUMNS))
    if not file.exists():
        bar = Bar("H1.1 · " + ("пунктуация" if signs else "части речи по Natasha"), len(docs), "сообщений")
        query = db.execute("""select message_id,text_raw from h1_membership join selected using(message_id)
                            order by message_id""")
        i = 0
        with file.with_suffix(".part").open("wb") as stream:

            def save(job):
                nonlocal i
                data, sizes = job.result()
                if not np.array_equal(docs[i : i + len(sizes), [0, 2]], sizes):
                    raise ValueError("Не совпали сообщения или границы окон")
                data.tofile(stream)
                i += len(sizes)
                bar.advance(len(sizes))

            with ProcessPoolExecutor(workers, mp_context=get_context("spawn")) as pool:
                queue = deque()
                while rows := query.fetchmany(256):
                    queue.append(pool.submit(_signs if signs else _batch, (rows, step)))
                    if len(queue) >= 2 * workers:
                        save(queue.popleft())
                while queue:
                    save(queue.popleft())
            if i != len(docs) or stream.tell() != np.prod(shape) * 4:
                raise ValueError("Неполное покрытие окон разметкой")
        file.with_suffix(".part").replace(file)
    return np.memmap(file, np.float32, mode="r").reshape(shape)


FULL = "Stanza + pymorphy3"
REGEX = "Регулярные выражения"
METHODS = (FULL, "Natasha", "Stanza", "pymorphy3", REGEX)

# Features which can be projected directly from Russian UD tags. Do not substitute
# a zero for an attribute a particular method cannot supply.
UD_FIELDS = {
    "cnt_adj_all",
    "cnt_pron_all",
    "cnt_noun_sing",
    "cnt_noun_plur",
    "cnt_noun_inan",
    "cnt_noun_anim",
    "cnt_verb_actv",
    "cnt_verb_pssv",
    "cnt_verb_impr_sing",
    "cnt_verb_impr_plur",
    "cnt_verb_indc",
    "cnt_verb_impr",
    "cnt_verb_sing",
    "cnt_verb_plur",
    "cnt_pron_sing",
    "cnt_pron_plur",
    "cnt_verb_pres",
    "cnt_verb_past",
    "cnt_verb_futr",
    "cnt_verb_perf",
    "cnt_verb_impf",
    "cnt_verb_1p",
    "cnt_verb_2p",
    "cnt_verb_3p",
    "cnt_verb_refl",
    *(k for k in EQUIVALENTS if not k.startswith("fast_")),
}
DICTIONARY_FIELDS = UD_FIELDS - {"cnt_verb_actv", "cnt_verb_pssv"}


def methods(features):
    detailed = {k for k in features if k.startswith(("cnt_", "b_", "pos_"))}
    broad = {k for k in features if k.startswith("fast_")}
    if not detailed and not broad:
        # All text-only fields are computed directly from the original string.
        return list(METHODS) if "non_ru_share" in features else [REGEX]
    result = [] if "fast_det" in broad else [FULL]
    if detailed <= UD_FIELDS:
        result.extend(["Natasha", "Stanza"])
    if detailed <= DICTIONARY_FIELDS and "fast_det" not in broad:
        result.append("pymorphy3")
    return result


def _ud_word(pos, feats, text):
    group = morphology.MAP.get(pos, "other")
    if group == "verb":
        group = {"Inf": "infn", "Part": "prtf", "Conv": "grnd"}.get(feats.get("VerbForm"), group)
    attrs = {values[feats[key]] for key, values in morphology.CONTEXT_FEATURES if feats.get(key) in values}
    if feats.get("Animacy") in ("Inan", "Anim"):
        attrs.add(feats["Animacy"].lower())
    counts = morphology.token_counts(group, "", attrs, text, feats, None, False, None)
    counts["ru_words"] = 1
    return counts


def tag_chunks(raw, method):
    masked = morphology.MASK.sub(lambda m: " " * len(m[0]), raw)
    chunks = morphology.word_chunks(masked)
    if method != "Stanza":
        return chunks
    # The character encoder pads every word to the longest token. Isolate
    # extreme tokens without changing the original tokens or their offsets.
    result = []
    for chunk in chunks:
        current, width = [], 0
        for token in chunk:
            size = len(token[0]) + 2
            if current and max(width, size) * (len(current) + 1) > morphology.MAX_BATCH_CHAR_SLOTS:
                result.append(current)
                current, width = [], 0
            current.append(token)
            width = max(width, size)
        if current:
            result.append(current)
    return result


def word_features(raw, method, chunks=None, parsed=None):
    """Word-level, nonzero grammatical features for the same offsets used by L(t)."""
    if method == FULL:
        _, steps = morphology.annotate_turn(raw)
        return [list(inc) for _, _, _, inc in steps]
    if chunks is None:
        chunks = tag_chunks(raw, method)
    words = [[w for w, _, _ in chunk] for chunk in chunks]
    if method == "Natasha":
        tags = ([(t.pos, t.feats or {}) for t in mark.tokens] for mark in tagger().map(words))
    elif method == "Stanza":
        if parsed is None:
            parsed = morphology.parse_batches(words, syntax=False)
        tags = ([(p, f) for p, f, _, _ in mark] for mark in parsed)
    elif method == "pymorphy3":
        tags = ([(None, None)] * len(chunk) for chunk in chunks)
    else:
        raise ValueError(method)
    result = []
    for chunk, parsed in zip(chunks, tags, strict=True):
        for (word, _, _), (pos, feats) in zip(chunk, parsed, strict=True):
            if not any(c.isalnum() for c in word):
                continue
            if not morphology.RUSSIAN_LETTER.search(word):
                result.append(["total_words", "non_ru_words"])
                continue
            if method == "pymorphy3":
                form = morphology.dictionary().parse(word.lower())[0]
                group = str(form.tag.POS).lower()
                group = "pron" if group == "npro" else group
                counts = morphology.token_counts(
                    group, form.normal_form, form.tag.grammemes, word.lower(), {}, None, False, None
                )
                counts["ru_words"] = 1
            else:
                counts = _ud_word(pos, feats, word.lower())
                if pos in BY_TAG:
                    counts[BY_TAG[pos]] = 1
            result.append([k for k, v in counts.items() if v])
    return result


def window_features(raw, starts, step, method, features):
    """Project a single method onto the requested columns without calling a second tagger."""
    if method == REGEX or (method == "Natasha" and not any(k.startswith(("cnt_", "b_")) for k in features)):
        if method == REGEX and "non_ru_share" not in features:
            return [{} for _ in starts]
        return extract(raw, starts, classify=method != REGEX)

    return project_words(word_features(raw, method), word_offsets(raw), starts, method, features)


def project_words(words, offsets, starts, method, features):
    from filo.segmentation.vocabulary import b_category

    counts = [Counter() for _ in starts]
    for (begin, _), fields in zip(offsets, words, strict=True):
        counter = counts[bisect_right(starts, begin) - 1]
        counter.update(fields)
        group = b_category(fields)
        if group:
            counter["b_" + group] += 1

    result = []
    for count in counts:
        n = max(1, count["ru_words"])
        v = {k: count[k] / n for k in features if k.startswith(("b_", "cnt_", "fast_"))}
        if method in (FULL, "pymorphy3"):
            for key in features:
                if key.startswith("fast_"):
                    pos = broad_tags(key)
                    v[key] = sum(count["cnt_pos_" + tag] for tag in pos) / n
        v["non_ru_share"] = count["non_ru_words"] / max(1, count["total_words"])
        result.append(v)
    return result


def broad_tags(key):
    kind = key[5:]
    return {"verb": ("verb", "infn"), "adj": ("adjf", "adjs", "comp")}.get(kind, (kind,))


def _retag(batch, step, columns, method):
    from itertools import islice

    prepared = []
    for mid, raw in batch:
        chunks = tag_chunks(raw, method)
        prepared.append((mid, raw, chunks))
    tags = None
    if method == "Stanza":
        sentences = ([w for w, _, _ in chunk] for _, _, chunks in prepared for chunk in chunks)
        tags = morphology.parse_batches(sentences, syntax=False)
    output, sizes = [], []
    for mid, raw, chunks in prepared:
        starts, _ = surface.extract(raw, step, ())
        parsed = None if tags is None else islice(tags, len(chunks))
        words = word_features(raw, method, chunks, parsed)
        offsets = (
            (a + next(j for j, c in enumerate(w) if c.isalnum()), b)
            for chunk in chunks
            for w, a, b in chunk
            if any(c.isalnum() for c in w)
        )
        vectors = project_words(words, offsets, starts, method, columns)
        output.extend([r[k] for k in columns] for r in vectors)
        sizes.append((mid, len(starts)))
    return np.asarray(output, np.float32), sizes


def retag_matrix(db, folder, docs, step, columns, method):
    """Use bounded batches during training, always one raw message during benchmarking."""
    import os
    from hashlib import sha256

    fingerprint = sha256(repr((method, step, columns)).encode()).hexdigest()
    path = folder / ("tagger-" + fingerprint)
    shape = (int(docs[:, 2].sum()), len(columns))
    if not path.exists():
        partial = path.with_suffix(".part")
        # The enclosing temporary folder is unique to this exact training split.
        # Resume only after complete message windows, discarding a short final write.
        ends = docs[:, 2].cumsum() * len(columns) * 4
        size = partial.stat().st_size if partial.exists() else 0
        i = int(np.searchsorted(ends, size, side="right"))
        bar = Bar(f"H1.2 · {method}", len(docs), "сообщений")
        bar.advance(i)
        cursor = db.execute(
            """select message_id, text_raw from h1_membership
                              join selected using(message_id) order by message_id offset ?""",
            [i],
        )
        workers = int(os.environ.get("FILO_TAG_WORKERS", "2"))
        with partial.open("ab") as stream:
            stream.truncate(int(ends[i - 1]) if i else 0)
            stream.seek(0, 2)

            def save(job):
                nonlocal i
                output, sizes = job.result()
                if not np.array_equal(docs[i : i + len(sizes), [0, 2]], sizes):
                    raise ValueError("Изменилась разбивка сообщений на окна")
                output.tofile(stream)
                i += len(sizes)
                bar.advance(len(sizes))
                if os.environ.get("FILO_FIT_LOG") and (i % 8192 == 0 or i == 512):
                    print(method, i, "/", len(docs), flush=True)

            with ProcessPoolExecutor(workers, mp_context=get_context("spawn")) as pool:
                queue = deque()
                while batch := cursor.fetchmany(512):
                    queue.append(pool.submit(_retag, batch, step, columns, method))
                    if len(queue) >= workers * 2:
                        save(queue.popleft())
                while queue:
                    save(queue.popleft())
            if i != len(docs) or stream.tell() != np.prod(shape) * 4:
                raise ValueError("Неполная матрица выбранного способа разметки")
        partial.replace(path)
    return np.memmap(path, dtype=np.float32, mode="r").reshape(shape)
