"""Align ordered Arena user/assistant pairs, comparing every content block."""


def message(msg):
    if not msg:
        return None
    return (
        msg["role"],
        tuple(
            tuple(block.get(k) for k in ("type", "text", "image", "mimeType"))
            for block in msg["content"] or []
        ),
    )


def pairs(branch):
    messages = [message(m) for m in branch]
    if len(messages) % 2 or any(
        not m or m[0] != ("user", "assistant")[i % 2] for i, m in enumerate(messages)
    ):
        return None
    return list(zip(messages[::2], messages[1::2]))


def resolve(a, b, full):
    left, right = pairs(a), pairs(b)
    shared = [(message(t["user"]), message(t["model_side_a"]), message(t["model_side_b"])) for t in full]
    observed = []
    if left and right and len(left) == len(right) and all(x[0] == y[0] for x, y in zip(left, right)):
        observed = [(x[0], x[1], y[1]) for x, y in zip(left, right)]
    valid = observed and all(
        u and u[0] == "user" and all(m and m[0] == "assistant" for m in (x, y)) for u, x, y in shared
    )
    kind = "conflict"
    if valid and observed == shared:
        kind = "exact"
    elif valid and observed == shared[-len(observed) :]:
        kind = "suffix"
    mismatch = next(
        (i + 1 for i, (x, y) in enumerate(zip(observed, shared)) if x != y),
        min(len(observed), len(shared)) + 1 if len(observed) != len(shared) else None,
    )
    return kind, mismatch
