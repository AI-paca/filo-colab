# Методы H4. Профили реплик, порядок ходов, речевые акты и корреляции.
from base64 import b64encode
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from html import escape
from io import BytesIO
from math import ceil

import matplotlib.pyplot as plt
import numpy as np
from IPython.display import HTML, display
from IPython.utils.capture import capture_output
from matplotlib.lines import Line2D
from matplotlib.ticker import MaxNLocator, PercentFormatter

from filo import figures, runtime
from filo import presentation as view
from filo.progress import track
from filo.verdicts import FDR, Verdict


class ProfileTransitions:
    """Проверка последовательностей и повторяемости результата на вложенных выборках."""

    questions = {
        "пара": "Смена профиля",
        "повтор": "Повтор профиля",
        "тройка": "Три разных профиля",
        "возврат": "Возврат АБА или АБВА",
    }

    def __init__(self, panel, permutation):
        self.paths = panel.paths
        self.labels = panel.labels
        self.permutation = permutation

    def _resample(self, sample, check, subdraws):
        rep, idx = sample
        draws = subdraws if rep else self.permutation.draws
        rows, tests = self.permutation.test(self.paths[idx], self.labels, draws)
        growth = []
        for kind in self.questions:
            h0, h1 = check(rows, kind)
            above = [
                {
                    r["pattern"]
                    for r in rows
                    if r["kind"] == kind and r["start"] == start and r["excess"] > 0 and r["q"] < FDR
                }
                for start in (1, 2)
            ]
            growth.append(
                dict(
                    n=len(idx),
                    repeat=rep,
                    kind=kind,
                    draws=draws,
                    h0=h0,
                    h1=h1,
                    selected=sorted(above[0] & above[1]),
                )
            )
        return growth, rows if not rep else [], tests if not rep else []

    def permutation_test(self, samples, checks, subdraws, workers=runtime.workers()):
        self.tables = dict(sequence_growth=[], sequences=[], pearson=[])
        run = partial(self._resample, check=checks, subdraws=subdraws)
        with ThreadPoolExecutor(max_workers=workers) as pool:
            draws = list(samples(len(self.paths)))
            for growth, rows, tests in track(
                pool.map(run, draws), "H4 · перестановочный критерий", "выборок", len(draws)
            ):
                self.tables["sequence_growth"].extend(growth)
                self.tables["sequences"].extend(rows)
                self.tables["pearson"].extend(tests)
        self.growth = {
            ("H4", label): [r for r in self.tables["sequence_growth"] if r["kind"] == kind]
            for kind, label in self.questions.items()
        }

    def _transition_figure(self, rows, source, title):
        ink, blue, grey = "#172d38", figures.BLUE, "#657079"
        totals = [sum(r["count"] for r in rows if r["start"] == k) for k in (1, 2)]
        by_pair = {(r["start"], r["previous"], r["current"]): r for r in rows}
        labels = sorted(self.labels, key=lambda b: -by_pair[1, source or b, b]["count"])
        high = max(
            100 * max(r["expected"], r["count"]) / totals[r["start"] - 1]
            for r in rows
            if not source or r["previous"] == source
        )
        limit = max(1, np.ceil(high * 1.22))
        fig, axes = plt.subplots(1, 2, figsize=(12.2, 5.15), sharex=True, sharey=True)
        fig.subplots_adjust(left=0.17, right=0.973, top=0.73, bottom=0.18, wspace=0.14)
        fig.suptitle(title, y=0.98, weight="bold", fontsize=16, color=ink)
        fig.legend(
            handles=[
                Line2D(
                    [],
                    [],
                    ls="",
                    marker="o",
                    ms=8,
                    mfc="white",
                    mec=grey,
                    mew=1.7,
                    label="Фон при случайном порядке продолжения",
                ),
                Line2D([], [], ls="", marker="o", ms=6, color=blue, label="Наблюдаемая доля"),
            ],
            loc="upper center",
            bbox_to_anchor=(0.5, 0.887),
            frameon=False,
            ncol=2,
            fontsize=10.5,
        )
        for k, (ax, n) in enumerate(zip(axes, totals), 1):
            start = "С первого" if k == 1 else "Со второго"
            ax.set_title(
                f"{start} хода до конца   ·   {n:,} пар".replace(",", " "),
                loc="left",
                weight="bold",
                color=ink,
            )
            ax.set(ylim=(len(labels) - 0.42, -0.58), yticks=np.arange(len(labels)), yticklabels=labels)
            ax.xaxis.set_major_locator(MaxNLocator(nbins=5))
            ax.xaxis.set_major_formatter(PercentFormatter(xmax=100, decimals=0))
            ax.tick_params(length=0, pad=8, colors=ink, labelsize=11)
            ax.spines[["top", "left", "right"]].set_visible(False)
            ax.spines["bottom"].set_color("#b3c0c5")
            ax.grid(axis="x", color="#dfe7eb")
            ax.grid(axis="y", color="#eef1f2")
            ax.set_axisbelow(True)
            for y, b in enumerate(labels):
                r = by_pair[k, source or b, b]
                x0, x1 = 100 * r["expected"] / n, 100 * r["count"] / n
                sign = 1 if x1 >= x0 else -1
                ax.plot([x0, x1], [y, y], color=blue, lw=1.8)
                if abs(x1 - x0) > limit * 0.03:
                    ax.annotate(
                        "",
                        xy=(x1, y),
                        xytext=(x0, y),
                        arrowprops=dict(arrowstyle="-|>", color=blue, shrinkA=3, shrinkB=3),
                    )
                ax.plot(x0, y, "o", ms=8.1, mfc="white", mec=grey, mew=1.7)
                ax.plot(x1, y, "o", ms=5.6, color=blue)
                for x, side, color, weight in [(x0, -sign, grey, "normal"), (x1, sign, blue, "bold")]:
                    offset = (0, -11) if x < 0.133 * limit and side < 0 else (7 * side, 0)
                    ax.annotate(
                        f"{x:.2f}%".replace(".", ","),
                        (x, y),
                        xytext=offset,
                        textcoords="offset points",
                        ha="center" if not offset[0] else "left" if side > 0 else "right",
                        va="center",
                        color=color,
                        fontsize=10,
                        weight=weight,
                    )
        axes[0].set_xlim(0, limit)
        fig.text(
            0.56, 0.045, "Доля всех соседних пар в каждом отрезке", ha="center", color=ink, fontsize=11
        )
        buffer = BytesIO()
        fig.savefig(buffer, format="png", dpi=125, bbox_inches="tight", facecolor="white")
        plt.close(fig)
        return b64encode(buffer.getvalue()).decode()

    def plot_transitions(self):
        rows = self.tables["sequences"]
        pairs = [r for r in rows if r["kind"] in ("пара", "повтор")]
        if not pairs:
            return
        prefix = figures.numbered("H4")
        buttons, plots, styles = [], [], []
        for i, source in enumerate([None] + self.labels):
            title = (
                "Как часто повторяется профиль реплики?"
                if not source
                else "Что следует за профилем «" + source.replace("«", "„").replace("»", "“") + "»?"
            )
            png = self._transition_figure(pairs, source, prefix + " · " + title)
            key = f"h4-choice-{i}"
            buttons.append(
                f'<input type="radio" name="h4-view" id="{key}" {"checked" if not i else ""}>'
                f'<label for="{key}">{escape(source or "Повторы")}</label>'
            )
            plots.append(
                f'<img class="h4-plot-{i}" alt="{escape(title)}" src="data:image/png;base64,{png}">'
            )
            styles.append(f"#{key}:checked ~ img.h4-plot-{i} {{display:block}}")
        css = """#filo-transitions img{display:none;width:100%;height:auto}
        #filo-transitions label{cursor:pointer;margin:0 6px 0 1px;font-size:.88em}
        #filo-transitions input:checked + label{font-weight:bold;color:#176661}
        @media print{#filo-transitions input,#filo-transitions label,#filo-transitions img{display:none!important}
        #filo-transitions img.h4-plot-0{display:block!important}}"""
        display(
            HTML(
                "<style>"
                + css
                + "".join(styles)
                + '</style><div id="filo-transitions">'
                + "".join(buttons + plots)
                + "</div>"
            )
        )
        for test in self.tables["pearson"]:
            if test["scope"] == "все":
                print(
                    f"С {test['start']}-го хода · {test['steps']:,} пар · χ² = {test['chi2']:.2f} · p = {test['p']:.4f}".replace(
                        ",", " "
                    ).replace(".", ",")
                )

    def plot_stability(self):
        if not self.tables["sequence_growth"]:
            return
        fig, ax = plt.subplots(figsize=(10.4, 3.1))
        fig.subplots_adjust(left=0.07, right=0.97, bottom=0.20, top=0.71)
        fig.suptitle(figures.numbered("H4 · В какой доле отборов есть превышение фона?"), weight="bold")
        for label, color, mark in zip(
            list(self.questions.values())[:2], [figures.BLUE, figures.ORANGE], ["o", "s"]
        ):
            series = self.growth["H4", label]
            sizes = sorted({r["n"] for r in series})
            rates = []
            for size in sizes:
                votes = [r["h1"] for r in series if r["n"] == size and r["h1"] is not None]
                rates.append(np.mean(votes) if votes else np.nan)
            ax.plot(sizes, rates, marker=mark, ms=6, lw=2, label=label, color=color)
            for x, y in zip(sizes, rates):
                if np.isfinite(y) and y > 0:
                    ax.annotate(
                        f"{y:.0%}",
                        (x, y),
                        xytext=(0, 8),
                        textcoords="offset points",
                        ha="center",
                        color=color,
                    )
        ax.set(
            xscale="log",
            ylim=(-0.08, 1.19),
            yticks=[0, 0.5, 1],
            yticklabels=["H0", "½", "H1"],
            xlabel="Диалогов в отборе · последняя точка включает все диалоги",
        )
        ax.set_xticks(sizes, [f"{v:,}".replace(",", " ") for v in sizes])
        ax.xaxis.set_minor_locator(plt.NullLocator())
        ax.grid(alpha=0.2)
        fig.legend(
            *ax.get_legend_handles_labels(),
            loc="upper center",
            bbox_to_anchor=(0.5, 0.91),
            ncol=2,
            frameon=False,
        )
        plt.show()
        plt.close(fig)

    def show_verdicts(self, results):
        summary = []
        for kind, label in self.questions.items():
            rows = [r for r in self.tables["sequences"] if r["kind"] == kind]
            tests = self.growth["H4", label]
            h0, h1 = (tests[-1]["h0"], tests[-1]["h1"]) if tests else (None, None)
            if h1 is None:
                outcome = "Недостаточно наблюдений"
            else:
                outcome = f"Выше фона в обоих расчётах · {len(tests[-1]['selected'])} из {len(rows) // 2}"
            detail = ", ".join(tests[-1]["selected"]) if tests else ""
            results["H4", label] = Verdict("H4", label, h0, h1, outcome, detail, "sequences.csv")
            summary.append(
                dict(
                    label=label,
                    h0=h0,
                    h1=h1,
                    outcome=outcome,
                    patterns=("Все" if detail and len(tests[-1]["selected"]) == len(rows) // 2 else detail)
                    or "—",
                )
            )
        view.table(
            summary,
            dict(label="Проверяем", h0="H0", h1="H1", outcome="Результат", patterns="Какие именно"),
            caption="Один и тот же порядок в обоих отрезках · перестановочный критерий и поправка Бенджамини — Хохберга",
        )

    @staticmethod
    def _review_order(series, threshold):
        if not 0 < threshold <= 100:
            raise ValueError("Порог ручной проверки задаётся в процентах от 0 до 100.")
        sizes = sorted({r["n"] for r in series if r["repeat"]})[-2:]
        if len(sizes) < 2:
            return []
        ranking = []
        for final in series:
            if final["repeat"] or not final["selected"]:
                continue
            # Для одного повтора нужен результат на каждом из двух размеров.
            trials = {
                (r["repeat"], r["n"]): r["selected"]
                for r in series
                if r["kind"] == final["kind"] and r["repeat"] and r["n"] in sizes
            }
            reps = sorted({rep for rep, size in trials})
            if not reps or any((rep, n) not in trials for rep in reps for n in sizes):
                raise ValueError("Неполная сетка повторов H4.")
            required = ceil(threshold * len(reps) / 100)
            for pattern in final["selected"]:
                left, right = [{rep for rep in reps if pattern in trials[rep, n]} for n in sizes]
                hits = len(left & right)
                ranking.append(
                    dict(
                        kind=final["kind"],
                        pattern=pattern,
                        n_full=final["n"],
                        n1=sizes[0],
                        n2=sizes[1],
                        hits1=len(left),
                        hits2=len(right),
                        hits=hits,
                        trials=len(reps),
                        pct=100 * hits / len(reps),
                        threshold=threshold,
                        required=required,
                        review=hits >= required,
                    )
                )
        return sorted(ranking, key=lambda r: (-r["pct"], -r["hits2"], r["pattern"]))

    def rank_for_review(self, threshold):
        rows = self._review_order(self.tables["sequence_growth"], threshold)
        self.tables["profile_review"] = rows
        if not rows:
            print(
                "Для отбора нужны превышение фона в обоих отрезках на всей выборке и два размера подвыборок."
            )
            return
        first = rows[0]
        title = (
            f"Что проверить вручную · порог {first['threshold']:g}% "
            f"({first['required']} из {first['trials']} повторов)"
        )
        columns = dict(
            pattern="Последовательность",
            hits1=f"n = {first['n1']:,}".replace(",", " "),
            hits2=f"n = {first['n2']:,}".replace(",", " "),
            both="Оба размера",
            pct="Доля, %",
            decision="Проверить вручную",
        )
        view.table(
            [
                dict(r, both=f"{r['hits']} из {r['trials']}", decision="Да" if r["review"] else "Нет")
                for r in rows
            ],
            columns,
            digits=1,
            caption=title,
        )

    def _summary(self):
        conclusions = []
        for start in (1, 2):
            rows = [r for r in self.tables["sequences"] if r["start"] == start]
            if not rows:
                continue
            pairs = [r for r in rows if r["kind"] in ("пара", "повтор")]
            total = sum(r["count"] for r in pairs)
            repeated = [r for r in pairs if r["kind"] == "повтор"]
            observed = 100 * sum(r["count"] for r in repeated) / total
            expected = 100 * sum(r["expected"] for r in repeated) / total
            initial = [r for r in rows if r["kind"] == "начало" and r["previous"] != r["current"]]
            above = [r["pattern"] for r in initial if r["q"] < FDR and r["excess"] > 0]
            back = [r for r in rows if r["kind"] == "возврат"]
            conclusions.append(
                dict(
                    start=start,
                    observed=observed,
                    expected=expected,
                    initial=", ".join(above) or "Не выявлены",
                    back=" · ".join(f"{r['pattern']} {r['count']} / {r['expected']:.0f}" for r in back),
                )
            )
        return conclusions

    def show_findings(self):
        self.tables["profile_summary"] = self._summary()
        view.table(
            self.tables["profile_summary"],
            dict(
                start="С хода",
                observed="Повторы, %",
                expected="Фон, %",
                initial="Смены выше фона на первом шаге",
                back="Возвраты / фон",
            ),
            2,
            caption="Смена в начале отрезка, повторы и возвраты на всей его длине",
        )

        if self.tables["sequences"]:
            hits = {r["kind"]: r["selected"] for r in self.tables["sequence_growth"] if r["repeat"] == 0}
            if hits["повтор"] and not any(hits[k] for k in ("пара", "тройка", "возврат")):
                print(
                    "Каждый профиль повторяется чаще, чем при случайном порядке реплик."
                    if len(hits["повтор"]) == len(self.labels)
                    else "В обоих отрезках есть профили, которые повторяются чаще случайного."
                )
                print(
                    "Устойчивой последовательности смен, троек или коротких возвратов выше фона не обнаружено."
                )
            for r in self.tables["profile_review"]:
                if r["review"]:
                    print(f"Проверить вручную · {r['pattern']} · {r['hits']} из {r['trials']} повторов.")

        if self.tables["sequences"]:
            with capture_output() as matrix:
                pairs = [r for r in self.tables["sequences"] if r["kind"] in ("пара", "повтор")]
                view.transition_matrix(pairs, "Переходы между профилями соседних ходов", FDR)
            view.show_details("Матрица переходов · числа, доля в строке и q", matrix)
