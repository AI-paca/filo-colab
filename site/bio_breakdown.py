"""BIO fragment and routing counts for the 473,520 eligible messages.

Run with DuckDB and razdel in this Git checkout:
    python site/bio_breakdown.py PATH/filo.duckdb PATH/filo-annotations

fragments[0], [1], [2] mean zero, one and at least two distinct context spans
after whitespace normalization.
"""

import hashlib
import json
import subprocess
import sys
from pathlib import Path

import duckdb

from cross_counts import composition, normalized

ROOT = Path(__file__).resolve().parents[1]
REFERENCE = "ae3ceb2b798c66666a846573c5a3bc45faea049f8e8e3da43fc9753663f154ed"


def router_bypass():
    source = subprocess.check_output(
        ["git", "show", f"{REFERENCE}:src/filo/cleaning/bio/router.py"], cwd=ROOT
    )
    namespace = {}
    exec(compile(source, "filo/cleaning/bio/router.py", "exec"), namespace)
    return namespace["bypass"]


def export(database, annotations):
    directory = ROOT / "site/src/data"
    previous = json.loads((directory / "cross.json").read_text())
    hashes = json.loads((ROOT / "configs/annotations.json").read_text())
    bypass = router_bypass()
    groups = {
        key: dict(n=0, bypass=0, fragments=[dict(n=0) for _ in range(3)])
        for key in ("user", "mixed", "context")
    }
    mismatch = 0
    with duckdb.connect(
        str(database), read_only=True, config={"threads": 1, "memory_limit": "256MB"}
    ) as db:
        for name, relative in [
            ("bio", "bio/spans.parquet"),
            ("alignment", "alignment.parquet"),
        ]:
            file = annotations / relative
            with file.open("rb") as stream:
                assert (
                    hashlib.file_digest(stream, "sha256").hexdigest()
                    == hashes[relative]
                )
            db.register("saved_" + name, db.from_parquet(str(file)))
        cursor = db.execute("""
            select m.text_raw, b.context_spans, b.route
            from s02_cleaning.messages m join s02_cleaning.bio b using(message_id)
            join saved_bio s using(message_id) join saved_alignment a using(message_id)
            where m.eligible and a.eligible and b.model_version=s.model_version and b.route=s.route
              and b.context_spans=s.context_spans
              and a.fingerprint=unhex(sha256(m.record_id || chr(0) || m.text_raw))
        """)
        while rows := cursor.fetchmany(1024):
            for text, intervals, route in rows:
                context = normalized(text, intervals)
                gaps = []
                start = 0
                for a, b in context:
                    gaps.append((start, a))
                    start = b
                gaps.append((start, len(text)))
                key = composition(normalized(text, gaps), context)
                row = groups[key]
                bucket = row["fragments"][min(len(context), 2)]
                row["n"] += 1
                bucket["n"] += 1
                assert route in ("encoder", "short_bypass")
                short = route == "short_bypass"
                mismatch += short != bypass(text)
                row["bypass"] += short
    assert mismatch == 0, f"{mismatch} routing discrepancies"
    counts = {key: row["n"] for key, row in groups.items()}
    assert counts == json.loads((directory / "bio.json").read_text())
    assert sum(counts.values()) == previous["n"] == 473520
    for key, row in groups.items():
        assert row["n"] == sum(previous["byRole"][key].values())
        assert row["n"] == sum(previous["byAgentFlag"][key].values())
        assert row["n"] == sum(item["n"] for item in row["fragments"])
        assert row["bypass"] <= row["fragments"][0]["n"]
    result = dict(n=previous["n"], **groups)
    (directory / "bioBreakdown.json").write_text(json.dumps(result, indent=2) + "\n")
    print(result)


if __name__ == "__main__":
    export(Path(sys.argv[1]), Path(sys.argv[2]))
