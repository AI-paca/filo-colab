"""Mean H2 feature rates by GPT-6 speech act on the complete Table 11 panel.

Run from the FILO Git checkout with Python, DuckDB, NumPy, SciPy, regex and razdel:
    python site/act_profiles.py PATH/filo.duckdb PATH/filo-annotations

The input is the frozen research snapshot. The two output objects start at
turn 1 and 2. A value is the mean of turn-level event counts per Russian
author word, up to the H3/H4 cap of 161 words. Punctuation is an event count,
not the fraction of turns containing a sign. Mixed turns enter both means.
Each CI is a pointwise 95% percentile interval from 5,000 paired resamples
of whole dialogues. gapCI covers command minus request, computed within
each resample. These are not simultaneous confidence bands over 148 features.
These descriptive summaries do not replace within-dialogue significance tests.
"""

import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path
from tempfile import NamedTemporaryFile, TemporaryDirectory

for key in (
    "OPENBLAS_NUM_THREADS",
    "MKL_NUM_THREADS",
    "OMP_NUM_THREADS",
    "BLIS_NUM_THREADS",
    "VECLIB_MAXIMUM_THREADS",
):
    os.environ[key] = "1"

import duckdb
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
REVISION = "ae3ceb2b798c66666a846573c5a3bc45faea049f8e8e3da43fc9753663f154ed"
SCREEN = "4a1fb663f35dc54c9d860c5ef02bc9ae7a71ac96900d832791c90cd285fd00f6"
PANEL = "9308dc26b08f6bd1a7c2259c14c22d3072cea01aae95024dfea4df718680faa6"
ACTS = "e9270441907a4e252fbdecf4f4d7021184d867f62f51019a3e1d37f260c00765"
LIMIT = 161
BOOTSTRAP_REPEATS = 5000
SEED = 1049


def intervals(panel, keys):
    """One resample uses identical dialogue multiplicities for both starts and all labels."""
    rng = np.random.Generator(np.random.PCG64(SEED))
    n = len(panel)
    means = np.empty((BOOTSTRAP_REPEATS, 2, 2, len(keys)))
    for lo in range(0, BOOTSTRAP_REPEATS, 64):
        size = min(64, BOOTSTRAP_REPEATS - lo)
        draws = rng.integers(n, size=(size, n))
        draws += np.arange(size)[:, None] * n
        weights = np.bincount(draws.ravel(), minlength=size * n).reshape(size, n)
        totals = (weights @ panel.reshape(n, -1)).reshape(size, 2, 2, -1)
        # Denominators are the numbers of tagged turns, not the numbers of dialogues.
        counts = totals[..., -1:]
        if np.any(counts == 0):
            raise ValueError("Resample without tagged turns")
        means[lo : lo + size] = totals[..., :-1] / counts

    def bounds(values):
        pairs = np.quantile(values, [0.025, 0.975], axis=0, method="linear").T
        return dict(zip(keys, pairs.tolist(), strict=True))

    result = []
    for start in (0, 1):
        request = means[:, start, 0]
        command = means[:, start, 1]
        result.append(
            dict(
                requestCI=bounds(request),
                commandCI=bounds(command),
                gapCI=bounds(command - request),
            )
        )
    return result


def load_reference(target):
    # Isolate the exact research code from any changes in the working tree.
    files = [
        "progress",
        "stability",
        "verdicts",
        "annotation/surface",
        "segmentation/morphology",
        "segmentation/profiles",
        "segmentation/vocabulary",
        "speech_change/h2",
        "speech_change/stylometry",
        "speech_change/dynamics",
    ]
    for name in files:
        file = Path(target) / "filo" / (name + ".py")
        file.parent.mkdir(parents=True, exist_ok=True)
        (file.parent / "__init__.py").touch()
        file.write_bytes(
            subprocess.check_output(
                ["git", "show", f"{REVISION}:src/filo/{name}.py"], cwd=ROOT
            )
        )
    sys.path.insert(0, str(target))


def records(db, table, run):
    return [
        json.loads(r[0])
        for r in db.execute(
            f"select value from {table} where run_id=? order by ordinal", [run]
        ).fetchall()
    ]


def aggregate(db, annotations):
    from filo.speech_change import stylometry
    from filo.speech_change.dynamics import word_rates

    hashes = json.loads((ROOT / "configs/annotations.json").read_text())
    for key in [
        "alignment",
        "agent/agent",
        "agent/agent_spans",
        "agent/agent_withheld",
        "morphology/patterns",
        "morphology/profiles",
    ]:
        name = key + ".parquet"
        path = annotations / name
        with path.open("rb") as stream:
            assert hashlib.file_digest(stream, "sha256").hexdigest() == hashes[name]
        db.register(path.stem, db.from_parquet(str(path)))

    # Reconstruct the 185-to-148 dictionary, including the seven raw signs.
    patterns = dict(db.sql("select pattern_id,features from patterns").fetchall())
    rus = {k for k, fields in patterns.items() if "ru_words" in fields}
    features, coding, catalog = stylometry.vocabulary(patterns)
    signs = stylometry.SIGNS
    canonical = {r["feature"]: r["canonical"] for r in catalog} | {k: k for k in signs}
    h2 = "s09_speech_change."
    assert canonical == {
        r["feature"]: r["canonical"] for r in records(db, h2 + "h2_catalogue", SCREEN)
    }
    keys = [r["feature"] for r in records(db, h2 + "h2_word_screen", SCREEN)]
    assert (
        len(canonical) == 185
        and len(keys) == 148
        and set(keys) == set(canonical.values())
    )
    assert "cnt_pos_advb" in keys
    matrix = np.zeros((len(coding), len(keys)), dtype=np.int8)
    matrix[:, [keys.index(k) for k in features]] = coding
    punctuation = [(keys.index(k), i + 1) for i, k in enumerate(signs)]

    # Same intersection as request_to_command/correlations.ActCorrelations.
    h4 = "s10_request_to_command."
    lengths = {
        r["dialog_id"]: r["length"] for r in records(db, h4 + "h4_regime_panel", PANEL)
    }
    flags = {
        (r["dialog_id"], r["feature"]): r["trajectory"]
        for r in records(db, h4 + "h4_agent_oscillations", ACTS)
        if r["feature"] in ("request", "command")
    }
    ids = sorted(
        d for d in lengths if (d, "request") in flags and (d, "command") in flags
    )
    assert len(ids) == 5964 and sum(lengths[d] for d in ids) == 43125
    counts = []
    for start in (1, 2):
        stats = dict(
            turns=0, requests=0, commands=0, mixed=0, dialogs=len(ids), eligible=0
        )
        for d in ids:
            r, c = flags[d, "request"], flags[d, "command"]
            assert len(r) == len(c) == lengths[d]
            r, c = r[start - 1 :], c[start - 1 :]
            a, b, both = sum(r), sum(c), sum(x * y for x, y in zip(r, c))
            stats["turns"] += len(r)
            stats["requests"] += a
            stats["commands"] += b
            stats["mixed"] += both
            stats["eligible"] += int(a + b - 2 * both >= 3 and a > both and b > both)
        published = next(
            x
            for x in records(db, h4 + "h4_act_prevalence", PANEL)
            if x["start"] == start
        )
        assert all(published[k] == v for k, v in stats.items()), stats
        counts.append(stats)
    assert [tuple(c.values()) for c in counts] == [
        (43125, 2688, 18693, 220, 5964, 612),
        (37161, 2204, 15899, 176, 5964, 470),
    ]
    print(counts, flush=True)
    db.execute(
        "create temp table selected_ids as select unnest(?::varchar[]) dialog_id", [ids]
    )
    db.execute("""create temp table selected as
        select m.message_id,m.dialog_id,m.turn_index from s02_cleaning.messages m
        semi join selected_ids using(dialog_id) join agent a using(message_id)
        join alignment f using(message_id)
        where m.eligible and a.cleaning_error=false and f.eligible
        and f.fingerprint=unhex(sha256(m.record_id || chr(0) || m.text_raw))""")
    db.execute("""create temp table boundaries as
        select s.message_id,list([char_start,char_end] order by ordinal) spans,
               bool_or(speech_act='request') req, bool_or(speech_act in ('command','order')) cmd
        from agent_spans s semi join selected using(message_id)
        anti join agent_withheld using(message_id,ordinal)
        where s.role='user' group by 1""")
    cursor = db.execute("""select x.dialog_id, x.turn_index,m.text_raw,p.pattern_ids,b.spans,b.req,b.cmd
        from selected x join boundaries b using(message_id) join profiles p using(message_id)
        join s02_cleaning.messages m using(message_id)""")
    sums = np.zeros((2, 2, len(keys)))
    size = np.zeros((2, 2), dtype=int)
    index = {d: i for i, d in enumerate(ids)}
    # Per dialogue, start and label, keep the feature sums and the turn count.
    # Include dialogues with no relevant acts to preserve the full sampling frame.
    panel = np.zeros((len(ids), 2, 2, len(keys) + 1))
    seen = set()
    while rows := cursor.fetchmany(384):
        for dialog, turn, text, patterns, spans, req, cmd in rows:
            assert 1 <= turn <= lengths[dialog] and (dialog, turn) not in seen
            seen.add((dialog, turn))
            assert (req, cmd) == (
                flags[dialog, "request"][turn - 1],
                flags[dialog, "command"][turn - 1],
            )
            if not (req or cmd):
                continue
            words = list(stylometry.marked_words(text, patterns, spans, rus, "agent"))
            assert len(words) >= 3
            vector = word_rates(words, matrix, punctuation, LIMIT)
            for label, active in enumerate((req, cmd)):
                if active:
                    sums[: min(turn, 2), label] += vector
                    size[: min(turn, 2), label] += 1
                    cells = panel[index[dialog], : min(turn, 2), label]
                    cells[:, :-1] += vector
                    cells[:, -1] += 1
    assert len(seen) == 43125 and size.tolist() == [[2688, 18693], [2204, 15899]]
    assert np.array_equal(panel[..., -1].sum(axis=0), size)
    np.testing.assert_allclose(panel[..., :-1].sum(axis=0), sums, rtol=1e-12)
    confidence = intervals(panel, keys)
    result = []
    for j, stats in enumerate(counts):
        means = {
            name: dict(zip(keys, (sums[j, i] / size[j, i]).tolist(), strict=True))
            for i, name in enumerate(("request", "command"))
        }
        result.append({**means, **stats, **confidence[j]})
    return result


if __name__ == "__main__":
    with TemporaryDirectory() as tmp:
        load_reference(tmp)
        with duckdb.connect(
            sys.argv[1], read_only=True, config={"threads": 1, "memory_limit": "256MB"}
        ) as db:
            result = aggregate(db, Path(sys.argv[2]))
    out = Path(__file__).parent / "src/data/actProfiles.json"
    with NamedTemporaryFile(
        "w", dir=out.parent, prefix=".actProfiles-", delete=False
    ) as tmp:
        pending = Path(tmp.name)
        json.dump(result, tmp, indent=2, allow_nan=False)
        tmp.write("\n")
    pending.chmod(0o644)
    pending.replace(out)
