"""H1.2. Search three reduced logistic subsets. Measure actual raw-text inference."""

import json
import os
from hashlib import sha256
from pathlib import Path
from tempfile import NamedTemporaryFile
from time import perf_counter

import numpy as np
from catboost import CatBoostClassifier
from sklearn.ensemble import ExtraTreesClassifier

from filo.progress import track
from filo.results import publish
from filo.runtime import CPU

from . import control, quick_pos, reliability, search, surface
from .h1 import ROLES
from .training_matrix import search_windows


def _archive(model, root):
    root.mkdir(exist_ok=True, parents=True)
    with NamedTemporaryFile(dir=root, suffix=".cbm") as tmp:
        model.save_model(tmp.name)
        digest = sha256(Path(tmp.name).read_bytes()).hexdigest()
        path = root / (digest + ".cbm")
        if not path.exists():
            import os

            os.link(tmp.name, path)
    return path


def estimators(device, seed):
    for depth in (4, 6, 8):
        yield (
            f"CatBoost · {depth}",
            CatBoostClassifier(
                iterations=80,
                depth=depth,
                random_seed=seed,
                task_type=device,
                thread_count=CPU,
                border_count=32,
                verbose=False,
                allow_writing_files=False,
            ),
        )
    for depth in (10, 18):
        yield (
            f"ExtraTrees · {depth}",
            ExtraTreesClassifier(
                n_estimators=32, max_depth=depth, random_state=seed, n_jobs=CPU, min_samples_leaf=8
            ),
        )


def raw_features(raw, features, step, method=None):
    """Build exactly the columns needed at inference, with the original window boundaries."""
    indices = {i for i, k in enumerate(surface.FEATURES) if k in features}
    starts, values = surface.extract(raw, step, indices)
    ends = starts[1:] + [len(raw)]
    if method is None:
        if any(k.startswith(("cnt_", "b_")) for k in features):
            method = quick_pos.FULL
        elif any(k.startswith("fast_") for k in features):
            method = "Natasha"
        else:
            method = quick_pos.REGEX
    if method not in quick_pos.methods(features):
        raise ValueError(f"{method} не поддерживает выбранные признаки")
    vectors = quick_pos.window_features(raw, starts, step, method, features)
    if "has_code_block" in features:
        from filo.segmentation.vocabulary import has_code_block

        for a, b, v in zip(starts, ends, vectors, strict=True):
            v["has_code_block"] = has_code_block(raw[a:b].strip())
    matrix = []
    for vec, left, right, extra in zip(vectors, starts, ends, values, strict=True):
        vec.update(zip(surface.FEATURES, extra))
        if "raw_comma" in features:
            vec["raw_comma"] = raw.count(",", left, right)
        if any(k in features for k in quick_pos.SIGNS):
            vec.update(zip(quick_pos.SIGNS, quick_pos.punctuation(raw, left, right)))
        matrix.append([vec.get(k, 0) for k in features])
    return starts, ends, np.asarray(matrix, dtype=np.float32)


class Logistic:
    def __init__(self, params):
        self.scale = np.asarray(params["scale"])
        self.coef = np.asarray(params["coef"], np.float32)
        self.bias = np.asarray(params["intercept"])
        self.classes = np.asarray(params["classes"])

    def predict(self, matrix):
        scores = (matrix / self.scale).astype(np.float32) @ self.coef.T + self.bias
        return self.classes[
            scores.argmax(axis=1) if scores.shape[1] > 1 else (scores[:, 0] > 0).astype(int)
        ]


def decode(starts, ends, matrix, model):
    labels = model.predict(matrix).reshape(-1).astype(int)
    spans = []
    for a, b, k in zip(starts, ends, labels, strict=True):
        if spans and spans[-1][2] == ROLES[k]:
            spans[-1] = (spans[-1][0], b, ROLES[k])
        else:
            spans.append((a, b, ROLES[k]))
    return spans


def raw_spans(raw, features, step, model, method=None):
    return decode(*raw_features(raw, features, step, method), model)


def benchmark(model, features, step, panel, method):
    """Separate the time spent extracting predictors and producing the final intervals."""
    if Path("data/raw/stanza").is_dir():
        os.environ.setdefault("FILO_STANZA_DIR", str(Path("data/raw/stanza").resolve()))
    start = perf_counter()
    raw_spans("Переведи фразу «Луна над рекой».", features, step, model, method)
    warmup = perf_counter() - start
    times, extraction, pairs = [], [], []
    for row in track(panel, f"H1.2 · {method} · {len(features)} признаков", "сообщений"):
        start = perf_counter()
        matrix = raw_features(row["raw"], features, step, method)
        middle = perf_counter()
        spans = decode(*matrix, model)
        times.append(perf_counter() - start)
        extraction.append(middle - start)
        pairs.append((row["raw"], row["target"], spans))
    return dict(
        **control.metrics(pairs),
        **reliability.context_counts(pairs),
        by_kind=reliability.errors(pairs),
        warmup=warmup,
        seconds=sum(times),
        feature_ms=1000 * float(np.mean(extraction)),
        predict_ms=1000 * float(np.mean(np.subtract(times, extraction))),
        mean_ms=1000 * float(np.mean(times)),
        mean_s=float(np.mean(times)),
        p95_s=float(np.quantile(times, 0.95)),
        max_s=max(times),
    )


def method_trials(top, step, panel):
    """Hold the fitted regression fixed while changing the tagger within each branch."""
    rows = []
    for subset in top:
        model = Logistic(subset["parameters"])
        for method in quick_pos.methods(subset["features"]):
            scores = benchmark(model, subset["features"], step, panel, method)
            rows.append(
                dict(
                    branch=subset["branch"],
                    candidate=subset["candidate"],
                    method=method,
                    size=subset["size"],
                    **scores,
                )
            )
            if os.environ.get("FILO_FIT_LOG"):
                print(
                    "Tagger", subset["candidate"], method, scores["accuracy"], scores["mean_ms"], flush=True
                )
    return rows


def frontier(rows, minimum=0):
    """Fastest qualifying point, then every strictly better score as latency increases."""
    if not 0 <= minimum <= 100:
        raise ValueError("Порог совпадения задаётся в процентах от 0 до 100")
    eligible = []
    for row in rows:
        if not 0 <= row["accuracy"] <= 100 or not 0 < row["mean_ms"] < float("inf"):
            raise ValueError("Для сравнения нужны совпадение в процентах и положительное время")
        if row["accuracy"] >= minimum:
            eligible.append(row)
    eligible.sort(
        key=lambda r: (
            r["mean_ms"],
            -r["accuracy"],
            r.get("size", 0),
            r["candidate"],
            r["method"],
            r.get("model", ""),
        )
    )
    points = []
    for row in eligible:
        if not points or row["accuracy"] > points[-1]["accuracy"]:
            points.append(row)
    return points


def choose_methods(rows):
    """Screen within each branch before AutoML. Retain its most accurate efficient tagger."""
    chosen = []
    for key in ("K", "P", "R"):
        branch = [r for r in rows if r["branch"] == key]
        if not branch or len({r["candidate"] for r in branch}) != 1:
            raise ValueError("Нужен один сокращённый набор на каждую ветвь")
        winner = frontier(branch)[-1]
        for row in branch:
            row["advance"] = row is winner
        chosen.append(winner)
    return chosen


def compare_times(auto, top, minimum=None):
    """Rerank all measured pipelines without refitting or changing the stored observations."""
    bio = auto["bio"]
    if minimum is None:
        minimum = bio["accuracy"]
    subsets = {r["candidate"]: r for r in top}
    rows = [dict(bio, stage="BIO")]
    for r in auto["methods"]:
        subset = subsets[r["candidate"]]
        rows.append(
            dict(
                r,
                model="Логистическая регрессия",
                stage="logistic",
                features=subset["features"],
                importance=subset["importance"],
                parameters=subset["parameters"],
            )
        )
    rows.extend(dict(r, stage="automl") for r in auto["scores"])
    if (
        not bio["n"]
        or not bio["valid_chars"]
        or any((r["n"], r["valid_chars"]) != (bio["n"], bio["valid_chars"]) for r in rows)
    ):
        raise ValueError("Не совпадают объёмы проверки BIO и L(t)")
    points = frontier(rows[1:], minimum)
    for row in rows:
        row.update(
            min_agreement=minimum,
            speedup=bio["mean_ms"] / row["mean_ms"],
            gain=row["accuracy"] - bio["accuracy"],
            eligible=row["accuracy"] >= minimum if row["stage"] != "BIO" else None,
            efficient=any(row is point for point in points),
            selected=bool(points) and row is points[0],
        )
    return sorted(rows, key=lambda r: r["mean_ms"])


def benchmark_bio(data, panel):
    """Measure frozen BIO on the same raw strings. Never write into the corpus BIO layer."""
    import torch

    from filo.cleaning.bio.model import classify, load_model

    from .h1 import bio_spans

    folder = Path(data) / "models/context_bio"
    config = Path(__file__).resolve().parents[3] / "configs/h1/bio.json"
    device = "cuda" if torch.cuda.is_available() else "cpu"
    net, bias = load_model(folder, config, device)
    transitions = net.transitions().detach().cpu().numpy()

    def run(text):
        _, spans = classify(text, net, transitions, bias)
        return bio_spans(text, spans)

    begin = perf_counter()
    run("Переведи фразу «Луна над рекой».")
    warmup = perf_counter() - begin
    times, pairs = [], []
    for item in track(panel, "H1.2 · RuModernBERT", "сообщений"):
        start = perf_counter()
        spans = run(item["raw"])
        times.append(perf_counter() - start)
        pairs.append((item["raw"], item["target"], spans))
    return dict(
        candidate="BIO",
        model="BIO",
        branch="BIO",
        method="BIO",
        device=device,
        size=None,
        warmup=warmup,
        mean_ms=1000 * float(np.mean(times)),
        p95_s=float(np.quantile(times, 0.95)),
        max_s=max(times),
        by_kind=reliability.errors(pairs),
        **control.metrics(pairs),
    )


def finalists(selection):
    if set(selection.get("bases", {})) != {"K", "P", "R"}:
        raise ValueError("Нужны три ветви H1.2")
    expected = []
    language = selection["paths"]["language"]
    if language["core"] not in language["curve"]:
        raise ValueError("Для ядра H1.1 нет отдельной обученной модели")
    core = language["core"]["features"]
    for code, base in search.bases_for(core).items():
        curve = selection["paths"][code]["curve"]
        initial = search.best(selection["grids"][code])
        if curve[0]["candidate"] != initial["candidate"] or curve[0]["features"] != initial["features"]:
            raise ValueError("Сокращение должно начинаться с лучшего сочетания групп в каждой ветви")
        if selection["bases"][code] != base or any(r["features"][: len(base)] != base for r in curve):
            raise ValueError("Изменился состав основы H1.2")
        expected.append(dict(search.best(curve[1:] or curve), branch=code))
    if expected != selection["top3"]:
        raise ValueError("Сначала сократите все три набора признаков")
    return expected


def branch_matrix(db, folder, docs, step, features, method, names, X):
    """Reuse the source rows and replace only columns that require a different tagger."""
    matrix = X[:, [names.index(k) for k in features]].copy()
    changed = [
        k
        for k in features
        if (k.startswith("fast_") and method != "Natasha")
        or (k.startswith(("cnt_", "b_")) and method != quick_pos.FULL)
    ]
    if not changed:
        return matrix
    if method == quick_pos.FULL:
        # Coarse categories are sums of existing detailed parts of speech.
        for key in changed:
            columns = ["cnt_pos_" + p for p in quick_pos.broad_tags(key)]
            matrix[:, features.index(key)] = X[:, [names.index(k) for k in columns]].sum(axis=1)
        return matrix
    values = quick_pos.retag_matrix(db, folder, docs, step, changed, method)
    matrix[:, [features.index(k) for k in changed]] = values
    return matrix


def tune(db, folder, data, top, panel, teacher, seed, step, device, audit, reserved):
    trials = method_trials(top, step, panel)
    chosen = choose_methods(trials)
    base = {r["branch"]: r for r in top}
    models = {}
    bio = benchmark_bio(data, panel)
    if os.environ.get("FILO_FIT_LOG"):
        print("Selected", [(r["candidate"], r["method"]) for r in chosen], flush=True)
        print("BIO", bio, flush=True)
    names, X = search.design(db, folder, step)
    counts = np.memmap(folder / "counts", np.int32, mode="r").reshape(-1, 6)
    docs = np.memmap(folder / "docs", np.int64, mode="r").reshape(-1, 5)
    split, length, denom = docs[:, 1:4].T
    train = np.flatnonzero(np.repeat(split == 0, length))
    validation = (split == 1) & ~np.isin(docs[:, 0], reserved)
    if not validation.any():
        raise ValueError("Мало диалогов для внутренней проверки AutoML")
    dev = np.flatnonzero(np.repeat(validation, length))
    offsets = np.r_[0, np.cumsum(length[validation])[:-1]]
    start = 3 if teacher == "bio" else 0
    weights = counts[:, start : start + 3]
    y = weights[train].argmax(axis=1)
    ranking = []
    champions = []
    for subset in chosen:
        features = base[subset["branch"]]["features"]
        matrix = branch_matrix(db, folder, docs, step, features, subset["method"], names, X)
        x, check = matrix[train], matrix[dev]
        champion = None
        options = list(estimators(device, seed))
        for name, model in track(options, f"AutoML · {subset['branch']}", "моделей"):
            begin = perf_counter()
            model.fit(x, y)
            pred = model.predict(check).reshape(-1).astype(int)
            hits = np.add.reduceat(weights[dev, pred], offsets)
            score = float(100 * np.mean(hits / denom[validation]))
            row = dict(
                candidate=subset["candidate"],
                branch=subset["branch"],
                model=name,
                method=subset["method"],
                internal=score,
                fit_s=perf_counter() - begin,
            )
            ranking.append(row)
            if os.environ.get("FILO_FIT_LOG"):
                print(row, flush=True)
            if champion is None or score > champion[0]["internal"]:
                champion = row, model
        champions.append((*champion, subset))
    scores = []
    for row, model, subset in champions:
        fields = base[subset["branch"]]["features"]
        info = dict(
            **row,
            **benchmark(model, fields, step, panel, subset["method"]),
            features=fields,
            size=len(fields),
            logistic=subset["accuracy"],
            importance=model.feature_importances_.tolist(),
        )
        models[(row["candidate"], row["model"])] = model
        if isinstance(model, CatBoostClassifier):
            info["weights"] = _archive(model, Path(data) / "models/h1").name
        scores.append(info)
    audit_rows = []
    diagnostics = []
    predictions = []
    for r in scores:
        model = models[(r["candidate"], r["model"])]
        pairs, times = [], []
        for item in track(audit, f"Проверка ошибок · {r['branch']}", "сообщений"):
            start_time = perf_counter()
            spans = raw_spans(item["raw"], r["features"], step, model, r["method"])
            times.append(perf_counter() - start_time)
            pair = item["raw"], item["target"], spans
            pairs.append(pair)
            predictions.append(
                dict(
                    candidate=r["candidate"],
                    model=r["model"],
                    method=r["method"],
                    mid=item["mid"],
                    spans=spans,
                    seconds=times[-1],
                    **reliability.context_counts([pair]),
                )
            )

        def group(field):
            data = [(pair, t) for item, pair, t in zip(audit, pairs, times, strict=True) if item[field]]
            time = [t for pair, t in data]
            return [pair for pair, t in data], dict(
                mean_ms=1000 * float(np.mean(time)) if time else None, max_s=max(time, default=None)
            )

        balanced, by_type = group("balanced")
        routing, random_time = group("routing")
        r["audit_counts"] = reliability.context_counts(balanced)
        errors = reliability.errors(balanced)
        label = dict(candidate=r["candidate"], branch=r["branch"], model=r["model"], method=r["method"])
        for outcome in reliability.zero_counts(reliability.errors(routing), len(scores)):
            diagnostics.append(dict(**label, **outcome, **random_time, features=r["features"]))
        audit_rows.extend([dict(**label, **e) for e in errors])
        for task in ("speech", "classification"):
            diagnostics.append(
                dict(
                    **label,
                    **reliability.limits(errors, task, len(scores)),
                    **by_type,
                    features=r["features"],
                )
            )
    return dict(
        methods=trials,
        bio=bio,
        predictions=predictions,
        leaderboard=ranking,
        scores=scores,
        audit_rows=audit_rows,
        diagnostics=diagnostics,
        reserved=len(reserved),
        audit_ids=[
            dict(
                mid=r["mid"],
                kind=r["kind"],
                reason=r["reason"],
                balanced=r["balanced"],
                routing=r["routing"],
            )
            for r in audit
        ],
    )


def run(
    db,
    data,
    selection,
    panel,
    teacher,
    device,
    seed,
    step,
    *,
    repeat=False,
    windows=None,
    reserve=(),
    per_type=200,
    route_n=1000,
):
    from hashlib import sha256

    top = finalists(selection)
    search.membership(db, panel, teacher, seed, reserve=reserve)
    audit, reserved = reliability.audit_sample(db, seed, per_type, route_n)
    signature = sha256(
        json.dumps([(r["mid"], r["digest"], r["target"], r["reason"]) for r in audit]).encode()
    ).hexdigest()
    params = dict(
        protocol="branch-taggers-bio-v5",
        audit=signature,
        per_type=per_type,
        route_n=route_n,
        selection=selection["run_id"],
        device=device,
        step=step,
        seed=seed,
        teacher=teacher,
    )
    db.execute("""create table if not exists s04_annotation.automl_cache(
        settings varchar primary key,run_id varchar,result json)""")
    key = json.dumps(params, sort_keys=True)
    previous = db.execute(
        "select run_id,result from s04_annotation.automl_cache where settings=?", [key]
    ).fetchone()
    recorded_device = device
    if previous and not repeat:
        # Only the measurements are reusable. The user's threshold can change on each run.
        result = json.loads(previous[1])
        result.pop("winner", None)
        for row in result["methods"] + result["scores"]:
            row.pop("over_second", None)
            row.pop("selected", None)
        return dict(result, run_id=previous[0], cached=True, device=recorded_device)
    with search_windows(db, step, windows, selection["window_key"]) as matrix:
        result = tune(db, matrix, data, top, panel, teacher, seed, step, device, audit, reserved)
    rid = publish(
        db,
        "h1",
        params,
        dict(
            method_timings=result["methods"],
            automl_trials=result["leaderboard"],
            raw_benchmarks=[result["bio"], *result["scores"]],
            audit_ids=result["audit_ids"],
            audit_counts=result["audit_rows"],
            risk=result["diagnostics"],
            intervals=result.pop("predictions"),
        ),
    )
    db.execute(
        "insert or replace into s04_annotation.automl_cache values (?,?,?)",
        [key, rid, json.dumps(result, allow_nan=False)],
    )
    return dict(result, run_id=rid, cached=False, device=device)
