"""Проверка SHA-256 перед чтением разметки или загрузкой моделей."""

import hashlib
import json
import os
import shutil
from http.client import IncompleteRead
from pathlib import Path
from tempfile import NamedTemporaryFile
from time import sleep
from urllib.error import HTTPError, URLError
from urllib.request import urlopen

from filo.cleaning.language import LID176_SHA256


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def validate(directory):
    manifest = Path(__file__).parents[3] / "configs/annotations.json"
    for name, sha in json.loads(manifest.read_text()).items():
        if digest(directory / name) != sha:
            raise ValueError("Изменилась разметка " + name)
    return digest(manifest)


def download(url, target, sha, size=None):
    if target.is_file() and digest(target) == sha:
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=target.parent, delete=False) as stream:
        tmp = Path(stream.name)
    try:
        for attempt in range(4):
            try:
                with urlopen(url, timeout=240) as src, tmp.open("wb") as out:
                    shutil.copyfileobj(src, out, length=1 << 20)
                if (size is None or tmp.stat().st_size == size) and digest(tmp) == sha:
                    tmp.replace(target)
                    return target
                raise IncompleteRead(b"")
            except (URLError, IncompleteRead, ConnectionError, TimeoutError) as error:
                if isinstance(error, HTTPError) and error.code < 500 and error.code not in (408, 429):
                    raise
                if attempt == 3:
                    raise IOError(f"Не удалось получить проверенный файл {target.name}") from error
                sleep(2**attempt)
    finally:
        tmp.unlink(missing_ok=True)


def language_model(directory):
    url = os.getenv("FILO_LID_URL", "https://dl.fbaipublicfiles.com/fasttext/supervised-models/lid.176.bin")
    return download(url, directory / "lid.176.bin", LID176_SHA256)
