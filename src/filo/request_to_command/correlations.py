# Методы H4. Профили реплик, порядок ходов, речевые акты и корреляции.

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from IPython.display import HTML, display
from IPython.utils.capture import capture_output
from scipy.stats import false_discovery_control
from scipy.stats import t as student_t

from filo import figures
from filo import presentation as view
from filo.request_to_command import group_review, profiles
from filo.verdicts import FDR, Verdict


class ActCorrelations:
    """Частоты и метки сопоставляются по диалогу и исходному номеру хода."""

    def __init__(self, panel, trajectories):
        self.panel = panel
        self.effects = {}
        self.coverage = {}
        self.tables = {}
        self.growth = {}
        flags = {(r["dialog_id"], r["feature"]): r["trajectory"] for r in trajectories}
        keep = [i for i, d in enumerate(panel.ids) if (d, "request") in flags and (d, "command") in flags]
        self.n = len(keep) if panel.keys else 0
        if not self.n:
            return
        self.x = panel.panel[keep]
        self.y = np.full((*self.x.shape[:2], 2), np.nan)
        for i, idx in enumerate(keep):
            length = int(np.isfinite(self.x[i, :, 0]).sum())
            for j, target in enumerate(("request", "command")):
                values = flags[panel.ids[idx], target]
                if len(values) != length:
                    raise ValueError("Не совпадают исходные ходы H4.")
                self.y[i, :length, j] = values

    def within_spearman(self, start):
        if not self.n:
            return
        window = self.y[:, start - 1 :]
        turns = int(np.isfinite(window[:, :, 0]).sum())
        request, command = window[:, :, 0] == 1, window[:, :, 1] == 1
        eligible = (
            ((request ^ command).sum(1) >= 3) & (request & ~command).any(1) & (command & ~request).any(1)
        )
        requests, commands = int(request.sum()), int(command.sum())
        self.coverage[start] = dict(
            start=start,
            dialogs=self.n,
            turns=turns,
            requests=requests,
            commands=commands,
            request_pct=100 * requests / turns,
            command_pct=100 * commands / turns,
            mixed=int((request & command).sum()),
            eligible=int(eligible.sum()),
        )
        for target in ("request", "command", "contrast"):
            flag = window[:, :, int(target != "request")]
            valid = np.isfinite(flag)
            if target == "contrast":
                valid &= request ^ command
            block = np.concatenate((self.x[:, start - 1 :], flag[:, :, None]), axis=2)
            block[~valid] = np.nan
            block[valid.sum(1) < 3] = np.nan
            # Как на рисунке 6. Для повторных отборов сохраняем вклад каждого диалога.
            matrix, counts, ranks = profiles.within_spearman(block)
            rho = (ranks[:, :, :-1] * ranks[:, :, [-1]]).sum(1)
            variable = (ranks != 0).any(1)
            ok = variable[:, :-1] & variable[:, [-1]]
            self.effects[start, target] = np.where(ok, np.clip(rho, -1, 1), np.nan)
            assert np.array_equal(ok.sum(0), counts[:-1, -1])
            assert np.allclose(
                np.nansum(self.effects[start, target], axis=0),
                np.nan_to_num(matrix[:-1, -1]) * counts[:-1, -1],
                atol=1e-9,
            )

    def _student_bh(self, idx):
        rows = []
        for (start, target), matrix in self.effects.items():
            for key, values in zip(self.panel.keys, matrix[idx].T, strict=True):
                x = values[np.isfinite(values)]
                n = len(x)
                mean = float(x.mean()) if n else None
                se = float(x.std(ddof=1) / np.sqrt(n)) if n >= 3 and np.ptp(x) > 1e-12 else None
                p = float(2 * student_t.sf(abs(mean) / se, n - 1)) if se else None
                rows.append(dict(start=start, target=target, feature=key, n=n, rho=mean, p=p, q=None))
        if rows:
            adjusted = false_discovery_control([r["p"] if r["p"] is not None else 1.0 for r in rows])
            for r, q in zip(rows, adjusted, strict=True):
                if r["p"] is not None:
                    r["q"] = float(q)
        return rows

    @staticmethod
    def _distinguishing(rows):
        def significant(start):
            return {
                (r["feature"], 1 if r["rho"] > 0 else -1)
                for r in rows
                if r["start"] == start
                and r["target"] == "contrast"
                and r["q"] is not None
                and r["q"] < FDR
                and r["rho"]
            }

        return dict(significant(1) & significant(2))

    def student_test_bh(self, samples, checks):
        growth = []
        rows = []
        for repeat, idx in samples(self.n):
            sample = self._student_bh(idx)
            h0, h1 = checks(sample)
            growth.append(
                dict(n=len(idx), repeat=repeat, h0=h0, h1=h1, selected=sorted(self._distinguishing(sample)))
            )
            if not repeat:
                rows = sample
        self.tables = dict(
            act_prevalence=list(self.coverage.values()),
            act_correlations=rows,
            act_correlation_growth=growth,
        )
        self.growth["H4.2", "Агент"] = growth
        self.decision = checks(rows)

    @staticmethod
    def _matrix(rows, members, labels):
        if not rows or not members:
            return
        # Состав, порядок признаков, подписи групп и шкала совпадают с рисунком 6.
        by_key = {(r["feature"], r["target"], r["start"]): r for r in rows}
        short = group_review._short_labels(labels)
        order = [r["feature"] for r in members]
        blocks = [
            ("С первого хода", [("request", 1), ("command", 1)]),
            ("Со второго хода", [("request", 2), ("command", 2)]),
            ("Прямое сравнение", [("contrast", 1), ("contrast", 2)]),
        ]
        fig, (guide, *axes, bar) = plt.subplots(
            1,
            5,
            figsize=(12.6, max(4.9, 0.7 * len(order))),
            gridspec_kw={"width_ratios": [5.6, 1.95, 1.95, 1.95, 0.18]},
            facecolor="white",
        )
        fig.subplots_adjust(left=0.012, right=0.932, top=0.756, bottom=0.105, wspace=0.09)
        group_review._group_labels(guide, members, [short.get(k, k) for k in order], labels)
        for ax, (title, columns) in zip(axes, blocks):
            cells = [[by_key[key, target, start] for target, start in columns] for key in order]
            values = np.array([[r["rho"] for r in line] for line in cells], dtype=float)
            image = ax.imshow(np.ma.masked_invalid(values), cmap="RdBu", vmin=-1, vmax=1, aspect="auto")
            ax.set_title(title, fontsize=11, weight="bold", color="#153649", pad=10)
            ticks = ["С 1-го", "Со 2-го"] if columns[0][0] == "contrast" else ["Просьба", "Команда"]
            ax.set_xticks([0, 1], labels=ticks)
            ax.set_yticks([])
            ax.xaxis.tick_top()
            ax.tick_params(length=0, pad=6, colors="#153649", labelsize=9.5)
            ax.spines[:].set_visible(False)
            ax.axvline(0.5, color="white", lw=1.2)
            for i, line in enumerate(cells):
                if i:
                    ax.axhline(i - 0.5, color="white", lw=1)
                for j, r in enumerate(line):
                    v = values[i, j]
                    text = f"{v:.2f}".replace("-0.00", "0.00").replace(".", ",") if np.isfinite(v) else "—"
                    ax.text(
                        j,
                        i,
                        text,
                        ha="center",
                        va="center",
                        fontsize=10.5,
                        weight="bold" if r["q"] is not None and r["q"] < FDR else "normal",
                        color="white" if abs(v) > 0.56 else "#153649",
                    )
        fig.colorbar(image, cax=bar, label="Средняя ρ")
        fig.suptitle(
            figures.numbered("H4.2 · Средняя ρ Спирмена внутри диалогов с разметкой речевых актов"),
            weight="bold",
            fontsize=14,
        )
        fig.text(
            0.48,
            0.027,
            "В прямом сравнении положительная ρ указывает на команды, отрицательная — на просьбы. Полужирным выделены связи при q < 0,05.",
            ha="center",
            fontsize=9.5,
            color="#153649",
        )
        plt.show()
        plt.close(fig)

    def _show_correlations(self, rows):
        members = self.panel.tables["membership"]
        labels = dict(self.panel.short, b_impr="повелительное наклонение")
        order = [r["feature"] for r in members]
        if not rows:
            print("Нет диалогов с полными рядами признаков и меток.")
            return
        view.table(
            self.tables["act_prevalence"],
            dict(
                start="С хода",
                turns="Ходов",
                requests="Просьб",
                request_pct="Просьб, %",
                commands="Команд",
                command_pct="Команд, %",
                mixed="Обе метки",
                eligible="Диалогов для сравнения",
            ),
            digits=2,
            caption=f"Метки агента · {self.n:,} из {len(self.panel.ids):,} диалогов с рисунка 6".replace(
                ",", " "
            ),
        )
        self._matrix(rows, members, self.panel.names)
        lookup = {(r["feature"], r["target"], r["start"]): r for r in rows}

        def cell(r):
            rho = f"{r['rho']:.3f}".replace(".", ",") if r["rho"] is not None else "—"
            q = view.adjusted_p(r["q"]) if r["q"] is not None else "—"
            n = f"{r['n']:,}".replace(",", " ")
            return f"{rho} · {q} · {n}"

        data = [
            [
                labels.get(k, k).capitalize(),
                s,
                *(cell(lookup[k, t, s]) for t in ("request", "command", "contrast")),
            ]
            for k in order
            for s in (1, 2)
        ]
        counts = pd.DataFrame(data, columns=["Признак", "С хода", "Просьба", "Команда", "Прямое сравнение"])
        with capture_output() as detail:
            display(HTML(counts.to_html(index=False, border=0, justify="left")))
        view.show_details("Коэффициенты Спирмена · q · число диалогов для каждого признака", detail)

        shared = []
        for k in order:
            tests = [lookup[k, t, s] for s in (1, 2) for t in ("request", "command")]
            if (
                all(r["q"] is not None and r["q"] < FDR for r in tests)
                and len({np.sign(r["rho"]) for r in tests}) == 1
            ):
                shared.append(labels.get(k, k))
        rates = [
            f"{r['eligible'] / r['dialogs']:.1%}".replace(".", ",") for r in self.tables["act_prevalence"]
        ]
        print(
            f"Сравнить просьбы с командами можно в {rates[0]} диалогов с первого хода и в {rates[1]} со второго."
        )
        if shared:
            print("Связь одного знака с обеими метками · " + ", ".join(shared) + ".")

    def show_results(self, results):
        self._show_correlations(self.tables["act_correlations"])
        h0, h1 = self.decision
        found = self._distinguishing(self.tables["act_correlations"])
        if h1 is None:
            outcome = "Недостаточно наблюдений для сравнения просьб и команд в обоих отрезках."
        elif h1:
            outcome = f"В прямом сравнении связь одного знака в обоих отрезках есть у {len(found)} из {len(self.panel.keys)} признаков."
        else:
            outcome = "Метод не позволил различить просьбы и команды по этим признакам в обоих отрезках."
        print(f"H4.2 · H0 = {h0} · H1 = {h1}. {outcome}")
        if h1:
            labels = dict(self.panel.short, b_impr="повелительное наклонение")
            for sign, title in [(1, "Чаще в командах"), (-1, "Чаще в просьбах")]:
                chosen = [labels.get(k, k) for k in self.panel.keys if found.get(k, 0) == sign]
                if chosen:
                    print(title + " · " + ", ".join(chosen) + ".")
        results["H4.2", "Агент"] = Verdict(
            "H4.2", "Агент", h0, h1, outcome, ", ".join(sorted(found)), "act_correlations.csv"
        )
