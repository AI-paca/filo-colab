"""Audit independently calculated H0 and H1 indicators from user_speech_analysis.ipynb."""

import csv
from dataclasses import asdict, dataclass, fields
from pathlib import Path

ALPHA = 0.05
FDR = 0.05


def interpret(h0, h1):
    if h0 is None or h1 is None:
        return "Данных для проверки недостаточно"
    if h0 and h1:
        return "Условия пересекаются. Проверьте формулировки и границы."
    if not h0 and not h1:
        return "Ни одно условие не выполнено. Проверьте данные, мощность теста и границы гипотез."
    return "H0 не отвергается" if h0 else "Данные в пользу H1"


@dataclass
class Verdict:
    hypothesis: str
    sample: str
    h0: bool | None
    h1: bool | None
    outcome: str
    detail: str
    table: str


def save(path, verdicts):
    with Path(path).open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=[f.name for f in fields(Verdict)])
        writer.writeheader()
        for verdict in verdicts:
            writer.writerow(asdict(verdict))
