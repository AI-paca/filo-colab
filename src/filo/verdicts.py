"""Audit independently calculated H0 and H1 indicators from user_speech_analysis.ipynb."""

import csv
from dataclasses import asdict, dataclass, fields
from pathlib import Path

ALPHA = 0.05
FDR = 0.05


@dataclass
class Verdict:
    hypothesis: str
    sample: str
    h0: bool | None
    h1: bool | None
    outcome: str
    detail: str
    table: str
    main: bool = False

    def row(self):
        row = asdict(self)
        del row["main"]
        return row


def save(path, verdicts):
    with Path(path).open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=[f.name for f in fields(Verdict) if f.name != "main"])
        writer.writeheader()
        for verdict in verdicts:
            writer.writerow(verdict.row())
