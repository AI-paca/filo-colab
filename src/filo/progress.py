"""Один индикатор на ячейку. Обновления приходят только из основного процесса."""

from html import escape
from time import monotonic
from uuid import uuid4

_shell = _handle = _cell = _colab = _since = None


def enable():
    from IPython import get_ipython

    global _shell, _colab
    _shell = get_ipython()
    if type(_shell).__module__.startswith("google.colab"):
        from google.colab import output

        _colab = output


def _display(html):
    from IPython.display import HTML, display

    global _cell, _handle, _since
    if _cell != _shell.execution_count:
        _cell, _handle, _since = _shell.execution_count, None, monotonic()
    if _colab:
        if _handle:
            _colab.clear(output_tags=[_handle])
        else:
            _handle = uuid4().hex
        with _colab.use_tags([_handle]):
            display(HTML(html))
    elif _handle:
        _handle.update(HTML(html))
    else:
        _handle = display(HTML(html), display_id=True)


class Bar:
    def __init__(self, title, total, unit):
        self.title, self.total, self.unit = title, total, unit
        self.start = monotonic()
        self.last = self.start - 1
        self.done = 0
        self.advance(0)

    def advance(self, n=1, detail=""):
        self.done += n
        if not _shell or not self.total:
            return
        now = monotonic()
        if 1 < self.done < self.total and now - self.last < 0.5:
            return
        self.last = now
        pct = 100 * self.done / self.total
        elapsed = int(now - (_since if _cell == _shell.execution_count else self.start))
        color = "#087763" if self.done == self.total else "#1266b3"
        title = escape(self.title + (" · " + detail if detail else ""))
        count = f"{self.done:,} / {self.total:,} {self.unit}".replace(",", " ")
        _display(f"""
        <div class="filo-progress" style="margin:.55em 0;padding:10px 14px;background:#f1f5fa;
        color:#163452;border-radius:8px;font:14px/1.5 system-ui;max-width:850px">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px">
            <b>{title}</b><span>{count} · {elapsed // 60:02d}:{elapsed % 60:02d} · <b>{int(pct)}%</b></span>
          </div>
          <div role="progressbar" aria-label="{title}" aria-valuenow="{int(pct)}"
               style="margin-top:6px;background:#cddbe9;border-radius:6px;overflow:hidden">
            <div style="width:{pct:.3f}%;height:12px;background:{color}"></div>
          </div>
        </div>""")


def track(items, title, unit, total=None):
    bar = Bar(title, len(items) if total is None else total, unit)
    for item in items:
        yield item
        bar.advance()
