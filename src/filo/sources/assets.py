"""Fetch the fixed FastText language model into the disposable raw cache."""

import shutil
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen

from filo.cleaning.language import LID176_SHA256

from .releases import digest


def language_model(directory):
    directory = Path(directory)
    directory.mkdir(exist_ok=True, parents=True)
    target = directory / "lid.176.bin"
    if target.exists() and digest(target) == LID176_SHA256:
        return target
    with NamedTemporaryFile(dir=directory, delete=False) as stream:
        tmp = Path(stream.name)
    try:
        with (
            urlopen(
                "https://dl.fbaipublicfiles.com/fasttext/supervised-models/lid.176.bin", timeout=180
            ) as inp,
            tmp.open("wb") as out,
        ):
            shutil.copyfileobj(inp, out, length=1 << 20)
        if digest(tmp) != LID176_SHA256:
            raise ValueError("Контрольная сумма lid.176.bin расходится с паспортом")
        tmp.replace(target)
    finally:
        tmp.unlink(missing_ok=True)
    return target
