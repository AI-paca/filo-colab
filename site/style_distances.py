"""Anonymous POS13 L1 trajectories for H5.

Run from the research checkout with its Python dependencies:
    python site/style_distances.py PATH/filo.duckdb [optional-vectors.npz]

pairs[0] starts at turn 1 and pairs[1] at turn 2. A is the starting turn,
B the final turn. Rows use the research STYLES order (business, spoken,
fiction, science, journalism), zero-based. The 12 numeric fields are
    0,1    closest style A,B (no ties in these two samples)
    2      greatest positive gain (5=no approach, 6=tied gain)
    3:7    projected A.x, A.y, B.x, B.y on the shared MDS map
    7,8    minimum distance / matched radius across all five styles at A,B
    9      minimum distance / fixed 50-word radius at B
    10,11  matched-radius membership masks A,B (1 << style)
All decisions precede rounding. Each named example includes its nearest
styles across turns 1, 2 and last, plus [d1,d2,dLast,radius] for each style.
"""

import json
import os
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory, NamedTemporaryFile

os.environ["OPENBLAS_NUM_THREADS"] = os.environ["OMP_NUM_THREADS"] = "1"

import duckdb
import numpy as np
from scipy.spatial.distance import cdist
from scipy.sparse.linalg import eigsh


REVISION = "ae3ceb2b798c66666a846573c5a3bc45faea049f8e8e3da43fc9753663f154ed"
RUN = "d38f6346b1327b9f5ec989e1e07e8399745e61bcce659d1648b6fdcfd422e52b"
ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "site/src/data"


def load_reference(folder):
    for name in (
        "progress",
        "stability",
        "verdicts",
        "annotation/surface",
        "segmentation/profiles",
        "segmentation/morphology",
        "segmentation/vocabulary",
        "speech_change/h2",
        "speech_change/stylometry",
        "register_comparison/reference_chunks",
        "register_comparison/h5",
    ):
        path = Path(folder) / "filo" / (name + ".py")
        path.parent.mkdir(parents=True, exist_ok=True)
        (path.parent / "__init__.py").touch()
        path.write_bytes(
            subprocess.check_output(
                ["git", "show", f"{REVISION}:src/filo/{name}.py"], cwd=ROOT
            )
        )
    sys.path.insert(0, str(folder))


def reference(db, mapping, styles):
    def rows(table):
        query = f"""select value from s12_register_comparison.h5_register_{table}
                    where run_id=? and (value->>'metric')='L1' and (value->>'features')='POS13'"""
        return [json.loads(v) for (v,) in db.execute(query, [RUN]).fetchall()]

    source = rows("reference_centers")
    centers = {(v["style"], v["feature"]): v["center"] for v in source}
    fixed = {v["style"]: v["radius95"] for v in source}
    r50 = np.array([fixed[s] for s in styles])
    radii = np.full((51, len(styles)), np.nan)
    for row in rows("length_radii"):
        radii[row["words"], styles.index(row["style"])] = row["radius95"]
    assert len(centers) == 65 and np.isfinite(radii[2:]).all()
    np.testing.assert_allclose(radii[50], r50, rtol=0, atol=1e-12)
    return np.array([[centers[s, k] for k in mapping] for s in styles]), radii, r50


def endpoints(db, mapping):
    from filo.speech_change.stylometry import marked_words
    from filo.segmentation.profiles import dictionary

    patterns = dictionary(db)
    russian = {k for k, v in patterns.items() if "ru_words" in v}
    lookup = np.zeros((max(patterns) + 1, len(mapping)), dtype=np.int8)
    for pattern in russian:
        lookup[pattern] = [
            sum(f in patterns[pattern] for f in fields) for fields in mapping.values()
        ]

    # Same endpoints and guard as stylometry.endpoints. Do not renumber
    # missing turns. Only the equal-length comparisons use the 50-word cap.
    db.execute("""create temp table labels as
        select message_id,list([char_start,char_end] order by ordinal) spans
        from s04_annotation.agent_spans anti join s04_annotation.agent_withheld using(message_id,ordinal)
        where role='user' group by 1""")
    db.execute("""create temp table candidates as
        with ready as (
          select m.message_id,m.dialog_id,
              case when m.turn_index=1 then 0 when m.turn_index=m.dialog_total_turns then 2 else 1 end j
          from s02_cleaning.messages m join s04_annotation.agent a using(message_id)
          semi join labels using(message_id)
          where m.eligible and a.cleaning_error is false and m.dialog_total_turns>1
            and m.turn_index in (1,2,m.dialog_total_turns)
        ), pairs as (
          select * from ready qualify max(j) over(partition by dialog_id)=2
                                  and min(j) over(partition by dialog_id)<2
        )
        select message_id,dense_rank() over(order by dialog_id)-1 i,j from pairs""")
    n, maximum = db.sql("select max(i)+1,max(message_id) from candidates").fetchone()
    sizes = np.zeros((n, 3), dtype=int)
    vectors = np.zeros((n, 3, len(mapping)), dtype=np.int16)
    for lo in range(1, maximum + 1, 40000):
        cursor = db.execute(
            """
            select c.i,c.j,m.text_raw,p.pattern_ids,s.spans
            from candidates c join s02_cleaning.messages m using(message_id)
            join s03_segmentation.profiles p using(message_id)
            join labels s using(message_id)
            where c.message_id between $1 and $2 and len(p.pattern_ids)>=3
        """,
            [lo, lo + 39999],
        )
        while batch := cursor.fetchmany(512):
            for i, j, text, ids, spans in batch:
                if (
                    len(spans) == 1
                    and not text[: spans[0][0]].strip()
                    and not text[spans[0][1] :].strip()
                ):
                    words = [k for k in ids if k in russian]
                else:
                    words = [
                        w if isinstance(w, int) else w[0]
                        for w in marked_words(text, ids, spans, russian, "agent")
                    ]
                if len(words) < 3:
                    continue
                assert not sizes[i, j]
                sizes[i, j] = len(words)
                if len(words) <= 50:
                    vectors[i, j] = lookup[words].sum(0)
        print(f"Checked up to row {lo + 39999}", flush=True)
    assert [int(((sizes[:, i] > 0) & (sizes[:, 2] > 0)).sum()) for i in (0, 1)] == [
        48441,
        32453,
    ]
    return sizes, vectors


def project(centers, sizes, vectors, valid):
    """Classical metric MDS of Manhattan distances, pooled across both windows.

    Each eligible turn occurs once (the 920 shared last turns are not
    duplicated). Include each reference center once. Collapsing duplicate
    feature vectors with multiplicity weights preserves the nonzero eigenpairs
    of the full double-centred matrix, avoiding a 17,529 by 17,529 allocation.
    """
    used = np.column_stack((valid, valid.any(1)))
    x = np.vstack((centers, vectors[used] / sizes[used][:, None]))
    positions, inverse, count = np.unique(
        x, axis=0, return_inverse=True, return_counts=True
    )
    gram = cdist(positions, positions, metric="cityblock")
    np.square(gram, out=gram)
    weight = count / count.sum()
    mu = gram @ weight
    gram -= mu[:, None]
    gram -= mu[None, :]
    gram += weight @ mu
    gram *= -0.5
    scale = np.sqrt(count)
    gram *= scale[:, None]
    gram *= scale[None, :]
    vals, vecs = eigsh(
        gram, k=2, which="LA", v0=np.linspace(0, 1, len(count)), tol=1e-11
    )
    assert vals.min() > 0
    xy = (vecs * np.sqrt(vals) / scale[:, None])[inverse.ravel(), ::-1]
    # Fix the signs to make the chart reproducible across LAPACK versions.
    xy[:, 0] *= 1 if xy[0, 0] < xy[2, 0] else -1
    xy[:, 1] *= 1 if xy[0, 1] > xy[2, 1] else -1
    xy = xy.round(5)
    result = np.zeros(sizes.shape + (2,))
    result[used] = xy[len(centers) :]
    return xy[: len(centers)], result


def coord_y(d, limits):
    y = (d / limits).min(1)
    outside = (d > limits).all(1)
    for precision in (5, 6, 7):
        rounded = y.round(precision)
        if np.array_equal(rounded > 1, outside):
            return rounded.tolist()
    raise AssertionError("Rounding changed a membership decision")


def encode_pairs(
    a, b, lengths, radii, r50, start_xy, end_xy, nearest_a, nearest_b, forward
):
    """Test all five radii, as the closest centre need not have the largest radius."""
    limits = radii[lengths]
    mask_a, mask_b = ((d <= limits).astype(int) @ (1 << np.arange(5)) for d in (a, b))
    unique_a, unique_b = ((m > 0) & ((m & (m - 1)) == 0) for m in (mask_a, mask_b))
    strict = unique_a & unique_b & (mask_a != mask_b)
    tied = (nearest_a < 0) | (nearest_b < 0)
    changed = ~tied & (nearest_a != nearest_b)
    expected = {5342: (2142, 0, 0), 3880: (1624, 0, 0)}
    assert (changed.sum(), tied.sum(), strict.sum()) == expected[len(a)]
    print(
        "Pairs",
        len(a),
        "changed nearest",
        changed.sum(),
        "tied",
        tied.sum(),
        "different exclusive areas",
        strict.sum(),
        flush=True,
    )

    return list(
        zip(
            nearest_a.tolist(),
            nearest_b.tolist(),
            forward.tolist(),
            *start_xy.T.tolist(),
            *end_xy.T.tolist(),
            coord_y(a, limits),
            coord_y(b, limits),
            coord_y(b, r50),
            mask_a.tolist(),
            mask_b.tolist(),
            strict=True,
        )
    )


def export(db, vectors_path=None):
    from filo.register_comparison import h5

    styles = h5.STYLES
    mapping = h5.coordinates(db, "POS13")
    centers, radii, r50 = reference(db, mapping, styles)
    sizes, vectors = endpoints(db, mapping)
    return summarize(h5, centers, radii, r50, sizes, vectors, vectors_path)


def summarize(h5, centers, radii, r50, sizes, vectors, vectors_path=None):
    styles = h5.STYLES
    assert styles[0] == "ref_business" and styles[2] == "ref_fiction"
    expected = json.loads((DATA / "results.json").read_text())
    valid = (
        (sizes[:, :2] == sizes[:, [2]]) & (sizes[:, [2]] >= 3) & (sizes[:, [2]] <= 50)
    )
    assert valid.sum(0).tolist() == [5342, 3880] and valid.all(1).sum() == 920
    if vectors_path:
        take = valid.any(1)
        np.savez_compressed(
            vectors_path,
            centers=centers,
            radii=radii,
            sizes=sizes[take],
            vectors=vectors[take],
            valid=valid[take],
        )

    landmarks, xy = project(centers, sizes, vectors, valid)

    # No rounding before applying the original 1e-12 tie and no-gain rules.
    def distance(mask, j):
        return h5._dist(
            vectors[mask, j] / sizes[mask, [j]][:, None], centers, "L1", "cpu"
        )

    output = []
    for j in (0, 1):
        mask = valid[:, j]
        a, b = distance(mask, j), distance(mask, 2)
        lengths = sizes[mask, 2]
        near_a, forward = h5._orient(a, b)
        near_b, reverse = h5._orient(b, a)
        for k, name in enumerate([*styles, "no_approach", "tie"]):
            target = expected["approach"][j][name]
            keep = forward == k
            assert (len(a), int(keep.sum()), int((reverse == k).sum())) == (
                target["n"],
                target["count"],
                target["reverse"],
            ), (name, keep.sum())
        if j == 0:
            assert (b > r50).all(1).sum() == 4106
            assert (b > radii[lengths]).all(1).sum() == 97
        output.append(
            encode_pairs(
                a,
                b,
                lengths,
                radii,
                r50,
                xy[mask, j],
                xy[mask, 2],
                near_a,
                near_b,
                forward,
            )
        )
    common = valid.all(1)
    first, second, last = [distance(common, j) for j in (0, 1, 2)]
    for row in h5._paired_windows(first, second, last, 1049):
        for key, value in expected["paired"][row["target"]].items():
            assert np.isclose(row[key], value, rtol=0, atol=1e-12), (
                key,
                row[key],
                value,
            )
    nearest_first, f = h5._orient(first, last)
    nearest_second, s = h5._orient(second, last)
    nearest_last = h5._orient(last, first)[0]
    eligible = np.isin(f, [styles.index("ref_fiction"), styles.index("ref_spoken")]) & (
        s == 5
    )
    # Choose an easily legible illustration with a clear lead and no gain
    # from the second turn. This is illustrative, not a frequency estimate.
    gain = np.sort(first - last, axis=1)
    quality = (
        gain[:, -1] - gain[:, -2] + 0.35 * gain[:, -1] + 0.5 * (last - second).min(1)
    )
    assert eligible.any()
    index = int(np.where(eligible, quality, -np.inf).argmax())

    def example_at(i):
        words = int(sizes[common, 2][i])
        record = {
            "words": words,
            "nearest": [
                int(near[i]) for near in (nearest_first, nearest_second, nearest_last)
            ],
        }
        record["map"] = xy[common][i].tolist()
        for k, style in enumerate(styles):
            values = first[i, k], second[i, k], last[i, k], radii[words, k]
            record[style] = [round(float(v), 5) for v in values]
        return record

    # The second illustration starts outside the science boundary and
    # finishes inside it. The change in absolute distance determines the
    # winning style, independently of the boundary crossing.
    science = styles.index("ref_science")
    radius = radii[6, science]
    moves = np.flatnonzero(
        (f == science)
        & (s == 5)
        & (sizes[common, 2] == 6)
        & (first[:, science] > radius)
        & (last[:, science] <= radius)
        & (first[:, science] - last[:, science] > 0.4)
    )
    assert len(moves) == 1
    i = int(moves[0])
    crossing = example_at(i)
    print(
        "Science crossing",
        crossing,
        "identical second and final distances",
        np.array_equal(second[i], last[i]),
        "identical POS13 counts",
        np.array_equal(vectors[common, 1][i], vectors[common, 2][i]),
    )
    # Illustrate a changed nearest style and the absence of a second-to-last
    # shift with a single actual dialogue, chosen for clarity, not prevalence.
    switch = (
        (nearest_first != nearest_last)
        & (nearest_first >= 0)
        & (nearest_last == f)
        & (s == 5)
        & (vectors[common, 1] == vectors[common, 2]).all(1)
    )
    assert switch.any()
    switched = np.where(switch, gain[:, -1], -np.inf).argmax()
    return dict(
        pairs=output,
        centers=landmarks.tolist(),
        r50=r50.round(5).tolist(),
        example=example_at(index),
        crossing=crossing,
        switchExample=example_at(switched),
    )


if __name__ == "__main__":
    with TemporaryDirectory() as tmp:
        load_reference(tmp)
        with duckdb.connect(
            sys.argv[1], read_only=True, config={"memory_limit": "256MB", "threads": 1}
        ) as db:
            data = export(db, sys.argv[2] if len(sys.argv) > 2 else None)
    with NamedTemporaryFile("w", dir=DATA, prefix=".distances-", delete=False) as file:
        json.dump(data, file, separators=(",", ":"), allow_nan=False)
        file.write("\n")
        pending = Path(file.name)
    pending.chmod(0o644)
    pending.replace(DATA / "styleDistances.json")
