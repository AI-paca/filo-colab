"""Fit on bounded excerpts per release and assign clusters in batches."""

import numpy as np
import pandas as pd
import pyarrow as pa
from sklearn.cluster import MiniBatchKMeans
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.preprocessing import normalize
from threadpoolctl import threadpool_limits

from filo.progress import Bar


@threadpool_limits.wrap(limits=2)
def assignments(db, release, size):
    counts = db.execute(
        "select band,count(*) from excerpts where source_release=? group by 1 order by 1", [release]
    ).fetchall()
    bands, positions, order = [], [], []
    for band, n in counts:
        selected = np.random.RandomState(1953).choice(n, min(n, 8000), replace=False)
        bands.extend([band] * len(selected))
        positions.extend(selected.tolist())
        order.extend(range(len(order), len(order) + len(selected)))
    db.register("fit_keys", pa.table({"band": bands, "pos": positions, "ordinal": order}))
    sample = [
        row[0]
        for row in db.execute(
            "select excerpt from excerpts join fit_keys using(band,pos) where source_release=? order by ordinal",
            [release],
        ).fetchall()
    ]
    vectorizer = TfidfVectorizer(
        analyzer="char",
        ngram_range=(3, 4),
        min_df=2 if size > 100 else 1,
        max_features=40000,
        dtype=np.float32,
        sublinear_tf=True,
    )
    if size < 2 or not any(text.strip() for text in sample):
        return np.zeros(size, dtype=np.int32)
    try:
        matrix = vectorizer.fit_transform(sample)
    except ValueError as exc:
        if "empty vocabulary" in str(exc) or "After pruning" in str(exc):
            return np.zeros(size, dtype=np.int32)
        raise
    if min(matrix.shape) < 2:
        return np.zeros(size, dtype=np.int32)
    projector = TruncatedSVD(min(48, min(matrix.shape) - 1), random_state=1953).fit(matrix)
    vectors = np.empty((size, projector.components_.shape[0]), dtype=np.float32)
    cursor = db.execute("select excerpt from excerpts where source_release=? order by dialog_id", [release])
    bar = Bar(f"Кластеризация · {release}", size, "диалогов")
    start = 0
    while batch := cursor.fetchmany(3000):
        vectors[start : start + len(batch)] = normalize(
            projector.transform(vectorizer.transform([r[0] for r in batch]))
        )
        start += len(batch)
        bar.advance(len(batch))
    # Preserve the historical fit order, including its two independent fixed-seed models.
    return MiniBatchKMeans(
        n_clusters=min(1024, size), batch_size=2048, n_init=3, random_state=1953
    ).fit_predict(vectors)


def apply_reviewed_clusters(db, approved_path):
    db.execute(
        "create or replace temp table signatures(record_id varchar,family varchar,primary key(record_id,family))"
    )
    for row in pd.read_csv(approved_path, sep="\t").itertuples():
        db.execute(
            """insert into signatures select record_id,? from turns where source_release=?
            and regexp_matches(lower(trim(text_raw)),?,'s') on conflict do nothing""",
            [row.family, row.source_release, row.pattern],
        )
    db.execute("""create or replace temp table excerpts as with selected as (
        select source_release,dialog_id,turn_index,case when length(text_raw)<=240 then text_raw
          else left(text_raw,100)||' '||substr(text_raw,length(text_raw)//2,40)||' '||right(text_raw,100) end fragment
        from turns where turn_index in (1,(dialog_total_turns+1)//2,dialog_total_turns)),
        texts as (select source_release,dialog_id,string_agg(fragment,' ' order by turn_index) excerpt from selected group by all),
        bands as (select *,floor(log2(1+length(excerpt)))::integer band from texts)
        select *,row_number() over(partition by source_release,band order by dialog_id)-1 pos,
          row_number() over(partition by source_release order by dialog_id)-1 idx from bands""")
    db.execute(
        "create or replace temp table labels(source_release varchar, dialog_id varchar,k1024 integer)"
    )
    for release, n in db.sql(
        "select source_release,count(*) from excerpts group by 1 order by 1"
    ).fetchall():
        values = assignments(db, release, n)
        db.register("label_values", pa.table({"idx": np.arange(n), "k1024": values}))
        db.execute(
            "insert into labels select source_release,dialog_id,k1024 from excerpts join label_values using(idx) where source_release=?",
            [release],
        )
    db.execute("""create or replace temp table cluster_evidence as with flags as (
        select source_release,dialog_id,bool_or(form_kind in ('catalog','service_log','transcript','image_command','game_wrapper')) seed
        from classified group by all), measured as (
        select *,sum(seed::int) over w seeds,count(*) over w members from labels join flags using(source_release,dialog_id)
        window w as(partition by source_release,k1024))
        select *,concat('fix-clean-1/',source_release,'/k1024/',k1024) cluster_key,
        seeds>=3 and seeds>=0.8*members qualified from measured""")
