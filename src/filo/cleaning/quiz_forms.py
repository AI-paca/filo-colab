"""Recognize a closed exam sheet. List typography alone is diagnostic evidence."""

import re

SEQUENCES = {
    "roman": ("I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"),
    "latin": tuple("ABCDEFGHIJ"),
    "cyrillic": tuple("АБВГДЕЖЗИК"),
    "number": tuple(map(str, range(1, 11))),
}
MARKER = re.compile(
    r"^\s*(?:([-*•–—])\s+|(VIII|VII|VI|IV|IX|III|II|[IVX]|[A-JА-ИК]|10|[1-9])"
    r"(?:[.):]\s*|(?=\s|$))|(viii|vii|vi|iv|ix|iii|ii|[ivx]|[a-jа-ик])[.):]\s*)(.*)$"
)
INSTRUCTION = re.compile(
    r"(?:выберите|укажите|отметьте)\s+(?:один(?:\s+или\s+несколько)?|"
    r"(?:наиболее\s+)?(?:не)?правильны[йе]|верны[йе])\s+(?:ответ[а-яё]*|вариант[а-яё]*(?:\s+ответа)?)\s*[:.!]?",
    re.I,
)
PERSONAL = re.compile(
    r"\b(?:я|мне|меня|моя|мой|моё|мои|ты|тебе|твой|помоги\w*|помочь|объясни\w*|поясни\w*|"
    r"реши(?:те)?|сделай\w*|напиши\w*|пожалуйста|подскажи\w*|ответь|скажи\w*|дай|как думаешь|как ты|почему именно|как(?:ой|ие)\s+(?:правильны[йе]\s+)?ответ\w*|ответ\w*\s+как(?:ой|ие)|чатгпт|chatgpt)\b",
    re.I,
)
SHEET_TITLE = re.compile(r"(?:(?:[IVX]+|\d+)[.)]\s*)?задания(?:\s*\([^()\n]{1,100}\))?[:.]?", re.I)
SHEET_END = re.compile(
    r"время (?:выполнения|на выполнение)(?: заданий| задания| работы)?\s*[:–—-]?\s*\d+\s*(?:минут\w*|час\w*)[.!]?",
    re.I,
)


def marker(line, expected_style=None):
    match = MARKER.fullmatch(line)
    if not match:
        return None
    bullet, upper, lower, body = match.groups()
    if bullet:
        return ("star" if bullet == "*" else "dash", 0, body.strip())
    token = (upper or lower).upper()
    if expected_style in SEQUENCES and token in SEQUENCES[expected_style]:
        return expected_style, SEQUENCES[expected_style].index(token) + 1, body.strip()
    for kind, seq in SEQUENCES.items():
        if token in seq:
            return kind, seq.index(token) + 1, body.strip()
    return None


def option_style(lines):
    """Consume the entire answer block, allowing an option label on its own line."""
    style = None
    count = i = 0
    while i < len(lines):
        parsed = marker(lines[i], style)
        if parsed is None:
            return None
        kind, ordinal, body = parsed
        if (style and kind != style) or (ordinal and ordinal != count + 1):
            return None
        if not body:
            i += 1
            if i == len(lines) or marker(lines[i]):
                return None
        style = kind
        count += 1
        i += 1
    return style if 3 <= count <= 10 else None


def exam_form(text):
    text = text.strip()
    if "\n" not in text:
        return None
    question = text.partition("\n")[0].strip()
    bare_question = question.endswith("?") and re.match(
        r"(?i)(?:кто|что|где|когда|сколько|как[а-яё]*)\b", question
    )
    if not bare_question and not re.search(r"выберите|укажите|отметьте|теоретическое задание", text, re.I):
        return None
    lines = [s.strip() for s in text.splitlines() if s.strip()]
    if len(lines) < 4 or PERSONAL.search(text):
        return None
    # A worksheet with a fixed beginning AND end. This also accepts Markdown headings.
    if "теоретическое задание" in text.lower():
        plain = [s.replace("**", "").strip("~*# ") for s in lines]
        if (
            SHEET_TITLE.fullmatch(plain[0])
            and SHEET_END.fullmatch(plain[-1])
            and any(re.fullmatch(r"(?:\d+\.\s*)?теоретическое задание\.?", s, re.I) for s in plain)
            and any(re.fullmatch(r"(?:\d+\.\s*)?практическое задание\.?", s, re.I) for s in plain)
            and any(s.lower() == "условия выполнения заданий" for s in plain)
            and sum(bool(re.match(r"\d+[.)]\s+\S", s)) for s in plain) >= 2
        ):
            return "exam_sheet", "exam_sections"
    # A standalone question, exam instruction and closed list of options. An
    # extra introduction or free-standing closing line stays on the existing route.
    if bare_question and not INSTRUCTION.fullmatch(lines[1]) and len(question) <= 500:
        style = option_style(lines[1:])
        # Bullets frequently describe requirements or shopping lists after a real question.
        if style in ("star", "dash") and not re.search(
            r"(?i)\bиз (?:ниже)?(?:перечисленных|следующих|предложенных|этих)|\bвариант", question
        ):
            return None
        if style:
            return "quiz_review", "exam_layout_" + style
    if not INSTRUCTION.fullmatch(lines[1]) or len(lines[0]) > 500:
        return None
    style = option_style(lines[2:])
    if style:
        return "exam_sheet", "exam_options_" + style
    return None
