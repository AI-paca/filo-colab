"""Record per-turn FastText evidence while preserving short and mixed-language inputs."""

import hashlib
import re
from pathlib import Path

import pyarrow as pa

LID176_SHA256 = "7e69ec5451bc261cc7844e49e4792a85d7f09c06789ec800fc4a44aec362764e"
SCHEMA = pa.schema(
    [
        ("record_id", pa.string()),
        ("turn_lang", pa.string()),
        ("turn_lang_score", pa.float64()),
        ("turn_lang_status", pa.string()),
    ]
)


def classify(labels, scores, word_count):
    if not labels or len(scores) == 0 or len(labels[0]) == 0:
        return None, None, "uncertain"
    language = labels[0][0].removeprefix("__label__")
    score = min(1.0, float(scores[0][0]))
    confident = {
        row[0].removeprefix("__label__")
        for row, prob in zip(labels, scores)
        if len(row) and len(prob) and prob[0] >= 0.8
    }
    if language == "ru" and score >= 0.8 and confident == {"ru"}:
        status = "ru_main"
    elif "ru" in confident and len(confident) > 1:
        status = "ru_mixed"
    elif language != "ru" and score >= 0.9 and word_count >= 8 and "ru" not in confident:
        status = "non_ru"
    else:
        status = "uncertain"
    return language, score, status


def interior_ru(model, raw):
    """Check interior lines separately only when the original evidence says non-Russian."""
    lines = [line.strip() for line in raw.splitlines() if line.strip()]
    interior = [line for line in lines[1:-1] if len(line) >= 12 and re.search("[А-Яа-яЁё]", line)]
    for start in range(0, len(interior), 128):
        labels, scores = model.predict(interior[start : start + 128])
        if any(row[0] == "__label__ru" and score[0] >= 0.8 for row, score in zip(labels, scores)):
            return True
    return False


def score_batch(model, batch):
    inputs, slices = [], []
    texts = batch.column("text_raw").to_pylist()
    for text in texts:
        lines = [line.strip() for line in (text or "").splitlines() if line.strip()]
        start = len(inputs)
        query = " ".join(lines)
        if lines:
            inputs.append(query)
            if len(lines) > 1:
                inputs.extend([lines[0], lines[-1]])
        slices.append((start, len(inputs), len(query.split())))
    labels, scores = model.predict(inputs) if inputs else ([], [])
    result = [classify(labels[a:b], scores[a:b], count) for a, b, count in slices]
    result = [
        (lang, prob, "ru_interior" if status == "non_ru" and interior_ru(model, raw) else status)
        for raw, (lang, prob, status) in zip(texts, result, strict=True)
    ]
    languages, probabilities, statuses = zip(*result)
    return pa.RecordBatch.from_arrays(
        [batch.column("record_id"), pa.array(languages), pa.array(probabilities), pa.array(statuses)],
        schema=SCHEMA,
    )


def language_evidence(db, path, table="turns"):
    if path is None:
        db.sql("""create or replace temp table languages as select record_id,NULL::varchar turn_lang,
            NULL::double turn_lang_score,'uncertain' turn_lang_status,'unavailable' model_sha256 from turns""")
        return
    import fasttext

    with Path(path).open("rb") as stream:
        sha = hashlib.file_digest(stream, "sha256").hexdigest()
    if Path(path).name == "lid.176.bin" and sha != LID176_SHA256:
        raise ValueError("lid.176.bin differs from the pinned FastText model")
    model = fasttext.load_model(str(path))
    reader = db.table(table).project("record_id,text_raw").fetch_arrow_reader(1024)
    scores = pa.Table.from_batches([score_batch(model, batch) for batch in reader], schema=SCHEMA)
    db.register("language_scores", scores)
    db.execute(
        "create or replace temp table languages as select *, ? model_sha256 from language_scores", [sha]
    )
    db.unregister("language_scores")
