"""Materialize the small inspection files from the current selection and fitted models."""

import csv
import os
import tempfile
from contextlib import contextmanager
from itertools import groupby
from pathlib import Path


@contextmanager
def output(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(dir=path.parent)
    os.close(fd)
    try:
        with open(name, "w", encoding="utf-8", newline="") as stream:
            yield stream
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)


def table(path, fields, rows):
    with output(path) as fp:
        writer = csv.writer(fp)
        writer.writerow(fields)
        writer.writerows(rows)


def interval_table(path, fields, records):
    """Export interval columns. Full texts are keyed once in panel_index.csv."""
    text = fields.index("text_raw")
    columns = [*fields[:text], *fields[text + 1 :]]
    end = columns.index("method") + 1

    def grouped_rows():
        for _, group in groupby(records, key=lambda row: row[0]):
            for i, row in enumerate(group):
                values = [*row[:text], *row[text + 1 :]]
                yield values if i == 0 else [""] * end + values[end:]

    table(path, columns, grouped_rows())
