"""Сравнение двух каталогов отчётов без зависимости от порядка строк."""

from collections import Counter
import csv
from pathlib import Path
import sys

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


def compare(before, after):
    names = {p.name for folder in (before, after) for p in folder.glob("*.csv")}
    if not names:
        raise ValueError("В каталогах нет выгрузок")
    print("Таблица,Было,Стало,Разность,Без замеров и служебных полей")
    for name in sorted(names):
        a, b = before / name, after / name
        old, new = rows(a), rows(b)
        diff = delta(old, new)
        metric = delta(rows(a, RUNTIME), rows(b, RUNTIME)) if diff else 0
        print(f"{name},{old.total()},{new.total()},{diff},{metric}")
        if not a.exists() or not b.exists():
            print("Новая или отсутствующая таблица", name, file=sys.stderr)


if __name__ == "__main__":
    compare(*map(Path, sys.argv[1:]))
