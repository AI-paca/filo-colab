"""Чтение закреплённых версий источников и отбор русскоязычных ходов."""

import json
import os
from pathlib import Path
from urllib.request import Request

import pyarrow as pa

from .arena import resolve
from .assets import download

SPEC = Path(__file__).resolve().parents[3] / "configs/sources/releases.json"


def fetch(directory, release, spec, entry):
    path = directory / release / Path(entry["path"]).name
    base = os.getenv("FILO_HF_ENDPOINT", "https://huggingface.co").rstrip("/")
    url = f"{base}/datasets/{spec['repo']}/resolve/{spec['revision']}/{entry['path']}"
    token = os.getenv("HF_TOKEN") if base == "https://huggingface.co" else None
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    return download(Request(url, headers=headers), path, entry["sha256"], entry["size"])


def extract(db, path, release, shard):
    ru = "lower(language) in ('ru','rus','russian')"
    if release == "wildchat":
        identity, history, bad = (
            "conversation_hash",
            "list_transform(list_filter(conversation,m->m.role='user'),m->m.content)",
            "false",
        )
        code, toxic, stamp = "null::boolean", "toxic", "timestamp"
    elif release == "arena_100k":
        users = "list_transform(list_filter(conversation_{},m->m.role='user'),m->m.content)"
        identity, history = "question_id", users.format("a")
        bad = history + " is distinct from " + users.format("b")
        code, toxic, stamp = "is_code", "null::boolean", "to_timestamp(tstamp)"
    elif release == "arena_140k":
        cursor = db.execute(
            f"select file_row_number, conversation_a, conversation_b, full_conversation from read_parquet(?, file_row_number=true) where {ru}",
            [str(path)],
        )
        invalid = []
        while batch := cursor.fetchmany(32):
            for row, a, b, full in batch:
                if resolve(a, b, full)[0] == "conflict":
                    invalid.append(row)
        db.register("invalid", pa.table({"physical_row": pa.array(invalid, type=pa.int64())}))
        identity = "id"
        history = "list_transform(full_conversation,t->array_to_string(list_transform(list_filter(t.user.content,b->b.type='text'),b->b.text),chr(10)))"
        bad = "file_row_number in (select physical_row from invalid)"
        code, toxic, stamp = "is_code", "null::boolean", "timestamp"
    else:
        raise ValueError(release)
    query = f"""insert into candidates select ?, ?, file_row_number, length(?)::varchar || ':' || ? || '/' || ? || '/' || {identity},
                language, {code}, {toxic}, {stamp}, {history}, {bad} from read_parquet(?, file_row_number=true) where {ru}"""
    db.execute(query, [release, shard, release, release, release, str(path)])


def register_shards(db):
    """Record exact publisher revisions inside archives that travel independently of the code."""
    db.execute("create schema if not exists s01_sources")
    db.execute("""create table if not exists s01_sources.shards(source_release varchar,repo varchar,revision varchar,
        path varchar,size_bytes bigint,sha256 varchar,primary key(source_release,path))""")
    rows = [
        (release, spec["repo"], spec["revision"], f["path"], f["size"], f["sha256"])
        for release, spec in json.loads(SPEC.read_text()).items()
        for f in spec["files"]
    ]
    db.executemany("insert into s01_sources.shards values (?,?,?,?,?,?) on conflict do nothing", rows)
