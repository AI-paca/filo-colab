"""Notebook figures for the observations returned by H1, H2 and H5."""

from itertools import count

import matplotlib.pyplot as plt
import numpy as np

from filo.findings import STYLES

_numbers = count(1)
REPORT_STYLE = {
    "font.family": "serif",
    "font.serif": ["Times New Roman", "DejaVu Serif"],
    "font.size": 10,
    "axes.titlesize": 12,
    "axes.labelsize": 10,
    "legend.fontsize": 9,
    "axes.spines.right": False,
    "axes.spines.top": False,
    "savefig.bbox": "tight",
    "axes.titlepad": 10,
    "figure.dpi": 110,
    "savefig.dpi": 165,
    "pdf.fonttype": 42,
}


def start_report():
    global _numbers
    _numbers = count(1)
    plt.rcParams.update(REPORT_STYLE)


def numbered(title):
    return f"Рисунок {next(_numbers)}. {title}"


BLUE = "#216487"
ORANGE = "#aa4d25"


def _percent(x):
    return f"{x:.1f}%".replace(".", ",")


def _panel(ax, title, grid="x"):
    ax.set_title(title, loc="left", fontsize=13, fontweight="bold", pad=12)
    ax.spines[["top", "right"]].set_visible(False)
    ax.grid(axis=grid, color="#dee5e9", linewidth=0.8)
    ax.set_axisbelow(True)


def style_approach_shares(result, space, metric):
    """Observed and pooled time-reversal shares for both equal-length windows."""
    from matplotlib.lines import Line2D
    from matplotlib.ticker import MaxNLocator, PercentFormatter

    windows = [
        ("time_reversal", "С первого хода до конца"),
        ("time_reversal_after_first", "Со второго хода до конца"),
    ]
    groups = [
        {r["target"]: r for r in result[table] if r["scope"] == "equal_length" and r["start"] == "all"}
        for table, _ in windows
    ]
    styles = sorted(STYLES, key=lambda k: (groups[0][k]["share"] is None, -(groups[0][k]["share"] or 0)))
    largest = max(
        (
            100 * rows[k][field]
            for rows in groups
            for k in styles
            for field in ("share", "expected_share")
            if rows[k][field] is not None
        ),
        default=0,
    )
    limit = min(100, max(25, 5 * np.ceil((largest + 3) / 5)))
    ink, background = "#172d38", "#657079"
    fig, axes = plt.subplots(1, 2, figsize=(12.2, 5.2), sharex=True, sharey=True)
    fig.subplots_adjust(left=0.145, right=0.976, top=0.72, bottom=0.2, wspace=0.12)
    fig.suptitle(
        numbered("К какому стилю сильнее всего приблизилась речь?"),
        y=0.985,
        fontsize=17,
        weight="bold",
        color=ink,
    )
    handles = [
        Line2D(
            [],
            [],
            ls="none",
            marker="o",
            ms=8,
            mec=background,
            mfc="white",
            mew=1.8,
            label="Фон при случайном порядке ходов",
        ),
        Line2D([], [], ls="none", marker="o", ms=6.5, color=BLUE, label="Наблюдаемая доля"),
    ]
    fig.legend(
        handles=handles,
        loc="upper center",
        bbox_to_anchor=(0.5, 0.895),
        ncol=2,
        frameon=False,
        fontsize=10.5,
        columnspacing=2.7,
        handletextpad=0.35,
    )
    for ax, (_, title), rows in zip(axes, windows, groups):
        n = rows["no_approach"]["n"]
        ax.set_title(
            f"{title}   ·   n = {n:,}".replace(",", " "),
            loc="left",
            fontsize=13,
            weight="bold",
            color=ink,
            pad=11,
        )
        ax.set(
            xlim=(0, limit),
            ylim=(len(styles) - 0.51, -0.47),
            yticks=range(len(styles)),
            yticklabels=[STYLES[k].capitalize() for k in styles],
        )
        ax.xaxis.set_major_locator(MaxNLocator(nbins=5))
        ax.xaxis.set_major_formatter(PercentFormatter(100, decimals=0))
        ax.tick_params(axis="y", length=0, pad=9, labelsize=11, colors=ink)
        ax.tick_params(axis="x", length=0, pad=8, labelsize=10, colors="#43535d")
        ax.grid(axis="x", color="#e0e6e9", lw=0.8)
        ax.grid(axis="y", color="#eef1f2", lw=0.8)
        ax.set_axisbelow(True)
        ax.spines[["top", "left", "right"]].set_visible(False)
        ax.spines["bottom"].set_color("#b3c0c5")
        if not n:
            ax.text(
                0.5,
                0.5,
                "Нет пар равной длины",
                transform=ax.transAxes,
                ha="center",
                va="center",
                color=ink,
                backgroundcolor="white",
            )
            continue
        for y, style in enumerate(styles):
            row = rows[style]
            actual, expected = 100 * row["share"], 100 * row["expected_share"]
            direction = 1 if actual >= expected else -1
            ax.plot([expected, actual], [y, y], color=BLUE, lw=1.65)
            if abs(actual - expected) >= 0.032 * limit:
                ax.annotate(
                    "",
                    xy=(actual, y),
                    xytext=(expected, y),
                    arrowprops=dict(
                        arrowstyle="-|>", color=BLUE, mutation_scale=10, lw=1.3, shrinkA=3.5, shrinkB=3.2
                    ),
                )
            ax.plot(expected, y, "o", ms=8.1, mfc="white", mec=background, mew=1.65, zorder=3)
            ax.plot(actual, y, "o", ms=5.6, color=BLUE, zorder=4)
            for x, side, color, weight in (
                (expected, -direction, background, "normal"),
                (actual, direction, BLUE, "bold"),
            ):
                dx, dy = 6.6 * side, 0
                if (side < 0 and x < 0.09 * limit) or (side > 0 and x > 0.91 * limit):
                    dx, dy = 0, 10 if weight == "bold" else -10
                align = "center" if dx == 0 else "left" if dx > 0 else "right"
                ax.annotate(
                    _percent(x),
                    (x, y),
                    xytext=(dx, dy),
                    textcoords="offset points",
                    fontsize=10,
                    ha=align,
                    va="center",
                    color=color,
                    weight=weight,
                )
    fig.text(0.55, 0.085, "Доля всех диалогов в каждом окне", ha="center", color=ink, fontsize=11)
    return fig


def feature_path(path, title):
    import matplotlib.pyplot as plt

    curve = path["curve"]
    core = path["core"]
    fig, ax = plt.subplots(figsize=(9, 3.2), layout="constrained")
    ax.plot([r["size"] for r in curve], [r["accuracy"] for r in curve], "-o", color="#166864", ms=4)
    knee = path["knee"]
    ax.scatter(
        [knee["size"]],
        [knee["accuracy"]],
        s=95,
        marker="o",
        facecolors="none",
        edgecolors="#7b56a3",
        zorder=5,
        label=f"Перелом · {knee['size']} · {knee['accuracy']:.2f}%",
    )
    ax.scatter(
        [core["size"]],
        [core["accuracy"]],
        s=76,
        marker="D",
        color="#be4c20",
        zorder=4,
        label=f"Ядро · {core['size']} · {core['accuracy']:.2f}%",
    )
    plateau = path["plateau"]
    ax.scatter(
        [plateau["size"]],
        [plateau["accuracy"]],
        s=65,
        marker="s",
        color="#7b56a3",
        label=f"В пределах допуска · {plateau['size']} · {plateau['accuracy']:.2f}%",
    )
    ax.set(title=numbered(title), xlabel="Число признаков", ylabel="Совпадение, %", xscale="log")
    ticks = sorted({r["size"] for r in curve})
    ax.set_xticks(ticks, labels=ticks)
    ax.grid(axis="y", alpha=0.2)
    ax.legend(frameon=False, loc="lower right")
    plt.show()
    plt.close(fig)


def stability_map(groups, title="H2"):
    """Two comparisons on one dialogue axis, with the actual census at the right of each line."""
    from matplotlib.ticker import FuncFormatter

    if not any(groups.values()):
        return
    fig, ax = plt.subplots(figsize=(9.6, 3.5), layout="constrained")
    _panel(ax, numbered(f"{title} · Устойчивость вывода по числу диалогов"), grid="y")
    for index, (start, rows) in enumerate(groups.items()):
        color, style, marker = [
            (BLUE, "-", "o"),
            (ORANGE, "--", "s"),
            ("#884191", ":", "^"),
            ("#177453", "-.", "v"),
        ][index % 4]
        if not rows:
            continue
        sizes = sorted({r["n"] for r in rows})
        fractions = []
        for n in sizes:
            votes = [
                r["h1"]
                for r in rows
                if r["n"] == n and None not in (r["h0"], r["h1"]) and r["h0"] != r["h1"]
            ]
            fractions.append(np.mean(votes) if votes else np.nan)
        name = {1: "Первый и последний ход", 2: "Второй и последний ход"}.get(start, start)
        ax.plot(
            sizes,
            fractions,
            linestyle=style,
            color=color,
            lw=2,
            marker=marker,
            ms=5 + index * 2,
            markerfacecolor="none",
            label=f"{name} · N = {sizes[-1]:,}".replace(",", " "),
        )
        ax.scatter(sizes[-1], fractions[-1], marker="D", s=76, color=color, edgecolor="white", zorder=4)
    ax.set(xscale="log", ylim=(-0.1, 1.1), xlabel="Случайно выбранные диалоги · логарифмическая шкала")
    ax.set_yticks([0, 0.25, 0.5, 0.75, 1], labels=["H0", "¼", "½", "¾", "H1"])
    ax.xaxis.set_major_formatter(FuncFormatter(lambda x, _: f"{x:,.0f}".replace(",", " ")))
    if len(groups) >= 3:
        ax.set_xticks(sorted({r["n"] for rows in groups.values() for r in rows}))
        ax.xaxis.set_minor_locator(plt.NullLocator())
        ax.legend(frameon=False, loc="upper center", bbox_to_anchor=(0.5, -0.19), ncol=2)
    else:
        ax.legend(frameon=False, loc="best" if len(groups) == 1 else "lower right")
    plt.show()
    plt.close(fig)


def accuracy_time(rows):
    """Show all raw-message timings. Steps mark improvements at observed latencies only."""
    from matplotlib.ticker import FuncFormatter, LogLocator, MaxNLocator

    main = [r for r in rows if r["stage"] != "logistic"]
    if len(main) != 4 or {r["branch"] for r in main} != {"BIO", "K", "P", "R"}:
        raise ValueError("Нужны BIO и три итоговые модели K, P, R")
    if len({(r["n"], r["valid_chars"]) for r in rows}) != 1:
        raise ValueError("Для сравнения нужны одни и те же сообщения и символы")
    fig, ax = plt.subplots(figsize=(10, 4.7), layout="constrained")
    _panel(ax, numbered("H1.2 · Точность и время ответа L(t) и BIO"), grid="y")
    ax.set_xscale("log")
    palette = {"K": "#146762", "P": "#176691", "R": "#674da0", "BIO": "#b44b20"}
    logistic = [r for r in rows if r["stage"] == "logistic"]
    ax.scatter(
        [r["mean_ms"] for r in logistic],
        [r["accuracy"] for r in logistic],
        marker="^",
        color="#84949e",
        s=42,
        zorder=2,
        label="Регрессия",
    )
    for row in main:
        key = row["branch"]
        ax.scatter(
            row["mean_ms"],
            row["accuracy"],
            color=palette[key],
            s=94,
            marker="D" if key == "BIO" else "o",
            edgecolors="white",
            zorder=4,
        )
    points = [r for r in rows if r["efficient"]]
    if points:
        times = [r["mean_ms"] for r in points]
        scores = [r["accuracy"] for r in points]
        ax.step(times, scores, where="post", color="#156c55", lw=1.6, zorder=2)
        ax.scatter(
            times,
            scores,
            facecolor="none",
            edgecolor="#156c55",
            lw=1.5,
            s=206,
            zorder=3,
            label="От самой быстрой до самой точной",
        )
    ax.margins(x=0.2, y=0.25)
    threshold = rows[0]["min_agreement"]
    if ax.get_ylim()[0] <= threshold <= ax.get_ylim()[1]:
        ax.axhline(
            threshold,
            ls="--",
            lw=1.2,
            color="#996231",
            zorder=1,
            label=f"Порог {threshold:.3f}%".replace(".", ","),
        )
    ax.legend(loc="lower center", bbox_to_anchor=(0.5, -0.31), ncol=3, frameon=False)
    fig.canvas.draw()
    positions = [ax.transData.transform((r["mean_ms"], r["accuracy"])) for r in rows]
    used = []
    for r in main + [v for v in points if v["stage"] == "logistic"]:
        key = r["branch"]
        name = "Регрессия" if r["stage"] == "logistic" else "L(t)"
        label = "BIO" if key == "BIO" else f"{name} {key} · {r['size']}"
        label += f"  {r['accuracy']:.3f}%".replace(".", ",")
        for dx, dy, align in [(9, 9, "left"), (-9, 9, "right"), (9, -17, "left"), (-9, -17, "right")]:
            obj = ax.annotate(
                label,
                (r["mean_ms"], r["accuracy"]),
                xytext=(dx, dy),
                textcoords="offset points",
                ha=align,
                color=palette[key],
                weight="bold",
            )
            box = obj.get_window_extent().expanded(1.12, 1.28)
            if (
                ax.bbox.contains(box.x0, box.y0)
                and ax.bbox.contains(box.x1, box.y1)
                and not any(box.overlaps(other) for other in used)
                and not any(box.contains(*p) for p in positions)
            ):
                break
            obj.remove()
        else:
            obj = ax.annotate(
                label,
                (r["mean_ms"], r["accuracy"]),
                xytext=(0, 10),
                textcoords="offset points",
                ha="center",
                color=palette[key],
                weight="bold",
            )
            box = obj.get_window_extent()
        used.append(box)
    ax.set_xlabel("Среднее время на сообщение, мс · логарифмическая шкала")
    ax.set_ylabel("Совпадение на панели, %")
    ax.xaxis.set_major_locator(LogLocator(base=10, subs=(1, 2, 5)))
    ax.xaxis.set_major_formatter(FuncFormatter(lambda x, _: f"{x:g}".replace(".", ",")))
    ax.yaxis.set_major_locator(MaxNLocator(nbins=6))
    ax.yaxis.set_major_formatter(FuncFormatter(lambda y, _: f"{y:g}".replace(".", ",")))
    plt.show()
    plt.close(fig)


def shift_counts(screens, common, level):
    """H2. Both starts with and without a common set of dialogues."""
    total = len(screens[1])
    if not total or not screens[2]:
        return
    fig, ax = plt.subplots(figsize=(9, 3.2), layout="constrained")
    _panel(ax, numbered("Сколько признаков изменилось к последнему ходу?"))
    labels = []
    for i, (rows, name) in enumerate([(screens, "Все пары"), (common, "Общие диалоги")]):
        for start in (1, 2):
            sample = rows[start]
            if not sample:
                continue
            y = len(labels) + i * 0.45
            k = sum(r["q_discovery"] < level for r in sample)
            labels.append((y, f"{name}  ·  {start} → конец  ·  n = {sample[0]['n']:,}".replace(",", " ")))
            ax.barh(y, k, height=0.63, color=BLUE if start == 1 else ORANGE)
            ax.text(k + total * 0.015, y, str(k), va="center", weight="bold")
    ax.set_yticks(*zip(*labels))
    ax.invert_yaxis()
    ax.set_xlim(0, total * 1.08)
    ax.set_xlabel(f"Число значимых сдвигов из {total} признаков · n — число диалогов")
    plt.show()
    plt.close(fig)


def direction_balance(first, second, stable, labels):
    """Compare shares of all dialogues, retaining ties in both denominators."""
    if not stable:
        print("Нет признаков с подтверждённым направлением в обоих сравнениях.")
        return
    groups = [{r["feature"]: r for r in rows} for rows in (first, second)]
    keys = sorted(stable, key=lambda k: groups[0][k]["up"] - groups[0][k]["down"], reverse=True)
    counts = {group[k]["n"] for group in groups for k in keys}
    if len(counts) != 1 or min(counts) <= 0:
        raise ValueError("Для H3 нужны одни и те же диалоги в обоих сравнениях.")
    short = {
        "cnt_prcl_neg": "Частицы «не» и «ни»",
        "cnt_nouns_all": "Все существительные",
        "cnt_noun_gent": "Сущ. в родительном падеже",
        "cnt_noun_inan": "Неодушевлённые сущ.",
        "cnt_verb_impr": "Императивы по наклонению",
        "b_impr": "Императивы по категории",
    }
    ink, muted = "#172d38", "#465e6a"
    n = counts.pop()
    total = f"{n:,}".replace(",", " ")
    size = len(keys)
    fig, axes = plt.subplots(1, 2, figsize=(13.8, 2.4 + size * 0.48), sharey=True)
    fig.subplots_adjust(left=0.235, right=0.99, top=1 - 1.58 / fig.get_figheight(),
                        bottom=0.84 / fig.get_figheight(), wspace=0.08)
    fig.suptitle(numbered("Что к концу диалога встречается чаще, а что реже?"),
                 y=0.987, fontsize=17, color=ink, weight="bold")
    fig.text(0.5, 1 - 0.57 / fig.get_figheight(),
             f"Доля диалогов, в которых частота признака снизилась или выросла  ·  всего {total} диалогов",
             ha="center", color=muted, fontsize=12)
    scale = max(10, np.ceil(max(100 * max(g[k]["up"], g[k]["down"]) / n for g in groups for k in keys) / 10) * 10)
    for j, (ax, group) in enumerate(zip(axes, groups, strict=True)):
        ax.set(xlim=(-1.46, 2.12), ylim=(size - 0.5, -0.5))
        ax.axis("off")
        ax.set_title(["Первый и последний ход", "Второй и последний ход"][j],
                     color=ink, weight="bold", fontsize=14, pad=31)
        for x, label, color in [(-0.72, "Стало реже", ORANGE), (0.72, "Стало чаще", BLUE), (1.83, "Δ, п. п.", muted)]:
            ax.text(x, -0.83, label, ha="center", va="center", color=color, weight="bold", fontsize=11)
        for i, k in enumerate(keys):
            row = group[k]
            if not j:
                ax.text(-1.53, i, short.get(k, labels.get(k, k).capitalize()), color=ink, ha="right",
                        va="center", fontsize=11.5)
            ax.axhline(i - 0.5, color="#e4eaed", lw=0.8)
            up, down = (100 * row[field] / n for field in ("up", "down"))
            for sign, share, color in [(-1, down, ORANGE), (1, up, BLUE)]:
                x = sign * share / scale
                ax.barh(i, x, height=0.51, color=color)
                ax.text(x + 0.04 * sign, i, _percent(share), va="center",
                        ha="left" if sign > 0 else "right", fontsize=10.6, color=ink)
            delta = 100 * (row["up"] - row["down"]) / n
            ax.text(2.07, i, f"{delta:+.2f}".replace(".", ",").replace("-", "−"),
                    va="center", ha="right", color=BLUE if delta > 0 else ORANGE, fontsize=11.8, weight="bold")
        ax.axvline(0, color="#b4c3ca", lw=1)
        ax.axvline(1.49, color="#d7e1e5", lw=0.9)
        ax.axhline(size - 0.5, color="#d7e1e5", lw=0.9)
    fig.text(0.015, 0.064, "Δ = доля диалогов с ростом минус доля со снижением. Плюс означает, что рост встречался чаще.",
             fontsize=11, color=ink)
    fig.text(0.015, 0.022, "Остальные диалоги — без изменения частоты. Они входят в расчёт обеих долей. Разность рассчитана до округления.",
             fontsize=10.5, color=muted)
    plt.show()
    plt.close(fig)


def style_boundaries(rows):
    """H5. Same last turns and centers, different reference lengths."""
    if not rows[0]["n"]:
        print("Нет пар одинаковой длины для проверки границ стилей.")
        return
    fig, ax = plt.subplots(figsize=(9.2, 2.55), layout="constrained")
    _panel(ax, numbered("Последние реплики за границами всех пяти стилей"))
    for i, row in enumerate(rows):
        pct = row["pct"]
        ax.barh(i, 100, color="#edf2f4", height=0.6)
        ax.barh(i, pct, color=[ORANGE, BLUE][i], height=0.6)
        label = f"{row['outside']:,} из {row['n']:,}".replace(",", " ") + "  ·  " + _percent(pct)
        inside = pct >= 58
        ax.text(
            pct + (-2 if inside else 2),
            i,
            label,
            va="center",
            ha="right" if inside else "left",
            color="white" if inside else "#172d38",
            weight="bold",
        )
    ax.set(
        yticks=[0, 1],
        yticklabels=[r["reference"] for r in rows],
        xlim=(0, 100),
        xlabel="Доля последних реплик, %  ·  POS13, L1",
    )
    ax.invert_yaxis()
    plt.show()
    plt.close(fig)
