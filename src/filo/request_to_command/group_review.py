"""Readouts for feature grouping and dialogue-matched H4 contrasts."""

import numpy as np

from filo import figures


def _short_labels(labels):
    return dict(
        labels,
        b_impr="императивы · по категории",
        cnt_verb_impr="императивы · по наклонению",
        cnt_prcl_neg="частицы «не» и «ни»",
        cnt_noun_gent="существительные, род. п.",
        cnt_noun_inan="неодуш. существительные",
    )


GROUP_COLORS = ("#006e65", "#8041a0", "#a94912", "#274986", "#86354c")


def group_title(items, labels):
    """Name groups from their actual members, irrespective of the cluster number."""
    keys = [r["feature"] for r in items]
    if all(k.startswith(("cnt_noun_", "cnt_nouns_")) for k in keys):
        return "Существительные"
    if all(k.startswith(("cnt_verb_", "cnt_impr_")) or k == "b_impr" for k in keys):
        return "Глагольные формы"
    short = dict(_short_labels(labels), cnt_prcl_neg="отрицания")
    words = [short.get(k, k) for k in keys]
    name = ", ".join(words[:-1]) + " и " + words[-1] if len(words) > 1 else words[0]
    return name.capitalize() if len(name) <= 34 else f"Число признаков — {len(keys)}"


def _group_labels(axis, members, names, labels):
    from textwrap import fill

    axis.set(xlim=(0, 1), ylim=(len(members) - 0.5, -0.5))
    axis.axis("off")
    for group in sorted({r["cluster"] for r in members}):
        idx = [i for i, r in enumerate(members) if r["cluster"] == group]
        items = [members[i] for i in idx]
        color = GROUP_COLORS[(group - 1) % len(GROUP_COLORS)]
        mid = (idx[0] + idx[-1]) / 2
        axis.plot([0.395, 0.395], [idx[0] - 0.44, idx[-1] + 0.44], lw=3, color=color, solid_capstyle="butt")
        title = f"Группа {group}\n" + fill(group_title(items, labels), 18) if len(idx) > 1 else "Отдельно"
        axis.text(0.36, mid, title, ha="right", va="center", weight="bold", fontsize=10, color=color)
        for i in idx:
            axis.text(0.44, i, f"{i + 1}. {names[i]}", va="center", fontsize=10, color="#153649")


def correlation_chart(keys, matrix, labels, members=()):
    import matplotlib.pyplot as plt
    from matplotlib.patches import Rectangle

    if matrix is None:
        print("Нет полных диалогов для матрицы связей.")
        return
    n = len(keys)
    short = _short_labels(labels)
    names = [short.get(k, k) for k in keys]
    title = "после очистки" if members else "до очистки"
    if members:
        fig, (legend, ax, bar) = plt.subplots(
            1, 3, figsize=(11.7, max(4.8, n * 0.67)), gridspec_kw={"width_ratios": [5.7, 4.9, 0.18]}
        )
        fig.subplots_adjust(left=0.01, right=0.93, top=0.84, bottom=0.05, wspace=0.07)
        _group_labels(legend, members, names, labels)
        ax.set_yticks([])
    else:
        fig, ax = plt.subplots(figsize=(10, max(4.5, n * 0.53)), layout="constrained")
        ax.set_yticks(range(n), labels=[f"{i}. {name}" for i, name in enumerate(names, 1)])
    mask = np.eye(n, dtype=bool) | ~np.isfinite(matrix)
    image = ax.imshow(
        np.ma.array(matrix, mask=mask), cmap="RdBu", vmin=-1, vmax=1, aspect="auto" if members else "equal"
    )
    ax.spines[:].set_visible(False)
    ax.tick_params(length=0, pad=6)
    ax.set_xticks(range(n), labels=range(1, n + 1))
    ax.xaxis.tick_top()
    for i in range(n):
        ax.add_patch(Rectangle((i - 0.5, i - 0.5), 1, 1, facecolor="#ebeff1", ec="white", lw=1))
    for (i, j), value in np.ndenumerate(matrix):
        if i == j or n > 12:
            continue
        number = f"{value:.2f}".replace("-0.00", "0.00").replace(".", ",") if np.isfinite(value) else "—"
        ax.text(
            j,
            i,
            number,
            ha="center",
            va="center",
            color="white" if abs(value) > 0.56 else "#17394d",
            fontsize=9 if members else 8,
        )
    for group in sorted({r["cluster"] for r in members}):
        color = GROUP_COLORS[(group - 1) % len(GROUP_COLORS)]
        idx = [i for i, r in enumerate(members) if r["cluster"] == group]
        if len(idx) == 1:
            continue
        origin = idx[0] - 0.5
        ax.add_patch(
            Rectangle(
                (origin, origin),
                len(idx),
                len(idx),
                fill=False,
                ec=color,
                linewidth=2.4,
                clip_on=False,
                zorder=5,
            )
        )
        for i in idx:
            ax.get_xticklabels()[i].set(color=color, weight="bold")
            ax.add_patch(Rectangle((i - 0.5, i - 0.5), 1, 1, facecolor=color, alpha=0.10, lw=0))
            ax.text(i, i, f"Г{group}", ha="center", va="center", color=color, weight="bold")
    if members:
        fig.colorbar(image, cax=bar, label="Средняя ρ")
    else:
        fig.colorbar(image, ax=ax, shrink=0.85, label="Средняя ρ")
    fig.suptitle(figures.numbered(f"H4 · Средняя ρ Спирмена внутри диалогов {title}"), weight="bold")
    plt.show()
    plt.close(fig)


def cleaned_matrix(result, labels):

    members = result.get("membership", [])
    if not members:
        print("Для группировки нужны как минимум два изменчивых ряда с совместными наблюдениями.")
        return
    keys = [r["feature"] for r in members]
    matrix = np.eye(len(keys))
    for row in result["associations"]:
        i, j = keys.index(row["left"]), keys.index(row["right"])
        matrix[i, j] = matrix[j, i] = row["rho"]
    correlation_chart(keys, matrix, labels, members)
