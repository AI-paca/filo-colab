# Методы H4. Профили реплик, порядок ходов, речевые акты и корреляции.

import numpy as np
from IPython.display import HTML, display

from filo import presentation as view
from filo.request_to_command import first_step, group_review, profiles


class DialogueProfiles:
    """Частоты признаков H3 и общие для двух отрезков группы."""

    def __init__(self, ids, candidates, directions, turns):
        self.ids = ids
        self.directions = directions
        self.names = view.feature_labels()
        idx = [i for i, row in enumerate(candidates) if row["feature"] in directions]
        self.raw_keys = [candidates[i]["feature"] for i in idx]
        self.raw = turns[:, :, idx] if turns is not None and idx else None
        self.tables = dict(
            before_cleaning=[
                dict(number=j, rank=candidates[i]["rank"], feature=k, direction=directions[k])
                for j, (i, k) in enumerate(zip(idx, self.raw_keys), 1)
            ]
        )
        self.short = dict(
            self.names,
            cnt_pos_prcl="все частицы",
            cnt_nouns_all="все существительные",
            cnt_verb_impr="императивы по наклонению",
            raw_period="точки",
            cnt_pos_advb="наречия",
            cnt_prcl_neg="«не» и «ни»",
            b_impr="императивы по категории",
        )

    def show_selection(self, db, subset):
        flow = first_step.funnel(db, self.ids, subset)
        self.tables["panel_flow"] = flow
        view.table(
            flow,
            dict(stage="Условие отбора", wildchat="WildChat", arena="Arena", total="Диалогов"),
            caption="Отбор полных диалогов из двух источников",
        )

    def raw_spearman_matrix(self):
        pairs, matrix = profiles.associations(self.raw_keys, self.raw)
        self.tables["raw_associations"] = pairs
        group_review.correlation_chart(self.raw_keys, matrix, self.names)
        display(
            HTML("""<style>
        body.jp-Notebook > main > [id="cell-id=h4-methods"] {display:none!important}
        [id="cell-id=profile-findings"] details td[style*="background"] {color:#142f40!important}
        @media print {
          [id="cell-id=h4-methods"], [id="cell-id=profile-findings"] details,[id="cell-id=act-correlations"] details {display:none!important}
          #filo-transitions {break-inside:avoid}
        }
        </style>""")
        )

    def clean_features(self, corpus):
        self.keys, self.panel, decisions = profiles.clean_series(self.raw_keys, self.raw, corpus)
        self.tables["feature_cleaning"] = decisions
        self.partitions = {}
        for item in decisions:
            if not item["retained"]:
                label4 = self.short.get(item["feature"], item["feature"])
                kept4 = ", ".join(self.short.get(k, k) for k in item["related"])
                why = (
                    "совпадает с рядом"
                    if item["reason"] == "duplicate"
                    else "включает более узкие признаки"
                )
                print(f"Исключён ряд «{label4}» · {why} · {kept4}")

    def cluster_by_spearman(self, start, minimum):
        suffix = {1: "", 2: "_after_first"}[start]
        window = self.panel[:, start - 1 :] if self.keys else None
        pairs, members = profiles.cluster(self.keys, window, self.directions, minimum=minimum)
        self.tables["associations" + suffix] = pairs
        self.tables["membership" + suffix] = members
        self.partitions[start] = {r["feature"]: r["cluster"] for r in members}

    def common_groups(self):
        blocks = {}
        for key in self.keys:
            pair = tuple(self.partitions[start][key] for start in (1, 2))
            blocks.setdefault(pair, []).append(key)
        self.groups = sorted(blocks.values(), key=lambda g: -len(g))
        self.labels = [
            group_review.group_title([{"feature": k} for k in g], self.short)
            if len(g) > 1
            else self.short.get(g[0], g[0]).capitalize()
            for g in self.groups
        ]
        self.labels.append("Без перевеса")
        if len(set(self.labels)) != len(self.labels):
            self.labels = [f"{i + 1}. {name}" for i, name in enumerate(self.labels)]
        self.tables["group_codes"] = [
            dict(code=i, label=label, features=g)
            for i, (label, g) in enumerate(zip(self.labels, self.groups + [[]]))
        ]
        group_review.cleaned_matrix(self.tables, self.names)
        print(
            "Общих групп ·",
            sum(len(g) > 1 for g in self.groups),
            "· одиночных признаков ·",
            sum(len(g) == 1 for g in self.groups),
        )

    @staticmethod
    def _standardize(values):
        centered = values - np.nanmean(values, axis=(0, 1))
        scale = np.nanstd(values, axis=(0, 1))
        return centered / np.where(scale > 0, scale, 1)

    def _adjacent_changes(self, windows):
        delta = np.diff(self.scores, axis=1)
        for left, right in windows:
            if left < 2:
                continue
            part = delta[:, left - 2 : right - 1]
            present = np.isfinite(part[:, :, 0])
            means = np.nanmean(part[present[:, 0]], axis=1).mean(0)
            for label, value in zip(self.labels[:-1], means, strict=True):
                yield dict(
                    previous=left - 1,
                    turn=left,
                    end=right,
                    group=label,
                    n=int(present[:, 0].sum()),
                    pairs=int(present.sum()),
                    delta=float(value),
                )

    def assign_profiles(self):
        self.paths = np.empty((0, 0), dtype=int)
        self.tables.update(regime_panel=[], step_profile=[], step_bins=[], lag_correlations=[])
        if not self.groups:
            return
        z = self._standardize(self.panel)
        means = [z[:, :, [self.keys.index(k) for k in group]].mean(2) for group in self.groups]
        self.scores = self._standardize(np.stack(means, axis=2))
        top = self.scores.max(2)
        single = np.isclose(self.scores, top[:, :, None], atol=1e-12, rtol=0).sum(2) == 1
        codes = np.where(single & (top > 0), self.scores.argmax(2), len(self.groups))
        self.paths = np.where(np.isfinite(top), codes, -1)
        last = self.paths.shape[1]
        self.tables["regime_panel"] = [
            dict(
                dialog_id=dialog,
                length=int((path >= 0).sum()),
                **{f"t{t}": int(v) for t, v in enumerate(path, 1) if v >= 0},
            )
            for dialog, path in zip(self.ids, self.paths, strict=True)
        ]
        self.tables["step_profile"] = list(self._adjacent_changes((t, t) for t in range(2, last + 1)))
        self.tables["step_bins"] = list(self._adjacent_changes(first_step.bins(last)))

    def lagged_spearman(self, start):
        if not self.groups:
            return
        lag = np.concatenate((self.scores[:, start - 1 : -1], self.scores[:, start:]), axis=2)
        lag[~np.isfinite(lag).all(2)] = np.nan
        matrix, counts, _ = profiles.within_spearman(lag)
        for i, left in enumerate(self.labels[:-1]):
            for j, right in enumerate(self.labels[:-1], len(self.groups)):
                self.tables["lag_correlations"].append(
                    dict(
                        start=start,
                        previous=left,
                        current=right,
                        n=int(counts[i, j]),
                        rho=float(matrix[i, j]) if counts[i, j] else None,
                    )
                )
