"""Corpus-level hybrid-2-exams rules, carried over from the verified working copy."""

import ast
import json
import re
import warnings
from collections import Counter

from .cluster_filter import apply_reviewed_clusters
from .density import discover
from .language import language_evidence
from .neighbors import prepare_neighbors
from .quiz_forms import exam_form
from .template_forms import CLEANING_CONFIG, KNOWN_RELEASES, template_family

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


def prepare_edges(db):
    # Preserve actual payloads for copy counts; use a separate search projection for frames.
    db.sql(r"""create or replace temp table bodies as select record_id,dialog_id,source_release,
        trim(regexp_replace(lower(text_raw),'\s+',' ','g')) body from turns""")
    db.sql(r"""create or replace temp table edges as
        with normalized as (select *,regexp_replace(regexp_replace(body,'https?://[^\s<>]+','<url>','g'),
              '[0-9]+','<num>','g') projection from bodies)
        select record_id,source_release,dialog_id,
            case when length(body)>=72 then left(body,72) end head,
            case when length(body)>=96 then right(body,96) end tail,
            nullif(regexp_extract(body, '^([^"«“:]{27,95})["«“:]',1),'') slot,
            hash(body) payload,projection
        from normalized where length(body)>=28""")


def frame_counts(db):
    return db.sql("""with signatures as (unpivot edges on head,tail,slot into name side value edge)
        select source_release,side,edge,count(*) frequency,count(distinct dialog_id) dialogs,
               count(distinct payload) variants from signatures
        group by all having frequency>=4 order by 1,2,3""").df()


def flag_frames(db, edges, min_dialogs=10, counts=True, reviewed=False):
    db.register("match_edges", edges)
    for name in ("reviewed_frames", "mixed_frames"):
        db.register(name, db.read_csv(str(CLEANING_CONFIG / (name + ".tsv")), delimiter="\t", header=True))
    db.execute(
        r"""create or replace temp table flagged as
        with frames as (select * from topics where dialogs>=? and
            (topic>=0 or (? and variants>=4)) and
            (side<>'tail' or frequency>=20) and
            (side<>'slot' or regexp_matches(replace(replace(edge,'<num>',''),'<url>',''),'json|html|\{[^}]*\}|<[a-z/][^>]*>|system:') or (dialogs>=50 and variants>=20))),
        candidates as (select e.record_id, f.description,false approved from
            (unpivot match_edges on head,tail,slot into name side value edge) e
            join frames f using(source_release,side,edge)
            where not exists(select 1 from mixed_frames m where m.source_release=e.source_release
                and m.side=e.side and starts_with(e.edge,m.edge))
            union all select t.record_id,r.edge,true approved from reviewed_frames r join turns t using(source_release)
            where ? and (case when r.side='passage' then contains(lower(left(t.text_raw,600)),r.edge)
                    else starts_with(lower(trim(t.text_raw)),trim(r.edge)) end))
        select record_id,min(nullif(description,'')) description,bool_or(approved) approved from candidates group by record_id""",
        [min_dialogs, counts, reviewed],
    )


def register_scalar(db, name, function, types, result_type="VARCHAR", **options):
    # Reuse connection-scoped Python UDFs when rebuilding stage tables.
    exists = db.execute("select exists(from duckdb_functions() where function_name=?)", [name]).fetchone()[
        0
    ]
    if not exists:
        db.create_function(name, function, types, result_type, **options)


def prepare_forms(db):
    register_scalar(db, "form_evidence", form_evidence, ["VARCHAR"], "VARCHAR[]")
    register_scalar(db, "message_form", form, ["VARCHAR"])
    register_scalar(db, "extract_request", embedded_request, ["VARCHAR"], null_handling="special")
    db.sql("""create or replace temp table classified as
        select t.record_id,t.dialog_id,t.source_release,t.turn_index,t.dialog_total_turns,
               f[1] form_kind, f[2] form_rule,extract_request(text_raw) text_clean
        from (select *,form_evidence(text_raw) f from turns) t""")
    db.sql("""create or replace temp table payloads as
        select t.record_id,coalesce(c.text_clean,t.text_raw) text_raw,
               case when c.form_kind='embedded_task' then message_form(c.text_clean) end payload_form
        from turns t join classified c using(record_id)""")
    db.sql("""create or replace temp table copies as
        select source_release,body,count(distinct dialog_id) n from bodies where length(body)>=50
        group by all having n>=case when length(body)>=500 then 4 else 50 end""")


def prepare_hybrid_evidence(db):
    register_scalar(db, "template_family", template_family, ["VARCHAR", "VARCHAR"])
    db.sql("""create or replace temp table template_families as
        select record_id,template_family(source_release,text_raw) template_kind from turns""")
    # Exact raw spelling, including punctuation and whitespace. Count only single-turn chats.
    db.sql("""create or replace temp table short_repeats as with repeated as (
        select record_id, min(record_id) over w representative_id, count(*) over w repeat_count
        from turns where dialog_total_turns=1 and length(text_raw) between 20 and 499
        window w as (partition by source_release,text_raw))
        select * from repeated where repeat_count>=50""")


def screen(db, model=None):
    releases = {release for (release,) in db.sql("select distinct source_release from turns").fetchall()}
    unknown = releases - KNOWN_RELEASES
    if unknown:
        warnings.warn(f"No reviewed template families for {sorted(unknown)}", stacklevel=2)
    print("Поиск повторов", flush=True)
    prepare_edges(db)
    topics = discover(frame_counts(db))
    db.register("topics", topics)
    flag_frames(db, db.table("edges"), reviewed=True)
    print("Разбор форм", flush=True)
    prepare_forms(db)
    prepare_neighbors(db)
    print("Кластеризация", flush=True)
    apply_reviewed_clusters(db, CLEANING_CONFIG / "reviewed_clusters.tsv")
    print("Проверка языка", flush=True)
    language_evidence(db, model, table="payloads")
    prepare_hybrid_evidence(db)
    resolve_decisions(db)
    return topics


def prepare_cluster_approvals(db, cfg):
    db.register("approved_memberships", db.read_csv(str(cfg), delimiter="\t", header=True))
    db.sql("""create or replace temp table cluster_approvals as with memberships as (
        select source_release,k1024,sha256(to_json(list(dialog_id order by dialog_id))) membership_key
        from cluster_evidence group by all)
        select source_release,k1024,family,membership_key from memberships
        join approved_memberships using(source_release,membership_key)""")


def resolve_decisions(db):
    prepare_cluster_approvals(db, CLEANING_CONFIG / "reviewed_memberships.tsv")
    db.register(
        "pinned_members",
        db.read_csv(str(CLEANING_CONFIG / "approved_dialogs.tsv"), delimiter="\t", header=True),
    )
    db.execute("""create or replace temp table pinned_approvals as with observed as (
        select t.source_release,t.dialog_id,sha256(to_json(list(sha256(t.text_raw) order by t.turn_index))) texts_hash,
            bool_or(c.form_kind in ('catalog','service_log','transcript','image_command','game_wrapper')) seed
        from turns t semi join pinned_members p using(source_release,dialog_id)
        join classified c using(record_id) group by 1,2), matching as (
        select p.*,o.seed,o.texts_hash=p.texts_hash verified from pinned_members p left join observed o using(source_release,dialog_id)),
        verified_groups as (select source_release,membership_key,family from matching group by all
            having countif(verified)=count(*) and sha256(to_json(list(dialog_id order by dialog_id)))=membership_key
               and countif(seed)>=3 and countif(seed)>=.8*count(*))
        select m.* from matching m semi join verified_groups using(source_release,membership_key,family)""")
    db.sql("""create or replace temp table candidates as with families as (
        select sig.record_id,sig.family,coalesce(p.membership_key,a.membership_key) membership_key, p.membership_key is not null pinned from signatures sig
        join classified cls using(record_id) join cluster_evidence ce using(source_release,dialog_id)
        left join cluster_approvals a on a.source_release=ce.source_release and a.k1024=ce.k1024 and a.family=sig.family
        left join pinned_approvals p on p.source_release=cls.source_release and p.dialog_id=cls.dialog_id and p.family=sig.family
        qualify row_number() over(partition by sig.record_id order by coalesce(p.membership_key,a.membership_key) nulls last,sig.family)=1)
        select c.*, p.payload_form, l.* exclude(record_id),
        h.template_kind, s.membership_key approved_membership, sr.record_id is not null is_short_repeat, sr.representative_id,
        coalesce(sr.repeat_count,0) repeat_count, coalesce(s.family,'') as family,e.cluster_key,(e.qualified or coalesce(s.pinned,false)) qualified,e.seeds,e.members,
        coalesce(k.n,0) copies,coalesce(n.near_6,0) neighbors,
        loops.record_id is not null repeating, f.record_id is not null matched_frame,
        coalesce(f.approved,false) approved_frame,coalesce(f.description,'') topic
        from classified c join payloads p using(record_id) join bodies b using(record_id,source_release,dialog_id)
        join cluster_evidence e using(source_release,dialog_id)
        join languages l using(record_id)
        left join families s using(record_id)
        left join flagged f using(record_id)
        left join copies k using(source_release,body) left join neighbors n using(record_id)
        join template_families h using(record_id) left join short_repeats sr using(record_id)
        left join loops using(record_id)""")
    apply_turn_rules(db)
    db.sql("""create or replace temp table cluster_evidence as select e.*,b.keep_before from cluster_evidence e
              join (select source_release,dialog_id,bool_or(chat_keep or turn_reason='reviewed_cluster_family') keep_before
                    from decisions group by all) b using(source_release,dialog_id)""")


def apply_turn_rules(db):
    db.sql("""create or replace temp table decisions as with reasons as (select *,
        case when form_kind='embedded_task' and payload_form='greeting' and dialog_total_turns=1 then 'greeting'
             when form_kind='embedded_task' and payload_form in ('technical_review','transcript','service_log')
                  then payload_form
             when form_kind='embedded_task' and turn_lang_status='ru_interior' then 'mixed_language_review'
             when form_kind='embedded_task' and turn_lang_status='non_ru' then 'language_review'
             when form_kind='embedded_task' then form_kind
             when template_kind='movie_seo' then 'movie_seo'
             when template_kind='catalog_keywords' then 'catalog'
             when template_kind in ('device_slot','product_card','review_example') then 'template_with_user_slot'
             when form_kind='technical_markup_review' then
                  case when approved_frame then 'reviewed_frame' else 'mixed_review' end
             when form_kind<>'' then form_kind
             when approved_frame then 'reviewed_frame'
             when approved_membership is not null and qualified then 'reviewed_cluster_family'
             when turn_lang_status='ru_interior' then 'mixed_language_review'
             when turn_lang_status='non_ru' then 'language_review'
             when family<>'' and qualified then 'cluster_family_review'
             when repeating then 'loop_review'
             when matched_frame and neighbors>=2 then 'density_neighbors'
             when matched_frame then 'density_review'
             when copies>0 and not is_short_repeat then 'duplicate_review'
             when neighbors>=2 then 'neighbor_review'
             else 'authored_candidate' end reason_before_repeat from candidates),
        deduplicated as (select *,case when reason_before_repeat='authored_candidate'
            and is_short_repeat and record_id<>representative_id then 'short_repeat'
            else reason_before_repeat end turn_reason from reasons),
        resolved as (select *,case when turn_reason='greeting' and dialog_total_turns=1 then 'drop'
             when turn_reason in ('authored_candidate','greeting') then 'keep'
             when turn_reason in ('empty','exam_sheet','transcript','service_log','catalog','image_command','game_wrapper',
                                  'reviewed_frame','technical_review','material_review','reviewed_cluster_family','movie_seo') then 'drop'
             else 'review' end turn_status from deduplicated),
        chats as (select *,bool_or(turn_status<>'drop') over w chat_keep,
            bool_or(turn_status='keep') over w has_speech from resolved
            window w as (partition by source_release,dialog_id))
        select * exclude(has_speech),turn_status='keep' turn_keep,chat_keep as keep,
          case when has_speech then 'eligible_turn' when chat_keep then 'pending_review' else 'all_turns_drop' end chat_reason,
          case when turn_status='keep' then 'keep' else turn_reason end reason,turn_reason='greeting' is_greeting,
          'hybrid-2-exams' rule_version from chats""")
