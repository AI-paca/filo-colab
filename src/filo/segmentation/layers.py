"""Загрузка интервалов только после проверки источника каждой записи."""

from pathlib import Path

from filo.progress import track

from .segments import install

LAYERS = {
    "s02_cleaning.bio": "bio/spans",
    "s03_segmentation.patterns": "morphology/patterns",
    "s03_segmentation.profiles": "morphology/profiles",
    "s04_annotation.agent": "agent/agent",
    "s04_annotation.agent_spans": "agent/agent_spans",
    "s04_annotation.agent_withheld": "agent/agent_withheld",
    "s04_annotation.panel_split": "human/draw",
    "s04_annotation.human_messages": "human/human_messages",
    "s04_annotation.human_spans": "human/human_spans",
}


def load(db, folder):
    path = Path(folder)
    missing = db.execute(
        """select count(*) from s02_cleaning.messages m full join read_parquet(?) a
         using(message_id) where a.fingerprint is distinct from unhex(sha256(m.record_id || chr(0) || m.text_raw))
         or a.eligible is distinct from m.eligible""",
        [str(path / "alignment.parquet")],
    ).fetchone()[0]
    if missing:
        raise ValueError(f"Разметка и очищенный корпус расходятся в {missing} сообщениях")
    db.begin()
    try:
        db.execute(
            "create schema if not exists s03_segmentation; create schema if not exists s04_annotation"
        )
        for table, file in track(LAYERS.items(), "Восстановление разметки", "таблиц"):
            db.execute(f"create table {table} as from read_parquet(?)", [str(path / (file + ".parquet"))])
        db.execute("alter table s04_annotation.human_messages add primary key(record_id)")
        db.execute("create view s03_segmentation.bio as from s02_cleaning.bio")
        install(db)
        db.commit()
    except BaseException:
        db.rollback()
        raise


def select_dialogs(db):
    db.execute("""create or replace temp view selected_dialogs as
        select dialog_id from s02_cleaning.dialogs where eligible_turns>0""")
    db.execute("""create or replace temp view selected as
        from s02_cleaning.messages semi join selected_dialogs using(dialog_id)""")
