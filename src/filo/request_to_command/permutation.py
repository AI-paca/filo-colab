# Методы H4. Профили реплик, порядок ходов, речевые акты и корреляции.
from itertools import permutations

import numpy as np
from scipy.stats import false_discovery_control


class FixedStartPermutation:
    """Оставляем первый ход отрезка на месте. Переставляем продолжение каждого диалога."""

    def __init__(self, seed, draws):
        self.seed = seed
        self.draws = draws

    @staticmethod
    def _counts(x, m):
        # Каждая строка — один порядок ходов для целой выборки диалогов равной длины.
        def counts(code, width):
            shift = np.arange(len(x))[:, None, None] * width
            return np.bincount((code + shift).ravel(), minlength=len(x) * width).reshape(len(x), width)

        pair = m * x[:, :, :-1] + x[:, :, 1:]
        triple = m * pair[:, :, :-1] + x[:, :, 2:]
        a, b, c = x[:, :, :-2], x[:, :, 1:-1], x[:, :, 2:]
        aba = (a == c) & (a != b)
        distinct = (a != b) & (b != c) & (a != c)
        abca = distinct[:, :, :-1] & (a[:, :, :-1] == x[:, :, 3:])
        return np.column_stack(
            (
                counts(pair, m * m),
                counts(pair[:, :, :1], m * m),
                counts(triple, m**3),
                aba.sum((1, 2)),
                abca.sum((1, 2)),
            )
        )

    def _orders(self, paths, m, draws, rng):
        # Строка 0 — исходный порядок. Затем независимо перемешиваем продолжение каждого диалога.
        lengths = (paths >= 0).sum(1)
        if lengths.min() < 4 or not np.array_equal(
            paths >= 0, np.arange(paths.shape[1]) < lengths[:, None]
        ):
            raise ValueError("Проверьте непрерывность исходных ходов H4")
        total = np.zeros((draws + 1, 2 * m * m + m**3 + 2), dtype=np.int32)
        for length in np.unique(lengths):
            x = paths[lengths == length, :length].astype(np.int32)
            total[0] += self._counts(x[None], m)[0]
            batch = max(1, min(draws, 200_000 // x.size))
            for i in range(1, draws + 1, batch):
                block = total[i : i + batch]
                order = np.broadcast_to(x, (len(block), *x.shape)).copy()
                order[:, :, 1:] = rng.permuted(order[:, :, 1:], axis=2)
                block += self._counts(order, m)
        return total

    def test(self, paths, labels, draws=None):
        draws = self.draws if draws is None else draws
        m = len(labels)
        pairs = list(np.ndindex(m, m))
        triples = list(permutations(range(m), 3))
        rows, tests = [], []
        for start in (1, 2):
            window = paths[:, start - 1 :]
            sim = self._orders(window, m, draws, np.random.default_rng([self.seed, start]))
            # Точное ожидание для первой пары и для всех пар при фиксированном начале.
            rest = np.stack([(window[:, 1:] == i).sum(1) for i in range(m)], axis=1)
            first = np.eye(m)[window[:, 0]]
            chance = rest / rest.sum(1, keepdims=True)
            expected = sim.mean(0)
            expected[: m * m] = ((first + rest).T @ chance - np.diag(chance.sum(0))).ravel()
            expected[m * m : 2 * m * m] = (first.T @ chance).ravel()
            deviation = np.abs(sim - expected)
            p = (deviation >= deviation[0] - 1e-9).mean(0)
            edges = sim[0, : m * m].reshape(m, m)
            totals = edges.sum(1)
            for family, cases, offset in [
                ("пара", pairs, 0),
                ("начало", pairs, m * m),
                ("тройка", triples, 2 * m * m),
                ("возврат", [("АБА",), ("АБВА",)], -2),
            ]:
                for j, pattern in enumerate(cases):
                    index = offset + (np.ravel_multi_index(pattern, (m, m, m)) if family == "тройка" else j)
                    name = pattern[0] if family == "возврат" else " → ".join(labels[v] for v in pattern)
                    kind = "повтор" if family == "пара" and pattern[0] == pattern[1] else family
                    denom = (
                        totals[pattern[0]]
                        if family == "пара"
                        else first[:, pattern[0]].sum()
                        if family == "начало"
                        else None
                    )
                    obs, mean = int(sim[0, index]), float(expected[index])
                    rows.append(
                        dict(
                            start=start,
                            kind=kind,
                            pattern=name,
                            n=len(paths),
                            count=obs,
                            expected=mean,
                            previous=labels[pattern[0]] if family != "возврат" else None,
                            current=labels[pattern[1]] if family != "возврат" else None,
                            following=labels[pattern[2]] if family == "тройка" else None,
                            excess=obs - mean,
                            outgoing=int(denom) if denom is not None else None,
                            probability=obs / denom if denom else None,
                            p=float(p[index]),
                        )
                    )
            for scope, mask in [("все", np.ones((m, m), bool)), ("смены", ~np.eye(m, dtype=bool))]:
                valid = mask.ravel() & (expected[: m * m] > 0)
                if valid.any():
                    chi = (deviation[:, : m * m][:, valid] ** 2 / expected[: m * m][valid]).sum(1)
                    tests.append(
                        dict(
                            start=start,
                            scope=scope,
                            steps=int(edges[mask].sum()),
                            chi2=float(chi[0]),
                            p=float(np.mean(chi >= chi[0] - 1e-9)),
                        )
                    )
        for kinds in [("пара", "повтор"), ("начало",), ("тройка",), ("возврат",)]:
            family = [r for r in rows if r["kind"] in kinds]
            if family:
                for r, q in zip(family, false_discovery_control([r["p"] for r in family]), strict=True):
                    r["q"] = float(q)
        return rows, tests
