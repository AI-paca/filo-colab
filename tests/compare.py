"""Симметрическая разность с независимым расчётом с сохранением кратностей."""

import sys

import duckdb


def compare(db, tables):
    total = 0
    for table in tables:
        diff = db.sql(f"""select count(*) from (
                 (from main_run.{table} except all from previous.{table})
                 union all
                 (from previous.{table} except all from main_run.{table}))""").fetchone()[0]
        print(table, diff)
        total += diff
    return total


if __name__ == "__main__":
    current, previous, *tables = sys.argv[1:]
    db = duckdb.connect()
    for alias, path in [("main_run", current), ("previous", previous)]:
        db.execute(f"attach '{path.replace(chr(39), chr(39) * 2)}' as {alias} (read_only)")
    if not tables:
        raise SystemExit("Укажите таблицы для сверки.")
    sys.exit(bool(compare(db, tables)))
