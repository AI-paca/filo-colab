"""Recreate the example with the frozen checkpoint and verify the two runs.

Usage: python site/inference.py DATA/models/context_bio [--write]
Dependencies are the CPU versions of the research packages. The code uses
the saved project configuration, verifies file hashes and requires no network.
"""

import argparse
import json
import os
import sys
from pathlib import Path

os.environ.update(CUDA_VISIBLE_DEVICES="", HF_HUB_OFFLINE="1", TOKENIZERS_PARALLELISM="false")
import torch

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parent / "src"))
from filo.cleaning.bio import model, router

SAMPLE = """Перепиши этот текст в стиле короткой газетной заметки:
Вчера на городском причале заметили необычного гостя. Молодой тюлень спал на скамейке у воды.
Придумай заголовок и поясни, какие слова ты заменил."""


def trace(text, net, trans, bias):
    assert not router.bypass(text)
    scores, offsets = net.emissions(text)
    scores[:, 1:] -= bias
    scores[0, 2] = -10000.0
    tags = model.decode(scores, trans)
    initial = router.spans_from_tags(text, offsets, tags)
    spans = router.refine(text, initial)
    assert spans == model.classify(text, net, trans, bias)[1]
    print(f"{len(tags)} tokens, before refinement {initial}, classify() {spans}")
    return dict(
        text=text,
        tokens=[
            dict(a=a, b=b, tag="OBI"[tag], scores=score.tolist())
            for (a, b), tag, score in zip(offsets, tags, scores, strict=True)
        ],
        spans=spans,
        trans=trans.tolist(),
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("model_folder", type=Path)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    torch.set_num_threads(2)
    torch.set_num_interop_threads(1)
    net, bias = model.load_model(args.model_folder, ROOT.parent / "configs/h1/bio.json", "cpu")
    trans = net.transitions().detach().cpu().numpy()
    runs = [trace(text, net, trans, bias) for text in (SAMPLE, SAMPLE.replace("\n", " "))]
    target = ROOT / "src/data/inference.json"
    if args.write:
        target.write_text(json.dumps(runs, ensure_ascii=False, allow_nan=False, indent=2))
    else:
        for old, new in zip(json.loads(target.read_text()), runs, strict=True):
            assert old["text"] == new["text"] and old["spans"] == [list(x) for x in new["spans"]]
            for before, after in zip(old["tokens"], new["tokens"], strict=True):
                assert all(before[key] == after[key] for key in ("a", "b", "tag"))
        print("All offsets, tags and intervals verified.")
