"""Cheap, label-free predictors for a complete message. No dialogue history or author IDs."""

import re
from unicodedata import category

from filo.segmentation.profiles import UNITS
from filo.segmentation.vocabulary import REQUEST_FEATURES

FEATURES = (
    "raw_length",
    "raw_position",
    "raw_task",
    "raw_question",
    "raw_after_colon",
    "raw_latin",
    "raw_digits",
    "raw_newlines",
    "raw_quotes",
    "raw_punctuation",
    "raw_upper",
    "raw_mean_word",
    "raw_person",
    "raw_first_task",
    "raw_colon",
)
# The shared dictionaries and the historical column layout remain available to cleaning.
EXCLUDED_H1 = REQUEST_FEATURES | {"raw_person"}
H1_INDICES = tuple(i for i, k in enumerate(FEATURES) if k not in EXCLUDED_H1)
TASK = re.compile(
    r"\b(?:напиши|переведи|сделай|составь|помоги|подскажи|скажи|ответь|"
    r"реши|найди|исправь|создай|придумай|объясни|расскажи|перепиши|"
    r"дай|сгенерируй|предложи|продолжи|дополни|проверь|можешь|можно|"
    r"нужно|надо|пожалуйста|почему|как|зачем|какой|какая|какие|что)(?:те)?\b",
    re.I,
)
PERSON = re.compile(r"\b(?:я|ты|вы|мы|мне|меня|мой|моя|ваш|тебе|тебя|нам|вас|вам|твой)\b", re.I)
LETTERS = re.compile(r"[а-яёa-z]+", re.I)
LATIN = re.compile("[a-zA-Z]")
UPPER = re.compile("[А-ЯЁA-Z]")
PUNCT = re.compile(r"[^\w\s]")
QUOTES = re.compile('[«»“”"\x60]')


def extract(text, step=12, indices=None):
    if step < 1:
        raise ValueError("T_STEP должен быть положительным")
    starts = []
    visible = 0
    for token in UNITS.finditer(text):
        if all(c.isspace() or category(c) == "Cf" for c in token[0]):
            continue
        if visible % step == 0:
            starts.append(token.start() if visible else 0)
        visible += 1
    use = range(len(FEATURES)) if indices is None else indices
    colon = text.find(":") if 4 in use else -1
    first_task = 13 in use and bool(TASK.search(text[: starts[1] if len(starts) > 1 else len(text)]))
    values = []
    for i, (a, b) in enumerate(zip(starts, starts[1:] + [len(text)])):
        part = text[a:b]
        words = LETTERS.findall(part) if 11 in use else []
        values.append(
            (
                len(text),
                i / max(1, len(starts) - 1),
                2 in use and bool(TASK.search(part)),
                3 in use and "?" in part,
                0 <= colon < a,
                5 in use and len(LATIN.findall(part)),
                6 in use and sum(c.isdigit() for c in part),
                7 in use and part.count("\n"),
                8 in use and len(QUOTES.findall(part)),
                9 in use and len(PUNCT.findall(part)),
                10 in use and len(UPPER.findall(part)),
                11 in use and sum(map(len, words)) / max(1, len(words)),
                12 in use and bool(PERSON.search(part)),
                first_task,
                14 in use and ":" in part,
            )
        )
    return starts, values
