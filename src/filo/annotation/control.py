"""Blind, extensible review and interchangeable validation panels."""

import csv
from copy import copy
from html import escape
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import pyarrow as pa
from openpyxl import load_workbook

from . import forms, marker, workbook
from .h1 import annotation, colours


def extend(path, records):
    """Retain all previously entered colours, flags and comments in a new file."""
    path = Path(path)
    reply = workbook.answers(path)
    size = len(reply["pending"]) + len(reply["records"])
    if size >= len(records):
        return path
    workbook.answers(path, expected=records[:size])
    original_path = path
    # Continue the most recent extension even if the notebook still points to the base file.
    for candidate in path.parent.glob(path.stem + "_*.xlsx"):
        suffix = candidate.stem[len(path.stem) + 1 :]
        if suffix.isdigit() and size < int(suffix) < len(records):
            workbook.answers(candidate, expected=records[: int(suffix)])
            original_path = candidate
            size = int(suffix)
    dest = path.with_name(f"{path.stem}_{len(records)}.xlsx")
    if not dest.exists():
        with TemporaryDirectory() as tmp:
            fresh = load_workbook(marker.workbook(Path(tmp) / "blank.xlsx", records), rich_text=True)
            original = load_workbook(original_path, rich_text=True)
            fresh["Инструкция"]["B3"].value = original["Инструкция"]["B3"].value
            for row in original["Разметка"].iter_rows(min_row=2, min_col=2, max_col=5):
                for cell in row:
                    target = fresh["Разметка"][cell.coordinate]
                    target.value = copy(cell.value)
                    target.font = copy(cell.font)
                    target.comment = copy(cell.comment)
            workbook.save_new_workbook(fresh, dest)
    workbook.answers(dest, expected=records)
    return dest


def panel_answers(path, draw):
    """Reject a different draw before importing even the confirmed subset of a book."""
    reply = workbook.answers(path, n=len(draw))
    ids = {row["record_id"] for row in reply["records"]}
    ids.update(rid for _, rid in reply["pending"])
    if ids != {row["record_id"] for row in draw}:
        raise ValueError("Другая панель в книге. Проверьте выборку и SEED.")
    return reply


def csv_records(path):
    current = None
    with Path(path).open(encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream):
            if row["record_id"] and (not current or current["record_id"] != row["record_id"]):
                if current:
                    yield current
                current = dict(
                    record_id=row["record_id"],
                    sha=row["sha256"],
                    spans=[],
                    fragments=[],
                    cleaning_error=row.get("cleaning_error", "").lower() in ("true", "1"),
                )
            if not current:
                raise ValueError("У первого интервала отсутствует ID")
            if current["cleaning_error"]:
                continue
            a, b, role = int(row["char_start"]), int(row["char_end"]), row["role"]
            if role == "user" and row.get("include_user", "").lower() in ("false", "0"):
                raise ValueError("В файле есть отозванный интервал речи пользователя")
            current["spans"].append((a, b, role))
            current["fragments"].append(row["fragment"])
        if current:
            yield current


def read_panel(db, path, *, restrict=None):
    """Read verified intervals without ever importing an external file as a human answer."""
    path = Path(path)
    if path.suffix.lower() == ".xlsx":
        records = workbook.answers(path)["records"]
    else:
        records = csv_records(path)
    rows = {}
    for r in records:
        key = r["record_id"]
        if r["cleaning_error"] or (restrict is not None and key not in restrict):
            continue
        if key in rows:
            raise ValueError(f"Повтор ID в проверке {key}")
        rows[key] = r
    if not rows:
        raise ValueError(f"Нет пригодной разметки в {path}")
    db.register("panel_keys", pa.table({"record_id": list(rows)}))
    found = db.execute("""select m.message_id,m.record_id,m.dialog_id,m.text_raw,sha256(m.text_raw)
        from selected m semi join panel_keys using(record_id) where eligible order by message_id""").fetchall()
    if len(found) != len(rows):
        raise ValueError("В проверочной выборке есть ID вне текущего корпуса")
    panel = []
    for mid, key, dialog, raw, digest in found:
        record = rows[key]
        spans = record["spans"]
        if record["sha"] != digest or (
            "fragments" in record and record["fragments"] != [raw[a:b] for a, b, _ in spans]
        ):
            raise ValueError(f"Исходный текст и контроль расходятся {key}")
        # The interval export may leave whitespace uncoloured. It never votes.
        if "fragments" in record:
            filled = []
            for a, b, role in spans:
                if not (0 <= a < b <= len(raw)):
                    raise ValueError(f"Неверные границы интервала {key}")
                prev = filled[-1][1] if filled else 0
                if a != prev and not raw[prev:a].isspace():
                    raise ValueError(f"Перекрытие или пропуск текста {key}")
                if filled:
                    filled[-1] = (filled[-1][0], a, filled[-1][2])
                filled.append((a if filled else 0, b, role))
            spans = filled
            if spans and raw[spans[-1][1] :].isspace():
                spans[-1] = (spans[-1][0], len(raw), spans[-1][2])
        forms.validate_spans(raw, spans)
        panel.append(dict(mid=mid, dialog=dialog, raw=raw, digest=digest, target=spans))
    return panel


def metrics(pairs):
    matches, total, tp, fp, fn, tn = [], 0, 0, 0, 0, 0
    for raw, target, predicted in pairs:
        valid = np.fromiter((not c.isspace() for c in raw), bool, len(raw))
        a, b = colours(raw, target)[valid], colours(raw, predicted)[valid]
        if not len(a):
            continue
        matches.append(float(np.mean(a == b)))
        total += len(a)
        tp += int(((a == 0) & (b == 0)).sum())
        fp += int(((a != 0) & (b == 0)).sum())
        fn += int(((a == 0) & (b != 0)).sum())
        tn += int(((a != 0) & (b != 0)).sum())
    denom = ((tp + fp) * (tp + fn) * (tn + fp) * (tn + fn)) ** 0.5
    return dict(
        n=len(matches),
        valid_chars=total,
        accuracy=100 * float(np.mean(matches)) if matches else None,
        exact=sum(x == 1 for x in matches),
        user_f1=200 * tp / (2 * tp + fp + fn) if tp + fp + fn else None,
        jaccard=100 * tp / (tp + fp + fn) if tp + fp + fn else None,
        mcc=(tp * tn - fp * fn) / denom if denom else None,
    )


def compare(db, panel):
    direct = {}
    for method in ("bio", "agent"):
        pairs = []
        for row in panel:
            spans = annotation(db, row["mid"], row["raw"], method)
            if spans:
                pairs.append((row["raw"], row["target"], spans))
        direct[method] = metrics(pairs)
    return direct


def choose(direct, source, n, coverage):
    if source == "auto":
        eligible = [k for k, v in direct.items() if v["n"] == n and coverage[k]]
        if not eligible:
            raise ValueError("Нет полной разметки на общей выборке")
        return min(eligible, key=lambda k: (-direct[k]["accuracy"], k))
    if source not in ("bio", "agent", "human"):
        raise ValueError(source)
    return source


def example(panel):
    palette = {"user": "#ffd6cf", "context": "#c4e3ff", "other": "#e2e2e2"}
    mixed = [r for r in panel if {role for _, _, role in r["target"]} == {"user", "context"}]
    row = min(mixed or panel, key=lambda r: len(r["raw"]))
    return (
        '<div style="white-space:pre-wrap;color:#1b2834">'
        + "".join(
            f'<mark style="background:{palette[k]};color:#152636">{escape(row["raw"][a:b])}</mark>'
            for a, b, k in row["target"]
        )
        + "</div>"
    )


def proxy_file(db, folder, records, seed):
    """Reuse the issued CSV if it covers the same draw, else issue a separate interval export."""
    from .samples import interval_table

    path = Path(folder) / "агент_N.csv"
    ids = {r["record_id"] for r in records}
    if path.exists() and ids <= {r["record_id"] for r in csv_records(path)}:
        return path
    from hashlib import sha256

    key = sha256("\n".join(sorted(ids)).encode()).hexdigest()[:12]
    path = path.with_name(f"агент_{len(records)}_{seed}_{key}.csv")
    if not path.exists():
        db.register("proxy_ids", pa.table({"record_id": sorted(ids)}))
        result = db.execute("""select message_id,m.record_id,m.source_release,m.dialog_id,m.turn_index,m.dialog_total_turns,
            sha256(m.text_raw) as sha256, m.text_raw,a.method,s.ordinal,s.char_start,s.char_end,s.role,
            substring(m.text_raw,s.char_start+1,s.char_end-s.char_start) as fragment,a.cleaning_error,
            s.role='user' and w.ordinal is null as include_user
            from selected m join s04_annotation.agent a using(message_id)
            join s04_annotation.agent_spans s using(message_id)
            left join s04_annotation.agent_withheld w using(message_id,ordinal)
            semi join proxy_ids using(record_id) order by message_id,s.ordinal""")
        interval_table(path, [c[0] for c in result.description], result.fetchall())
    return path


def coverage(db):
    return db.sql("""with population as (select m.message_id,m.record_id,sha256(text_raw) digest
        from selected m where eligible)
        select 'bio' as method,count(*)::bigint as marked,count(*)::bigint as usable from population join s02_cleaning.bio using(message_id)
        union all select 'agent',count(*),count(*) filter(cleaning_error=false)
            from population join s04_annotation.agent using(message_id)
        union all select 'human',count(*),count(*) filter(not cleaning_error) from population
            join s04_annotation.human_messages using(record_id) where digest=text_sha256""").df()


def human_book(db, path, draw):
    """Восстановить только подтверждённые ответы. Существующую книгу сохраняем."""
    path = Path(path)
    if path.exists():
        return extend(path, draw)
    path.parent.mkdir(parents=True, exist_ok=True)
    rows = db.sql("""select record_id,reviewer,text_sha256,cleaning_error,
             list(row(char_start,char_end,role) order by ordinal)
             from s04_annotation.human_messages join s04_annotation.human_spans using(record_id)
             group by all""").fetchall()
    answers = {key: (digest, error, spans) for key, _, digest, error, spans in rows}
    if len({r[1] for r in rows}) > 1:
        raise ValueError("Для нескольких разметчиков нужны отдельные книги")
    colors = {"user": marker.RED, "context": marker.BLUE, "other": marker.GREEN}
    with TemporaryDirectory() as tmp:
        blank = marker.workbook(Path(tmp) / "blank.xlsx", draw)
        book = load_workbook(blank, rich_text=True)
        if rows:
            book["Инструкция"]["B3"] = rows[0][1]
        for row in book["Разметка"].iter_rows(min_row=2):
            key = row[5].value
            if key not in answers:
                continue
            digest, error, spans = answers[key]
            if digest != row[8].value:
                raise ValueError("Изменился текст " + key)
            start = row[7].value
            text = row[1].value
            end = start + len(text)
            if start == 0:
                row[2].value, row[3].value = 1, int(error)
            row[1].value = marker._example(
                *[
                    (colors[role], text[max(0, a - start) : b - start])
                    for a, b, role in spans
                    if b > start and a < end
                ]
            )
        return workbook.save_new_workbook(book, path)


def cleaning_quality(draw, reply):
    """Доля ошибок очистки среди проверенных сообщений. Интервал Уилсона."""
    from scipy.stats import binomtest

    mixed = {r["record_id"]: r["mixed"] for r in draw}
    result = []
    for label, group in [("С контекстом", True), ("Без контекста", False), ("Вся панель", None)]:
        items = [r for r in reply["records"] if group is None or mixed[r["record_id"]] == group]
        n = len(items)
        errors = sum(r["cleaning_error"] for r in items)
        lo, hi = binomtest(errors, n).proportion_ci(method="wilson") if n else (None, None)
        result.append(
            dict(
                group=label,
                drawn=sum(group is None or v == group for v in mixed.values()),
                n=n,
                errors=errors,
                usable=n - errors,
                quality=100 * (n - errors) / n if n else None,
                error_rate=100 * errors / n if n else None,
                low=100 * lo if n else None,
                high=100 * hi if n else None,
            )
        )
    return result
