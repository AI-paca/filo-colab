"""Сравнение двух каталогов отчётов без зависимости от порядка строк."""

import csv
import sys
from collections import Counter
from math import isclose
from pathlib import Path

# Аппаратные замеры и служебные адреса. Выбор победителя и его метрики сохраняются.
RUNTIME = set(
    "fitted_run seconds fit_s warmup feature_ms predict_ms mean_ms mean_s p95_s max_s speedup weights device".split()
)


def rows(path, ignore=()):
    if not path.is_file():
        return Counter()
    with path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        return Counter(tuple(sorted((k, v) for k, v in row.items() if k not in ignore)) for row in reader)


def delta(a, b):
    return (a - b).total() + (b - a).total()


def same_value(a, b):
    if a == b:
        return True
    if not a or not b or a.isdecimal() or b.isdecimal():
        return False
    try:
        return isclose(float(a), float(b), rel_tol=1e-10)
    except ValueError:
        return False


def numerical_delta(before, after):
    """Каждая строка второго отчёта может погасить только одно расхождение."""
    left, right = before - after, after - before
    for row in left:
        for other in right:
            if not left[row]:
                break
            if (
                right[other]
                and len(row) == len(other)
                and all(k == key and same_value(v, value) for (k, v), (key, value) in zip(row, other))
            ):
                common = min(left[row], right[other])
                left[row] -= common
                right[other] -= common
    return left.total() + right.total()


def compare(before, after):
    names = {p.name for folder in (before, after) for p in folder.glob("*.csv")}
    if not names:
        raise ValueError("В каталогах нет выгрузок")
    print("Таблица,Было,Стало,Разность,Без замеров и служебных полей,С относительным допуском 1e-10")
    for name in sorted(names):
        a, b = before / name, after / name
        old, new = rows(a), rows(b)
        diff = delta(old, new)
        metric = numerical = 0
        if diff:
            x, y = rows(a, RUNTIME), rows(b, RUNTIME)
            metric = delta(x, y)
            numerical = numerical_delta(x, y)
        print(f"{name},{old.total()},{new.total()},{diff},{metric},{numerical}")
        if not a.exists() or not b.exists():
            print("Новая или отсутствующая таблица", name, file=sys.stderr)


if __name__ == "__main__":
    compare(*map(Path, sys.argv[1:]))
