"""Create the immutable core from source turns and matching cleaning decisions."""

CORE = """
create schema s02_cleaning;
create table s02_cleaning.balance as
 select status,reason,count(*)::bigint n from core_rows group by all order by all;
create table s02_cleaning.audit as
 select record_id,dialog_id,turn_index,dialog_total_turns,source_release,language,is_code,toxic,text_raw,status,reason,
 row_number() over(partition by status,reason order by sha256(getvariable('seed')||record_id),record_id)::integer draw
 from core_rows qualify draw<=getvariable('m') order by status,reason,draw;
create table s02_cleaning.messages as
 select row_number() over(order by record_id)::integer message_id, record_id,dialog_id,source_release,
 turn_index,dialog_total_turns,text_raw,language,is_code,toxic,status,reason,is_greeting,
 status='keep' and not (is_greeting and dialog_total_turns=1) as eligible
 from core_rows where status<>'drop' order by record_id;
create table s02_cleaning.dialogs as
 select dialog_id,any_value(source_release) source_release, min(dialog_total_turns)::integer dialog_total_turns,
 count(*)::integer retained_turns,countif(eligible)::integer eligible_turns
 from s02_cleaning.messages group by dialog_id order by dialog_id;
"""


def verify_sources(db):
    invalid = db.sql("""select count(*) from (
      select dialog_id from turns group by 1 having count(distinct source_release)<>1
      or count(*)<>max(dialog_total_turns) or min(dialog_total_turns)<>max(dialog_total_turns)
      or count(distinct turn_index)<>count(*) or min(turn_index)<>1 or max(turn_index)<>count(*))""").fetchone()[
        0
    ]
    bad = db.sql("""select count(*) from turns where text_raw is null or record_id is null or dialog_id is null
            or source_release is null or turn_index is null or dialog_total_turns is null
            or record_id<>dialog_id||'/'||turn_index or not coalesce(lower(language) in ('ru','rus','russian'),false)""").fetchone()[
        0
    ]
    if invalid or bad:
        raise ValueError(f"Нарушен контракт источника: диалогов {invalid}, ходов {bad}")


def publish_core(db, m=150, seed=1049):
    if not isinstance(m, int) or m < 1:
        raise ValueError("M должно быть положительным целым")
    verify_sources(db)
    db.execute("set variable seed=?", [str(seed)])
    db.execute("set variable m=?", [m])
    bad = db.sql("""select count(*) from turns t full join decisions d using(record_id)
        where t.record_id is null or d.record_id is null or d.text_sha256 is distinct from sha256(t.text_raw)
        or d.turn_status not in ('keep','review','drop') or d.turn_status is null or d.turn_reason is null""").fetchone()[
        0
    ]
    repeated = db.sql("select count(*)-count(distinct record_id) from decisions").fetchone()[0]
    if bad or repeated:
        raise ValueError(f"Решения очистки расходятся с исходником: {bad}, дубликатов {repeated}")
    db.execute("""create temp view core_rows as select t.*,d.turn_reason reason, d.is_greeting,
        case when d.is_greeting and t.dialog_total_turns=1 then 'keep' else d.turn_status end status
        from turns t join decisions d using(record_id)""")
    db.execute(CORE)
    db.execute(
        """create table s02_cleaning.parameters as select ?::integer m,?::varchar seed,
        'hybrid-2-exams+single-greeting-flag-v1' cleaning_version""",
        [m, str(seed)],
    )


def clean(db, model, m, seed):
    from .rules import screen

    db.execute("create or replace temp view turns as from s01_sources.turns")
    screen(db, model)
    db.execute("alter table decisions rename to rule_decisions")
    db.execute("""create temp view decisions as
        select r.record_id,r.turn_status,r.turn_reason,r.is_greeting,sha256(t.text_raw) text_sha256
        from rule_decisions r join turns t using(record_id)""")
    db.begin()
    try:
        publish_core(db, m, seed)
        db.commit()
    except BaseException:
        db.rollback()
        raise
