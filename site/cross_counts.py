"""Aggregate BIO × agent composition on the article's 473,520 eligible messages.

Run with Python + DuckDB:
    python site/cross_counts.py PATH/filo.duckdb PATH/filo-annotations

Rows and columns follow src/filo/annotation/reliability.py::kind, ignoring
whitespace. Agent roles are the stored annotations, before filtering spans
for downstream analysis. The three-column display combines context and
other as "no user speech". Agreement in composition does not imply exact
agreement on boundaries or correctness against a human reference.
"""

import hashlib
import json
import sys
from pathlib import Path

import duckdb


def normalized(text, spans):
    """Intervals with the same non-whitespace characters have one representation."""
    out = []
    for left, right in spans:
        while left < right and text[left].isspace():
            left += 1
        while right > left and text[right - 1].isspace():
            right -= 1
        if left == right:
            continue
        if out and not text[out[-1][1] : left].strip():
            left = out.pop()[0]
        out.append((left, right))
    return out


def composition(user, context):
    if user:
        return "mixed" if context else "user"
    return "context" if context else "other"


def matrix(*columns):
    return {row: dict.fromkeys(columns, 0) for row in ("user", "mixed", "context")}


def export(database, annotations):
    counts = matrix("user", "mixed", "context", "other")
    eligibility = matrix("usable", "excluded", "undecided")
    statuses = {False: "usable", True: "excluded", None: "undecided"}
    exact = 0
    hashes = json.loads((Path(__file__).resolve().parents[1] / "configs/annotations.json").read_text())
    with duckdb.connect(str(database), read_only=True, config={"threads": 1, "memory_limit": "320MB"}) as db:
        for name, relative in [
            ("bio", "bio/spans.parquet"),
            ("agent", "agent/agent.parquet"),
            ("spans", "agent/agent_spans.parquet"),
        ]:
            path = annotations / relative
            with path.open("rb") as stream:
                assert hashlib.file_digest(stream, "sha256").hexdigest() == hashes[relative]
            db.register("saved_" + name, db.from_parquet(str(path)))
        # Verify message IDs against the same frozen population, not a live notebook.
        matched = db.execute("""
            select count(*), count(distinct m.message_id)
            from s02_cleaning.messages m join s02_cleaning.bio b using(message_id)
            join saved_bio s using(message_id)
            where m.eligible and b.context_spans = s.context_spans
        """).fetchone()
        assert matched == (473520, 473520), "Incompatible BIO snapshot"
        maximum = db.execute("select max(message_id) from s02_cleaning.messages").fetchone()[0]
        for lo in range(1, maximum + 1, 30000):
            cursor = db.execute(
                """
                with spans as (
                    select message_id, list(row(char_start, char_end, role) order by ordinal) as roles
                    from saved_spans where message_id between $1 and $2 group by message_id
                )
                select m.text_raw, b.context_spans, s.roles, a.cleaning_error
                from s02_cleaning.messages m join saved_bio b using(message_id)
                join saved_agent a using(message_id) join spans s using(message_id)
                where m.eligible and m.message_id between $1 and $2
            """,
                [lo, lo + 29999],
            )
            while rows := cursor.fetchmany(1024):
                for text, intervals, roles, flag in rows:
                    context = normalized(text, intervals)
                    start = 0
                    gaps = []
                    for a, b in context:
                        gaps.append((start, a))
                        start = b
                    gaps.append((start, len(text)))
                    user = normalized(text, gaps)
                    agent_user = normalized(text, [(a, b) for a, b, role in roles if role == "user"])
                    agent_context = normalized(text, [(a, b) for a, b, role in roles if role == "context"])
                    source = composition(user, context)
                    target = composition(agent_user, agent_context)
                    counts[source][target] += 1
                    eligibility[source][statuses[flag]] += 1
                    exact += user == agent_user and context == agent_context

    root = Path(__file__).with_name("src") / "data"
    bio = {key: sum(row.values()) for key, row in counts.items()}
    assert bio == json.loads((root / "bio.json").read_text())
    assert sum(bio.values()) == 473520
    assert sum(row["usable"] for row in eligibility.values()) == 409711
    agent = {key: sum(r[key] for r in counts.values()) for key in counts["user"]}
    same = sum(row[key] for key, row in counts.items())
    result = dict(
        n=sum(bio.values()),
        byRole=counts,
        byAgentFlag=eligibility,
        agent=agent,
        sameKind=same,
        sameBoundaries=exact,
    )
    (root / "cross.json").write_text(json.dumps(result, indent=2) + "\n")


if __name__ == "__main__":
    export(Path(sys.argv[1]), Path(sys.argv[2]))
