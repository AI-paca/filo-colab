"""Editable spreadsheet for the same review protocol as the offline HTML form."""

import os
import re
import tempfile
import zipfile
from datetime import datetime
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.styles import Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation


def _preview(text):
    if len(text.encode("utf-16-le")) // 2 > 32767:
        text = text[:15000] + " […]"
    return ILLEGAL_CHARACTERS_RE.sub("�", text)


def workbook(path, records):
    path = Path(path)
    if path.exists():
        return path  # The reviewer may have saved changes.
    book = Workbook()
    book.properties.created = datetime(2000, 1, 1)
    msgs = book.active
    msgs.title = "Сообщения"
    spans = book.create_sheet("Интервалы")
    guide = book.create_sheet("Инструкция")
    guide.append(["Заполните имя разметчика в B2, проверьте роли и флаг очистки."])
    guide.append(["Разметчик", ""])
    guide.append(["Чтобы принять сообщение, задайте confirmed=1 и cleaning_error=0 или 1."])
    guide.append(["Границы — позиции символов в исходном тексте, начало включается, конец исключается."])
    guide.append(
        ["Роли: user — промпт, context — вставка, other — другое. Строки интервалов можно добавлять."]
    )
    guide.append(
        [
            "Длинные тексты показаны как выдержки. HTML-форма и panel_index.csv содержат полный исходный текст."
        ]
    )
    msgs.append(["record_id", "sha256", "prefill", "cleaning_error", "confirmed", "text_raw"])
    spans.append(["record_id", "char_start", "char_end", "role", "fragment"])
    for row in records:
        raw = row["text"]
        preview = _preview(raw)
        msgs.append(
            [
                row["record_id"],
                row["sha"],
                row["prefill"],
                int(row["cleaning_error"]) if row["cleaning_error"] is not None else None,
                0,
                preview,
            ]
        )
        msgs.cell(msgs.max_row, 6).data_type = "s"
        for a, b, role in row["spans"]:
            spans.append([row["record_id"], a, b, role, _preview(raw[a:b][:15000])])
            spans.cell(spans.max_row, 5).data_type = "s"
    for sheet, widths in [(msgs, [54, 20, 16, 20, 16, 100]), (spans, [54, 15, 15, 15, 100])]:
        sheet.freeze_panes = "B2"
        sheet.auto_filter.ref = sheet.dimensions
        from openpyxl.utils import get_column_letter

        for i, w in enumerate(widths, 1):
            sheet.column_dimensions[get_column_letter(i)].width = w
        for cell in sheet[1]:
            cell.font = Font(bold=True, color="FFFFFF")
            cell.fill = PatternFill("solid", fgColor="305576")
    for sheet, area, choices in [
        (msgs, "D2:E1048576", "0,1"),
        (spans, "D2:D1048576", "user,context,other"),
    ]:
        rule = DataValidation(
            type="list", formula1='"' + choices + '"', allow_blank=True, showErrorMessage=True
        )
        sheet.add_data_validation(rule)
        rule.add(area)
    return save_new_workbook(book, path)


def save_new_workbook(book, path):
    """Install a deterministic workbook without overwriting a reviewer's edits."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(dir=path.parent, suffix=".xlsx")
    os.close(fd)
    try:
        book.save(name)
        # ZIP member times and the writer's modification date otherwise change on every export.
        with zipfile.ZipFile(name) as original:
            contents = {k: original.read(k) for k in original.namelist()}
        contents["docProps/core.xml"] = re.sub(
            rb"(<dcterms:modified[^>]*>)[^<]+", rb"\g<1>2000-01-01T00:00:00Z", contents["docProps/core.xml"]
        )
        with zipfile.ZipFile(name, "w") as archive:
            for member, body in contents.items():
                info = zipfile.ZipInfo(member, date_time=(2000, 1, 1, 0, 0, 0))
                archive.writestr(info, body, compress_type=zipfile.ZIP_DEFLATED)
        try:
            os.link(name, path)
        except FileExistsError:
            pass
    finally:
        Path(name).unlink(missing_ok=True)
    return path


def answers(path, *, n=None, expected=None):
    """Take the first n messages before checking confirmation, never the first n replies."""
    from collections import defaultdict

    if n is not None and (type(n) is not int or n < 1):
        raise ValueError("N должно быть положительным целым")
    book = load_workbook(path, rich_text=True, data_only=False)
    try:
        if "Разметка" in book.sheetnames:
            from . import marker

            return marker.answers(book, n, expected)
        reviewer = str(book["Инструкция"]["B2"].value or "").strip()
        messages = list(book["Сообщения"].values)[1:]
        if expected is not None:
            actual = [(row[0], row[1], row[5]) for row in messages]
            target = [(r["record_id"], r["sha"], _preview(r["text"])) for r in expected]
            if actual != target:
                raise ValueError(
                    f"Другая панель или изменён исходный текст в книге {path}. "
                    "Для нового состава выберите отдельную папку. Книга сохранена без изменений."
                )
        if n is not None and len(messages) < n:
            raise ValueError("В рабочей книге меньше сообщений, чем задано N")
        messages = messages[:n]
        ids = {row[0] for row in messages}
        if len(ids) != len(messages) or None in ids:
            raise ValueError("Пропущенный или повторный ID в книге")
        spans = defaultdict(list)
        for rid, a, b, role, *_ in book["Интервалы"].values:
            if rid in ids:
                spans[rid].append([a, b, role])
        records = []
        for rid, sha, prefill, error, confirmed, *_ in messages:
            if confirmed in (True, 1, "1"):
                if error not in (True, False, 0, 1, "0", "1"):
                    raise ValueError("Проверьте cleaning_error для " + rid)
                records.append(
                    dict(
                        record_id=rid,
                        sha=sha,
                        confirmed=True,
                        cleaning_error=bool(int(error)),
                        spans=sorted(spans[rid], key=lambda row: row[0]),
                    )
                )
        return dict(reviewer=reviewer, records=records)
    finally:
        book.close()
