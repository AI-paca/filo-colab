import { useEffect, useMemo, useRef, useState } from 'react';
import './heatmap.css';
import { Reduction } from './Reduction';
import { Check, Download, MousePointer2 } from 'lucide-react';
import { Bio } from './Bio';
import { Connections } from './Connections';
import examples from '../data/examples.json';
import results from '../data/results.json';
import labels from '../data/labels.json';
import { clamp, smoothstep } from '../utils/transitions';
import { Bars, Notes, Switch, orange, purple, teal, type SceneProps } from './common';

const groups: Record<string, string> = { C: 'Грамматика', D: 'Категория слова', E: 'Пунктуация' };
const cells = results.features.map((f) => ({ ...f, label: labels[f.key as keyof typeof labels] }));
const initialCell = cells.findIndex((f) => f.key === 'cnt_verb_impr');
type Unit = { word: string; hits: string[] };

// h1.blocks groups positions by floor((t-1)/step). The running row is a
// preview, while all positions in a finished window share a single vector.
function profile(series: Unit[], start: number, end: number) {
  const counts = new Map<string, number>();
  let words = 0;
  const part = series.slice(start, end);
  for (const unit of part) {
    if (unit.hits.some((key) => key.startsWith('b_'))) words++;
    for (const key of unit.hits) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const text = part.map((unit) => unit.word).join('');
  return { counts, words, latin: text.match(/[a-z]/gi)?.length ?? 0, digits: text.match(/\d/g)?.length ?? 0 };
}

type Profile = ReturnType<typeof profile>;
const raw = (row: Profile, key: string) => row.counts.get(key) ?? 0;
function value(row: Profile, key: string) {
  const count = raw(row, key);
  if (key === 'raw_question' || key === 'raw_colon') return Number(count > 0);
  return key.startsWith('raw_') ? count : count / Math.max(1, row.words);
}
function fraction(row: Profile, key: string) {
  return key.startsWith('raw_') || !row.words ? String(value(row, key)) : raw(row, key) + '/' + row.words;
}

const tableFeatures = [
  { key: 'b_prep', name: 'Предлоги' },
  { key: 'b_adj_full', name: 'Прилаг.' },
  { key: 'raw_punctuation', name: 'Знаки' },
];
const columns = tableFeatures.map((col) => ({
  ...col,
  idx: cells.findIndex((cell) => cell.key === col.key),
}));

function Heatmap({ p, seek, params }: SceneProps) {
  const [selected, select] = useState<number | null>(null);
  const [hover, point] = useState<number | null>(null);
  const [override, resize] = useState<number | null>(null);
  useEffect(() => resize(null), [params.window]);
  const size = override ?? params.window;
  const [short, changeText] = useState(false);
  const series = short ? examples.short : examples.long;
  const words = series.map((row) => row.word);
  const cursor = p * (words.length + 1.3);
  const position = clamp(1 + Math.floor(cursor), 1, words.length);
  const windowIndex = Math.floor((position - 1) / size);
  const windows = useMemo(
    () =>
      Array.from({ length: Math.ceil(series.length / size) }, (_, k) => {
        const start = k * size;
        const end = Math.min(start + size, series.length);
        return { start, end, complete: profile(series, start, end) };
      }),
    [series, size],
  );
  const { start, end } = windows[windowIndex];
  const table = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = table.current;
    const row = el?.querySelector<HTMLElement>('[aria-current]');
    if (!el || !row) return;
    // Only very small custom windows need scrolling. Move the matrix itself,
    // never the entire page or the reader's separate research drawer.
    const current = row.getBoundingClientRect();
    const view = el.getBoundingClientRect();
    const head = el.firstElementChild!.getBoundingClientRect();
    if (el.scrollHeight > el.clientHeight) {
      el.scrollTop += Math.max(0, current.bottom - view.bottom) + Math.min(0, current.top - head.bottom);
    }
    if (el.scrollWidth > el.clientWidth) {
      el.scrollLeft += Math.max(0, current.right - view.right) + Math.min(0, current.left - head.right);
    }
  }, [windows, windowIndex]);
  const live = useMemo(() => profile(series, start, position), [series, start, position]);
  const { counts, latin, digits } = live;
  const current = series[position - 1].hits;
  const showKey = current.includes('cnt_verb_impr') ? 'cnt_verb_impr' : current[0];
  const auto = showKey ? cells.findIndex((f) => f.key === showKey) : initialCell;
  const active = hover ?? selected ?? auto;
  const f = cells[active];
  const count = raw(live, f.key);
  const sizes = Array.from(new Set([3, 6, 12, params.window])).sort((a, b) => a - b);
  const punctuation = raw(live, 'raw_punctuation');
  const boundary = short ? 3 : 2;
  const word = words[position - 1];
  const summary =
    position === words.length
      ? boundary % size === 0
        ? 'Край окна совпал с началом контекста. Теперь соседние окна могут получить разные метки.'
        : 'Граница после «' +
          words[boundary - 1] +
          '» оказалась внутри окна. Одна метка на окно не может разделить эти части.'
      : position === start + 1 && start
        ? 'Предыдущая строка сохранена. Счётчики обнулились. В новом окне уже учтено «' + word + '».'
        : position === end
          ? 'Сохраняем строку. Для позиций от ' + (start + 1) + ' до ' + end + ' профиль одинаков.'
          : !current.length
            ? 'Считаем латинские буквы отдельно. Доля русских частей речи от этого слова не меняется.'
            : '«' +
              word +
              '» · ' +
              current
                .slice(0, 3)
                .map((k) => labels[k as keyof typeof labels])
                .join(', ') +
              (current.length > 3 ? ' и ещё ' + (current.length - 3) : '') +
              '.';
  const go = (t: number) => seek((t - 0.52) / (words.length + 1.3));
  function download() {
    const rows = [
      ['feature', 'признак', 'группа', ...windows.map((w) => 't = ' + (w.start + 1) + '–' + w.end)],
      ...cells.map((cell) => [
        cell.key,
        cell.label,
        cell.group,
        ...windows.map((w) => String(value(w.complete, cell.key)).replace('.', ',')),
      ]),
    ];
    const csv = rows
      .map((row) => row.map((text) => '"' + text.replaceAll('"', '""') + '"').join(';'))
      .join('\r\n');
    const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Lt-' + (short ? 'translation' : 'editing') + '-' + size + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  return (
    <>
      <section className="graphic heat heat-demo">
        <div className="window-options">
          <div>
            Размер окна{' '}
            <Switch
              values={sizes.map(String)}
              selected={sizes.indexOf(size)}
              change={(i) => {
                resize(sizes[i]);
                select(null);
                seek(0, true);
              }}
            />
          </div>
          <Switch
            values={['Правка · 19 единиц', 'Перевод · 8']}
            selected={Number(short)}
            change={(i) => {
              changeText(!!i);
              select(null);
              seek(0, true);
            }}
          />
        </div>
        <div className="reading" aria-label="Нажмите на слово, чтобы рассмотреть его признаки">
          {windows.map((w, k) => (
            <div key={k} className={'window ' + (k === windowIndex ? 'inside' : '')}>
              {words.slice(w.start, w.end).map((word, j) => {
                const i = w.start + j;
                return (
                  <button
                    key={i}
                    aria-pressed={position === i + 1}
                    className={(i < position ? 'read' : '') + (i === boundary ? ' boundary' : '')}
                    onClick={() => {
                      select(null);
                      go(i + 1);
                    }}
                  >
                    <small>{i + 1}</small>
                    {word}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="lt-layout">
          <div className="lt-live">
            <div className="map-key">
              <b>t = {position}</b>
              <span>
                Окно {start + 1}–{end}
              </span>
              <span className="key-freq">Счётчики</span>
              {[0, 1, 2, 3].map((n) => (
                <span key={n}>
                  <i className={'lvl' + n} />
                  {n === 3 ? '3+' : n}
                </span>
              ))}
              <span>
                <i className="sample-hit" />
                +1 на шаге
              </span>
            </div>
            <div
              className="matrix"
              data-grid=""
              role="group"
              aria-label="148 языковых признаков"
              onMouseLeave={() => point(null)}
              onKeyDown={(e) => {
                const columns = getComputedStyle(e.currentTarget).gridTemplateColumns.split(' ').length;
                const move = { ArrowRight: 1, ArrowLeft: -1, ArrowUp: -columns, ArrowDown: columns }[e.key];
                if (!move) return;
                e.preventDefault();
                const next = clamp((selected ?? auto) + move, 0, 147);
                (e.currentTarget.children[next] as HTMLButtonElement).focus();
              }}
            >
              {cells.map((c, i) => {
                const value = counts.get(c.key) ?? 0;
                return (
                  <button
                    key={c.key}
                    aria-label={c.label + ', в окне ' + value}
                    tabIndex={i === (selected ?? auto) ? 0 : -1}
                    onFocus={() => {
                      point(null);
                      select(i);
                    }}
                    onMouseEnter={() => point(i)}
                    onClick={() => select(i)}
                    className={
                      'lvl' +
                      Math.min(value, 3) +
                      (current.includes(c.key) ? ' hit' : '') +
                      (i === active ? ' chosen' : '')
                    }
                  >
                    {value || ''}
                  </button>
                );
              })}
            </div>

            <div className="grid-footer">
              <span>
                <MousePointer2 size={15} />
                {f.label} · {count}
              </span>
              <b>{counts.size} из 148</b>
            </div>
          </div>
          <div className="lt-history">
            <div className="lt-title">
              <strong>L(t) · по окнам</strong>
              <button
                className="lt-csv"
                onClick={download}
                title="Скачать 148 признаков всех окон"
                aria-label="Скачать матрицу L(t)"
              >
                <Download /> CSV
              </button>
            </div>
            <div
              className="lt-rows"
              ref={table}
              data-scroll={windows.length > 7 ? '' : undefined}
              aria-label="Часть профиля L(t) в каждом окне"
            >
              <div className="lt-row lt-head">
                <span>Позиции t</span>
                {columns.map((col) => (
                  <button
                    key={col.key}
                    title={cells[col.idx].label}
                    aria-pressed={active === col.idx}
                    onClick={() => select(selected === col.idx ? null : col.idx)}
                    onMouseEnter={() => point(col.idx)}
                    onMouseLeave={() => point(null)}
                  >
                    {col.name}
                  </button>
                ))}
              </div>
              {windows.map((w, i) => {
                const ready = position >= w.end,
                  now = i === windowIndex;
                const row = ready ? w.complete : now ? live : null;
                return (
                  <button
                    key={i}
                    className="lt-row lt-result"
                    aria-current={now ? 'step' : undefined}
                    aria-label={
                      'Окно от ' +
                      (w.start + 1) +
                      ' до ' +
                      w.end +
                      (ready ? ', готово' : now ? ', считаем' : '')
                    }
                    onClick={() => go(w.end)}
                    title="Показать готовое окно"
                  >
                    <span>
                      {ready ? <Check /> : <i className={now ? 'lt-counting' : ''} />}
                      {w.start + 1}
                      {w.end !== w.start + 1 && '–' + w.end}
                    </span>
                    {columns.map((col) => (
                      <span
                        key={col.key}
                        data-highlight={active === col.idx}
                        data-hit={now && current.includes(col.key)}
                      >
                        {row ? fraction(row, col.key) : '·'}
                      </span>
                    ))}
                  </button>
                );
              })}
            </div>
            <div className="lt-hint">
              <span>Доли от числа русских слов</span> · <span>Знаки поштучно</span>
            </div>
          </div>
        </div>
        <Connections
          from=".reading [aria-pressed=true]"
          to=".matrix .hit"
          phase={position === words.length ? 1 : cursor % 1}
        />
        {short ? (
          <div className="profile-numbers">
            <b>L({position})</b>{' '}
            <span>
              Окно {start + 1}–{end}
            </span>
            <span>
              Латинских букв <b>{latin}</b>
            </span>
            <span>
              Знаков <b>{punctuation}</b>
            </span>
            <span>
              Цифр <b>{digits}</b>
            </span>
          </div>
        ) : (
          <div className="lt-position">
            {position === end ? 'Готово' : 'Считаем'} · <b>t = {position}</b> · {position - start} из{' '}
            {end - start} в окне · русских слов {live.words}
          </div>
        )}
        <p className="caption" aria-live="polite">
          {summary}
        </p>
      </section>
      <Notes
        title="H1 · Профиль L(t)"
        tip={
          <>
            <h3>Как читать карту</h3>
            <p>
              t — номер слова, числа или знака. Пробелы не считаем. L(t) — набор признаков окна, куда попала
              позиция t. Карта показывает исходные счётчики. В таблице делим каждый словесный счётчик на число
              русских слов. Пока слов нет, оставляем ноль.
            </p>
            <p>
              В H1 окна идут подряд без перекрытия. В статье размер окна 12. Позиции 1–12 дают одну строку,
              13–24 — следующую, а последнее окно может быть короче. Оранжевая черта показывает, где по ручной
              разметке начинается контекст. В переводе выберите размер 3, чтобы отделить контекст ровно по
              этой границе. Алфавит и цифры из расширенного набора показаны отдельно от 148 признаков C, D и
              E.
            </p>
          </>
        }
        source="Разметка · H1.1 · C + D + E"
      >
        <div className="feature-title">{groups[f.group]}</div>
        <h2>{f.label}</h2>
        <p>
          Для выбранной ячейки в текущем окне <b>{fraction(live, f.key)}</b>. Нажмите на название столбца,
          чтобы найти его на карте.
        </p>
        <button className="lt-csv" onClick={download}>
          <Download />
          Матрица всех окон · 148 × {windows.length}
        </button>
        <p>
          В CSV каждый столбец содержит полный профиль одного окна. На экране показаны три из 148 признаков.
          Галочка у строки означает, что окно дочитано.
        </p>
        <Bars
          rows={Object.entries(groups).map(([k, label]) => [
            label,
            cells.filter((c) => c.group === k && counts.has(c.key)).length,
            teal,
            cells.filter((c) => c.group === k && counts.has(c.key)).length +
              ' / ' +
              cells.filter((c) => c.group === k).length,
          ])}
        />
      </Notes>
    </>
  );
}

export function Stage2Pipeline(props: SceneProps) {
  const { id, p } = props;

  if (id === 'heatmap') return <Heatmap {...props} />;
  if (id === 'bio') return <Bio {...props} />;
  if (id === 'reduction') return <Reduction {...props} />;
  const split = smoothstep(0.025, 0.39, p);
  return (
    <>
      <section className="graphic centered">
        <div className="eyebrow">Границы GPT-6 · 8 единиц</div>
        <div className="splitter">
          <div style={{ transform: 'translateY(' + -38 * split + 'px)' }}>
            переведи на русский<small style={{ opacity: split }}>Речь пользователя</small>
          </div>
          <div style={{ transform: 'translateY(' + 38 * split + 'px)' }}>
            - a breakup was inevitable<small style={{ opacity: split }}>Контекст</small>
          </div>
        </div>
        <div className="caption">
          В расчёт входят «переведи», «на», «русский». В этой реплике три слова пользователя.
        </div>
      </section>
      <Notes
        title="F1 речи пользователя"
        tip="У лучшей модели L(t) ошибки выделения речи превышают допуск 5 %. Для исследования берём сохранённую разметку агента."
        source="Таблицы 3 и 5 · Панель человека"
      >
        <Bars
          rows={[
            ['Агент', 88.72, teal, '88,72 %'],
            ['CatBoost P', 74.73, orange, '74,73 %'],
            ['BIO', 67.52, purple, '67,52 %'],
          ]}
          max={100}
          progress={smoothstep(0.02, 0.58, p)}
        />
        <p>У CatBoost P на сообщение уходит 3,57 мс, у BIO — 13,23 мс.</p>
      </Notes>
    </>
  );
}
