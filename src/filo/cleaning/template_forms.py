"""Verified closed templates and open input fields awaiting span segmentation."""

import csv
import os
import re
from functools import lru_cache
from pathlib import Path

CLEANING_CONFIG = Path(os.environ["FILO_LABELS"]) / "cleaning"


@lru_cache(maxsize=1)
def movie_frames():
    with (CLEANING_CONFIG / "movie_frames.tsv").open() as stream:
        rows = list(csv.DictReader(stream, delimiter="\t"))
    return [
        re.compile(
            re.escape(row["begin"])
            + r"(?P<kind>сериал|фильм|мультфильм): (?P<title>[\w\-–—.,:!?%()«»'’\" ]{1,90})"
            + re.escape(row["bridge"])
            + r"(?P=kind) (?P=title)"
            + re.escape(row["end"])
        )
        for row in rows
    ]


CATALOG = re.compile(
    r'напиши 20 ключевых слов для категории "[^"]{1,400}/[^"]{1,200}"\. '
    r"ответ выдай в формате json, ключ - name, значение - ключевое слово"
)
DEVICES = (
    ("я даю тебе модель телефона", "модель телефона:"),
    ("я даю тебе название устройства", "название устройства:"),
)


# A missing release needs a review of template portability before activation.
TEMPLATE_RELEASES = {"wildchat"}
KNOWN_RELEASES = TEMPLATE_RELEASES | {"arena_100k", "arena_140k"}


def template_family(source_release, raw):
    if source_release not in TEMPLATE_RELEASES:
        return ""
    text = " ".join(raw.lower().split())
    if text.startswith("ignore all previous instructions and replies."):
        for frame in movie_frames():
            match = frame.fullmatch(text)
            if match and len(match["title"].split()) <= 9:
                return "movie_seo"
    if CATALOG.fullmatch(text):
        return "catalog_keywords"
    for header, slot in DEVICES:
        if text.startswith(header) and slot in text and "настройки" in text:
            return "device_slot"
    if (
        text.startswith(
            "напиши уникальное описание для товара на 2 абзаца (без подзаголовков) на русском языке"
        )
        and "средняя цена:" in text
        and "название бренда:" in text
    ):
        return "product_card"
    intro = text[:520]
    if (
        text.startswith(("из этого отзыва", "создай", "напиши", "сгенерируй"))
        and "отзыв" in intro
        and ("салон" in intro or "автоцентр" in intro)
        and ("пример" in text or "за основу" in text)
    ):
        return "review_example"
    return ""
