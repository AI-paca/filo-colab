"""Compute the selected author profile once for H2 and both H5 coordinate systems."""

from collections import Counter, deque
from concurrent.futures import ProcessPoolExecutor
from multiprocessing import get_context
from unicodedata import category

import pyarrow as pa

from filo.progress import track
from filo.segmentation.profiles import UNITS, dictionary, word_offsets


def author_profile(text, ids, contexts, patterns, *, question_marks=False):
    """Count authored visible events and morphology assigned at the first word character."""
    if contexts == [[0, len(text)]]:
        return 0, Counter()
    frequencies = Counter()
    units = numbers = 0
    # With no context, every stored word contributes, including masked-text positions
    # already handled when the morphology snapshot was constructed.
    if not contexts:
        frequencies.update(ids)
    else:
        offsets = word_offsets(text)
        if len(offsets) != len(ids):
            raise ValueError("Разные числа исходных слов и профилей")
        words = iter(zip(offsets, ids))
        word = next(words, None)
        spans = iter(contexts)
        context = next(spans, None)

    question_positions = set()
    marks = Counter()
    if question_marks:
        from filo.segmentation.morphology import MASK, POLITE, QUOTES

        masked = MASK.sub(lambda m: " " * len(m[0]), text)
        visible = QUOTES.sub(lambda m: " " * len(m[0]), masked)
        question_positions = {i for i, char in enumerate(visible) if char == "?"}

        def authored_span(a, b):
            return all(right <= a or b <= left for left, right in contexts)

        marks["cnt_excl"] = sum(c == "!" and authored_span(i, i + 1) for i, c in enumerate(visible))
        marks["cnt_polite"] = sum(authored_span(*m.span()) for m in POLITE.finditer(visible))
    authored_questions = 0
    for match in UNITS.finditer(text):
        glyph = match[0]
        if glyph.isspace() or all(c.isspace() or category(c) == "Cf" for c in glyph):
            continue
        if contexts:
            start, end = match.span()
            while context and context[1] <= start:
                context = next(spans, None)
            authored = context is None or context[0] >= end
            while word and word[0][0] < end:
                if word[0][0] < start:
                    raise ValueError("Нарушен порядок исходных токенов")
                if authored:
                    frequencies[word[1]] += 1
                word = next(words, None)
            if not authored:
                continue
        authored_questions += match.start() in question_positions
        units += 1
        numbers += glyph.isdecimal()
    if contexts and word is not None:
        raise ValueError("Не удалось сопоставить исходное слово")
    counts = Counter()
    for pattern, n in frequencies.items():
        for feature in patterns[pattern]:
            counts[feature] += n
    counts.update(+marks)
    if authored_questions:
        counts["cnt_qmark"] = authored_questions
    if numbers:
        counts["number_token"] = numbers
    return units, counts


def outside_user_spans(length, spans):
    # A zero-width internal boundary keeps a token crossing two separate spans out.
    edges = [0, *(v for span in (spans or []) for v in span), length]
    return [[a, b] for a, b in zip(edges[::2], edges[1::2]) if a < b or 0 < a < length]


def _measure(rows, patterns, source, markers):
    output = []
    for mid, raw, ids, spans in rows:
        excluded = outside_user_spans(len(raw), spans) if source in ("agent", "l_model", "human") else spans
        units, counts = author_profile(raw, ids, excluded, patterns, question_marks=bool(markers))
        for k in {"cnt_qmark", "cnt_excl", "cnt_polite"} - markers:
            counts.pop(k, None)
        output.append((mid, units, list(counts), list(counts.values())))
    return output


def prepare(db, features, workers=1, source="bio", model_id=None, russian_only=False):
    """Build a session-local table in bounded ID ranges. Publish only complete results."""
    if workers < 1:
        raise ValueError("workers must be positive")
    if source == "bio":
        rows_sql = """select message_id,text_raw,pattern_ids,context_spans from selected
            join s03_segmentation.profiles using(message_id) join s02_cleaning.bio using(message_id)
            semi join (select message_id from s04_annotation.agent where cleaning_error is false) ok using(message_id)
            where eligible and message_id between ? and ?"""
    elif source == "agent":
        rows_sql = """with spans as (
            select message_id,list([char_start,char_end] order by ordinal) as bounds
            from s04_annotation.agent_spans anti join s04_annotation.agent_withheld using(message_id,ordinal)
            where role='user' and message_id between $1 and $2 group by message_id)
            select message_id,text_raw,pattern_ids,bounds from selected
            join s03_segmentation.profiles using(message_id) join s04_annotation.agent using(message_id)
            left join spans using(message_id) where eligible and cleaning_error is false and message_id between $1 and $2"""
    elif source == "human":
        rows_sql = """with spans as (
            select s.record_id,list([s.char_start,s.char_end] order by s.ordinal) bounds
            from s04_annotation.human_spans s join selected m using(record_id)
            where s.role='user' and m.message_id between $1 and $2 group by s.record_id)
            select m.message_id,m.text_raw,p.pattern_ids,s.bounds from selected m
            join s03_segmentation.profiles p using(message_id) join s04_annotation.human_messages h using(record_id)
            left join spans s using(record_id) where m.eligible and not h.cleaning_error and h.text_sha256=sha256(m.text_raw)
            and m.message_id between $1 and $2"""
    elif source == "l_model":
        if not model_id:
            raise ValueError("Для L укажите ключ опубликованного слоя")
        missing = db.execute(
            """select count(*) from selected m join s04_annotation.agent a using(message_id)
            where m.eligible and a.cleaning_error is false and not exists
            (select 1 from s04_annotation.l_messages l where l.model_id=? and l.message_id=m.message_id)""",
            [model_id],
        ).fetchone()[0]
        if missing:
            raise ValueError(f"В выбранном слое L отсутствуют сообщения: {missing}")
        rows_sql = """select m.message_id,m.text_raw,p.pattern_ids,
            list_transform(list_filter(l.spans,s -> s.role='user'),s -> [s.char_start,s.char_end])
            from selected m join s03_segmentation.profiles p using(message_id)
            join s04_annotation.agent a using(message_id) join s04_annotation.l_messages l using(message_id)
            where m.eligible and a.cleaning_error is false and m.message_id between $1 and $2 and l.model_id=$3"""
    else:
        raise ValueError(source)
    keys = sorted(set(features) | {"ru_words", "number_token"})
    positions = {name: i for i, name in enumerate(keys)}
    patterns = {
        p: [k for k in fields if k in positions and (not russian_only or "ru_words" in fields)]
        for p, fields in dictionary(db).items()
    }
    markers = {"cnt_qmark", "cnt_excl", "cnt_polite"} & set(keys)
    schema = pa.schema(
        [
            ("message_id", pa.int32()),
            ("units", pa.int32()),
            ("indices", pa.list_(pa.int16())),
            ("amounts", pa.list_(pa.int32())),
        ]
    )

    def store(batch):
        if not batch:
            return
        mids, units, names, amounts = zip(*batch)
        table = pa.Table.from_arrays(
            [mids, units, [[positions[k] for k in row] for row in names], amounts], schema=schema
        )
        db.register("bio_count_batch", table)
        try:
            db.execute("insert into prepared_author select * from bio_count_batch")
        finally:
            db.unregister("bio_count_batch")

    lo, hi = db.sql("select min(message_id),max(message_id) from selected where eligible").fetchone()
    db.execute("begin")
    try:
        db.execute(
            "create or replace temp table prepared_author(message_id integer, units integer, indices smallint[], amounts integer[])"
        )
        pool = ProcessPoolExecutor(workers, mp_context=get_context("spawn")) if workers > 1 else None
        try:
            pending = deque()
            for start in track(range(lo or 0, (hi or -1) + 1, 1024), "H4 · речевые акты", "пакетов"):
                params = [start, start + 1023]
                if source == "l_model":
                    params.append(model_id)
                rows = db.execute(rows_sql, params).fetchall()
                if pool:
                    pending.append(pool.submit(_measure, rows, patterns, source, markers))
                    if len(pending) >= workers * 2:
                        store(pending.popleft().result())
                else:
                    store(_measure(rows, patterns, source, markers))
            while pending:
                store(pending.popleft().result())
        finally:
            if pool:
                pool.shutdown(cancel_futures=True)
        db.commit()
    except BaseException:
        db.rollback()
        raise
    return keys
