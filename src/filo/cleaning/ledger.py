"""Plain tables for the notebook: what cleaning removed and kept, and which template groups were set aside."""

from pathlib import Path

import pandas as pd

ORDER = {"keep": 0, "drop": 1, "review": 2, "exclude": 3}
DECISION = {"keep": "оставлено", "drop": "удалено", "review": "отложено", "exclude": "исключено"}


def release_counts(db):
    return db.sql("""select source_release,sum(messages)::bigint as received,
        sum(messages) filter(reason='language')::bigint as no_ru,
        sum(messages) filter(reason!='language')::bigint as ru,
        coalesce(sum(messages) filter(reason not in ('language','canonical')),0)::bigint as removed,
        sum(messages) filter(reason='canonical')::bigint as before_cleaning,
        sum(dialogs) filter(reason='canonical')::bigint as dialogs
        from s01_sources.flow group by all order by 1""").df()


def cleaned_counts(db):
    return db.sql("""with retained as (
        select source_release,count(*) retained,countif(status='review')::bigint waiting,
            countif(status='keep' and not eligible)::bigint greetings,countif(eligible)::bigint admitted,
            count(distinct dialog_id) filter(eligible) admitted_dialogs
        from s02_cleaning.messages group by 1)
        select source_release,messages as before_cleaning,messages-retained as removed,retained,
               waiting,greetings,admitted,admitted_dialogs
        from s01_sources.flow join retained using(source_release) where reason='canonical' order by 1""").df()


def audit_files(db, root, m):
    """One review file per disjoint cleaning decision, without annotation joins."""
    from filo.annotation.samples import table

    root = Path(root)
    maximum, seed = db.sql("select m,seed from s02_cleaning.parameters").fetchone()
    if type(m) is not int or not 1 <= m <= maximum:
        raise ValueError(f"В снимке M от 1 до {maximum}. Для большего M включите REBUILD_FROM_RAW.")
    result = []

    def sample(stage, status, reason, n, query, params):
        if not reason.replace("_", "").isalnum() or status not in ORDER:
            raise ValueError((reason, status))
        path = root / stage / status / (reason + ".csv")
        rows = db.execute(query, params)
        fields = [k[0] for k in rows.description]
        values = rows.fetchall()
        if len(values) != min(m, n):
            raise ValueError(f"{reason} · в выборке {len(values)}, ожидалось {min(m, n)}")
        table(path, fields, values)
        result.append(
            dict(stage=stage, status=status, reason=reason, n=n, M=m, shown=len(values), file=str(path))
        )

    for release, reason, n in db.sql("""select source_release,reason,dialogs from s01_sources.flow
            where reason!='canonical' and dialogs>0 order by all""").fetchall():
        sample(
            "01_source",
            "drop",
            release + "_" + reason,
            n,
            "select * from s01_sources.audit where source_release=? and reason=? and draw<=? order by draw",
            [release, reason, m],
        )
        result[-1]["messages"] = db.execute(
            "select messages from s01_sources.flow where source_release=? and reason=?", [release, reason]
        ).fetchone()[0]

    for status, reason, n in db.sql(
        "select status,reason,n from s02_cleaning.balance where status<>'keep' order by all"
    ).fetchall():
        sample(
            "02_cleaning",
            status,
            reason,
            n,
            "select * from s02_cleaning.audit where status=? and reason=? and draw<=? order by draw",
            [status, reason, m],
        )
    for eligible, reason, n in db.sql("""select eligible,reason,count(*) from s02_cleaning.messages
            where status='keep' group by all order by all""").fetchall():
        sample(
            "02_cleaning",
            "keep" if eligible else "exclude",
            reason if eligible else "single_" + reason,
            n,
            """select record_id,dialog_id,turn_index,dialog_total_turns,source_release,language,text_raw,status,reason,eligible
            from s02_cleaning.messages where status='keep' and eligible=? and reason=?
            order by sha256(?||record_id),record_id limit ?""",
            [eligible, reason, seed, m],
        )
    frame = pd.DataFrame(result)
    if "messages" not in frame:
        frame["messages"] = frame.n
    frame["messages"] = frame.messages.fillna(frame.n).astype(int)
    if (
        frame.loc[frame.stage == "02_cleaning", "messages"].sum()
        != db.sql("select sum(n) from s02_cleaning.balance").fetchone()[0]
    ):
        raise ValueError("Баланс очистки не сошёлся")
    index = frame.copy()
    index["file"] = [str(Path(x).relative_to(root)) for x in frame.file]
    index.to_csv(root / "index.csv", index=False)
    return frame


def quartile_bounds(frequencies):
    """Discrete quartiles weighted by the number of original multi-turn dialogues."""
    items = sorted((length, n) for length, n in frequencies if length > 1 and n)
    size = sum(n for _, n in items)
    bounds = []
    running = 0
    for length, n in items:
        running += n
        while len(bounds) < 3 and running * 4 >= (len(bounds) + 1) * size:
            bounds.append(int(length))
    return tuple(bounds)


def length_group(turns, bounds):
    if turns == 1:
        return "Один ход"
    if turns < 1:
        return "Пустой"
    return "Q" + str(1 + sum(turns > cutoff for cutoff in bounds))


def counting_units(db, lengths):
    """Cross-check the dialogue ledger against individual user turns and the source census."""
    raw, original, turns, original_turns = db.sql("""
        select sum(dialogs), sum(dialogs) filter(reason='canonical'),
               sum(messages), sum(messages) filter(reason='canonical')
        from s01_sources.flow where reason!='language'""").fetchone()
    retained, admitted, multiple, messages, eligible = db.sql("""
        with by_dialog as (
            select dialog_id, count(*) as n, countif(eligible) as k
            from s02_cleaning.messages group by dialog_id
        )
        select count(*), countif(k>0), countif(k>=2), coalesce(sum(n),0), coalesce(sum(k),0)
        from by_dialog""").fetchone()
    total = lengths[-1]
    if (raw, original, retained, admitted, multiple) != tuple(
        total[k] for k in ("tagged", "original", "retained", "admitted", "multiple")
    ):
        raise ValueError("Число диалогов по исходным записям и сообщениям не совпало со сводкой по длине")
    return [
        dict(unit="Диалоги", tagged=raw, original=original, retained=retained, admitted=admitted),
        dict(
            unit="Сообщения пользователя",
            tagged=turns,
            original=original_turns,
            retained=messages,
            admitted=eligible,
        ),
    ]


def length_flow(db):
    """Reconcile raw RU, canonical and retained conversations using one frozen grouping."""
    source = db.sql("""select dialog_total_turns,sum(dialogs)::bigint as tagged,
          sum(if(reason='canonical',dialogs,0))::bigint as original
        from s01_sources.ru_lengths group by 1 order by 1""").fetchall()
    bounds = quartile_bounds((length, n) for length, _, n in source)
    retained = db.sql("""select dialog_total_turns,count(*) as kept,
          count(*) filter(eligible_turns>0) as admitted,count(*) filter(eligible_turns>=2) as multiple
        from s02_cleaning.dialogs group by 1""").fetchall()
    counts = {length: (kept, admitted, multiple) for length, kept, admitted, multiple in retained}
    rows = {}
    for length, tagged, original in source:
        group = length_group(length, bounds)
        values = counts.pop(length, (0, 0, 0))
        if not tagged >= original >= values[0] >= values[1] >= values[2]:
            raise ValueError(f"Нарушен баланс диалогов длины {length}")
        row = rows.setdefault(
            group,
            dict(
                group=group, lo=length, hi=length, tagged=0, original=0, retained=0, admitted=0, multiple=0
            ),
        )
        row["hi"] = length
        for name, value in zip(
            ("tagged", "original", "retained", "admitted", "multiple"), (tagged, original, *values)
        ):
            row[name] += value
    if counts:
        raise ValueError("В очищенном корпусе есть неизвестные исходные длины")
    total = dict(group="Всего", lo=None, hi=None)
    for name in ("tagged", "original", "retained", "admitted", "multiple"):
        total[name] = sum(r[name] for r in rows.values())
    for row in [*rows.values(), total]:
        lo, hi = row.pop("lo"), row.pop("hi")
        row["turns"] = "—" if lo is None else str(lo) if lo == hi else f"{lo}–{hi}"
        row["deleted"] = row["original"] - row["retained"]
        row["excluded"] = row["retained"] - row["admitted"]
        row["share"] = 100 * row["admitted"] / row["original"] if row["original"] else None
    return bounds, [*rows.values(), total]
