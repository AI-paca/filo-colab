# Ported from taskv7@fce1f5d: the same Stanza + pymorphy3 method.
"""Stage 2a. Annotate every word by section 3.1 and every symbol by its Unicode cluster.

Input:  corpus_dir/turns.parquet (from 01_import.py)
Output: corpus_dir/grammar/ (written by section F)
    counts-*.parquet  one row per turn: denominators and feature counts
    steps-*.parquet   one row per word step: sparse feature increments in text order

A symbol is any Unicode punctuation or symbol grapheme cluster. Every NEW symbol adds
its own category 'symbol_U+XXXX' (an emoji made of several code points is one cluster).
Code blocks and URLs are masked out (same length, so offsets stay valid); quoted text
is still counted, but quotes do not feed the '?', '!' and politeness counts.
"""

import re
import unicodedata
from collections import Counter, defaultdict
from functools import lru_cache

# ---------------------------------------------------------- A. feature vocabulary
POS = [
    "noun",
    "verb",
    "infn",
    "prtf",
    "prts",
    "grnd",
    "adjf",
    "adjs",
    "comp",
    "pron",
    "advb",
    "numr",
    "prep",
    "conj",
    "prcl",
    "intj",
    "pred",
    "other",
]
CATEGORIES = {
    "verb": "perf impf indc impr impr_sing impr_plur cond tran intr refl actv pssv conj1 conj2 mixed pres past futr 1p 2p 3p sing plur",
    "infn": "root dep xcomp",
    "prtf": "actv pssv perf impf pres past tran intr refl",
    "grnd": "perf impf tran intr refl past pres",
    "adj": "qual poss rel supr comp",
    "pron": "1p 2p_ty 2p_vy 3p poss interrog neg demonstr indef",
    "noun": "anim inan verbal proper",
    "prcl": "neg li by",
}
for _key in ("prtf", "adj", "pron", "noun"):
    CATEGORIES[_key] += " nomn gent datv accs ablt loct sing plur masc femn neut"

# Denominators: the four word counts of 3.1 plus the part-of-speech totals.
DENOMS = [
    "total_chars",
    "total_words",
    "ru_words",
    "unknown_words",
    "total_content_words",
    "cnt_verbs_all",
    "cnt_participles_all",
    "cnt_gerunds_all",
    "cnt_adj_all",
    "cnt_pron_all",
    "cnt_nouns_all",
]
COUNTS = (
    DENOMS
    + ["cnt_pos_" + p for p in POS]
    + [f"cnt_{k}_{v}" for k, vs in CATEGORIES.items() for v in vs.split()]
    + ["cnt_qmark", "cnt_excl", "cnt_polite", "cnt_pron_2p"]
)
# Universal Dependencies tag -> our part of speech (the dictionary may refine it).
MAP = {
    "NOUN": "noun",
    "PROPN": "noun",
    "ADJ": "adjf",
    "DET": "adjf",
    "PRON": "pron",
    "VERB": "verb",
    "AUX": "verb",
    "ADV": "advb",
    "NUM": "numr",
    "ADP": "prep",
    "CCONJ": "conj",
    "SCONJ": "conj",
    "PART": "prcl",
    "INTJ": "intj",
}
# Which denominator a part of speech counts into.
DEN = (
    dict.fromkeys(("verb", "infn"), "cnt_verbs_all")
    | dict.fromkeys(("prtf", "prts"), "cnt_participles_all")
    | {
        "grnd": "cnt_gerunds_all",
        "noun": "cnt_nouns_all",
        "pron": "cnt_pron_all",
        **dict.fromkeys(("adjf", "adjs", "comp"), "cnt_adj_all"),
    }
)
CONTENT = {
    "noun",
    "verb",
    "infn",
    "prtf",
    "prts",
    "grnd",
    "adjf",
    "adjs",
    "comp",
    "advb",
}

# ----------------------------------------------------------------- masks, quotes
MASK = re.compile(r"```[\s\S]*?```|(?:https?://|www\.)[^\s<>]+", re.IGNORECASE)
DOUBLE_QUOTES = re.compile(r'«[^»]*(?:»|$)|“[^”]*(?:”|$)|„[^“]*(?:“|$)|"[^"]*(?:"|$)')
QUOTES = re.compile(DOUBLE_QUOTES.pattern + r"""|'[^'\n]*(?:'|$)|‘[^’]*(?:’|$)""")
# Cyrillic LETTERS only (including i, ji, ә), not marks from the same Unicode blocks.
CYRILLIC_BLOCKS = [
    (0x400, 0x52F),
    (0x1C80, 0x1C8F),
    (0xA640, 0xA69F),
    (0x1E030, 0x1E08F),
]
RUSSIAN_LETTER = re.compile(
    "["
    + "".join(
        chr(i)
        for a, b in CYRILLIC_BLOCKS
        for i in range(a, b + 1)
        if chr(i).isalpha() and "CYRILLIC" in unicodedata.name(chr(i), "")
    )
    + "]"
)


# ------------------------------------------- B. dictionary lookup of one word
@lru_cache(1)
def dictionary():
    from pymorphy3 import MorphAnalyzer

    return MorphAnalyzer()


@lru_cache(131072)
def known_word(word):
    """True if the dictionary knows the word; the rest count as ru_oov_words."""
    return dictionary().word_is_known(word)


# Part of speech the dictionary should prefer for each Universal Dependencies tag.
PREFERRED = {
    "AUX": "VERB",
    "PRON": "NPRO",
    "DET": "ADJF",
    "PROPN": "NOUN",
    "ADV": "ADVB",
    "ADP": "PREP",
    "CCONJ": "CONJ",
    "SCONJ": "CONJ",
    "PART": "PRCL",
    "NUM": "NUMR",
}
# Parser feature values -> dictionary grammemes.
GRAMMEMES = {
    "Imp": "impr",
    "Ind": "indc",
    "Perf": "perf",
    "ImpAspect": "impf",
    "Plur": "plur",
    "Sing": "sing",
    "Gen": "gent",
    "Dat": "datv",
    "Acc": "accs",
    "Ins": "ablt",
    "Loc": "loct",
    "Nom": "nomn",
}
# Context from the parser overrides the dictionary when a matching analysis exists.
CONTEXT_FEATURES = [
    ("Mood", {"Imp": "impr", "Ind": "indc"}),
    ("Aspect", {"Perf": "perf", "Imp": "impf"}),
    ("Number", {"Sing": "sing", "Plur": "plur"}),
    ("Person", {"1": "1per", "2": "2per", "3": "3per"}),
    ("Tense", {"Past": "past", "Pres": "pres", "Fut": "futr"}),
    ("Voice", {"Pass": "pssv", "Act": "actv"}),
]
DET_AS_PRONOUN = {
    "мой",
    "твой",
    "наш",
    "ваш",
    "свой",
    "чей",
    "какой",
    "этот",
    "тот",
    "весь",
}


@lru_cache(100000)
def lookup(word, pos, features):
    """Analyse one word given the parser's tag and features.

    Returns (group, lemma, grammemes, conjugation_class). The parser decides the
    context (mood, tense, case); the dictionary supplies lemma and conjugation.
    """
    ud = dict(features)
    preferred = PREFERRED.get(pos, pos)
    preferred = {
        "Inf": "INFN",
        "Conv": "GRND",
        "Part": "PRTS" if ud.get("Variant") == "Short" else "PRTF",
    }.get(ud.get("VerbForm"), preferred)
    if preferred == "ADJ":
        preferred = (
            "COMP" if ud.get("Degree") == "Cmp" else "ADJS" if ud.get("Variant") == "Short" else "ADJF"
        )
    desired = {GRAMMEMES[v] for k, v in ud.items() if k != "Aspect" and v in GRAMMEMES}
    if ud.get("Aspect") in {"Imp", "Perf"}:
        desired.add("impf" if ud["Aspect"] == "Imp" else "perf")
    forms = dictionary().parse(word)
    choices = [p for p in forms if str(p.tag.POS) == preferred]
    form = (
        max(choices or forms, key=lambda p: (len(desired & p.tag.grammemes), p.score))
        if choices
        else forms[0]
    )
    tag = form.tag
    # An unambiguous dictionary part of speech resolves unknown imperatives.
    group = MAP.get(pos, "other")
    if choices or all(str(p.tag.POS) == str(tag.POS) for p in forms):
        value = str(tag.POS).lower()
        group = {"npro": "pron"}.get(value, value) if tag.POS else group
    if pos == "ADV":
        group = "advb"
    if group not in POS:
        group = "other"
    if pos == "DET" and (ud.get("Poss") == "Yes" or form.normal_form in DET_AS_PRONOUN):
        group = "pron"
    attrs = set(tag.grammemes)
    for name, mapping in CONTEXT_FEATURES:
        if ud.get(name) in mapping and choices:
            attrs.difference_update(mapping.values())
            attrs.add(mapping[ud[name]])
    conjugation = None
    if group in {"infn", "verb"}:
        if form.normal_form in {"хотеть", "бежать", "чтить"}:
            conjugation = "mixed"
        else:
            personal = form.inflect({"3per", "plur"})
            if personal:
                stem = re.sub(r"(?:ся|сь)$", "", personal.word)
                conjugation = (
                    "conj1"
                    if stem.endswith(("ут", "ют"))
                    else "conj2"
                    if stem.endswith(("ат", "ят"))
                    else None
                )
    return group, form.normal_form, attrs, conjugation


# --------------------------------- C. feature counts of one word
def token_counts(group, lemma, attrs, word, ud, rel, conditional, conjugation):
    """Counts of ONE word: 1 for every denominator and feature the word carries."""
    counts = Counter({"total_words": 1, "cnt_pos_" + group: 1})
    if group in CONTENT:
        counts["total_content_words"] = 1
    if group in DEN:
        counts[DEN[group]] = 1
    family = {
        "prts": "prtf",
        "infn": "verb",
        "adjs": "adj",
        "adjf": "adj",
        "comp": "adj",
    }.get(group, group)
    marks = set(attrs)
    if family in {"verb", "prtf", "grnd"} and word.endswith(("ся", "сь")):
        marks.add("refl")
    if family == "verb":
        if conjugation:
            marks.add(conjugation)
        if conditional and "past" in marks:
            marks.add("cond")
        if "impr" in marks:
            marks.update("impr_" + v for v in ("sing", "plur") if v in marks)
        marks.update(k for k, v in (("1p", "1per"), ("2p", "2per"), ("3p", "3per")) if v in marks)
    if group == "infn":
        counts["cnt_infn_root" if rel == "root" else "cnt_infn_dep"] = 1
        if rel == "xcomp":
            counts["cnt_infn_xcomp"] = 1
    if family == "adj":
        marks.add("qual" if "Qual" in marks else "poss" if "Poss" in marks else "rel")
        if group == "comp":
            marks.add("comp")
        if ud.get("Degree") == "Sup" or "Supr" in marks:
            marks.add("supr")
    if group == "noun":
        if lemma.endswith(("ние", "тие")):
            marks.add("verbal")
        if {"Name", "Surn", "Geox", "Patr", "Orgn"} & marks:
            marks.add("proper")
    if group == "pron":
        for key, lemmas in {
            "1p": "я мы",
            "2p_ty": "ты",
            "2p_vy": "вы",
            "3p": "он она оно они",
            "poss": "мой твой свой наш ваш их его её",
            "interrog": "кто что какой чей который",
            "neg": "никто ничто никакой ничей",
            "demonstr": "этот тот такой столько",
        }.items():
            if lemma in lemmas.split():
                marks.add(key)
        if ud.get("PronType") == "Ind" or lemma.endswith(("-то", "-нибудь", "-либо")):
            marks.add("indef")
    if group == "prcl":
        marks.add({"не": "neg", "ни": "neg", "ли": "li", "бы": "by", "б": "by"}.get(word, ""))
    for value in CATEGORIES.get(family, "").split():
        if value in marks:
            counts[f"cnt_{family}_{value}"] = 1
    return counts


# ------------------------------------------------ D1. parser (Stanza, SynTagRus)
@lru_cache(2)
def parser(syntax=True):
    """Stanza pipeline for sentences that are already split into words.

    Models download on the first run. Set FILO_STANZA_DIR to reuse a local model
    folder without downloading.
    """
    import os

    import stanza
    import torch

    folder = os.environ.get("FILO_STANZA_DIR")
    extra = {"dir": folder, "download_method": None} if folder else {}
    processors = {"tokenize": "syntagrus", "pos": "syntagrus_nocharlm"}
    if syntax:
        processors.update(lemma="identity", depparse="syntagrus_nocharlm")
    return stanza.Pipeline(
        "ru",
        package=None,
        processors=processors,
        tokenize_pretokenized=True,
        lemma_use_identity=True,
        use_gpu=torch.cuda.is_available(),
        verbose=False,
        **extra,
    )


def parse(sentences, *, syntax=True):
    """[[word, ...], ...] -> [[(upos, feats dict, head, deprel), ...], ...]"""
    parsed = parser(syntax)(sentences).sentences
    return [
        [
            (
                w.upos,
                dict(kv.split("=", 1) for kv in (w.feats or "").split("|") if kv),
                w.head,
                w.deprel,
            )
            for w in s.words
        ]
        for s in parsed
    ]


# ----------------------------------------- D2. per-turn counts and word steps
POLITE = re.compile(
    r"\b(?:пожалуйста|пожалуста|плиз+|пжлст[а]?|прошу|извините|будьте добры|"
    r"будь добр[а]?|не мог(?:ли|ла)? бы|если можно)\b",
    re.IGNORECASE,
)
# Stanza pads the character encoder to (word count × longest word).
MAX_BATCH_CHAR_SLOTS = 262_144
MAX_SENTENCE_CHAR_SLOTS = 4_194_304
PUNCT = {",", ";", ":", ".", "!", "?", "…"}
# Columns written per turn (unknown_words is replaced by ru_oov_words).
ALL_COUNTS = [c for c in COUNTS if c != "unknown_words"] + [
    "non_ru_words",
    "ru_oov_words",
]
ALL_COUNTS += ["cnt_impr_perf", "cnt_impr_impf"]  # verb aspect inside imperatives
ALL_COUNTS += ["cnt_advb_pos", "cnt_advb_cmp", "cnt_advb_sup", "cnt_advb_unspecified"]


def word_chunks(text):
    """Split text into sentences of (word, start, end); split long runs at punctuation or at the parser limit."""
    from razdel import sentenize, tokenize

    chunks = []
    for sent in sentenize(text):
        tokens = [(t.text, sent.start + t.start, sent.start + t.stop) for t in tokenize(sent.text)]
        start = 0
        longest = len(tokens[0][0]) if tokens else 0
        for j in range(1, len(tokens)):
            longest = max(longest, len(tokens[j][0]))
            if (
                (j - start + 1) * longest > MAX_SENTENCE_CHAR_SLOTS
                or j - start >= 256
                or (len(tokens) > 128 and j - start >= 64 and tokens[j - 1][0] in PUNCT)
            ):
                chunks.append(tokens[start:j])
                start = j
                longest = len(tokens[j][0])
        if tokens[start:]:
            chunks.append(tokens[start:])
    return chunks


def annotate_turn(raw):
    """Annotate one user turn.

    Returns (counts, steps). counts: turn totals (denominators and features).
    steps: [(word_number, char_start, char_end, {feature: increment})] in text order;
    the increments of all steps sum to the turn counts (except the turn-level ones).
    """
    text = MASK.sub(lambda m: " " * len(m[0]), raw)
    chunks = word_chunks(text)
    parses = parse_batches([[w for w, _, _ in c] for c in chunks])
    return annotated_counts(raw, text, chunks, parses)


def annotated_counts(raw, text, chunks, parses, *, include_polite=True):
    visible = QUOTES.sub(lambda m: " " * len(m[0]), text)
    counts = Counter(
        total_chars=len(raw),
        cnt_qmark=visible.count("?"),
        cnt_excl=visible.count("!"),
        cnt_polite=len(POLITE.findall(visible)) if include_polite else 0,
    )
    steps = []
    for chunk, deps in zip(chunks, parses, strict=True):
        children = defaultdict(list)  # head number -> lower-case dependents
        for (w, _, _), (_, _, head, _) in zip(chunk, deps, strict=True):
            children[head].append(w.lower())
        for j, ((w, begin, end), (upos, feats, _, rel)) in enumerate(zip(chunk, deps, strict=True), 1):
            if not any(c.isalnum() for c in w):
                continue  # punctuation is not a word; symbols are counted in section E
            w = w.lower()
            ru = bool(RUSSIAN_LETTER.search(w))
            known = ru and known_word(w)
            if ru:
                group, lemma, attrs, conjugation = lookup(w, upos, tuple(sorted(feats.items())))
                conditional = any(k in {"б", "бы"} for k in children[j])
                word = token_counts(group, lemma, attrs, w, feats, rel, conditional, conjugation)
                if group == "advb":
                    degree = feats.get("Degree", "").lower()
                    word["cnt_advb_" + (degree if degree in {"pos", "cmp", "sup"} else "unspecified")] = 1
            else:
                word = Counter(total_words=1)
            if ru and word["cnt_verb_impr"]:
                for aspect in ("perf", "impf"):
                    word["cnt_impr_" + aspect] = int(aspect in attrs)
            word["ru_words" if ru else "non_ru_words"] = 1
            word["ru_oov_words"] = int(ru and not known)
            word["cnt_pron_2p"] = word["cnt_pron_2p_ty"] + word["cnt_pron_2p_vy"]
            counts.update(word)
            steps.append((len(steps) + 1, begin, end, {k: int(v) for k, v in word.items() if v}))
    return counts, steps


# ------------------------------------------------------- E. Unicode symbols
@lru_cache(1)
def symbol_pattern():
    """One whole grapheme cluster that starts at punctuation or a symbol (or a digit keycap)."""
    import regex

    return regex.compile(r"(?=[\p{P}\p{S}]|[0-9]️?⃣)\X")


def symbol_category(glyph):
    """'?' -> 'symbol_U+003F'. A new symbol is a new category; no list is needed."""
    return "symbol_" + "_".join(f"U+{ord(c):04X}" for c in glyph)


def add_symbols(raw, counts, steps):
    """Add symbol counts to the turn totals and to the word steps (in place).

    A symbol inside a word belongs to that word; trailing punctuation belongs to the
    previous word. A turn without words gets one step numbered 0 that holds its symbols.
    """
    from bisect import bisect_right

    starts = [begin for _, begin, _, _ in steps]
    found = Counter()
    for match in symbol_pattern().finditer(raw):
        key = symbol_category(match[0])
        counts[key] += 1
        found[key] += 1
        if steps:
            at = max(0, bisect_right(starts, match.start()) - 1)
            increments = steps[at][3]
            increments[key] = increments.get(key, 0) + 1
    if found and not steps:
        steps.append((0, 0, len(raw), dict(found)))
    return counts, steps


# ------------------------------------------------ F. corpus run and entry point
def parse_batches(sentences, *, syntax=True):
    """Keep long tokens from inflating the padded character tensor of unrelated sentences."""
    group, tokens, longest = [], 0, 0
    for sentence in sentences:
        width = max(map(len, sentence)) + 2  # allow for boundary characters
        size = tokens + len(sentence)
        if group and (size > 2048 or size * max(longest, width) > MAX_BATCH_CHAR_SLOTS):
            yield from parse(group, syntax=syntax)
            group, tokens, longest = [], 0, 0
        group.append(sentence)
        tokens += len(sentence)
        longest = max(longest, width)
    if group:
        yield from parse(group, syntax=syntax)


def annotate_batch(texts):
    """Parse independent sentences together, preserving turn boundaries and offsets."""
    from itertools import islice

    prepared = []
    sentences = []
    for raw in texts:
        text = MASK.sub(lambda match: " " * len(match[0]), raw)
        chunks = word_chunks(text)
        sentences.extend([[word for word, _, _ in chunk] for chunk in chunks])
        prepared.append((raw, text, chunks))

    deps = parse_batches(sentences)
    for raw, text, chunks in prepared:
        yield annotated_counts(raw, text, chunks, islice(deps, len(chunks)))
