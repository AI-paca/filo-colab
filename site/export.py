"""Export only aggregate data for the web story. Read the supplied archive, never the live notebook."""

from collections import defaultdict
import io
import sys
import zipfile
import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TABLES = {
    name: {}
    for name in (
        "style_time_reversal",
        "style_time_reversal_after_first",
        "style_paired_windows",
        "language",
        "feature_groups",
        "clean_index",
        "by_words",
        "word_screen",
        "word_grid",
        "cleaning",
        "timing",
        "associations",
        "act_transitions",
        "view_46",
        "view_47",
        "raw_associations",
        "associations_after_first",
        "same_dialogs",
        "equal_length",
        "directions",
        "risk",
        "act_correlations",
        "style_transitions",
        "sequences",
        "group_codes",
    )
}


def load_archive(path):
    with zipfile.ZipFile(path) as archive:
        (csv_path,) = [
            s
            for s in archive.namelist()
            if s.startswith("public/assets/aistudio/tables") and s.endswith(".csv")
        ]
        with archive.open(csv_path) as raw:
            rows = csv.reader(io.TextIOWrapper(raw, "utf-8-sig", newline=""))
            next(rows)
            names = {}
            for table_id, row, key, value in rows:
                if row == "0" and key == "table":
                    names[table_id] = value
                elif row != "0" and names[table_id] in TABLES:
                    TABLES[names[table_id]].setdefault(row, {})[key] = value


def read(name):
    return TABLES[name].values()


def thresholds(file, start):
    return {r["feature"]: r for r in read(file) if int(r["start_turn"]) == start}


def shifts(start):
    full = thresholds("word_screen", start)
    same = thresholds("same_dialogs", start)
    equal = thresholds("equal_length", start)
    return {
        "all": sorted(float(r["q_discovery"]) for r in full.values()),
        "same": sorted(float(r["q_discovery"]) for r in same.values()),
        "equal": sorted(
            max(float(r["q_discovery"]), float(equal[key]["q_discovery"]))
            for key, r in full.items()
            if equal[key]["direction"] == r["direction"]
        ),
    }


def export_illustrations():
    # Only export the columns shown with the figures. In particular, the
    # archive's raw examples and IDs must never go into the public build.
    destination = ROOT / "site/src/data"
    tables = {name: list(read(name)) for name in TABLES}
    counts = defaultdict(list)
    for row in tables["word_grid"]:
        counts[(int(row["start_turn"]), int(row["n"]))].append(row["h1"] == "true")
    labels = json.loads((destination / "labels.json").read_text())
    labels.update(cnt_pos_advb="наречия")

    def label(k):
        return labels.get(k, k)

    def select(table, keys):
        return [[r[k] for k in keys.split()] for r in tables[table]]

    out = [
        [["Набор", "До очистки", "Удалено", "Без допуска", "Допущено"]]
        + [
            [
                r["source_release"],
                r["before_cleaning"],
                r["removed"],
                str(int(r["greetings"]) + int(r["waiting"])),
                r["admitted"],
            ]
            for r in tables["cleaning"]
        ],
        [["Признаков", "Совпадение, %", "F1 речи, %"]] + select("language", "size accuracy user_f1"),
        [["Набор", "Модель", "Разбор", "Время, мс", "Совпадение, %", "F1 речи, %"]]
        + select("timing", "branch model method mean_ms accuracy user_f1"),
        [["С хода", "Диалогов", "За H1", "Отборов", "Доля, %"]]
        + [
            [str(a), str(b), str(sum(ns)), str(len(ns)), str(100 * sum(ns) / len(ns))]
            for (a, b), ns in sorted(counts.items())
        ],
        [["Признак", "Признак пары", "Диалогов", "Средняя ρ"]]
        + [[label(r["left"]), label(r["right"]), r["dialogs"], r["rho"]] for r in tables["associations"]],
        [["С хода", "Переход", "В парах", "Ожидалось", "q"]]
        + select("act_transitions", "start pattern count expected q"),
        [["С хода", "Признак", "Оценка", "Диалогов", "Средняя ρ", "q"]]
        + [
            [
                r["start"],
                label(r["feature"]),
                dict(request="Просьба", command="Команда", contrast="Сравнение")[r["target"]],
                r["n"],
                r["rho"],
                r["q"],
            ]
            for r in tables["act_correlations"]
        ],
        [["С хода", "Стиль", "Число", "Доля, %", "Фон, %", "Δ, п. п.", "q"]]
        + [
            [str(i + 1)] + [r[k] for k in ("Исход", "Число", "Доля, %", "Фон, %", "Δ, п. п.", "q")]
            for i, k in enumerate(("view_46", "view_47"))
            for r in tables[k][:5]
        ],
    ]
    (destination / "figureTables.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")

    raw = tables["raw_associations"]
    names = list(dict.fromkeys([r[k] for r in raw for k in ("left", "right")]))
    matrix = [[None] * len(names) for _ in names]
    for r in raw:
        i, j = names.index(r["left"]), names.index(r["right"])
        matrix[i][j] = matrix[j][i] = float(r["rho"])
    for r in tables["associations"]:
        assert matrix[names.index(r["left"])][names.index(r["right"])] == float(r["rho"])
    others = {
        (r["left"], r["right"]): [int(r["dialogs"]), float(r["rho"])]
        for r in tables["associations_after_first"]
    }
    out = {
        "features": names,
        "raw": matrix,
        "afterFirst": [others[r["left"], r["right"]] for r in tables["associations"]],
    }
    (destination / "profileCorrelations.json").write_text(
        json.dumps(out, ensure_ascii=False, indent=2) + "\n"
    )


def export():
    curve = list(read("language"))
    weights = dict(zip(*(json.loads(curve[0][k]) for k in ("features", "importance")), strict=True))
    groups = {r["feature"]: r["group"] for r in read("feature_groups")}
    assert len(weights) == 148
    code = {r["label"]: int(r["code"]) for r in read("group_codes")}
    data = {
        "sequences": [
            [
                {
                    "from": code[r["previous"]],
                    "to": code[r["current"]],
                    "observed": int(r["count"]),
                    "expected": float(r["expected"]),
                    "q": float(r["q"]),
                }
                for r in read("sequences")
                if int(r["start"]) == start and r["kind"] in ("повтор", "пара")
            ]
            for start in (1, 2)
        ],
        "approach": [
            {
                r["target"]: {
                    "n": int(r["n"]),
                    "count": int(r["count"]),
                    "reverse": int(r["reverse_count"]),
                    "background": float(r["expected_share"]),
                    "observed": float(r["share"]),
                    "q": float(r["p_fdr"]),
                }
                for r in read(name)
                if r["features"] == "POS13"
                and r["metric"] == "L1"
                and r["scope"] == "equal_length"
                and r["start"] == "all"
            }
            for name in ("style_time_reversal", "style_time_reversal_after_first")
        ],
        "paired": {
            r["target"]: {
                k: float(r[k])
                for k in (
                    "n",
                    "first_delta_pp",
                    "second_delta_pp",
                    "difference_pp",
                    "ci_low_pp",
                    "ci_high_pp",
                )
            }
            for r in read("style_paired_windows")
            if r["features"] == "POS13" and r["metric"] == "L1" and r["target"].startswith("ref_")
        },
        "adverbs": [
            {k: int(r[k]) for k in ("n", "up", "down", "positive", "negative", "rho_n")}
            for r in read("directions")
            if r["feature"] == "cnt_pos_advb"
        ],
        "votes": [
            {k: int(r[k]) for k in ("n", "up", "down", "ties")}
            for r in read("word_screen")
            if r["feature"] == "cnt_pos_advb"
        ],
        "nearest": {
            key: sum(
                int(r["count"])
                for r in read("style_transitions")
                if r["features"] == "POS13"
                and r["metric"] == "L1"
                and r["scope"] == "equal_length"
                and r["end"] == key
            )
            for key in sorted({r["end"] for r in read("style_transitions") if r["end"].startswith("ref_")})
        },
        "features": [dict(key=k, group=groups[k]) for k in sorted(weights)],
        "sizes": [int(r["n"]) for r in read("clean_index") if r["stage"] == "02_cleaning"],
        "curve": [dict(size=int(r["size"]), acc=float(r["accuracy"])) for r in curve],
        "limits": [
            [int(r[k]) for k in ("changed_1", "lost_1", "added_1", "changed_2", "lost_2", "added_2")]
            for r in read("by_words")
        ],
        "thresholds": [shifts(1), shifts(2)],
        "checks": {
            name: [
                [float(r["q_endpoint"]), float(r["q_rho"])]
                for r in sorted(read("directions"), key=lambda r: r["start_turn"])
                if r["feature"] == name
            ]
            for name in sorted({r["feature"] for r in read("directions")})
        },
        "risks": {r["task"]: [] for r in read("risk")},
        "contrast": [
            {k: float(r[k]) for k in ("rho", "q")} | {"key": r["feature"], "start": int(r["start"])}
            for r in read("act_correlations")
            if r["target"] == "contrast"
        ],
    }
    for r in read("risk"):
        data["risks"][r["task"]].append(float(r["upper"]))
    assert len(data["limits"]) == 672 and sum(data["sizes"]) == 702968
    out = ROOT / "site/src/data/results.json"
    out.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    load_archive(sys.argv[1])
    export()
    export_illustrations()
