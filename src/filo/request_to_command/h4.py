"""Agent speech acts on full trajectories and a separate K-dialog expert check."""

import json
from hashlib import sha256
from pathlib import Path

from filo.corpus import bio_counts

MIN_WORDS = 1
TONE_DDL = """create table if not exists s04_annotation.human_turn_tone(
        reviewer varchar,record_id varchar,text_sha256 varchar,rating integer check(rating between 0 and 2),
        primary key(reviewer,record_id,text_sha256))"""


def panel(db, keys, seed, limit=100):
    """Choose complete 5–8 turn dialogs, balancing lengths without inspecting tone or change."""
    words = keys.index("ru_words")
    imper = keys.index("cnt_verb_impr")
    return db.execute(
        """with turns as (
        select m.dialog_id,m.dialog_total_turns as length,m.turn_index,m.record_id,m.text_raw,
        p.amounts[list_position(p.indices,?)] words, coalesce(p.amounts[list_position(p.indices,?)],0) imper
        from selected m join prepared_author p using(message_id) where m.dialog_total_turns between 5 and 8),
        ready as (select dialog_id,length,sha256(?||dialog_id) draw from turns group by all
        having count(distinct turn_index)=length and count_if(words>=?)=length and max(strlen(text_raw))<32767),
        ranked as (select *,row_number() over(partition by length order by draw,dialog_id) rn from ready),
        chosen as (select * from ranked order by rn,length,draw,dialog_id limit ?)
        select turn.dialog_id,turn.length,turn.turn_index,turn.record_id,turn.text_raw,turn.words,turn.imper
        from turns turn join chosen c using(dialog_id) order by c.rn,c.length,c.draw,c.dialog_id,turn.turn_index""",
        [words, imper, f"H4/{seed}/", MIN_WORDS, limit],
    ).fetchall()


def identity(records):
    return sha256(
        json.dumps(
            [(r[3], sha256(r[4].encode()).hexdigest()) for r in records], ensure_ascii=False
        ).encode()
    ).hexdigest()


def save_answers(db, name, accepted):
    if name.strip().casefold() == "agent-test":
        raise ValueError("Тестовая книга агента не является человеческой разметкой")
    db.execute(TONE_DDL)
    if accepted:
        db.execute("begin")
        try:
            db.executemany(
                "insert or replace into s04_annotation.human_turn_tone values (?,?,?,?)", accepted
            )
            db.commit()
        except BaseException:
            db.rollback()
            raise
    # A cleared cell means "undecided" for this run. Retain prior database entries
    # without filling gaps in the current expert workbook from those entries.
    return name, {rid: score for _, rid, _, score in accepted}


ACTS = {
    "command": {"command", "order"},
    "request": {"request"},
    "other": {"question", "statement", "assessment"},
}


def categories(acts):
    """Three presence flags. A turn can contain multiple acts without changing their labels."""
    return {feature: int(bool(set(acts) & accepted)) for feature, accepted in ACTS.items()}


def series(rows, selected_ids):
    from itertools import groupby

    out = []
    for dialog, group in groupby(rows, key=lambda r: r[0]):
        turns = list(group)
        if (
            len(turns) < 5
            or len(turns) != turns[0][1]
            or [r[2] for r in turns] != list(range(1, len(turns) + 1))
        ):
            raise ValueError("Нужен полный диалог в исходном порядке")
        flags = [categories(r[3]) for r in turns]
        if not all(any(row.values()) for row in flags):
            raise ValueError("Ход без распознанного речевого акта")
        for feature in ACTS:
            values = [r[feature] for r in flags]
            out.append(
                dict(
                    dialog_id=dialog,
                    feature=feature,
                    in_K=dialog in selected_ids,
                    active_turns=sum(values),
                    trajectory=values,
                )
            )
    return out


def agent_panel(db, seed, limit, workers):
    """Keep the main H2/H5 cursor intact. The agent supplies both authorship and speech acts."""
    if limit < 1:
        raise ValueError("K должно быть положительным")
    eligible = [
        r[0]
        for r in db.sql("""select m.dialog_id from selected m
        join s04_annotation.agent a using(message_id)
        where m.eligible and a.cleaning_error is false and m.dialog_total_turns>=5
        group by m.dialog_id having count(distinct m.turn_index)=max(m.dialog_total_turns)""").fetchall()
    ]
    if not eligible:
        return [], [], 0
    ctrl = db.cursor()
    try:
        ctrl.execute("create temp table elig_dialogs as select unnest(?::varchar[]) dialog_id", [eligible])
        ctrl.execute("""create temp view selected as from s02_cleaning.messages
            semi join elig_dialogs using(dialog_id)""")
        keys = bio_counts.prepare(
            ctrl, ["cnt_verb_impr"], workers=workers, source="agent", russian_only=True
        )
        ctrl.execute(
            """create temp table h4_complete as with acts as (
            select s.message_id,list(distinct s.speech_act order by s.speech_act) as kinds
            from s04_annotation.agent_spans s semi join prepared_author using(message_id)
            anti join s04_annotation.agent_withheld using(message_id,ordinal)
            where s.role='user' group by s.message_id),
            ready as (select m.message_id,m.dialog_id,m.dialog_total_turns as n,m.turn_index,kinds
            from selected m join prepared_author p using(message_id) join acts using(message_id)
            where p.amounts[list_position(p.indices,?)]>=? and list_has_any(kinds,?))
            select * from ready qualify count(*) over(partition by dialog_id)=n""",
            [keys.index("ru_words"), MIN_WORDS, sorted(set.union(*ACTS.values()))],
        )
        ctrl.execute(
            """delete from prepared_author where message_id not in (select message_id from h4_complete)"""
        )
        records = panel(ctrl, keys, seed, limit)
        cursor = ctrl.execute(
            "select dialog_id,n,turn_index,kinds from h4_complete order by dialog_id,turn_index"
        )

        def stream():
            while batch := cursor.fetchmany(1024):
                yield from batch

        results = series(stream(), {r[0] for r in records})
        return records, results, len(eligible)
    finally:
        ctrl.close()


def run(db, root, seed=1049, limit=100, workers=1, *, book=None, current_answers=None):
    from . import review_book

    if type(limit) is not int or limit < 1:
        raise ValueError("K должно быть положительным целым")
    # The book has a fixed capacity. K controls only the prefix used in this run.
    original, oscillations, available = agent_panel(db, seed, max(100, limit), workers)
    ids = set(list(dict.fromkeys(r[0] for r in original))[:limit])
    records = [r for r in original if r[0] in ids]
    agent = agent_reference(db, records, seed=seed)

    def stamp(rows, annotations):
        return sha256(
            json.dumps([identity(rows), annotations["agent_labels"]], ensure_ascii=False).encode()
        ).hexdigest()

    digest = stamp(records, agent)
    root = Path(root)
    path = Path(book) if book else root / "диалоги_K.xlsx"
    if book and records and not path.is_file():
        raise FileNotFoundError(
            f"Книга человека не найдена: {path}. Пустой шаблон по заданному пути не создаётся."
        )
    if records:
        whole = agent if len(original) == len(records) else agent_reference(db, original, seed=seed)
        full_digest = stamp(original, whole)
        if not book and path.exists() and not review_book.matches_prefix(path, original):
            path = root / full_digest[:16] / path.name
        if not path.exists():
            review_book.workbook(path, original, identifier=full_digest)
        elif not review_book.matches_prefix(path, original):
            raise ValueError(f"Состав панели не совпадает с существующей книгой {path}")
        name, accepted = review_book.answers(path, records)
        test_book = name.casefold() == "agent-test" or path.name.startswith("test_")
        if test_book:
            name, accepted = "", []
        name, labels = save_answers(db, name, accepted)
        if current_answers is not None:
            current_answers.update({rid: (name, score) for rid, score in labels.items()})
    else:
        name, labels = "", {}
        path = None
    out = dict(agent, agent_oscillations=oscillations)
    out["panel"] = [
        dict(
            dialog_id=d,
            length=l,
            turn=t,
            record_id=r,
            ru_words=n,
            imperatives=i,
            text_sha256=sha256(raw.encode()).hexdigest(),
        )
        for d, l, t, r, raw, n, i in records
    ]
    ratings_hash = sha256(
        json.dumps([name, sorted(labels.items())], ensure_ascii=False).encode()
    ).hexdigest()
    params = dict(panel_sha256=digest, ratings_sha256=ratings_hash, K=limit, eligible_long=available)
    return out, path, params


def act_rating(acts):
    """Tone rating of one turn from the agent's speech acts: 0 request, 1 other, 2 command, None if unclear."""
    types = set(acts)
    request = "request" in types
    command = bool(types & {"order", "command"})
    if command and request:
        return None
    if command:
        return 2
    if request:
        return 0
    if types and types.issubset({"question", "statement", "assessment"}):
        return 1
    return None


def agent_reference(db, records, *, seed=1049):
    """Ordinal encoding of the agent's act type, separate from human tone judgements."""
    ids = [r[3] for r in records]
    spans = db.execute(
        """select m.record_id,list(distinct s.speech_act order by s.speech_act)
        from selected m join s04_annotation.agent_spans s using(message_id)
        anti join s04_annotation.agent_withheld w using(message_id,ordinal)
        where m.record_id=any(?) and s.role='user' group by m.record_id""",
        [ids],
    ).fetchall()
    labels = {}
    for rid, acts in spans:
        rating = act_rating(acts)
        if rating is not None:
            labels[rid] = rating
    flags = {rid: categories(acts) for rid, acts in spans}
    results = {}
    results["labels"] = [
        dict(record_id=rid, acts=acts, rating=labels.get(rid), **flags[rid]) for rid, acts in sorted(spans)
    ]
    return {"agent_" + key: value for key, value in results.items()}
