"""Проверка SHA-256 перед чтением разметки или загрузкой моделей."""

import json
import os
import shutil
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen

from filo.cleaning.language import LID176_SHA256

from .releases import digest


def validate(directory):
    manifest = Path(__file__).parents[3] / "configs/annotations.json"
    for name, sha in json.loads(manifest.read_text()).items():
        if digest(directory / name) != sha:
            raise ValueError("Изменилась разметка " + name)
    return digest(manifest)


def download(url, target, sha):
    if target.is_file() and digest(target) == sha:
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=target.parent, delete=False) as stream:
        tmp = Path(stream.name)
    try:
        with urlopen(url, timeout=240) as src, tmp.open("wb") as out:
            shutil.copyfileobj(src, out, length=1 << 20)
        if digest(tmp) != sha:
            raise ValueError(f"Неверная контрольная сумма {target.name}")
        tmp.replace(target)
        return target
    finally:
        tmp.unlink(missing_ok=True)


def language_model(directory):
    url = os.getenv("FILO_LID_URL", "https://dl.fbaipublicfiles.com/fasttext/supervised-models/lid.176.bin")
    return download(url, directory / "lid.176.bin", LID176_SHA256)
