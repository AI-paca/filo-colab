"""Corpus-level hybrid-2-exams rules, carried over from the verified working copy."""

import ast
import json
import re
import warnings
from collections import Counter

from .language import score_batch
from .quiz_forms import exam_form
from .template_forms import template_family

DECOR = r"""[\s.,!?:;…()\[\]«»"'—–\-👋🏻🏼🏽🏾🏿🙂😊😀😃😄🤗☺\ufe0f]*"""
GREETING = re.compile(
    DECOR + r"(?:привет(?:ик|ики|\s+ии)?|пивет|приветствую|здравствуй(?:те)?|"
    r"доброе\s+утро|добрый\s+(?:день|вечер)|доброго\s+(?:утра|дня|вечера|времени\s+суток)|hi|hey|hello|х[еэ]ллоу|"
    r"хай|ку|салам|здарова|здаров|дарова|дароу|здрасте|прив|йоу|доброй\s+ночи|доброго\s+времени)"
    r"(?:[\s,!.-]+(?:как дела|ты тут|чатгпт|chatgpt|ии|бот))?" + DECOR,
    re.IGNORECASE,
)
ROLE = re.compile(
    r"^\s*:?\s*(?:диалог:\s*)?(?:user|system|assistant|ai|пользователь|ассистент)\s*:", re.IGNORECASE
)
TURN = re.compile(
    r"(?:^|\s)(?:role\s*:\s*)?(?:assistant|system|ai|ассистент)\s*:|(?:assistant|ассистент):\s*$",
    re.IGNORECASE,
)
APP_DIALOG = re.compile(r"(?is)\b(?:user|пользователь):.{0,2000}\b(?:assistant|ассистент|ai):\s*$")
WRAPPED = re.compile(
    r"""^\s*\[?\s*\{\s*['"]role['"]\s*:\s*['"](?:user|assistant|system)['"]""", re.IGNORECASE
)
LOG = re.compile(
    r"(?:сообщение\s+(?:\d+\s+)?от\s+user-\d+|привет[!, .]+я\s+user-\d+[, .]+это сообщение номер\s+\d+)[.! ]*",
    re.IGNORECASE,
)


MACHINE = re.compile(
    r"^(?:Traceback \(most recent call last\):|(?:[a-zA-Z]:\\|/)[^\n]+:\d+:|"
    r"(?:bash|zsh): (?:command not found|permission denied)|"
    r"\d{4}[-/]\d\d[-/]\d\d[T ][\d:.]+[^\n]*\[(?:error|notice|warn|info)\])",
    re.IGNORECASE,
)
CYRILLIC = re.compile(r"[А-Яа-яЁё]{2,}")


MENU = re.compile(r"(?:◀️?|⬅️?|🔙)\s*(?:назад|в меню|back)", re.IGNORECASE)
SECTION = re.compile(r"^\s*\d+(?:\.\d+){1,3}\.?\s+[А-ЯЁ]")
ALERT_NAME = re.compile(
    r"^(?:ET (?:SCAN|POLICY|TROJAN)|TROJAN|SURICATA) [^\n]+(?:Traffic|Attack|Detected)$",
    re.IGNORECASE,
)
OCR_OPTION = re.compile(r"(?m)^[A-Za-z]{1,6}(?: [A-Za-z]{1,5})?[ \t]*\r?\n[а-яёА-ЯЁ]")


# Both keyboard layouts occur in copied multiple-choice questionnaires.
QUIZ_OPTION = re.compile(r"(?im)^\s*([a-cа-в])[.)](?=\s)")
QUIZ_INSTRUCTION = re.compile(
    r"(?im)^\s*(?:выберите|укажите|отметьте)\s+(?:один(?:\s+или\s+несколько|\s+из\s+нескольких)?|"
    r"(?:наиболее\s+)?(?:не)?правильны[йе]|верны[йе])\s+(?:ответ|вариант|утверждени)\w*"
)
OPTION_ORDER = str.maketrans({"а": "a", "б": "b", "в": "c"})


# A request next to an attachment needs paragraph roles before contributing to user style.
FORWARDED_QUESTION = re.compile(
    r"^\s*пользователь\s+спросил\s*:.*?^\s*история\s+(?:беседы|диалога)\s*:",
    re.IGNORECASE | re.MULTILINE | re.DOTALL,
)


# Exported conversation generators give instructions about inventing the next user turn.
SIMULATED_TURN = re.compile(
    r"(?is)(?:диалог|бесед).{0,180}(?:придумай|сгенерируй|предложи).{0,140}"
    r"(?:реплик|как (?:мог бы |может )?пользователь|сообщение пользователя)"
)
REPORT_QUERY = re.compile(
    r"(?i)^\s*(?:ты должен |нужно )?(?:найти|извлеки|извлечь) информацию (?:в|из) отч[её]т"
)


def embedded_request(text):
    """Keep original spelling and whitespace inside machine-delimited fields."""
    if text is None:
        return None
    match = re.match(r"(?is)^\s*system:.*<task>(.*?)</task>\s*$", text)
    if match:
        return match[1]
    match = re.match(r"(?is)^\s*я сейчас напомню тебе диалог:.*это только контекст\):(.*)$", text)
    if match:
        return match[1]
    if text.lstrip().startswith("{"):
        try:
            obj = json.loads(text)
        except ValueError:
            return None
        if isinstance(obj, dict) and "model" in obj:
            for key in ("current_prompt", "prompt", "query"):
                if isinstance(obj.get(key), str):
                    return obj[key]
    return None


# These delimiters describe the attachment, independent of the wording around it.
FENCE = re.compile(r"```(?:[a-zA-Z0-9_+.-]*[ \t]*\r?\n)?(.*?)(?:```|\Z)", re.S)
CODE_LINE = re.compile(
    r"(?m)^\s*(?:#include\b|import\s+[a-zA-Z_][\w.]*[ \t]*(?:$|[,;]|as\b)|"
    r"def\s+\w+\s*\(|class\s+\w+\s*[:(]|package\s+[\w.]+[; \t]*$|Traceback \()"
)
PROSE_START = re.compile(r"^\s*[^\W\d_][\w-]*(?:[ ,—–]+[^\W\d_][\w-]*){2}", re.UNICODE)
CODE_STATEMENT = re.compile(
    r"(?i)^\s*(?:return|from|import|if|else|for|while|select|insert|update|delete|"
    r"create|alter|public|private|const|var|let|package|raise|case|with|def|class)\b"
)


def has_prose_line(text):
    return any(PROSE_START.match(line) and not CODE_STATEMENT.match(line) for line in text.splitlines())


QUOTE = re.compile(r"(?s)[«“].{140,}?[»”]")
GAME_FRAME = re.compile(
    r"(?is)^\s*(?:system:|role:|ты (?:бот|помощник)).{0,200}(?:zexy|blockman go).{0,400}(?:user:|assistant:|история диалога:)"
)


# Match explicit character cards and invitations. Emphasis and creative writing
# requests are common in authored speech and do not identify an enacted role.
ROLEPLAY = re.compile(
    r"(?im)^\s*(?:давай(?:те)?\s+поролим\b|ты\s+отыгрываешь\s+роль\b|"
    r"не\s+выходи\s+из\s+роли\b|анкета\s+персонажа\s*:|continue the roleplay\b)|"
    r"^\s*\*[^*\n]{0,65}\b(?:улыбнул[а-яё]*|кивнул[а-яё]*|вздохнул[а-яё]*|"
    r"с\s+улыбкой\s+ответил[аи]?|подходит\s+к\s+ней|тяжело\s+вздыхает)\b[^*\n]{0,65}\*|"
    r"\{\{char\}\}.{0,400}\{\{user\}\}|\{\{user\}\}.{0,400}\{\{char\}\}",
    re.S,
)
TECH_START = re.compile(
    r"(?im)^[ \t]*(?:<!doctype\s+html\b|<(?:html|div|script|style)(?=[\s>])|"
    r'\{\s*"[^"\n]+"\s*:|@media\s+[^\n{]+\{|\.[\w-]+\s*\{|'
    r"FROM\s+[\w./:-]+[ \t]*$|services:[ \t]*$|(?:pip3? install|npm ERR!)\s+|"
    r"(?:[A-Z]\w*(?:Error|Exception)|Caused by: java\.\w+)\s*:|"
    r"(?:async\s+def\s+\w+\s*\(|from\s+[\w.]+\s+import\s+)|"
    r"(?-i:(?:[A-Z][A-Z0-9]*_[A-Z][A-Z0-9_]*|PATH|PORT|HOST|DEBUG|LANG|"
    r"[A-Z][A-Z0-9_]{2,}(?==[\"'$`/.-])))=[^\s]+[ \t]*$)"
)
SHORT_PROSE = re.compile(r"^\s*[А-Яа-яЁё][А-Яа-яЁё -]*[?!.]?\s*$")


def python_block(text):
    # An isolated prose word can parse as a name. Keep such lines for review.
    if len(text) > 32000 or any(SHORT_PROSE.fullmatch(line) for line in text.splitlines()):
        return False
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", SyntaxWarning)
            tree = ast.parse(text)
    except (ValueError, SyntaxError, RecursionError):
        return False
    if any(isinstance(node, ast.Expr) and isinstance(node.value, ast.Name) for node in tree.body):
        return False
    return any(
        isinstance(node, (ast.Import, ast.ImportFrom, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef))
        for node in tree.body
    )


def attachment_kind(text):
    if len(text) >= 500 and "\n" in text and "```" not in text and not CODE_LINE.match(text):
        lines = [line.strip() for line in text.splitlines() if line.strip()]
        if lines:
            repeated, count = Counter(lines).most_common(1)[0]
            if count >= 4 and count >= 0.8 * len(lines):
                if any(line != repeated for line in (lines[0], lines[-1])):
                    return "mixed_review"
                return "document_review"
    if "```" in text:
        outside = FENCE.sub("", text)
        prose_inside = any(
            has_prose_line(match[1]) and not python_block(match[1].strip())
            for match in FENCE.finditer(text)
        )
        return "mixed_review" if outside.strip() or prose_inside else "technical_review"
    for pattern, pure in [
        (MACHINE, "technical_review"),
        (CODE_LINE, "technical_review"),
        (SECTION, "document_review"),
        (TECH_START, "technical_review"),
    ]:
        if pattern is SECTION and len(text) < 500:
            continue
        match = re.search(pattern.pattern, text, pattern.flags | re.M)
        if not match:
            continue
        if text[: match.start()].strip():
            return "technical_markup_review" if pattern is TECH_START else "mixed_review"
        lines = text.splitlines()
        if pure == "technical_review" and python_block(text):
            return pure
        # New signals can occur in a request or a pasted document, even on one line.
        if pattern is TECH_START:
            return "technical_markup_review"
        blocks = re.split(r"\n[ \t]*\n", text[match.end() :].strip())
        if len(blocks) > 1 or (
            pure == "technical_review"
            and (
                has_prose_line("\n".join(lines[1:]))
                or any(SHORT_PROSE.fullmatch(line) for line in lines[1:])
            )
        ):
            return "mixed_review"
        return pure
    if "│" in text and "──" in text:
        free = [l for l in text.splitlines() if l.strip() and not re.search("[│─┌└┐┘┬┴┼]", l)]
        return "mixed_review" if free else "material_review"
    if QUOTE.search(text):
        return "mixed_review" if QUOTE.sub("", text).strip() else "material_review"
    return None


def form_evidence(text):
    stripped = text.strip()
    lower = stripped.lower()
    if not stripped:
        return "empty", "empty"
    # Repeated-letter noise matters only when no other turn carries the chat.
    alphabet = set(lower) if 4 <= len(lower) <= 16 else set()
    letter_noise = (
        bool(alphabet) and len(alphabet) <= 2 and max(lower.count(c) for c in alphabet) >= 0.7 * len(lower)
    )
    if MENU.fullmatch(stripped) or letter_noise or re.fullmatch(r"(.)\1{3,}", stripped, re.IGNORECASE):
        return "service_log", "service_noise"
    if GREETING.fullmatch(text):
        return "greeting", "greeting"
    request = embedded_request(text)
    if request is not None:
        return ("embedded_task" if request.strip() else "transcript"), "embedded"
    if re.match(r"(?i)^/imagine(?:\s+prompt:|\s+.+?\s+--(?:ar|v)\s+\d)", stripped):
        return ("image_command" if "\n" not in stripped else "mixed_review"), "image_command"
    if (
        lower.startswith(("ты — эксперт по играм.", "ты - эксперт по играм."))
        and "json" in lower[:160]
        and stripped.endswith("```")
    ):
        blocks = list(FENCE.finditer(stripped))
        if len(blocks) == 1 and blocks[0].end() == len(stripped):
            try:
                game = json.loads(blocks[0][1])
            except ValueError:
                game = None
            if isinstance(game, dict) and {"name", "description", "genre"} <= game.keys():
                return "catalog", "game_catalog_json"
    if GAME_FRAME.match(stripped) or (
        lower.startswith("user: system rules: you are an ai named zexy")
        and "blockman go" in lower[:160]
        and lower.endswith("assistant:")
    ):
        return "game_wrapper", "game_wrapper"
    if WRAPPED.match(text) or (ROLE.match(text) and TURN.search(text)) or FORWARDED_QUESTION.match(text):
        return "transcript", "role_transcript"
    if (
        lower.startswith(
            (
                "напиши 10 альтернативных названий категории",
                "напиши 20 альтернативных названий категории",
                "напиши 10 названий номенклатур из категории",
            )
        )
        and "формате json" in lower
    ):
        return "catalog", "catalog_prefix"
    if APP_DIALOG.search(text[-2200:]):
        return "transcript", "app_dialog"
    if len(text) > 500 and (
        SIMULATED_TURN.search(text[:450])
        or re.match(r"(?i)^\s*(?:придумай|сгенерируй|предложи) следующую реплику пользователя", text)
        or ("<chat_history>" in lower and "</chat_history>" in lower and "task:" in text[:120].lower())
    ):
        return "transcript", "simulated_turn"
    if re.fullmatch(r"""(?is)\s*пользователь спросил:\s*['"]/\w+['"].{0,45}""", text):
        return "service_log", "forwarded_command"
    if (
        lower.endswith("переписанный запрос:")
        and "история диалога:" in lower
        and "оригинальный запрос:" in lower
    ):
        return "transcript", "rewritten_query"
    if REPORT_QUERY.match(text) and "json" in text[-350:].lower():
        return "service_log", "report_json"
    if ROLE.match(text) and "\n" not in stripped and len(stripped) > 24:
        return "single_role", "single_role"
    attachment = attachment_kind(stripped)
    if attachment:
        return attachment, "attachment"
    # Narrow roleplay cues only route a turn to review. Broad persona prompts also occur in ordinary requests.
    if ROLEPLAY.search(stripped):
        return "roleplay_review", "roleplay"
    if ALERT_NAME.fullmatch(stripped):
        return "material_review", "alert_name"
    if LOG.fullmatch(stripped):
        return "service_log", "user_log"
    sheet = exam_form(stripped)
    if sheet:
        return sheet
    controls = set(stripped.splitlines())
    if {"Назад", "Далее"} <= controls and controls.intersection({"Ответить", "Завершить досрочно"}):
        return "quiz_review", "quiz_controls"
    if QUIZ_INSTRUCTION.search(text) or "abc" in "".join(QUIZ_OPTION.findall(text)).lower().translate(
        OPTION_ORDER
    ):
        return "quiz_review", "quiz_options"
    if "варианты ответа:" in lower and len(OCR_OPTION.findall(text)) >= 3:
        return "quiz_review", "quiz_ocr"
    if re.search(r"(?i)\s--ar\s+\d{1,3}:\d{1,3}(?:\s+--v\s+[0-9.]+)?\s*$", stripped):
        return "image_parameters_review", "image_parameters"
    return "", "unmatched"


def form(text):
    return form_evidence(text)[0]


def init_model(path):
    import fasttext

    global language_model
    language_model = fasttext.load_model(str(path))


def classify_batch(rows):
    forms = []
    contents = []
    for key, release, raw in rows:
        kind, rule = form_evidence(raw)
        payload = embedded_request(raw)
        contents.append(raw if payload is None else payload)
        inner = form(payload) if kind == "embedded_task" and payload is not None else None
        forms.append((key, kind, rule, inner, template_family(release, raw)))
    languages = score_batch(language_model, contents)
    return [(*row, lang) for row, lang in zip(forms, languages, strict=True)]
