"""Этапы одной рабочей базы. Каждый завершённый этап можно открыть после перерыва."""

import json
import os
import shutil
from pathlib import Path

from filo.progress import Bar

from . import runtime
from .cleaning.core import clean
from .segmentation import layers
from .sources import assets, flow


def sources(data, labels, m, seed):
    key = assets.validate(labels)
    path = data / "filo.duckdb"
    db = runtime.connect(path)
    db.execute("create table if not exists main.inputs (m integer,seed bigint,labels varchar)")
    state = db.sql("from main.inputs").fetchone()
    if state and state != (m, seed, key):
        db.close()
        raise ValueError("Изменились M, SEED или версия разметки. Задайте пустой каталог DATA.")
    if not state:
        db.execute("insert into main.inputs values (?,?,?)", [m, seed, key])
    if not exists(db, "s01_sources", "turns"):
        flow.collect(db, data / "shards", m, seed)
    return db


def exists(db, schema, table):
    return (
        db.execute(
            """select count(*) from information_schema.tables
        where table_catalog=current_database() and table_schema=? and table_name=?""",
            [schema, table],
        ).fetchone()[0]
        > 0
    )


def cleaning(db, data, m, seed):
    if not exists(db, "s02_cleaning", "messages"):
        clean(db, assets.language_model(data / "models"), m, seed)
        # Освобождаем временные таблицы кластеризации перед обучением.
        db.close()
        db = runtime.connect(data / "filo.duckdb")
    return db


def annotations(db, labels):
    if not exists(db, "s04_annotation", "agent"):
        layers.load(db, labels)
    layers.select_dialogs(db)


def models(data, labels):
    directory = data / "models/context_bio"
    spec = json.loads((Path(__file__).parents[2] / "configs/h1/bio.json").read_text())
    base = os.getenv("FILO_HF_ENDPOINT", "https://huggingface.co").rstrip("/")
    models = json.loads((Path(__file__).parents[2] / "configs/h1/stanza.json").read_text())
    files = Bar("Модели BIO и Stanza", len(spec["files"]) + len(models), "файлов")
    for name, sha in spec["files"].items():
        if name == "router.safetensors":
            shutil.copyfile(labels / "bio" / name, directory / name)
        else:
            url = f"{base}/{spec['model']}/resolve/{spec['revision']}/{Path(name).name}"
            assets.download(url, directory / name, sha)
        files.advance(detail=Path(name).name)
    stan = data / "models/stanza"
    for name, sha in models.items():
        url = (
            f"{base}/stanfordnlp/stanza-ru/resolve/0349f5daf75819b380ecc7f852c1c7aeee679146/models/{name[3:]}"
            if name.startswith("ru/")
            else os.environ.get(
                "FILO_STANZA_RESOURCES",
                "https://raw.githubusercontent.com/stanfordnlp/stanza-resources/main/resources_1.10.0.json",
            )
        )
        assets.download(url, stan / name, sha)
        files.advance(detail=Path(name).name)
    os.environ["FILO_STANZA_DIR"] = str(stan)


def references(db, labels):
    if exists(db, "s12_register_comparison", "reference_words"):
        return
    db.begin()
    try:
        db.execute("create schema if not exists s12_register_comparison")
        for table in ["reference_docs", "reference_chunks", "reference_coordinates", "reference_words"]:
            db.execute(
                f"create table s12_register_comparison.{table} as from read_parquet(?)",
                [str(labels / "styles" / f"{table}.parquet")],
            )
        db.commit()
    except BaseException:
        db.rollback()
        raise
