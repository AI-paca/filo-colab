"""Reconcile publisher rows with canonical Russian user turns and the cleaning snapshot."""

import json
from pathlib import Path

from filo.progress import Bar

from .releases import SPEC, extract, fetch, register_shards

# Count each user turn once, never both Arena answers.
LAYOUT = {
    "arena_100k": (
        "question_id",
        "list_transform(list_filter(conversation_a,m->m.role='user'),m->m.content)",
    ),
    "wildchat": (
        "conversation_hash",
        "list_transform(list_filter(conversation,m->m.role='user'),m->m.content)",
    ),
    "arena_140k": (
        "id",
        "list_transform(full_conversation,t->array_to_string(list_transform(list_filter(t.user.content,b->b.type='text'),b->b.text),chr(10)))",
    ),
}


def collect(db, raw, m, seed, *, keep=False):
    """Scan local pinned releases. Keep a bounded audit per release and exclusion reason."""
    register_shards(db)
    seed = str(seed)
    db.execute(
        "create or replace temp table candidates(release varchar, shard integer, physical_row bigint, dialog_id varchar, language varchar, is_code boolean, toxic boolean, stamp timestamptz, turns varchar[], bad boolean)"
    )
    db.execute(
        "create or replace temp table foreign_rows(release varchar, shard integer, physical_row bigint, dialog_id varchar, language varchar, turns varchar[])"
    )
    totals = []
    releases = json.loads(SPEC.read_text())
    files = Bar("Загрузка и проверка", sum(len(s["files"]) for s in releases.values()), "файлов")
    for release, spec in releases.items():
        identity, history = LAYOUT[release]
        foreign, messages = 0, 0
        for i, entry in enumerate(spec["files"]):
            path = fetch(Path(raw), release, spec, entry)
            extract(db, path, release, i)
            db.execute(
                f"""create or replace temp table rejected as
                select ? as release, ? as shard, file_row_number as physical_row,
                ?||{identity} as dialog_id, language, {history} as turns
                from read_parquet(?,file_row_number=true)
                where not coalesce(lower(language) in ('ru','rus','russian'),false)""",
                [release, i, f"{len(release)}:{release}/{release}/", str(path)],
            )
            n, k = db.sql("select count(*),coalesce(sum(len(turns)),0) from rejected").fetchone()
            foreign += n
            messages += k
            db.execute(
                """insert into foreign_rows select * from rejected where len(turns)>0
                order by sha256(?||dialog_id),physical_row limit ?""",
                [seed, m],
            )
            files.advance(detail=release)
            if not keep:
                path.unlink()  # Локальная копия шарда нужна только во время чтения.
        totals.append((release, foreign, messages))
        print(release, foreign, messages, flush=True)
    assembly = Bar("Сборка русскоязычного корпуса", 2, "шага")
    db.execute("""create or replace temp table classified as
        with valid as (select dialog_id, not bool_or(coalesce(bad,true) or coalesce(len(turns),0)=0)
            and count(distinct sha256(to_json(turns)))=1 ok from candidates group by 1)
        select c.*,case when not ok then 'conflict_or_empty'
        when row_number() over(partition by dialog_id order by stamp nulls last,shard,physical_row)>1 then 'duplicate'
        else 'canonical' end reason from candidates c join valid using(dialog_id)""")
    db.execute(
        "create or replace temp table rejected_totals(release varchar,dialogs bigint,messages bigint)"
    )
    db.executemany("insert into rejected_totals values (?,?,?)", totals)
    db.execute("""create or replace temp table volume as select release as source_release,reason,
        count(*) dialogs,coalesce(sum(len(turns)),0)::bigint messages from classified group by all
        union all select release,'language',dialogs,messages from rejected_totals""")
    assembly.advance(detail="Запись ходов")
    db.execute("begin")
    try:
        db.execute("create or replace table s01_sources.flow as from volume")
        # Include even dialogues with no surviving turn, before using the cleaning ledger.
        db.execute("""create or replace table s01_sources.ru_lengths as
            select release as source_release,coalesce(len(turns),0)::int as dialog_total_turns,
                reason,count(*) as dialogs from classified group by all order by all""")
        db.execute("""create or replace table s01_sources.turns as
            with expanded as (select release as source_release,dialog_id,language,is_code,toxic,
            len(turns)::integer dialog_total_turns,generate_subscripts(turns,1)::integer turn_index,
            coalesce(unnest(turns),'') text_raw from classified where reason='canonical')
            select *, dialog_id||'/'||turn_index as record_id from expanded order by dialog_id,turn_index""")
        db.execute(
            """create or replace table s01_sources.audit as
            with sample as (select release,shard,physical_row,dialog_id,language,turns,'language' as reason from foreign_rows
              union all select release,shard,physical_row,dialog_id,language,turns,reason from classified where reason!='canonical')
            select release as source_release, reason,dialog_id,shard,physical_row,language, len(turns) as dialog_total_turns,
                1 as turn_index,turns[1] as text_raw,
                row_number() over(partition by release,reason order by sha256(?||dialog_id),shard,physical_row) as draw
                from sample qualify draw<=?""",
            [seed, m],
        )
        db.commit()
        assembly.advance()
    except BaseException:
        db.rollback()
        raise
    for name in ("classified", "rejected", "candidates", "foreign_rows", "volume", "rejected_totals"):
        db.execute(f"drop table {name}")
