"""Shared layout for the two independent, blind review forms."""

from datetime import datetime

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

NAVY, TEAL, GOLD, PALE = "1B365D", "0F6B66", "FFF3C4", "F7FAFC"


def _style(cell, background, *, color=NAVY, bold=False, left=True, first=False, vertical="center"):
    cell.fill = PatternFill("solid", fgColor="FF" + background)
    cell.font = Font(name="Calibri", size=11, color="FF" + color, bold=bold)
    cell.alignment = Alignment(
        vertical=vertical, horizontal="left" if left else "center", wrap_text=True, indent=int(left)
    )
    if first:
        cell.border = Border(top=Side(style="thin", color="A8BBCD"))


def guide_row(guide, values, height=36, *, header=False):
    guide.append(values)
    i = guide.max_row
    guide.row_dimensions[i].height = height
    for j, cell in enumerate(guide[i][: len(values)], 1):
        background = NAVY if header else PALE if i % 2 else "FFFFFF"
        if cell.coordinate == "B3":
            background = GOLD
        _style(
            cell,
            background,
            color="FFFFFF" if header else NAVY,
            bold=header or j == 1,
            left=j not in (3, 4),
        )


def new_book(title, reviewer, instructions, name, headings, widths, editable, frozen):
    book = Workbook()
    book.properties.created = datetime(2000, 1, 1)
    guide = book.active
    guide.title = "Инструкция"
    guide.sheet_view.showGridLines = False
    guide.sheet_view.zoomScale = 85
    for j, width in enumerate((28, 76, 14, 18, 38), 1):
        guide.column_dimensions[get_column_letter(j)].width = width
    guide_row(guide, [title], 38, header=True)
    guide.merge_cells("A1:E1")
    guide_row(guide, [""], 8)
    guide_row(guide, [reviewer + " (имя или ID)", None])
    guide_row(guide, [""], 8)
    for caption, text in instructions:
        guide_row(guide, [caption, text], 42)
        guide.merge_cells(start_row=guide.max_row, start_column=2, end_row=guide.max_row, end_column=5)
    guide_row(guide, [""], 10)

    sheet = book.create_sheet(name)
    sheet.sheet_view.showGridLines = False
    sheet.sheet_view.zoomScale = 85
    sheet.freeze_panes = frozen
    sheet.append(headings)
    sheet.row_dimensions[1].height = 44
    for j, width in enumerate(widths, 1):
        col = sheet.column_dimensions[get_column_letter(j)]
        col.width = width
        col.hidden = j > 5
        _style(sheet.cell(1, j), TEAL if j in editable else NAVY, color="FFFFFF", bold=True, left=False)
    return book, sheet


def add_row(sheet, values, number, first, editable, text_col, text_color=NAVY):
    sheet.append(values)
    i = sheet.max_row
    for cell in sheet[i]:
        if isinstance(cell.value, str):
            cell.data_type = "s"  # A prompt beginning with '=' is literal text.
        j = cell.column
        bg = GOLD if j in editable else PALE if number % 2 else "FFFFFF"
        _style(
            cell,
            bg,
            color=text_color if j == text_col else NAVY,
            bold=j == 1,
            left=j in (text_col, 5),
            first=first,
            vertical="top",
        )
    raw = values[text_col - 1]
    lines = sum(1 + len(line) // 62 for line in raw.split("\n"))
    sheet.row_dimensions[i].height = min(408, max(44, 18 * lines + 12))


def choices(sheet, options):
    rule = DataValidation(
        type="list",
        formula1='"' + ",".join(options) + '"',
        allow_blank=True,
        showErrorMessage=True,
        error="Выберите значение из списка или оставьте поле пустым.",
    )
    sheet.add_data_validation(rule)
    return rule


def progress(book, sheet, caption, formula):
    sheet.auto_filter.ref = f"A1:E{sheet.max_row}"
    guide = book["Инструкция"]
    guide_row(guide, [""], 10)
    guide_row(guide, ["Прогресс", caption, formula], 34, header=True)


def reviewer(book, address="B3"):
    cell = book["Инструкция"][address]
    if cell.data_type in ("f", "e"):
        raise ValueError(f"Укажите имя или ID непосредственно в {address} листа «Инструкция»")
    return str(cell.value or "").strip()
