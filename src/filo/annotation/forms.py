"""An append-stable inspection panel and an offline three-colour human form."""

COLORS = {"user", "context", "other"}
HUMAN_BOOK_SIZE = 300


def human_panel(db, n=HUMAN_BOOK_SIZE, seed=1049):
    """Keep the issued workbook order. Current H1 training excludes this panel independently."""
    if type(n) is not int or n < 1:
        raise ValueError("N должно быть положительным целым")
    # Check leakage against the complete fitting population even on a smaller selected view.
    # Rank the two strata independently. Changing n never changes a previous draw.
    rows = db.execute(
        """
        with population as (
            select s.message_id, m.dialog_id, sha256(m.text_raw) as digest, s.split
            from s04_annotation.panel_split s
            join s02_cleaning.messages m using(message_id)
        ), excluded as (
            select dialog_id, digest from population where split in ('fit','panel')
        ), strata as (
            select message_id, bool_or(role='context') as mixed
            from s04_annotation.agent_spans
            anti join s04_annotation.agent_withheld using(message_id,ordinal)
            group by message_id having bool_or(role='user')
        ), candidates as (
            select m.message_id, m.record_id, m.dialog_id, p.digest, p.split, s.mixed,
                   sha256(?||m.record_id) as draw_key
            from selected m join population p using(message_id)
            join strata s using(message_id) join s04_annotation.agent a using(message_id)
            where p.split='validation' and m.eligible and a.cleaning_error=false
              and not exists (select 1 from excluded e where e.dialog_id=p.dialog_id)
              and not exists (select 1 from excluded e where e.digest=p.digest)
        ), distinct_messages as (
            select * from candidates
            qualify row_number() over(partition by digest order by draw_key,record_id)=1
                and row_number() over(partition by dialog_id order by draw_key,record_id)=1
        ), ranked as (
            select *, 2 * row_number() over(partition by mixed order by draw_key,record_id)
                     - cast(mixed as integer) as draw
            from distinct_messages
        )
        select m.message_id,m.record_id,m.dialog_id,m.turn_index,m.dialog_total_turns,m.text_raw,
               r.digest,b.context_spans,r.draw,r.mixed,r.split
        from ranked r join selected m using(message_id)
        left join s02_cleaning.bio b using(message_id)
        where r.draw<=? order by r.draw
        """,
        [f"human/{seed}/", n],
    ).fetchall()
    if len(rows) != n:
        raise ValueError(
            f"Панель N требует {(n + 1) // 2} смешанных и {n // 2} авторских сообщений "
            f"на проверочной части H1. Найдено {len(rows)} подходящих строк."
        )
    keys = [
        "message_id",
        "record_id",
        "dialog_id",
        "turn_index",
        "dialog_total_turns",
        "text",
        "sha",
        "bio",
        "draw",
        "mixed",
        "split",
    ]
    return [dict(zip(keys, row)) for row in rows]


def validate_spans(text, spans):
    prev = 0
    for a, b, role in spans:
        if type(a) is not int or type(b) is not int or not prev == a < b <= len(text) or role not in COLORS:
            raise ValueError("Разметка должна целиком покрывать текст упорядоченными интервалами.")
        prev = b
    if prev != len(text):
        raise ValueError("Неполное покрытие текста")


def import_payload(db, payload):
    """Import the exact inspected answers, without reopening an editable workbook."""
    reviewer = payload["reviewer"].strip()
    if reviewer.casefold() == "agent-test":
        raise ValueError("Тестовая книга агента не является человеческой разметкой")
    if not reviewer:
        raise ValueError("Заполните имя или код разметчика")
    seen = set()
    db.execute("begin")
    try:
        for row in payload["records"]:
            if row.get("confirmed") is not True:
                continue
            key = row["record_id"]
            if key in seen:
                raise ValueError(f"Повтор сообщения {key}")
            seen.add(key)
            match = db.execute(
                "select text_raw,sha256(text_raw) from s02_cleaning.messages where record_id=?", [key]
            ).fetchone()
            if not match or match[1] != row["sha"]:
                raise ValueError("Источник изменился: " + key)
            if type(row["cleaning_error"]) is not bool:
                raise ValueError("Не указан флаг очистки")
            validate_spans(match[0], row["spans"])
            previous = db.execute(
                "select reviewer from s04_annotation.human_messages where record_id=?", [key]
            ).fetchone()
            if previous and previous[0] != reviewer:
                raise ValueError("У сообщения уже другой разметчик: " + key)
            db.execute(
                "insert or replace into s04_annotation.human_messages values (?,?,?,?)",
                [key, match[1], reviewer, row["cleaning_error"]],
            )
            db.execute("delete from s04_annotation.human_spans where record_id=?", [key])
            if row["spans"]:
                db.executemany(
                    "insert into s04_annotation.human_spans values (?,?,?,?,?)",
                    [(key, i, a, b, role) for i, (a, b, role) in enumerate(row["spans"], 1)],
                )
        db.commit()
    except Exception:
        db.rollback()
        raise
    return len(seen)
