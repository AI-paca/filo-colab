"""A diagnostic agent audit outside the training, feature selection and tuning examples."""

import numpy as np
from scipy.stats import beta

from .h1 import colours

TYPES = ("user", "context", "mixed")


def audit_sample(db, seed, per_type, route_n):
    """One example per dialogue and text. Hold out its whole dialogue and text from tuning."""
    if per_type < 1 or route_n < 1:
        raise ValueError("Для проверки нужен хотя бы один пример каждого типа")
    db.execute(
        """create or replace temp table diagnostic as
        with classes as (
            select message_id,case when bool_and(role='user') then 'user'
                when bool_and(role='context') then 'context'
                when bool_or(role='user') and bool_or(role='context') then 'mixed' end kind
            from s04_annotation.agent_spans
            anti join s04_annotation.agent_withheld using(message_id)
            group by message_id having not bool_or(role='other')
        ), candidates as (
            select m.message_id,m.dialog_id,sha256(m.text_raw) digest,c.kind,a.exclusion_reason,
                sha256(? || m.record_id) priority
            from selected m join classes c using(message_id)
            join s04_annotation.agent a using(message_id)
            left join membership_all h using(message_id)
            where m.eligible and (h.split='validation' and a.cleaning_error=false
              or c.kind='context' and a.cleaning_error and hash(sha256(?||m.dialog_id))%5=0)
        ), unseen as (
            select * from candidates
            where dialog_id not in (select dialog_id from protected union select dialog_id from membership_all where split='fit')
              and digest not in (select digest from protected union select digest from membership_all where split='fit')
            qualify row_number() over(partition by dialog_id order by priority)=1
                and row_number() over(partition by digest order by priority)=1
        )
        ,sampled as (
            select *, row_number() over(partition by kind order by priority)<=? as balanced,
                row_number() over(order by priority)<=? as routing
            from unseen)
        select * from sampled where balanced or routing""",
        [str(seed), str(seed), per_type, route_n],
    )
    reserved = db.sql("""select message_id from membership_all where split='validation' and
         (dialog_id in (select dialog_id from diagnostic) or digest in (select digest from diagnostic))""").fetchnumpy()[
        "message_id"
    ]
    rows = db.sql("""with spans as (
        select message_id,list(row(char_start,char_end,role) order by ordinal) as target
        from s04_annotation.agent_spans semi join diagnostic using(message_id) group by message_id)
        select d.message_id,m.text_raw,d.digest,d.kind,d.exclusion_reason,d.balanced,d.routing,s.target from diagnostic d
        join selected m using(message_id) join spans s using(message_id) order by priority""").fetchall()
    return [
        dict(
            mid=i,
            raw=raw,
            digest=d,
            kind=k,
            reason=reason,
            balanced=balanced,
            routing=routing,
            target=spans,
        )
        for i, raw, d, k, reason, balanced, routing, spans in rows
    ], reserved


def context_counts(pairs):
    """Binary character totals on pre-existing intervals. Whitespace never votes."""
    totals = dict(
        chars=0,
        context=0,
        non_context=0,
        user_chars=0,
        other_chars=0,
        correct_context=0,
        missed=0,
        extra=0,
        correct_non_context=0,
    )
    for raw, target, predicted in pairs:
        valid = np.fromiter((not c.isspace() for c in raw), bool, len(raw))
        truth = colours(raw, target)[valid] == 1
        labels = colours(raw, predicted)[valid]
        found = labels == 1
        totals["chars"] += len(found)
        totals["context"] += int(found.sum())
        totals["non_context"] += int((~found).sum())
        totals["user_chars"] += int((labels == 0).sum())
        totals["other_chars"] += int((labels == 2).sum())
        totals["correct_context"] += int((found & truth).sum())
        totals["missed"] += int((~found & truth).sum())
        totals["extra"] += int((found & ~truth).sum())
        totals["correct_non_context"] += int((~found & ~truth).sum())
    return totals


def kind(mask):
    user, context = np.any(mask == 0), np.any(mask == 1)
    return "mixed" if user and context else "user" if user else "context" if context else "other"


def errors(pairs):
    rows = {
        k: dict(kind=k, n=0, speech=0, classification=0, user=0, context=0, mixed=0, other=0) for k in TYPES
    }
    for raw, target, predicted in pairs:
        valid = np.fromiter((not c.isspace() for c in raw), bool, len(raw))
        a, b = colours(raw, target)[valid], colours(raw, predicted)[valid]
        key = kind(a)
        if key not in rows:
            continue
        r = rows[key]
        r["n"] += 1
        r[kind(b)] += 1
        r["speech"] += int(np.any((a == 0) != (b == 0)))
        r["classification"] += int(key != kind(b))
    return list(rows.values())


def panel_errors(models, reference):
    """Describe the selection panel separately from the independent agent audit."""
    records = []
    for model in models:
        groups = model.get("by_kind")
        if not groups:  # Older BIO timings only contain pooled character scores.
            continue
        totals = {
            key: sum(r[key] for r in groups)
            for key in ("n", "user", "context", "mixed", "other", "speech", "classification")
        }
        for row in [*groups, dict(kind="all", **totals)]:
            result = dict(reference=reference, branch=model["branch"], model=model["model"], **row)
            for task in ("speech", "classification"):
                result[task + "_pct"] = 100 * row[task] / row["n"] if row["n"] else None
            records.append(result)
    return records


def interval(x, n, models, alpha=0.05):
    # Two endpoints in each of three strata, plus two zero-count decisions.
    if not n:
        return None, None
    tail = alpha / (2 * models * (2 * len(TYPES) + 2))
    lower = float(beta.ppf(tail, x, n - x + 1)) if x else 0.0
    upper = float(beta.ppf(1 - tail, x + 1, n - x)) if x < n else 1.0
    return lower, upper


def zero_counts(rows, models):
    """Given the predicted absence, how often did the reference have that role?"""
    total = sum(r["n"] for r in rows)
    results = []
    for task, predicted in [("no_user", "context"), ("no_context", "user")]:
        n = sum(r[predicted] for r in rows)
        mistakes = sum(r[predicted] for r in rows if r["kind"] != predicted)
        lower, upper = interval(mistakes, n, models)
        results.append(
            dict(
                task=task,
                total=total,
                n=n,
                errors=mistakes,
                coverage=100 * n / total if total else None,
                error_pct=100 * mistakes / n if n else None,
                lower=lower,
                upper=upper,
            )
        )
    return results


def limits(rows, task, models, alpha=0.05):
    """Simultaneous exact binomial limits, including both tails, tasks, models and strata."""
    bounds = []
    for r in rows:
        x, n = r[task], r["n"]
        if n:
            bounds.append(interval(x, n, models, alpha))
    n = sum(r["n"] for r in rows)
    total = sum(r[task] for r in rows)
    complete = {r["kind"] for r in rows if r["n"]} == set(TYPES)
    return dict(
        task=task,
        n=n,
        errors=total,
        error_pct=100 * total / n if n else None,
        lower=max(x for x, y in bounds) if complete else None,
        upper=max(y for x, y in bounds) if complete else None,
    )
