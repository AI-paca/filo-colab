"""Persist small scientific results with versioned sample membership and parameters."""

import hashlib
import json

import pyarrow as pa


def publish(db, kind, parameters, groups):
    schema = {
        "h1": "s04_annotation",
        "h1_pruning": "s04_annotation",
        "h2": "s09_speech_change",
        "h5": "s12_register_comparison",
        "h3": "s09_speech_change",
        "h4": "s10_request_to_command",
    }[kind]
    digest = hashlib.sha256()
    rows = db.execute("select dialog_id from selected_dialogs order by dialog_id")
    while batch := rows.fetchmany(4096):
        for (rid,) in batch:
            digest.update(rid.encode() + b"\0")
    human_hash = hashlib.sha256()
    human_rows = db.execute("""select h.record_id,h.text_sha256,h.cleaning_error,s.ordinal,s.char_start,s.char_end,s.role
        from s04_annotation.human_messages h left join s04_annotation.human_spans s using(record_id)
        order by h.record_id,s.ordinal""")
    while batch := human_rows.fetchmany(1024):
        for row in batch:
            human_hash.update(json.dumps(row).encode() + b"\n")
    config = json.dumps(
        {**parameters, "human_layer_sha256": human_hash.hexdigest()}, sort_keys=True, ensure_ascii=False
    )
    run_id = hashlib.sha256((kind + config + digest.hexdigest()).encode()).hexdigest()
    db.execute("begin")
    try:
        db.execute("create schema if not exists catalog")
        db.execute("create schema if not exists " + schema)
        db.execute("""create table if not exists catalog.runs(run_id varchar primary key,kind varchar,parameters json,
                   selection_sha256 varchar,dialog_count integer)""")
        db.execute(
            "insert or replace into catalog.runs select ?,?,?::json,?,count(*) from selected_dialogs",
            [run_id, kind, config, digest.hexdigest()],
        )
        for name, records in groups.items():
            if not name.isidentifier():
                raise ValueError(name)
            table = f"{schema}.{kind}_{name}"
            db.execute(
                f"create table if not exists {table}(run_id varchar,ordinal integer,value json,primary key(run_id,ordinal))"
            )
            db.execute(f"delete from {table} where run_id=?", [run_id])
            if records:
                payload = [
                    json.dumps(row, ensure_ascii=False, allow_nan=False, default=lambda v: v.item())
                    for row in records
                ]
                db.register("new_results", pa.table({"ordinal": range(len(records)), "payload": payload}))
                db.execute(f"insert into {table} select ?,ordinal,payload::json from new_results", [run_id])
        db.commit()
    except Exception:
        db.rollback()
        raise
    return run_id
