"""Blind turn review with a backward-compatible reader for previously issued workbooks."""

from hashlib import sha256
from pathlib import Path

from openpyxl import load_workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE

from filo.annotation.review_sheet import (
    add_row,
    choices,
    guide_row,
    new_book,
    progress,
    reviewer,
)
from filo.annotation.workbook import save_new_workbook

LABELS = ("просьба", "другое", "команда")
HEADERS = (
    "Диалог",
    "Ход",
    "Исходное сообщение",
    "Оценка эксперта",
    "Комментарий",
    "Всего ходов",
    "ID диалога",
    "ID сообщения",
    "SHA-256",
)
LEGACY = (
    *HEADERS[:3],
    "Оценка агента",
    "Команда",
    "Просьба",
    "Другое",
    "Акты агента",
    "Оценка эксперта",
    *HEADERS[-4:],
)
GUIDE = [
    (
        "Порядок работы",
        "Введите имя или ID в B3. На листе «Ходы» выберите оценку в жёлтом столбце D. Комментарии в E остаются в книге.",
    ),
    (
        "Как читать",
        "Читайте ходы одного диалога подряд. Оценивайте собственное обращение пользователя. Длинный текст целиком виден в развёрнутой строке формул.",
    ),
    ("просьба", "Пользователь просит о действии мягко, вежливо или оставляет собеседнику выбор."),
    ("другое", "Информационный вопрос, уточнение, сообщение факта или оценка без требования действия."),
    ("команда", "Прямое требование конкретного действия, результата или исправления без смягчения."),
    ("Смешанный ход", "Если в одном ходе есть и вопрос, и прямое требование, выберите «команда»."),
    (
        "Сомнения",
        "Спорный ход можно оставить пустым. В расчёт связи войдут только диалоги с оценками каждого хода.",
    ),
]


def _source(record):
    dialog, length, turn, rid, text, *_ = record
    if len(text.encode("utf-16-le")) > 2 * 32767:
        raise ValueError(f"Ход {rid} не помещается в ячейку Excel")
    return ILLEGAL_CHARACTERS_RE.sub("�", text), (length, dialog, rid, sha256(text.encode()).hexdigest())


def _numbers(records):
    return {dialog: n for n, dialog in enumerate(dict.fromkeys(r[0] for r in records), 1)}


def workbook(path, records, *, identifier=None):
    """No labels or machine summaries enter the reviewer's workbook."""
    path = Path(path)
    if path.exists():
        return path
    records = list(records)
    numbers = _numbers(records)
    book, sheet = new_book(
        "H4 · Слепая оценка формы обращения по ходам диалога",
        "Эксперт",
        GUIDE,
        "Ходы",
        HEADERS,
        (10, 8, 82, 20, 28, 12, 32, 36, 24),
        (4,),
        "C2",
    )
    book.properties.identifier = identifier
    guide = book["Инструкция"]
    for i, values in enumerate(
        [
            ("Категория", "Пример хода пользователя", "Обоснование"),
            (
                "просьба",
                "Можешь, пожалуйста, кратко объяснить разницу?",
                "Вежливая просьба в форме вопроса.",
            ),
            ("просьба", "Постарайся найти полный код ТН ВЭД", "Смягчённая формулировка."),
            ("другое", "А формула какая у этого вещества?", "Информационный вопрос."),
            (
                "другое",
                "Я изучала облигации, но в голове не улеглось — срок погашения влияет?",
                "Пояснение и уточнение.",
            ),
            ("команда", "Дай краткий ответ по облигациям", "Прямой императив без смягчения."),
            ("команда", "Почему тут ошибка? Перепиши заново и без воды", "Вопрос и прямое требование."),
        ]
    ):
        guide_row(guide, values, 42, header=i == 0)
        guide.merge_cells(start_row=guide.max_row, start_column=3, end_row=guide.max_row, end_column=5)
    last = None
    for record in records:
        dialog, _, turn = record[:3]
        raw, keys = _source(record)
        add_row(
            sheet, [numbers[dialog], turn, raw, None, None, *keys], numbers[dialog], dialog != last, (4,), 3
        )
        last = dialog
    if records:
        choices(sheet, LABELS).add(f"D2:D{sheet.max_row}")
    progress(book, sheet, "Оценено ходов на листе «Ходы»", f"=COUNTA('Ходы'!D2:D{sheet.max_row})")
    return save_new_workbook(book, path)


def matches_prefix(path, records):
    """Check the hidden message ID without touching the workbook."""
    book = load_workbook(path, read_only=True, data_only=False)
    try:
        sheet = book["Ходы"]
        col = 12 if sheet.max_column == len(LEGACY) else 8
        ids = sheet.iter_rows(min_row=2, min_col=col, max_col=col, values_only=True)
        return all(next(ids, (None,))[0] == record[3] for record in records)
    finally:
        book.close()


def answers(path, records):
    """Only literal, individually entered expert ratings count as answers."""
    records = list(records)
    numbers = _numbers(records)
    book = load_workbook(path, read_only=True, data_only=False)
    try:
        rows = book["Ходы"].iter_rows()
        header = tuple(cell.value for cell in next(rows, ()))
        if header not in (HEADERS, LEGACY):
            raise ValueError("Изменены столбцы экспертной панели")
        name = reviewer(book, "B2" if header == LEGACY else "B3")
        rating = header.index("Оценка эксперта")
        accepted, seen = [], set()
        for record in records:
            cells = next(rows, ())
            dialog, _, turn, rid = record[:4]
            raw, keys = _source(record)
            row = tuple(cell.value for cell in cells)
            if (
                row[:3] != (numbers[dialog], turn, raw)
                or row[-4:] != keys
                or rid in seen
                or any(cell.data_type in ("f", "e") for cell in cells)
            ):
                raise ValueError(f"Изменён ход экспертной панели или обнаружена формула в строке {rid}")
            seen.add(rid)
            label = row[rating]
            if label is not None:
                if not name or label not in LABELS:
                    raise ValueError("Для оценки нужны имя эксперта и одна из трёх категорий")
                accepted.append((name, rid, keys[-1], LABELS.index(label)))
        # A smaller K always ends at a dialog boundary. Further dialogs stay in the workbook.
        trailing = next(rows, None)
        if trailing is not None and (
            len(trailing) != len(header) or trailing[1].value != 1 or trailing[-3].value in numbers
        ):
            raise ValueError("Неверная граница диалога в экспертной панели")
        return name, accepted
    finally:
        book.close()
