"""Select an interval teacher and search nested feature families on a fixed external panel."""

import json
import os
from concurrent.futures import ThreadPoolExecutor
from itertools import combinations
from pathlib import Path
from time import monotonic

import numpy as np
import pyarrow as pa
from scipy.sparse import csr_matrix
from sklearn.linear_model import SGDClassifier
from sklearn.preprocessing import StandardScaler

from filo.progress import track
from filo.runtime import CPU, workers
from filo.segmentation.profiles import dictionary

from . import control, quick_pos, surface
from .h1 import ROLES, blocks
from .training_matrix import search_windows


def membership(db, panel, teacher, seed, *, reserve=()):
    # The remainder of a partially answered book must stay blind when it is extended.
    protected = sorted({r["mid"] for r in panel} | set(reserve))
    db.register("external_ids", pa.table({"message_id": protected}))
    db.execute("""create or replace temp table protected as select message_id,dialog_id,sha256(text_raw) digest
        from selected semi join external_ids using(message_id)""")
    if db.sql("select count(*) from protected").fetchone()[0] != len(protected):
        raise ValueError("В резерве проверки есть сообщения вне выборки")
    if teacher == "human":
        db.execute("""create or replace temp view training_spans as select m.message_id,
            list(row(s.char_start,s.char_end,s.role) order by ordinal) spans
            from selected m join s04_annotation.human_messages h using(record_id)
            join s04_annotation.human_spans s using(record_id)
            where not h.cleaning_error and sha256(m.text_raw)=h.text_sha256 group by 1""")
        population = "semi join training_spans using(message_id)"
    elif teacher in ("bio", "agent"):
        db.execute("""create or replace temp view training_spans as
            select message_id,list(row(char_start,char_end,role) order by ordinal) spans
            from s04_annotation.agent_spans anti join s04_annotation.agent_withheld using(message_id,ordinal)
            group by 1""")
        population = """semi join (select message_id from s04_annotation.agent where cleaning_error=false) a using(message_id)
            anti join s04_annotation.agent_withheld using(message_id)"""
    else:
        raise ValueError(teacher)
    db.execute(
        f"""create or replace temp table membership_all as
        with pool as (select m.message_id,m.dialog_id,sha256(m.text_raw) digest from selected m
            join s03_segmentation.profiles using(message_id) join s02_cleaning.bio using(message_id)
            {population} where m.eligible),
        ranked as (select *,case when message_id in (select message_id from protected) then 'panel'
            when dialog_id in (select dialog_id from protected) or digest in (select digest from protected) then 'panel_guard'
            when hash(sha256(?||dialog_id))%5=0 then 'validation' else 'fit' end part from pool)
        select message_id, dialog_id, digest, case when part='fit' and digest in
            (select digest from ranked where part='validation') then 'validation_guard' else part end split
        from ranked""",
        [str(seed)],
    )
    db.execute("""create or replace temp view h1_membership as select * from membership_all
        where split in ('fit','validation')""")
    counts = db.sql(
        "select split,count(*) n,count(distinct dialog_id) dialogs from membership_all group by all order by 1"
    ).fetchall()
    if not {"fit", "validation"} <= {r[0] for r in counts}:
        raise ValueError("После исключения контроля мало диалогов для разбиения 80/20")
    return counts


# The two POS representations can overlap in meaning, but never share a column.
LANGUAGE_LABELS = {
    "A": "Части речи по Natasha без синтаксического разбора",
    "B": "Части речи, подробный разбор",
    "C": "Грамматические признаки",
    "D": "Одна категория на слово",
    "E": "Пунктуация",
}
EXTRA_GROUPS = {
    "F": ("Длина сообщения", ("raw_length",)),
    "G": ("Структура текста", ("raw_position", "raw_mean_word", "raw_newlines", "raw_after_colon")),
    "H": (
        "Алфавит, цифры и код",
        ("raw_latin", "raw_upper", "raw_digits", "non_ru_share", "has_code_block"),
    ),
}


PUNCTUATION = ("raw_comma", "raw_punctuation", "raw_question", "raw_colon", "raw_quotes", *quick_pos.SIGNS)


def bases_for(kernel):
    signs = [k for k in kernel if k in PUNCTUATION]
    return {"K": kernel, "P": [*quick_pos.subset(kernel), *signs], "R": signs}


def feature_groups(names):
    """Partition the actual predictors, rejecting missing or ambiguous assignments."""
    language = {
        "A": [k for k in names if k.startswith("fast_")],
        "B": [k for k in names if k.startswith("cnt_pos_")],
        "C": [k for k in names if k.startswith("cnt_") and not k.startswith("cnt_pos_")],
        "D": [k for k in names if k.startswith("b_")],
        "E": list(PUNCTUATION),
    }
    extras = {key: list(fields) for key, (_, fields) in EXTRA_GROUPS.items()}
    flat = [k for group in (*language.values(), *extras.values()) for k in group]
    if len(set(flat)) != len(flat) or sorted(flat) != sorted(names) or not all(language.values()):
        raise ValueError("Проверьте разбиение признаков на группы A–H")
    return language, extras


def combinations_of(groups, base=(), prefix=""):
    """Enumerate every nonempty group combination. The base uses the same columns in every fit."""
    for count in range(1, len(groups) + 1):
        for keys in combinations(groups, count):
            label = "+".join(keys)
            features = [*base, *(k for key in keys for k in groups[key])]
            if len(features) != len(set(features)):
                raise ValueError("Один признак дважды включён в модель")
            yield prefix + label, features


def best(records):
    return min(records, key=lambda r: (-r["accuracy"], r["size"], r["candidate"]))


def prune(initial, train_one, tolerance, base=(), *, core_size=None):
    """The linguistic kernel cannot be discarded while comparing H1.2 extensions."""
    if core_size is not None and (type(core_size) is not int or core_size < 1):
        raise ValueError("Размер ядра должен быть положительным целым числом")
    curve = [initial.copy()]
    sizes = []
    n = initial["size"] - len(base)
    while n > 1:
        keep_n = n - 1 if n <= 8 or initial["title"] == "H1.2" else max(8, int(0.66 * n))
        n = core_size if core_size is not None and keep_n < core_size < n else keep_n
        sizes.append(n)
    for keep_n in track(sizes, f"Сокращение {initial['candidate']}", "моделей"):
        last = curve[-1]
        ordered = sorted(
            (
                (weight, k)
                for weight, k in zip(last["importance"], last["features"], strict=True)
                if k not in base
            ),
            key=lambda p: (-p[0], p[1]),
        )
        keep = [*base, *(key for _, key in ordered[:keep_n])]
        curve.append(train_one(initial["candidate"] + f"/{len(keep)}", initial["title"], keep))
    plateau = decision(curve, tolerance)
    knee = max(curve, key=lambda r: (r["gap"], -r["size"]))
    core = plateau if core_size is None else fitted_core(curve, core_size)
    return dict(curve=curve, initial=curve[0], core=core, knee=knee, plateau=plateau)


def fitted_core(curve, size):
    """Select a fitted point on the pruning path, with its own coefficients and scores."""
    if type(size) is not int or size < 1:
        raise ValueError("Размер ядра должен быть положительным целым числом")
    target = min(size, curve[0]["size"])
    return next(r for r in curve if r["size"] == target)


def compare(train_one, sets, title, branch=""):
    sets = list(sets)

    def estimate(pair):
        key, features = pair
        return train_one(key, title, features)

    with ThreadPoolExecutor(max_workers=min(workers(1750), max(1, CPU // 3))) as pool:
        return list(
            track(
                pool.map(estimate, sets),
                f"{title} · логистическая регрессия {branch}",
                "моделей",
                len(sets),
            )
        )


def language_search(names, train_one, tolerance, core_size):
    language, extras = feature_groups(names)
    trials = compare(train_one, combinations_of(language), "H1.1")
    path = prune(best(trials), train_one, tolerance, core_size=core_size)
    return dict(language_trials=trials, paths={"language": path}, groups={**language, **extras})


def extension_search(names, train_one, tolerance, first):
    language, extras = feature_groups(names)
    if first["groups"] != {**language, **extras}:
        raise ValueError("Изменился состав групп с момента расчёта H1.1")
    trials = first["language_trials"]
    paths = dict(first["paths"])
    bases = bases_for(paths["language"]["core"]["features"])
    grids, finalists = {}, []
    for code, base in bases.items():
        grid = compare(train_one, combinations_of(extras, base, code + "+"), "H1.2", code)
        grids[code] = grid
        path = prune(best(grid), train_one, tolerance, base)
        paths[code] = path
        # Drop at least one addition, unless only a single addition was selected.
        finalists.append(dict(best(path["curve"][1:] or path["curve"]), branch=code))
    all_trials = trials + [r for grid in grids.values() for r in grid]
    return dict(
        trials=all_trials,
        language_trials=trials,
        grids=grids,
        bases=bases,
        winner=best(all_trials),
        paths=paths,
        top3=finalists,
        groups={**language, **extras},
    )


def decision(curve, tolerance):
    """Elbow above the endpoint chord, restricted to the near-optimal plateau."""
    if tolerance < 0:
        raise ValueError("Допуск не может быть отрицательным")
    ordered = sorted(curve, key=lambda r: r["size"])
    x = np.array([r["size"] for r in ordered], float)
    y = np.array([r["accuracy"] for r in ordered])
    chord = np.interp(x, [x.min(), x.max()], [y[0], y[-1]])
    for r, gap in zip(ordered, y - chord):
        r["gap"] = float(gap)
    good = [r for r in ordered if r["accuracy"] >= max(y) - tolerance]
    return max(good, key=lambda r: (r["gap"], -r["size"])) if np.ptp(y) > tolerance else good[0]


def panel_matrix(db, panel, names, step):
    patterns = dictionary(db)
    windows = []
    offsets = []
    for row in panel:
        raw = row["raw"]
        ids = db.execute(
            "select pattern_ids from s03_segmentation.profiles where message_id=?", [row["mid"]]
        ).fetchone()[0]
        chunks = list(blocks(raw, [patterns[i] for i in ids], step))
        starts, values = surface.extract(raw, step, surface.H1_INDICES)
        quick = quick_pos.extract(raw, starts)
        if starts != [0] + [a for a, _, _ in chunks[1:]]:
            raise ValueError("Разные границы окон")
        end = starts[1:] + [len(raw)]
        offsets.append((len(windows), starts, end))
        for (a, b, v), surface_values, fast, left, right in zip(
            chunks, values, quick, starts, end, strict=True
        ):
            v.update({k: x for k, x in fast.items() if k.startswith("fast_")})
            v.update(zip(surface.FEATURES, surface_values))
            v["raw_comma"] = raw.count(",", left, right)
            v.update(zip(quick_pos.SIGNS, quick_pos.punctuation(raw, left, right)))
            windows.append([v.get(k, 0) for k in names])
    return np.asarray(windows, np.float32), offsets


def design(db, folder, step):
    original = json.loads((folder / "columns.json").read_text())
    raw = np.memmap(folder / "features", np.float32, mode="r").reshape(-1, len(original))
    # The older pos_* columns separate VERB and INFN after dictionary enrichment.
    # Keep the shared matrix intact for other studies and use unrefined tags here.
    cols = [i for i, k in enumerate(original) if not k.startswith("pos_") and k not in surface.EXCLUDED_H1]
    quick = quick_pos.matrix(db, folder, step)
    signs = quick_pos.matrix(db, folder, step, signs=True)
    names = [original[i] for i in cols] + list(quick_pos.COLUMNS) + list(quick_pos.SIGNS)
    if (folder / "design").exists():
        return names, np.memmap(folder / "design", dtype=np.float32, mode="r", shape=(len(raw), len(names)))
    matrix = np.memmap(folder / "design", dtype=np.float32, mode="w+", shape=(len(raw), len(names)))
    for start in range(0, len(raw), 8192):
        section = slice(start, start + 8192)
        matrix[section, : len(cols)] = raw[section, cols]
        matrix[section, len(cols) : len(cols) + len(quick_pos.COLUMNS)] = quick[section]
        matrix[section, -len(quick_pos.SIGNS) :] = signs[section]
    return names, matrix


def fit(db, folder, panel, teacher, seed, step, tolerance, core_size, first):
    folder = Path(folder)
    names, X = design(db, folder, step)
    counts = np.memmap(folder / "counts", np.int32, mode="r").reshape(-1, 6)
    docs = np.memmap(folder / "docs", np.int64, mode="r").reshape(-1, 5)
    if not np.array_equal(
        docs[:, 0], db.sql("select message_id from h1_membership order by 1").fetchnumpy()["message_id"]
    ):
        raise ValueError("Изменился состав сообщений")
    split, length, denom = docs[:, 1:4].T
    if length.sum() != len(X) or len(counts) != len(X):
        raise ValueError("Разные размеры матриц")
    train = np.flatnonzero(np.repeat(split == 0, length))
    dev = np.flatnonzero(np.repeat(split == 1, length))
    offsets = np.r_[0, np.cumsum(length[split == 1])[:-1]]
    start = 3 if teacher == "bio" else 0
    weights = counts[:, start : start + 3]
    y = weights[train].argmax(axis=1)
    if len(np.unique(y)) < 2:
        raise ValueError("Для обучения нужны окна как минимум двух классов")
    external, bounds = panel_matrix(db, panel, names, step)

    def evaluate(labels):
        pairs = []
        for row, (first, starts, ends) in zip(panel, bounds, strict=True):
            spans = [(a, b, ROLES[labels[first + i]]) for i, (a, b) in enumerate(zip(starts, ends))]
            pairs.append((row["raw"], row["target"], spans))
        return control.metrics(pairs)

    def score(predicted):
        hits = np.add.reduceat(weights[dev, predicted.reshape(-1).astype(int)], offsets)
        return float(100 * np.mean(hits / denom[split == 1]))

    def train_one(name, title, features):
        begin = monotonic()
        cols = [names.index(k) for k in features]
        # L2 logistic regression, one class versus the rest. Fit the scale only on training windows.
        x = csr_matrix(X[np.ix_(train, cols)])
        scaler = StandardScaler(with_mean=False, copy=False)
        x = scaler.fit_transform(x)
        model = SGDClassifier(
            loss="log_loss",
            penalty="l2",
            alpha=1e-4,
            random_state=seed,
            learning_rate="constant",
            eta0=0.001,
            average=True,
            tol=None,
            max_iter=10,
            n_jobs=min(3, CPU),
        )
        model.fit(x, y)
        dev_score = score(model.predict(scaler.transform(X[np.ix_(dev, cols)])))
        labels = model.predict(scaler.transform(external[:, cols]))
        scores = evaluate(labels)
        params = dict(
            classes=model.classes_.tolist(),
            scale=scaler.scale_.tolist(),
            coef=model.coef_.tolist(),
            intercept=model.intercept_.tolist(),
        )
        importance = np.linalg.norm(model.coef_, axis=0)
        if os.environ.get("FILO_FIT_LOG"):
            print(
                name, len(features), round(scores["accuracy"], 3), round(monotonic() - begin, 1), flush=True
            )
        return dict(
            candidate=name,
            title=title,
            size=len(features),
            features=features,
            importance=importance.tolist(),
            parameters=params,
            seconds=monotonic() - begin,
            internal=dev_score,
            **scores,
        )

    if first is None:
        return language_search(names, train_one, tolerance, core_size)
    return extension_search(names, train_one, tolerance, first)


def run(
    db,
    data,
    panel,
    teacher,
    device,
    seed,
    step,
    tolerance=0.5,
    *,
    core_size=8,
    first=None,
    retrain=False,
    windows=None,
    reserve=(),
):
    """Fit H1.1 first. Only a matching H1.1 run can seed H1.2."""
    from hashlib import sha256

    from filo.results import publish

    counts = membership(db, panel, teacher, seed, reserve=reserve)
    if db.sql("""select count(*) from h1_membership where dialog_id in (select dialog_id from protected)
            or digest in (select digest from protected)""").fetchone()[0]:
        raise ValueError("В обучение попал диалог или текст из контроля")
    signature = db.sql("""select sum(hash(m.message_id,m.digest,m.split,p.pattern_ids,b.context_spans,t.spans)::hugeint)
            from membership_all m join s03_segmentation.profiles p using(message_id)
            join s02_cleaning.bio b using(message_id) left join training_spans t using(message_id)""").fetchone()[
        0
    ]
    key = sha256(json.dumps([(r["mid"], r["digest"], r["target"]) for r in panel]).encode()).hexdigest()
    params = dict(
        protocol="punctuation-families-v5",
        teacher=teacher,
        seed=seed,
        step=step,
        tolerance=tolerance,
        control=key,
        layers=str(signature),
        device=device,
    )

    def digest(settings):
        return sha256(json.dumps(settings, sort_keys=True).encode()).hexdigest()

    # Window values are independent of the requested number of predictors.
    window_key = digest(params)
    params.update(protocol="language-core-v6", core_size=core_size)
    if first is not None:
        if first["window_key"] != window_key or first["core_size"] != core_size:
            raise ValueError("Для H1.2 нужен расчёт H1.1 с теми же данными и размером ядра")
        params.update(protocol="extensions-v6", language_run=first["run_id"])
    cache_key = digest(params)
    db.execute("""create table if not exists s04_annotation.search_cache(
        cache_key varchar primary key,run_id varchar,result json)""")
    previous = db.execute(
        "select run_id,result from s04_annotation.search_cache where cache_key=?", [cache_key]
    ).fetchone()
    if previous and not retrain:
        return dict(
            json.loads(previous[1]),
            run_id=previous[0],
            cached=True,
            counts=counts,
            window_key=window_key,
            core_size=core_size,
        )
    with search_windows(db, step, windows, window_key) as matrix:
        result = fit(db, matrix, panel, teacher, seed, step, tolerance, core_size, first)
    groups = dict(language_grid=result["language_trials"])
    if first is not None:
        groups.update(
            logistic=result["trials"],
            short_list=result["top3"],
            extension_grid=[r for grid in result["grids"].values() for r in grid],
        )
    for group, path in result["paths"].items():
        groups["curve_" + group] = path["curve"]
        groups["core_" + group] = [path["core"]]
        groups["knee_" + group] = [path["knee"]]
    rid = publish(db, "h1", params, groups)
    db.execute("begin")
    try:
        db.execute(
            "create table if not exists s04_annotation.h1_membership(run_id varchar,message_id integer,split varchar)"
        )
        db.execute("delete from s04_annotation.h1_membership where run_id=?", [rid])
        db.execute(
            "insert into s04_annotation.h1_membership select ?,message_id,split from membership_all", [rid]
        )
        db.execute(
            "insert or replace into s04_annotation.search_cache values (?,?,?)",
            [cache_key, rid, json.dumps(result, allow_nan=False)],
        )
        db.commit()
    except BaseException:
        db.rollback()
        raise
    return dict(result, run_id=rid, cached=False, counts=counts, window_key=window_key, core_size=core_size)
