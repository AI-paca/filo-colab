"""Inference with the frozen e591427 checkpoint. Offsets refer to the unmodified turn."""

import hashlib
import json

import numpy as np
import torch
from safetensors.torch import load_file
from torch import nn
from transformers import AutoModel, AutoTokenizer

from .router import bypass, refine, spans_from_tags


class Tagger(nn.Module):
    def __init__(self, model):
        super().__init__()
        self.tok = AutoTokenizer.from_pretrained(model, local_files_only=True)
        self.enc = AutoModel.from_pretrained(
            model,
            local_files_only=True,
            attn_implementation="sdpa",
            reference_compile=False,
        )
        self.enc.requires_grad_(False)
        for layer in self.enc.layers[-2:]:
            layer.requires_grad_(True)
        self.head = nn.Linear(self.enc.config.hidden_size, 3)
        self.trans = nn.Parameter(torch.tensor([[2.0, -1.0, 0.0], [-1.0, -1.0, 2.0], [-1.0, -1.0, 2.0]]))

    def encoding(self, s):
        ob = self.tok(s, add_special_tokens=False, return_offsets_mapping=True, verbose=False)
        return ob.input_ids, ob.offset_mapping

    def transitions(self):
        constrained = self.trans.clone()
        constrained[0, 2] = -10000.0
        return constrained

    def forward(self, ids):
        x = torch.tensor(
            [[self.tok.cls_token_id, *ids, self.tok.sep_token_id]],
            device=self.trans.device,
        )
        with torch.autocast(
            "cuda", dtype=torch.bfloat16, enabled=x.is_cuda and torch.cuda.is_bf16_supported()
        ):
            states = self.enc(input_ids=x, attention_mask=torch.ones_like(x)).last_hidden_state
            return self.head(states[0, 1:-1]).float()

    @torch.no_grad()
    def emissions(self, text):
        ids, offsets = self.encoding(text)
        if not ids:
            return np.zeros((0, 3)), offsets
        limit = 8190
        # Retry only the failed inference at a smaller window under memory pressure.
        while True:
            try:
                sums = np.zeros((len(ids), 3))
                weights = np.zeros(len(ids))
                overlap = min(1024, limit // 4)
                for i in range(0, len(ids), limit - overlap):
                    chunk = ids[i : i + limit]
                    n = len(chunk)
                    w = np.minimum(
                        np.minimum(np.arange(1, n + 1), np.arange(n, 0, -1)),
                        overlap + 1,
                    )
                    sums[i : i + n] += self(chunk).cpu().numpy() * w[:, None]
                    weights[i : i + n] += w
                    if i + n == len(ids):
                        break
                return sums / weights[:, None], offsets
            except torch.cuda.OutOfMemoryError:
                if limit <= 1024:
                    raise
            torch.cuda.empty_cache()
            limit = max(1024, limit // 2)


def decode(scores, trans):
    first = scores[0]
    back = []
    for row in scores[1:]:
        prev = first[:, None] + trans
        back.append(prev.argmax(axis=0))
        first = prev.max(axis=0) + row
    path = [first.argmax()]
    for before in reversed(back):
        path.append(before[path[-1]])
    return path[::-1]


def load_model(folder, config, device):
    spec = json.loads(config.read_text())
    for name, expected in spec["files"].items():
        with (folder / name).open("rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() != expected:
                raise ValueError(f"Model asset checksum mismatch: {name}")
    net = Tagger(folder / "base")
    weights = load_file(folder / "router.safetensors", device="cpu")
    params = dict(net.named_parameters())
    if set(weights) != {k for k, p in params.items() if p.requires_grad}:
        raise ValueError("Checkpoint does not match encoder architecture")
    with torch.no_grad():
        for k, v in weights.items():
            params[k].copy_(v)
    return net.to(device).eval(), spec["bias"]


def classify(raw, net, trans, bias):
    if bypass(raw):
        return False, []
    scores, offsets = net.emissions(raw)
    if not offsets:
        return False, []
    scores[:, 1:] -= bias
    scores[0, 2] = -10000.0
    initial = spans_from_tags(raw, offsets, decode(scores, trans))
    return any(raw[a:b].strip() for a, b in initial), refine(raw, initial)
