"""Short views of the computed tables for user_speech_analysis.ipynb."""

from html import escape
from itertools import count
from pathlib import Path
from urllib.parse import quote

import pandas as pd
from IPython.display import HTML, display

from . import figures, findings
from .verdicts import Verdict

_tables = count(1)
_root = Path(".")


def start_report(root):
    global _tables, _root
    _tables, _root = count(1), Path(root)
    figures.start_report()


def _link(title, file):
    path = Path(file)
    if path.is_absolute() and path.is_relative_to(Path.cwd()):
        path = path.relative_to(Path.cwd())
    url = path.as_uri() if path.is_absolute() else quote(path.as_posix())
    return f'<a href="{escape(url)}">{escape(str(title))}</a>'


def links(*items):
    display(
        HTML(
            " · ".join(
                _link(title, _root / path if isinstance(path, str) else path) for title, path in items
            )
        )
    )


def table(rows, columns, digits=3, *, caption=None, files=()):
    frame = pd.DataFrame(rows)
    if frame.empty:
        return
    frame = frame[list(columns)]
    numeric = {
        k for k in columns if pd.api.types.is_numeric_dtype(frame[k]) or k in ("p", "q", "q_1", "q_2")
    }
    title = caption or " · ".join(list(columns.values())[:2])
    html = [
        '<table style="border-collapse:collapse;max-width:100%;font-size:0.93em">',
        f'<caption style="text-align:left;font-weight:600;padding:8px 0">Таблица {next(_tables)}. {escape(title)}</caption>',
        "<thead><tr>",
    ]
    for key, name in columns.items():
        align = "right" if key in numeric else "left"
        html.append(
            f'<th style="background:#17394d;color:white;text-align:{align};padding:5px 7px">{escape(name)}</th>'
        )
    html.append("</tr></thead><tbody>")
    for row in frame.to_dict("records"):
        html.append('<tr style="break-inside:avoid">')
        for k, value in row.items():
            align = "right" if k in numeric else "left"
            if pd.isna(value):
                text = "—"
            elif k in files:
                text = _link(value, value)
            elif isinstance(value, (int, float)) and not isinstance(value, bool):
                fmt = ",d" if isinstance(value, int) else f",.{digits}f"
                text = format(value, fmt).replace(",", " ").replace(".", ",")
            else:
                text = escape(str(value))
            html.append(
                f'<td style="text-align:{align};padding:4px 7px;overflow-wrap:anywhere">{text}</td>'
            )
        html.append("</tr>")
    display(HTML("".join(html) + "</tbody></table>"))


def record(results, key, sample, decision, outcome, detail, path, *, n=None, statistic=None, main=False):
    h0, h1 = decision
    name = Path(path).name
    extra = " · ".join(x for x in [f"n = {n:,}".replace(",", " ") if n is not None else "", statistic] if x)
    color = "#176661" if h1 and not h0 else "#8b4b16" if h0 == h1 else "#234861"
    display(
        HTML(
            f'<section style="border-left:4px solid {color};padding:9px 14px;margin:12px 0;break-inside:avoid">'
            f"<b>{escape(key)} · {escape(sample)}</b>　H0 = {h0}　H1 = {h1}<br>"
            f"<strong>{escape(outcome)}</strong> · {_link('CSV', _root / name)}<br>"
            f"{escape(detail)}" + (f"<br>{escape(extra)}" if extra else "") + "</section>"
        )
    )
    results[key, sample] = Verdict(
        key, sample, h0, h1, outcome, " ".join(filter(None, (detail, extra))), name, main=main
    )


def f1_pair(first, second):
    if not first or not second or any(r.get("user_f1") is None for r in (first, second)):
        return "Нет сопоставимых оценок F1 речи пользователя."
    a, b = first["user_f1"], second["user_f1"]
    values = f"{a:.2f}% против {second['candidate']} {b:.2f}%".replace(".", ",")
    diff = f"{a - b:+.2f}".replace(".", ",")
    return f"{first['candidate']} {values}. Разность {diff} п. п., n = {first['n']}."


def style_stats(rows):
    if not rows:
        return "Нет сопоставимых пар."
    r = min(rows, key=lambda r: r["p_fdr"])
    return (
        f"Диалогов · {number(r['n'])}. "
        f"Минимум q · {findings.STYLES[r['target']]} {r['delta_pp']:+.2f} п. п., p = {r['p']:.3g}, q = {r['p_fdr']:.3g}."
    )


def audit_links(frame, caption=None):
    cols = dict(
        status="Решение", reason="Причина", messages="Сообщений", shown="Примеров", file="Путь к выборке"
    )
    table(frame, cols, caption=caption, files=("file",))


def feature_labels():
    labels = dict(
        findings.FEATURES,
        b_prep="предлоги",
        b_advb="наречия",
        cnt_verb_actv="глаголы действительного залога",
        cnt_verb_indc="глаголы в изъявительном наклонении",
        cnt_verb_sing="глаголы в единственном числе",
        cnt_pron_sing="местоимения в единственном числе",
    )
    labels.update(findings.SURFACE)
    labels.update(
        b_adj_short_comp="краткие прилагательные и компаративы",
        b_indc_past="глаголы прошедшего времени",
        b_other_ru="слова без более точной категории",
        cnt_pron_all="местоимения",
        cnt_impr_perf="совершенный вид в повелительном наклонении",
    )
    labels.update(
        raw_comma="запятые",
        raw_period="точки",
        raw_exclamation="восклицательные знаки",
        has_code_block="есть блок кода",
        non_ru_share="доля нерусских слов",
        fast_adj="прилагательные по Natasha",
        fast_advb="наречия по Natasha",
        fast_prep="предлоги по Natasha",
        fast_verb="глаголы по Natasha",
        fast_noun="существительные по Natasha",
        fast_pron="местоимения по Natasha",
        fast_prcl="частицы по Natasha",
        fast_numr="числительные по Natasha",
        fast_conj="союзы по Natasha",
        fast_intj="междометия по Natasha",
        fast_det="определители по Natasha",
    )
    labels.update(
        b_impr="повелительное наклонение · по категории слова",
        b_indc_pres_futr="глаголы настоящего и будущего времени",
        b_pron_other="прочие местоимения",
        b_prtf_actv="полные действительные причастия",
        b_prtf_pssv="полные страдательные причастия",
        pos_adjective="прилагательные",
        ru_oov_words="слова вне словаря",
        raw_colon="двоеточия",
        total_content_words="знаменательные слова",
    )
    return labels


def ranked_core(core, heading="Языковое ядро H1.1"):
    labels = feature_labels()
    weights = sorted(zip(core["features"], core["importance"], strict=True), key=lambda p: (-p[1], p[0]))
    rows = []
    for i, (key, weight) in enumerate(weights, 1):
        alias = "cnt_pos_" + key.partition("_")[2] if key.startswith(("pos_", "b_")) else key
        label = labels.get(key, labels.get(alias, key))
        rows.append(dict(rank=i, feature=key, label=label, importance=weight))
    if len(rows) != core["size"]:
        raise ValueError("Список признаков не соответствует размеру обученной модели")
    caption = (
        f"{heading} · {len(rows)} признаков · совпадение {core['accuracy']:.2f}%"
        f" · F1 речи {core['user_f1']:.2f}% · {core['n']} сообщений"
    )
    table(rows, dict(rank="№", label="Признак", importance="Вес"), caption=caption)
    return rows


def comparison(records, winner, *, baseline=None):
    """Mark the exact choice before rounding the scores for display."""
    from .annotation.search import best

    if best(records)["candidate"] != winner["candidate"]:
        raise ValueError("Указанная модель не победила по совпадению раскраски")
    ordered = sorted(records, key=lambda r: (-r["accuracy"], r["size"], r["candidate"]))
    rows = [dict(r, choice="Выбор" if r["candidate"] == winner["candidate"] else "") for r in ordered]
    cols = dict(choice="", candidate="Набор", size="Признаков", accuracy="Совпадение на панели, %")
    if baseline is not None:
        rows.insert(0, dict(baseline, choice="База"))
        for r in rows:
            r["gain"] = r["accuracy"] - baseline["accuracy"]
        cols["gain"] = "К базе, п. п."
    cols.update(internal="Внутренняя проверка, %", user_f1="F1 речи, %")
    table(
        rows,
        cols,
        caption=f"Логистическая регрессия · совпадение на панели · сочетаний групп — {len(rows)}",
    )
    return rows


def adjusted_p(value):
    return f"{value:.3g}".replace(".", ",") if value else "< 10⁻³⁰⁰"


def shifts(rows, label, n, limit=10):
    names = feature_labels()
    shown = [
        dict(
            r,
            name=names.get(r["feature"], r["feature"]),
            different=r["up"] + r["down"],
            q=adjusted_p(r["q_discovery"]),
            detected="Да" if r["significant"] else "Нет",
            control=("Да" if r["matched"] else "Нет") if r["significant"] else "—",
        )
        for r in rows[:limit]
    ]
    table(
        shown,
        dict(
            rank="Ранг",
            name="Признак",
            different="Разная частота",
            ties="Равная частота",
            q="q",
            detected="Сдвиг",
            control="При равной длине",
        ),
        caption=f"{label} · критерий знаков · число пар — {n:,} · первые {len(shown)} из {len(rows)}".replace(
            ",", " "
        ),
    )


def shared_ranks(rows):
    names = feature_labels()
    table(
        [
            dict(
                r,
                name=names.get(r["feature"], r["feature"]),
                q_1=adjusted_p(r["q_1"]),
                q_2=adjusted_p(r["q_2"]),
            )
            for r in rows
        ],
        dict(
            rank="Общий ранг",
            name="Признак",
            rank_1="Ранг с 1-го",
            q_1="q с 1-го",
            rank_2="Ранг со 2-го",
            q_2="q со 2-го",
        ),
        caption=f"Общие признаки двух списков H2 · {len(rows)}",
    )


def direction_table(rows, confirmed, start):
    labels = feature_labels()
    arrow = {1: "↑", -1: "↓", 0: "—"}
    shown = [
        dict(
            r,
            name=labels.get(r["feature"], r["feature"]),
            expected=arrow[r["direction"]],
            observed=arrow[int(r["up"] > r["down"]) - int(r["up"] < r["down"])],
            p=adjusted_p(r["q_endpoint"]),
            q=adjusted_p(r["q_rho"]),
            common=arrow[confirmed[r["feature"]]] if r["feature"] in confirmed else "—",
        )
        for r in rows
    ]
    table(
        shown,
        dict(
            rank="Ранг H2",
            name="Признак",
            expected="Знак H2",
            observed="Сдвиг H3",
            p="q сдвига",
            rho_n="Есть ρ",
            median_rho="Медиана ρ",
            q="q тренда",
            common="На обоих",
        ),
        caption=f"С {start}-го хода · односторонний критерий знаков и ρ Спирмена",
    )


def word_limits(rows, optimum, points):
    from .stability import log_sizes

    if not rows:
        print("Для выбора T нужны оба сравнения.")
        return
    last = rows[-1]["t"]
    marks = set(log_sizes(last, rows[0]["t"], points)) | {rows[0]["t"], optimum - 1, optimum, last}
    shown = [dict(r, choice="Выбор" if r["t"] == optimum else "") for r in rows if r["t"] in marks]
    table(
        shown,
        dict(
            choice="",
            t="До T слов",
            changed_1="С 1-го",
            lost_1="Потеряно",
            added_1="Добавлено",
            changed_2="Со 2-го",
            lost_2="Потеряно",
            added_2="Добавлено",
        ),
        caption=f"Число признаков по сравнению с полным текстом · проверено значений T — {len(rows)}",
    )
    if optimum == last:
        print("Только на полных сообщениях оба списка воспроизводятся без потерь и добавлений.")
    else:
        print(f"При T от {optimum} до {last} оба списка совпадают со списками на полных сообщениях.")


def stability_summary(groups, title="H2"):
    from .stability import stable_from

    figures.stability_map(groups, title)
    for start, rows in groups.items():
        label = {1: "С первого хода", 2: "Со второго хода"}.get(start, start)
        stable = stable_from(rows) if rows else None
        print(
            label,
            "·",
            f"один ответ во всех отборах от {stable} диалогов" if stable else "устойчивость не установлена",
        )


def extension_grid(selection):
    """Align the three regressions for every common addition of text features."""
    base = selection["paths"]["language"]["core"]["accuracy"]
    rows = []
    for group in zip(*selection["grids"].values(), strict=True):
        keys = {r["candidate"][2:] for r in group}
        if len(keys) != 1:
            raise ValueError("Разные сочетания групп H1.2")
        row = dict(added=keys.pop())
        for r in group:
            code = r["candidate"][0]
            row[code] = r["accuracy"]
            row[code + "_gain"] = r["accuracy"] - base
        rows.append(row)
    table(
        rows,
        dict(
            added="Добавлено",
            K="Всё ядро, %",
            K_gain="К ядру, п. п.",
            P="Части речи и знаки, %",
            R="Только знаки, %",
        ),
        caption="Прибавка к ядру H1.1 · логистическая регрессия",
    )
    return rows


def shortlist(selection, top):
    base = selection["paths"]["language"]["core"]["accuracy"]
    rows = []
    for item in top:
        initial = selection["paths"][item["branch"]]["initial"]
        rows.append(
            dict(
                item,
                initial=initial["candidate"],
                before=initial["accuracy"],
                fits=len(selection["paths"][item["branch"]]["curve"]) - 1,
                gain=item["accuracy"] - base,
            )
        )
    table(
        rows,
        dict(
            initial="Лучшее сочетание",
            before="До сокращения, %",
            fits="Шагов",
            candidate="После сокращения",
            size="Признаков",
            accuracy="На панели, %",
            gain="К ядру H1.1, п. п.",
        ),
        caption="Пошаговое исключение признаков в трёх ветвях",
    )


def final_models(rows):
    """Keep the three AutoML finalists and BIO visible even when they miss the threshold."""
    frame = pd.DataFrame([r for r in rows if r["stage"] != "logistic"]).astype({"size": "Int64"})
    frame.loc[frame.branch == "BIO", ["method", "model"]] = ["—", "RuModernBERT"]
    table(
        frame,
        dict(
            branch="Метод",
            size="Признаков",
            method="Разметка",
            model="Модель",
            mean_ms="Всего, мс",
            speedup="Ускорение, ×",
            accuracy="Совпадение, %",
            gain="К BIO, п. п.",
            user_f1="F1 речи, %",
            jaccard="Жаккар, %",
            mcc="φ Пирсона (MCC)",
        ),
        3,
        caption="AutoML и BIO · качество на общей панели и время на одно сообщение",
    )
    points = [r for r in rows if r["efficient"]]
    threshold = f"{rows[0]['min_agreement']:.4f}".replace(".", ",")
    count = sum(bool(r["eligible"]) for r in rows)
    print(f"Порог совпадения {threshold}% · порог прошли {count} из {len(rows) - 1} вариантов L(t).")
    if not points:
        print("При этом пороге выбрать модель нельзя.")
        return
    choices = []
    for i, r in enumerate(points):
        label = "Самая быстрая" if i == 0 else ""
        if i == len(points) - 1:
            label = "Самая точная" if i else "Самая быстрая и точная"
        choices.append(
            dict(
                r,
                choice=label,
                extra_ms=r["mean_ms"] - points[0]["mean_ms"],
                extra_pp=r["accuracy"] - points[0]["accuracy"],
            )
        )
    table(
        choices,
        dict(
            choice="",
            branch="Набор",
            model="Модель",
            method="Разметка",
            size="Признаков",
            mean_ms="Всего, мс",
            accuracy="Совпадение, %",
            extra_ms="Δ мс",
            extra_pp="Δ п. п.",
        ),
        4,
        caption="От самой быстрой до самой точной · разности относительно первой строки",
    )


def method_grid(rows):
    table(
        [dict(r, selected="Да" if r["advance"] else "") for r in rows],
        dict(
            candidate="Набор",
            method="Разметка",
            feature_ms="Признаки, мс",
            predict_ms="Модель, мс",
            mean_ms="Всего, мс",
            accuracy="Совпадение, %",
            user_f1="F1 речи, %",
            selected="В AutoML",
        ),
        3,
        caption=f"Логистическая регрессия · {rows[0]['n']} сообщений",
    )


def panel_errors(rows):
    labels = {"user": "Только речь", "context": "Только контекст", "mixed": "Оба", "all": "Всего"}
    table(
        [dict(row, truth=labels[row["kind"]]) for row in rows],
        dict(
            branch="Метод",
            truth="Состав",
            n="Сообщений",
            speech="Ошибок в границах",
            speech_pct="В границах, %",
            classification="Ошибок в составе",
            classification_pct="В составе, %",
        ),
        2,
        caption="Расхождения на панели подбора · " + rows[0]["reference"],
    )
    for row in rows[:3]:
        if row["n"] < 2:
            print(
                f"«{labels[row['kind']]}» · примеров в панели — {row['n']}. "
                "Этого мало для оценки риска по данному типу."
            )


def counts_by_role(models, errors):
    labels = {"user": "Только речь", "context": "Только контекст", "mixed": "Оба"}
    counts = []
    rows = []
    for r in sorted(models, key=lambda v: v["mean_ms"]):
        for group, data in [("Панель", r), ("По типам", r["audit_counts"])]:
            counts.append(dict(data, group=group, code=r["branch"]))
        rows.extend(
            dict(e, truth=labels[e["kind"]])
            for e in errors
            if (e["candidate"], e["model"]) == (r["candidate"], r["model"])
        )
    table(
        counts,
        dict(
            code="Набор",
            group="Выборка",
            chars="Символов",
            context="Контекст",
            non_context="Вне контекста",
            user_chars="Из них речь",
            other_chars="Прочее",
            correct_context="Верно выделено",
            missed="Пропущено",
            extra="Лишнее",
        ),
        0,
        caption="Контекст и речь · подсчёт символов",
    )
    table(
        rows,
        dict(
            branch="Набор",
            truth="По разметке агента",
            n="Всего",
            user="Только речь",
            context="Только контекст",
            mixed="Оба",
            other="Не определено",
            speech="Ошибка в границах речи",
            classification="Ошибка в типе",
        ),
        0,
        caption="Матрица ошибок по составу сообщения",
    )


def decision_table(diagnostics, task):
    rows = sorted(
        (r for r in diagnostics if r["task"] == task),
        key=lambda r: r["mean_ms"] if r["mean_ms"] is not None else float("inf"),
    )
    columns = dict(branch="Набор", model="Модель", mean_ms="Среднее, мс", n="Сообщений")
    if task.startswith("no_"):
        columns.update(coverage="Доля решений, %")
    columns.update(errors="Ошибок", error_pct="Ошибка, %", lo="Нижняя граница, %", hi="Верхняя граница, %")
    if task in ("speech", "classification"):
        columns.update(
            error_pct="Все ошибки, %",
            lo="Нижняя граница для худшего типа, %",
            hi="Верхняя граница для худшего типа, %",
        )
    titles = {
        "speech": "Границы речи",
        "classification": "Состав сообщения",
        "no_user": "Модель не нашла речь · пропуски слов пользователя",
        "no_context": "Модель не нашла контекст · пропуски вставок",
    }
    table(
        [
            dict(
                r,
                lo=None if r["lower"] is None else 100 * r["lower"],
                hi=None if r["upper"] is None else 100 * r["upper"],
            )
            for r in rows
        ],
        columns,
        3,
        caption=titles[task] + " · интервалы Клоппера — Пирсона",
    )
    return rows


def transition_matrix(rows, title, fdr):
    """Keep the row denominator visible. A colour indicates a two-sided adjusted result."""
    labels = list(dict.fromkeys(r["previous"] for r in rows))
    pairs = {(r["start"], r["previous"], r["current"]): r for r in rows}
    html = [
        '<table style="border-collapse:collapse;width:100%;font-size:0.9em;break-inside:avoid">',
        f'<caption style="text-align:left;font-weight:600">Таблица {next(_tables)}. {escape(title)}</caption>',
        '<thead><tr style="color:white;background:#17394d"><th>С хода</th><th>Откуда ↓ / куда →</th>',
    ]
    html.extend(f'<th style="text-align:center">{escape(label)}</th>' for label in labels)
    html.append("<th>Всего</th></tr></thead><tbody>")
    for start in (1, 2):
        for index, a in enumerate(labels):
            html.append('<tr style="border-top:1px solid #bbcbd1">')
            if not index:
                html.append(f'<th rowspan="{len(labels)}" style="text-align:center">{start}</th>')
            html.append(f'<th style="text-align:left">{escape(a)}</th>')
            for b in labels:
                r = pairs[start, a, b]
                color = "#d4eee6" if r["excess"] > 0 else "#fbe2d1"
                if r["q"] >= fdr:
                    color = "#f2f5f6" if a == b else "#fff"
                rate = (
                    f"{100 * r['probability']:.1f}%".replace(".", ",")
                    if r["probability"] is not None
                    else "—"
                )
                count = f"{r['count']} / {r['expected']:.2f}".replace(".", ",")
                html.append(
                    f'<td style="background:{color};text-align:center;white-space:nowrap">'
                    f"<b>{count}</b><br>{rate} · q {escape(adjusted_p(r['q']))}</td>"
                )
            html.append(f'<td style="text-align:right">{r["outgoing"]}</td></tr>')
    html.append(
        "</tbody></table><small>Наблюдали / ожидали · доля в строке · q. "
        "Зелёный — чаще случайного, оранжевый — реже. На диагонали — повторы.</small>"
    )
    display(HTML("".join(html)))


def show_details(title, captured):
    table = "".join(o.data.get("text/html", "") for o in captured.outputs)
    display(
        HTML(
            f'<details><summary style="cursor:pointer;color:inherit;font-weight:600">{escape(title)}</summary>{table}</details>'
        )
    )


def number(value, digits=0):
    return f"{value:,.{digits}f}".replace(",", " ").replace(".", ",")


def frequency_names(keys):
    # Count all tests but name overlapping grammatical categories just once in prose.
    names = feature_labels()
    names.update(
        b_impr="повелительные формы",
        cnt_verb_impr="повелительные формы",
        cnt_nouns_all="существительные",
        cnt_pos_prcl="частицы",
    )
    if "cnt_nouns_all" in keys:
        keys = keys - {"cnt_noun_gent", "cnt_noun_inan"}
    if "cnt_pos_prcl" in keys:
        keys = keys - {"cnt_prcl_neg"}
    words = list(dict.fromkeys(names.get(k, k) for k in sorted(keys)))
    return ", ".join(words[:-1]) + " и " + words[-1] if len(words) > 1 else "".join(words)


def error_range(rows):
    rates = [r["error_pct"] for r in rows if r["error_pct"] is not None]
    if not rates:
        return "нет оценок"
    return f"{number(min(rates), 1)}–{number(max(rates), 1)}%"
