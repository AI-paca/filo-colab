"""H1 marker form. Convert literal font colours back to half-open source offsets."""

from hashlib import sha256
from itertools import groupby
from pathlib import Path

from openpyxl.cell.rich_text import CellRichText, TextBlock
from openpyxl.cell.text import InlineFont
from openpyxl.styles.colors import COLOR_INDEX

from .review_sheet import add_row, choices, guide_row, new_book, progress, reviewer
from .workbook import save_new_workbook

RED, BLUE, GREEN = "FF0000", "0000FF", "008000"
ROLES = {
    RED: "user",
    "C00000": "user",
    BLUE: "context",
    "0070C0": "context",
    "002060": "context",
    "00B0F0": "context",
    GREEN: "other",
    "00B050": "other",
    "00FF00": "other",
    "92D050": "other",
}
HEADINGS = (
    "№",
    "Текст сообщения (красный — речь пользователя, синий — контекст, зелёный — другое)",
    "Готово (1/0)",
    "Ошибка очистки (1/0)",
    "Комментарий",
    "record_id",
    "часть",
    "начало",
    "sha256",
)
GUIDE = [
    (
        "Начало работы",
        "Введите имя или ID в B3. На листе «Разметка» дважды щёлкните ячейку B, выделите фрагмент и измените цвет шрифта. Сохраните книгу в XLSX.",
    ),
    (
        "Речь пользователя",
        "Вначале весь текст красный. Оставьте красными собственные слова пользователя, включая инструкции и вопросы.",
    ),
    ("Контекст", "Выделите синим вставленный материал, например цитату, статью, код или условие задачи."),
    (
        "Другое",
        "Выделите зелёным служебные пометки и другие фрагменты, которые нельзя отнести к речи пользователя или к контексту.",
    ),
    (
        "Проверка",
        "Ставьте 1 в «Готово» после проверки всех частей. В «Ошибка очистки» укажите 0 для пригодного сообщения или 1 для испорченного. Пустое «Готово» пропускается.",
    ),
    (
        "Длинные тексты",
        "Строки 3, 3.2, 3.3 относятся к одному сообщению. Раскрасьте каждую часть, заполните C и D только в первой строке сообщения.",
    ),
    (
        "Сохранность текста",
        "Используйте стандартные цвета шрифта из образцов ниже. Сохраняйте пробелы и переносы строк. Заливка ячеек не задаёт роль. Комментарии остаются в книге.",
    ),
]


def parts(text, width=60, lines=13):
    """Break at whitespace where possible, keeping every separator in its original part."""
    start = cursor = 0
    while cursor < len(text):
        for _ in range(lines):
            end = min(len(text), cursor + width)
            newline = text.find("\n", cursor, end)
            if newline >= 0:
                end = newline + 1
            elif end < len(text):
                space = text.rfind(" ", cursor, end)
                if space >= cursor:
                    end = space + 1
            cursor = end
            if cursor == len(text):
                break
        yield start, text[start:cursor]
        start = cursor


def _example(*fragments):
    return CellRichText(
        [
            TextBlock(InlineFont(rFont="Calibri", sz=11, color="FF" + color), text)
            for color, text in fragments
        ]
    )


def workbook(path, records):
    path = Path(path)
    if path.exists():
        return path
    book, sheet = new_book(
        "H1 · Чья это речь? Разметка цветом шрифта",
        "Разметчик",
        GUIDE,
        "Разметка",
        HEADINGS,
        (8, 86, 15, 20, 28, 36, 8, 10, 24),
        (3, 4),
        "B2",
    )
    guide = book["Инструкция"]
    guide_row(
        guide,
        [
            "Палитра",
            _example(
                (RED, "Пользователь • FF0000    "),
                (BLUE, "Контекст • 0000FF    "),
                (GREEN, "Другое • 008000"),
            ),
        ],
    )
    guide_row(
        guide, ["Случай", "Пример после разметки", "Готово", "Ошибка очистки", "Пояснение"], header=True
    )
    guide_row(
        guide, ["Только автор", _example((RED, "Как узнать текущее время?")), 1, 0, "Цвет менять не нужно."]
    )
    guide_row(
        guide,
        [
            "С цитатой",
            _example((RED, "Переведи фразу "), (BLUE, "«Способ связи»"), (RED, " на английский.")),
            1,
            0,
            "Синим выделена только цитата.",
        ],
    )
    guide_row(
        guide,
        [
            "Все три роли",
            _example(
                (GREEN, "[вложение] "),
                (RED, "Сократи текст.\n"),
                (BLUE, "Вчера в городе открылась выставка."),
            ),
            1,
            0,
            "Служебная пометка выделена зелёным.",
        ],
        50,
    )
    guide_row(
        guide,
        ["Ошибка очистки", _example((GREEN, "[текст утрачен]")), 1, 1, "Исходное сообщение повреждено."],
    )
    rule = choices(sheet, ("0", "1"))
    for number, record in enumerate(records, 1):
        for part, (start, text) in enumerate(parts(record["text"]), 1):
            first = part == 1
            label = str(number) if first else f"{number}.{part}"
            add_row(
                sheet,
                [label, text, None, None, None, record["record_id"], part, start, record["sha"]],
                number,
                first,
                (3, 4) if first else (),
                2,
                RED,
            )
            if first:
                rule.add(f"C{sheet.max_row}:D{sheet.max_row}")
    progress(book, sheet, "Подтверждено сообщений", f"=COUNTIF('Разметка'!C2:C{sheet.max_row},1)")
    return save_new_workbook(book, path)


def _role(color, address):
    rgb = None
    if color is not None:
        if color.type == "rgb":
            rgb = color.rgb[-6:].upper()
        elif color.type == "indexed" and 0 <= color.indexed < len(COLOR_INDEX):
            rgb = COLOR_INDEX[color.indexed][-6:].upper()
    if rgb not in ROLES:
        raise ValueError(
            f"{address} — неизвестный цвет шрифта. Используйте красный, синий или зелёный из инструкции."
        )
    return ROLES[rgb]


def _spans(cells):
    spans = []
    start = 0
    for cell in cells:
        blocks = cell.value if isinstance(cell.value, CellRichText) else [cell.value]
        for block in blocks:
            text = str(block)
            if not text:
                continue
            color = block.font.color if isinstance(block, TextBlock) else None
            role = _role(color or cell.font.color, cell.coordinate)
            end = start + len(text)
            if spans and spans[-1][2] == role:
                spans[-1][1] = end
            else:
                spans.append([start, end, role])
            start = end
    return spans


def answers(book, n, expected):
    name = reviewer(book)
    rows = book["Разметка"].iter_rows()
    header = tuple(str(c.value) for c in next(rows, ()))
    # The original two-colour example has a shorter caption for column B.
    if header[:1] + header[2:] != HEADINGS[:1] + HEADINGS[2:]:
        raise ValueError("Изменены столбцы листа «Разметка»")
    seen, records, pending = set(), [], []
    for number, (rid, group) in enumerate(groupby(rows, key=lambda r: r[5].value), 1):
        if not rid or rid in seen:
            raise ValueError("Пропущенный или повторный ID в книге")
        seen.add(rid)
        texts, start = [], 0
        for part, row in enumerate(group, 1):
            label, text, ready, error, _, _, index, offset, sha = (c.value for c in row)
            if any(c.data_type in ("f", "e") for c in row):
                raise ValueError(f"Недопустимая формула или ошибка в строке {row[0].row}")
            if part == 1:
                confirmed, cleaning_error, digest = ready, error, sha
            elif ready is not None or error is not None:
                raise ValueError(f"Сообщение {number} — заполните C и D только в первой строке")
            if (
                index != part
                or offset != start
                or sha != digest
                or str(label) != (str(number) if part == 1 else f"{number}.{part}")
                or not isinstance(text, (str, CellRichText))
                or not str(text)
            ):
                raise ValueError(f"Сообщение {number} — нарушен порядок частей или изменён исходный текст")
            texts.append(row[1])
            start += len(str(text))
        raw = "".join(str(c.value) for c in texts)
        if sha256(raw.encode()).hexdigest() != digest:
            raise ValueError(
                f"Сообщение {number} · строка {texts[0].row} · {rid} — изменён исходный текст или SHA-256"
            )
        if expected is not None and (
            number > len(expected)
            or (rid, digest) != (expected[number - 1]["record_id"], expected[number - 1]["sha"])
        ):
            raise ValueError(f"Другая панель в книге, сообщение {number}")
        if n is not None and number > n:
            continue
        if confirmed in (None, 0, "0"):
            pending.append((texts[0].row, rid))
            continue
        if confirmed not in (1, "1") or cleaning_error not in (0, 1, "0", "1"):
            raise ValueError(f"Сообщение {number} — проверьте поля «Готово» и «Ошибка очистки»")
        if not name:
            raise ValueError("Заполните имя или ID разметчика в B3 листа «Инструкция»")
        records.append(
            dict(
                record_id=rid,
                sha=digest,
                confirmed=True,
                cleaning_error=bool(int(cleaning_error)),
                spans=_spans(texts),
            )
        )
    if expected is not None and len(seen) != len(expected):
        raise ValueError("Другая панель в книге, проверьте число сообщений")
    if n is not None and len(seen) < n:
        raise ValueError("В рабочей книге меньше сообщений, чем задано N")
    return dict(reviewer=name, records=records, pending=pending)
