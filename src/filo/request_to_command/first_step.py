"""The size of the first change in the mean profile of a fixed dialogue panel."""


def funnel(db, ids, subset=False):
    """Count each original dialogue once. Subsamples start after admission."""
    if len(set(ids)) != len(ids):
        raise ValueError("Повтор идентификатора в панели H4")
    rows = []
    if not subset:
        original = db.sql("""select source_release, sum(dialogs) from s01_sources.ru_lengths
                             where reason='canonical' group by 1""").fetchall()
        rows.append(("Русские диалоги без дублей", dict(original)))
    admitted = db.sql("""select source_release, count(*), count(*) filter(eligible_turns>=2)
                           from s02_cleaning.dialogs semi join selected_dialogs using(dialog_id)
                           where eligible_turns>0 group by 1""").fetchall()
    rows.extend(
        [
            (
                "Допущено в выборку" if subset else "Хотя бы один пригодный ход",
                {s: n for s, n, _ in admitted},
            ),
            ("Не меньше двух пригодных ходов", {s: n for s, _, n in admitted}),
        ]
    )
    selected = db.execute(
        """select source_release, count(*)
                             from s02_cleaning.dialogs semi join selected_dialogs using(dialog_id)
                             where dialog_id in (select unnest(?::varchar[]))
                             and dialog_total_turns>=5 and eligible_turns=dialog_total_turns
                             group by 1""",
        [ids],
    ).fetchall()
    if sum(r[1] for r in selected) != len(ids):
        raise ValueError("Панель H4 содержит диалоги с пропусками")
    rows.append(("Все ходы пригодны, исходная длина ≥ 5", {r[0]: r[1] for r in selected}))
    out = []
    for label, counts in rows:
        if set(counts) - {"wildchat", "arena_100k", "arena_140k"}:
            raise ValueError("Неизвестный источник диалогов")
        wc, arena = counts.get("wildchat", 0), counts.get("arena_100k", 0) + counts.get("arena_140k", 0)
        out.append(dict(stage=label, wildchat=wc, arena=arena, total=wc + arena))
    return out


def bins(last):
    """The first four original turns, then intervals ending at powers of two."""
    left = 1
    while left <= last:
        end = left if left <= 4 else min(last, 2 * (left - 1))
        yield left, end
        left = end + 1
