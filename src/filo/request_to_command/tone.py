# Методы H4. Профили реплик, порядок ходов, речевые акты и корреляции.

import matplotlib.pyplot as plt
import numpy as np
from matplotlib.lines import Line2D
from matplotlib.ticker import MaxNLocator, PercentFormatter
from scipy.stats import binomtest

from filo import figures, runtime
from filo import presentation as view
from filo.request_to_command import acts
from filo.request_to_command import h4 as speech_acts
from filo.verdicts import FDR, Verdict

from .review_book import LABELS


class SpeechActPanel:
    """Раздельная обработка меток агента и человека на панели K."""

    def __init__(self, db, folder, size, seed, permutation, margin):
        answers = {}
        data, self.book, self.params = speech_acts.run(
            db, folder, seed, size, workers=runtime.workers(), current_answers=answers
        )
        self.trajectories = data["agent_oscillations"]
        self.annotations = {
            "Агент": {r["record_id"]: r["rating"] for r in data["agent_labels"]},
            "Человек": {rid: score for rid, (_, score) in answers.items()},
        }
        self.mixed = sum(bool(r["request"] and r["command"]) for r in data["agent_labels"])
        self.tables = dict(
            act_panel=data["panel"], act_coverage=[], act_growth=[], tone_drift=[], act_transitions=[]
        )
        self.permutation = permutation
        self.margin = margin
        self.samples = {}
        self.growth = {}

    def _drift(self, values, start):
        change = [int(v[-1]) - int(v[start - 1]) for v in values]
        up, down = sum(d > 0 for d in change), sum(d < 0 for d in change)
        n = len(change)
        return dict(
            start=start,
            n=n,
            up=up,
            down=down,
            zero=n - up - down,
            **acts.equivalence(up, down, n, self.margin),
            p_up=float(binomtest(up, up + down, alternative="greater").pvalue) if up + down else None,
        )

    def test_transitions(self, reviewer, samples):
        marks = self.annotations[reviewer]
        panel = self.tables["act_panel"]
        values = [s for s, _ in acts.complete(panel, marks)]
        coverage = dict(
            source=reviewer,
            panel_dialogs=self.params["K"],
            panel_turns=len(panel),
            annotated_turns=sum(marks.get(r["record_id"]) is not None for r in panel),
            complete_dialogs=len(values),
        )
        self.tables["act_coverage"].append(coverage)
        if not values:
            return
        series = []
        for repeat, idx in samples(len(values)):
            drift = self._drift([values[i] for i in idx], 1)
            series.append((repeat, len(idx), {"H4.1": drift, "TOST": drift}))
        self.samples[reviewer] = series
        self.tables["tone_drift"].extend(
            dict(source=reviewer, **self._drift(values, start)) for start in (1, 2)
        )
        codes = np.full((len(values), max(map(len, values))), -1)
        for i, sequence in enumerate(values):
            codes[i, : len(sequence)] = sequence
        transitions, _ = self.permutation.test(codes, LABELS)
        self.tables["act_transitions"].extend(
            dict(row, source=reviewer) for row in transitions if row["kind"] in ("пара", "повтор")
        )

    def show_coverage(self):
        view.table(
            self.tables["act_coverage"],
            dict(
                source="Разметка",
                panel_dialogs="Диалогов",
                panel_turns="Ходов",
                annotated_turns="Есть оценка",
                complete_dialogs="Полных диалогов",
            ),
            caption="Разметка речевых актов",
        )
        print("Ходов с обеими метками у агента ·", self.mixed)
        if self.book:
            view.links(("Инструкция и примеры для разметчика", self.book))

    @staticmethod
    def _act_chart(rows, reviewer):
        ink, blue, grey = "#132d40", figures.BLUE, "#495d6b"
        order = ["просьба", "команда", "другое"]
        edges = [(a, b) for a in order for b in order]
        lookup = {(r["start"], r["previous"], r["current"]): r for r in rows}
        totals = {s: sum(r["count"] for r in rows if r["start"] == s) for s in (1, 2)}
        limit = max(
            5, 5 * np.ceil(max(100 * max(r["expected"], r["count"]) / totals[r["start"]] for r in rows) / 5)
        )
        fig, axes = plt.subplots(1, 2, figsize=(13, 6.15), sharey=True, facecolor="white")
        fig.subplots_adjust(left=0.198, right=0.818, wspace=1.04, top=0.742, bottom=0.15)
        fig.suptitle(
            figures.numbered(f"H4 · Что следует за просьбой и за командой?   ·   {reviewer}"),
            y=0.99,
            weight="bold",
            fontsize=15,
            color=ink,
        )
        fig.legend(
            handles=[
                Line2D(
                    [], [], ls="", marker="o", mfc="white", mec=grey, mew=1.6, ms=7, label="Случайный фон"
                ),
                Line2D([], [], ls="", marker="o", color=blue, ms=6, label="Наблюдаемая доля"),
            ],
            loc="upper center",
            bbox_to_anchor=(0.51, 0.929),
            ncol=2,
            frameon=False,
            fontsize=11,
        )
        for s, ax in enumerate(axes, 1):
            first = "С первого" if s == 1 else "Со второго"
            ax.set_title(
                f"{first} хода до конца   ·   {totals[s]} пар", loc="left", pad=25, color=ink, weight="bold"
            )
            ax.set(
                xlim=(0, limit),
                ylim=(8.6, -0.6),
                yticks=range(9),
                yticklabels=[f"{a.capitalize()} → {b}" for a, b in edges],
            )
            ax.xaxis.set_major_locator(MaxNLocator(nbins=4, steps=[1, 2, 5, 10]))
            ax.xaxis.set_major_formatter(PercentFormatter(xmax=100, decimals=0))
            ax.spines[["top", "right", "left"]].set_visible(False)
            ax.spines["bottom"].set_color("#9aadb9")
            ax.tick_params(length=0, pad=9, labelsize=10.5, colors=ink)
            ax.set_axisbelow(True)
            ax.grid(axis="x", color="#dbe4ea")
            trans = ax.get_yaxis_transform()
            for x, label in zip((1.25, 1.51, 1.87), ("Фон", "Доля", "q")):
                ax.text(
                    x,
                    -0.94,
                    label,
                    transform=trans,
                    ha="right",
                    va="center",
                    color=ink,
                    weight="bold",
                    fontsize=10,
                )
            for y, (a, b) in enumerate(edges):
                r = lookup[s, a, b]
                exp, obs = [100 * r[k] / totals[s] for k in ("expected", "count")]
                dy = 0.115 if abs(obs - exp) < limit * 0.044 else 0
                ax.plot([exp, obs], [y - dy, y + dy], lw=1.9, color=blue)
                ax.plot(exp, y - dy, "o", mfc="white", mec=grey, mew=1.5, ms=7, clip_on=False)
                ax.plot(obs, y + dy, "o", color=blue, ms=5.5, clip_on=False)
                for x, v, c in [
                    (1.25, f"{exp:.2f}%", grey),
                    (1.51, f"{obs:.2f}%", blue),
                    (1.87, view.adjusted_p(r["q"]), ink),
                ]:
                    ax.text(
                        x,
                        y,
                        str(v).replace(".", ","),
                        transform=trans,
                        ha="right",
                        va="center",
                        color=c,
                        weight="bold" if c == blue or (c == ink and r["q"] < FDR) else "normal",
                        fontsize=10,
                    )
                if y in (2, 5):
                    ax.plot(
                        [0, 1.89],
                        [y + 0.5, y + 0.5],
                        transform=trans,
                        color="#b8c9d2",
                        lw=0.8,
                        clip_on=False,
                    )
        fig.text(
            0.56,
            0.032,
            "Доля всех соседних пар в каждом отрезке   ·   полужирным выделены q < 0,05",
            color=ink,
            ha="center",
            fontsize=10.5,
        )
        plt.show()
        plt.close(fig)

    def show_transitions(self, reviewer, checks, results):
        edges = [r for r in self.tables["act_transitions"] if r["source"] == reviewer]
        self._act_chart(edges, reviewer)
        h0, h1 = checks(edges)
        outcome = (
            "Недостаточно наблюдений после просьбы."
            if h1 is None
            else "Команд после просьбы больше ожидаемого в обоих отрезках."
            if h1
            else "Учащение команд после просьбы в обоих отрезках не установлено."
        )
        print(f"{reviewer} · H0 = {h0} · H1 = {h1}. {outcome}")
        results["H4", reviewer + " · просьба → команда"] = Verdict(
            "H4",
            reviewer + " · просьба → команда",
            h0,
            h1,
            outcome,
            f"Полных диалогов · {edges[0]['n']}",
            "act_transitions.csv",
        )

    def _record(self, test, check, results, detail):
        name = "H4.1 · TOST" if test == "TOST" else "H4.1"
        growth = acts.growth(self.samples, test, check)
        self.tables["act_growth"] = [
            r for r in self.tables["act_growth"] if r["hypothesis"] != test
        ] + growth
        for row in self.tables["tone_drift"]:
            if row["start"] != 1:
                continue
            key = name, row["source"]
            h0, h1 = check(row)
            self.growth[key] = [r for r in growth if r["source"] == row["source"]]
            results[key] = Verdict(
                *key,
                h0,
                h1,
                detail(row) if h1 is not None else "Мало данных",
                f"Полных диалогов · {row['n']}",
                "tone_drift.csv",
            )

    def sign_test(self, checks, results):
        self._record(
            "H4.1",
            checks,
            results,
            lambda r: f"Рост · {r['up']}, снижение · {r['down']}, p = {view.adjusted_p(r['p_up'])}",
        )

    def tost(self, checks, results):
        self._record(
            "TOST",
            checks,
            results,
            lambda r: f"Границы ±{self.margin:g} п. п. · p = {view.adjusted_p(r['p_tost'])}",
        )

    def show_drift(self):
        def number(x):
            return f"{x:.2f}".replace(".", ",") if x is not None else "—"

        rows = []
        for r in self.tables["tone_drift"]:
            edge = next(
                x
                for x in self.tables["act_transitions"]
                if x["source"] == r["source"]
                and x["start"] == r["start"]
                and x["previous"] == "просьба"
                and x["current"] == "команда"
            )
            rows.append(
                dict(
                    who=r["source"],
                    start=r["start"],
                    n=r["n"],
                    command=f"{edge['count']} из {edge['outgoing']} / {number(edge['expected'])}",
                    q=view.adjusted_p(edge["q"]),
                    shift=f"{number(r['delta_pp'])} [{number(r['lo95'])} … {number(r['hi95'])}]",
                    p=view.adjusted_p(r["p_up"]) if r["p_up"] is not None else "—",
                    tost=view.adjusted_p(r["p_tost"]) if r["p_tost"] is not None else "—",
                )
            )
        view.table(
            rows,
            dict(
                who="Оценки",
                start="С хода",
                n="n",
                command="Команд после просьбы / фон",
                q="q",
                shift="Сдвиг и 95% ДИ, п. п.",
                p="p знаков",
                tost="p TOST",
            ),
            caption="Команды после просьб и изменение балла между начальным и последним ходом",
        )
