"""Extract the original linguistic knee from the archived experiment's saved table."""

import json
import re
import subprocess
import sys
from pathlib import Path

REVISION = "cf1ba963c3305da36bd6cbfe7dafb7eac680b7c1"
doc = json.loads(subprocess.check_output(["git", "-C", sys.argv[1], "show", REVISION + ":pipeline.ipynb"]))
(cell,) = [c for c in doc["cells"] if "view.feature_core(language" in "".join(c["source"])]
(table,) = ["".join(o["data"]["text/html"]) for o in cell["outputs"] if "text/html" in o.get("data", {})]
values = re.findall(r"<td[^>]*>(.*?)</td>", table)
assert len(values) == 15 * 5
curve = [
    dict(size=int(values[i]), acc=float(values[i + 1]), gap=float(values[i + 4]))
    for i in range(0, len(values), 5)
]
assert max(curve, key=lambda r: r["gap"])["size"] == 8
Path(__file__).with_name("src").joinpath("data/early-curve.json").write_text(
    json.dumps(curve, indent=2) + "\n"
)
