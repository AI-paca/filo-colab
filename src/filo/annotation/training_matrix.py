"""Stream word windows and three-colour character counts into temporary numeric arrays."""

import json
from collections import deque
from concurrent.futures import ProcessPoolExecutor
from contextlib import contextmanager
from multiprocessing import get_context
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from filo.progress import Bar
from filo.runtime import workers
from filo.segmentation.profiles import dictionary
from filo.segmentation.vocabulary import B_NAMES, POS13

from . import surface
from .h1 import MORPH_PREFIXES, blocks, colours

SPLITS = ("fit", "validation", "panel", "panel_guard", "validation_guard")


def _init(patterns, columns, step):
    global INPUTS
    INPUTS = patterns, {k: i for i, k in enumerate(columns)}, step


def _encode(rows):
    patterns, columns, step = INPUTS
    matrices, counts, docs = [], [], []
    for mid, raw, ids, bio_spans, agent_spans, split in rows:
        valid = np.fromiter((not char.isspace() for char in raw), bool, len(raw))
        agent = colours(raw, agent_spans or [])
        bio = np.zeros(len(raw), np.int8)
        for a, b in bio_spans:
            bio[a:b] = 1
        pieces = list(blocks(raw, [patterns[i] for i in ids], step))
        if not pieces or not valid.any():
            raise ValueError(f"Нет наблюдаемых позиций в сообщении {mid}")
        matrix = np.zeros((len(pieces), len(columns)), np.float32)
        weights = np.zeros((len(pieces), 6), np.int32)
        for i, (a, _, values) in enumerate(pieces):
            for k, v in values.items():
                matrix[i, columns[k]] = v
            a = a if i else 0
            b = pieces[i + 1][0] if i + 1 < len(pieces) else len(raw)
            for j, target in enumerate((agent, bio)):
                weights[i, j * 3 : j * 3 + 3] = np.bincount(target[a:b][valid[a:b]], minlength=3)
        if "raw_comma" in columns:
            starts, values = surface.extract(raw, step, surface.H1_INDICES)
            if starts != [0] + [a for a, _, _ in pieces[1:]]:
                raise ValueError(f"Не совпали границы окон для {mid}")
            matrix[:, [columns[surface.FEATURES[j]] for j in surface.H1_INDICES]] = np.asarray(values)[
                :, surface.H1_INDICES
            ]
            for i, (a, b) in enumerate(zip(starts, starts[1:] + [len(raw)])):
                matrix[i, columns["raw_comma"]] = raw.count(",", a, b)
        docs.append((mid, SPLITS.index(split), len(pieces), valid.sum(), ((bio == agent) & valid).sum()))
        matrices.append(matrix)
        counts.append(weights)
    return np.concatenate(matrices), np.concatenate(counts), np.asarray(docs, dtype=np.int64)


def materialize(db, folder, step, workers, *, search=False):
    """Materialize the current temporary membership, never the entire raw corpus."""
    patterns = dictionary(db)
    names = {k for features in patterns.values() for k in features if k.startswith(MORPH_PREFIXES)}
    names.update("b_" + k for k in B_NAMES)
    names.update("pos_" + k for k in POS13)
    columns = sorted(names | {"has_code_block", "non_ru_share"})
    if search:
        columns += [surface.FEATURES[i] for i in surface.H1_INDICES] + ["raw_comma"]
    folder = Path(folder)
    folder.mkdir(exist_ok=True, parents=True)
    spans = """select message_id,list(row(char_start,char_end,role)
        order by ordinal) as spans from s04_annotation.agent_spans
        anti join s04_annotation.agent_withheld using(message_id,ordinal) group by message_id"""
    if search:
        spans = "select * from training_spans"
    bar = Bar("H1.1 · окна текста", db.sql("select count(*) from h1_membership").fetchone()[0], "сообщений")
    reader = db.execute(f"""with spans as ({spans})
        select m.message_id,m.text_raw,p.pattern_ids,b.context_spans,a.spans,s.split
        from h1_membership s join selected m using(message_id)
        join s03_segmentation.profiles p using(message_id) join s02_cleaning.bio b using(message_id)
        left join spans a using(message_id) order by m.message_id""")
    with (
        (folder / "features").open("wb") as x,
        (folder / "counts").open("wb") as y,
        (folder / "docs").open("wb") as docs,
    ):

        def save(result):
            for array, stream in zip(result, (x, y, docs)):
                array.tofile(stream)
            bar.advance(len(result[2]))

        with ProcessPoolExecutor(
            workers, mp_context=get_context("spawn"), initializer=_init, initargs=(patterns, columns, step)
        ) as pool:
            pending = deque()
            while rows := reader.fetchmany(128):
                pending.append(pool.submit(_encode, rows))
                if len(pending) >= 2 * workers:
                    save(pending.popleft().result())
            while pending:
                save(pending.popleft().result())
    (folder / "columns.json").write_text(json.dumps(columns))
    return columns


@contextmanager
def search_windows(db, step, store, fingerprint):
    """Share only a completed matrix from this run with the second, AutoML stage."""
    if store is None or not Path(store.name).is_dir():
        with TemporaryDirectory() as tmp:
            materialize(db, tmp, step, workers=workers(), search=True)
            yield Path(tmp)
        return
    folder = Path(store.name) / fingerprint
    if not (folder / "columns.json").exists():
        materialize(db, folder, step, workers=workers(), search=True)
    yield folder
