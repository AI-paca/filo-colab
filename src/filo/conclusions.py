"""Display the decisions already returned by the hypothesis cells."""

from html import escape

from IPython.display import display
from IPython.utils.capture import capture_output

from . import presentation as view


def show(outcomes, stability_label):
    groups = {}
    rows = []
    for verdict in outcomes:
        if verdict.main:
            key = verdict.hypothesis.split(".")[0]
            groups.setdefault(key, []).append(verdict.outcome)
        rows.append({**verdict.row(), "repeat": stability_label(verdict)})

    html, plain = [], []
    for key, sentences in groups.items():
        lines = "<br>".join(escape(text) for text in sentences)
        html.append(
            '<div style="max-width:84ch;margin:12px 0;line-height:1.5;break-inside:avoid">'
            f'<a href="#filo-{key.lower()}"><b>{escape(key)}</b></a><br>{lines}</div>'
        )
        plain.append("\n".join([key, *sentences]))
    display({"text/html": "".join(html), "text/plain": "\n\n".join(plain)}, raw=True)
    with capture_output() as detail:
        view.table(
            rows,
            {
                "hypothesis": "Проверка",
                "sample": "Выборка",
                "h0": "H0",
                "h1": "H1",
                "outcome": "Что показала проверка",
                "repeat": "Устойчивость",
            },
            caption="Подробные результаты и устойчивость решений",
        )
    view.show_details(f"Все проверки ({len(rows)}) · H0, H1 и устойчивость", detail)
