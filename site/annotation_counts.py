"""Count the three message types without copying the corpus into the site.

Usage: python annotation_counts.py PATH/filo.duckdb PATH/filo-annotations/bio/spans.parquet
Requires duckdb. Use the same snapshot of messages and annotations as the article.
"""

import collections
import json
import sys
from pathlib import Path

import duckdb

db = duckdb.connect(sys.argv[1], read_only=True)
db.register("saved_bio", db.from_parquet(sys.argv[2]))
n, differing = db.execute("""
    select count(*), count(*) filter (where s.context_spans is distinct from b.context_spans)
    from s02_cleaning.bio s join saved_bio b using(message_id)
""").fetchone()
assert n == 473520 and differing == 0, "Mismatched annotation snapshot"
cursor = db.execute("""
    select text_raw, context_spans from s02_cleaning.messages join saved_bio using(message_id)
""")
counts = collections.Counter()
while rows := cursor.fetchmany(4096):
    for text, spans in rows:
        start = 0
        user = context = False
        for a, b in spans:
            user |= bool(text[start:a].strip())
            context |= bool(text[a:b].strip())
            start = b
        user |= bool(text[start:].strip())
        assert user or context
        counts["mixed" if user and context else "context" if context else "user"] += 1
assert sum(counts.values()) == n
Path(__file__).with_name("src").joinpath("data/bio.json").write_text(json.dumps(counts) + "\n")
