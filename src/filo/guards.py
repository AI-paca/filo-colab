"""Data guards on the real database: gaps, leaks and changes after loading. Each check counts offending rows and must give zero."""

import pandas as pd

CHECKS = [
    (
        "пропуск",
        "допущенное сообщение без профиля слов",
        """select count(*) from s02_cleaning.messages m where m.eligible
        and not exists (select 1 from s03_segmentation.profiles p where p.message_id=m.message_id)""",
    ),
    (
        "пропуск",
        "допущенное сообщение без интервалов BIO",
        """select count(*) from s02_cleaning.messages m where m.eligible
        and not exists (select 1 from s02_cleaning.bio b where b.message_id=m.message_id)""",
    ),
    (
        "пропуск",
        "допущенное сообщение без решения агента",
        """select count(*) from s02_cleaning.messages m where m.eligible
        and not exists (select 1 from s04_annotation.agent a where a.message_id=m.message_id)""",
    ),
    (
        "пропуск",
        "принятое агентом сообщение без речи пользователя",
        """select count(*) from s02_cleaning.messages m
        join s04_annotation.agent a on a.message_id=m.message_id where m.eligible and a.cleaning_error is false
        and not exists (select 1 from s04_annotation.agent_spans s where s.message_id=m.message_id and s.role='user'
            and not exists (select 1 from s04_annotation.agent_withheld w where w.message_id=s.message_id and w.ordinal=s.ordinal))""",
    ),
    (
        "пропуск",
        "сводка диалога расходится с его ходами",
        """with turns as (
            select dialog_id, min(dialog_total_turns) lo, max(dialog_total_turns) hi,
                   count(*) n, countif(eligible) e from s02_cleaning.messages group by dialog_id
        ), ledger as (
            select *, count(*) over(partition by dialog_id) copies from s02_cleaning.dialogs
        )
        select count(*) from ledger d full join turns m on m.dialog_id=d.dialog_id
        where d.dialog_id is null or m.dialog_id is null or d.copies<>1
           or d.dialog_total_turns is distinct from m.lo or m.lo<>m.hi
           or d.retained_turns is distinct from m.n or d.eligible_turns is distinct from m.e""",
    ),
    (
        "позиция",
        "ход вне исходной длины диалога",
        """select count(*) from s02_cleaning.messages
        where turn_index<1 or turn_index>dialog_total_turns""",
    ),
    (
        "позиция",
        "повтор номера хода в диалоге",
        """select count(*) from (select 1 from s02_cleaning.messages
        group by dialog_id, turn_index having count(*)>1)""",
    ),
    (
        "позиция",
        "интервал агента выходит за текст",
        """select count(*) from s04_annotation.agent_spans s
        join s02_cleaning.messages m on m.message_id=s.message_id
        where s.char_start<0 or s.char_end>length(m.text_raw) or s.char_start>=s.char_end""",
    ),
    (
        "позиция",
        "пересечение интервалов агента",
        """select count(*) from s04_annotation.agent_spans a
        join s04_annotation.agent_spans b on a.message_id=b.message_id and a.ordinal<b.ordinal
        and a.char_start<b.char_end and b.char_start<a.char_end""",
    ),
    (
        "утечка",
        "диалог и в обучении, и в проверке H1",
        """select count(*) from (select r.run_id, m.dialog_id
        from s04_annotation.h1_membership r join s02_cleaning.messages m on m.message_id=r.message_id
        group by r.run_id, m.dialog_id having bool_or(r.split='fit') and bool_or(r.split in ('validation','panel')))""",
    ),
    (
        "утечка",
        "один текст и в обучении, и в проверке H1",
        """select count(*) from (select r.run_id, sha256(m.text_raw)
        from s04_annotation.h1_membership r join s02_cleaning.messages m on m.message_id=r.message_id
        group by r.run_id, sha256(m.text_raw) having bool_or(r.split='fit') and bool_or(r.split in ('validation','panel')))""",
    ),
    (
        "изменение",
        "ответ человека не совпадает с текущим текстом",
        """select count(*) from s04_annotation.human_messages h
        left join s02_cleaning.messages m on m.record_id=h.record_id
        where m.record_id is null or sha256(m.text_raw)<>h.text_sha256""",
    ),
]

FINGERPRINTS = {
    "сообщения": """select count(*), sum(hash(message_id,record_id,source_release,dialog_id,
                         text_raw,turn_index,dialog_total_turns,eligible,status)::hugeint)::varchar
        from s02_cleaning.messages""",
    "решения агента": """select count(*), sum(hash(message_id,cleaning_error,exclusion_reason)::hugeint)::varchar
        from s04_annotation.agent""",
    "интервалы агента": """select count(*),sum(hash(message_id,ordinal,char_start,char_end,role,speech_act)::hugeint)
        from s04_annotation.agent_spans""",
    "отложенные интервалы": """select count(*),sum(hash(message_id,ordinal)::hugeint)
        from s04_annotation.agent_withheld""",
    "интервалы BIO": """select count(*),sum(hash(message_id,context_spans)::hugeint) from s02_cleaning.bio""",
    "профили слов": """select count(*),sum(hash(message_id,pattern_ids)::hugeint) from s03_segmentation.profiles""",
}


class DataError(ValueError):
    pass


class DataGuard:
    """Run the checks, then compare the data before and after a stage."""

    def __init__(self, db):
        self.db = db
        self.before = None

    def run(self, strict=True):
        rows = [
            dict(kind=kind, check=name, problems=self.db.execute(sql).fetchone()[0])
            for kind, name, sql in CHECKS
            if kind != "утечка" or db_has_split(self.db)
        ]
        table = pd.DataFrame(rows)
        bad = table[table.problems > 0]
        if strict and len(bad):
            raise DataError("Проблемы в данных:\n" + bad.to_string(index=False))
        return table

    def fingerprint(self):
        return {name: self.db.execute(sql).fetchone() for name, sql in FINGERPRINTS.items()}

    def freeze(self):
        """Call once after loading and after the agent batches are synced."""
        self.before = self.fingerprint()
        return self.before

    def verify_unchanged(self):
        if self.before is None:
            raise DataError("Сначала вызовите freeze() после загрузки")
        now = self.fingerprint()
        changed = [name for name in now if now[name] != self.before[name]]
        if changed:
            raise DataError("База изменилась после загрузки: " + ", ".join(changed))
        return now


def db_has_split(db):
    return db.sql(
        "select count(*) from information_schema.tables where table_catalog=current_database() and table_schema='s04_annotation' and table_name='h1_membership'"
    ).fetchone()[0]
