import { useEffect, useRef, useState } from 'react';
import { limits, thresholds } from '../data/results.json';
import { clamp, smoothstep } from '../utils/transitions';
import { Notes, type SceneProps } from './common';
import './length-scan.css';

const minT = 3;
const maxT = minT + limits.length - 1;
const starts = ['С первого хода', 'Со второго хода'];

// Stored rows are the two triples (changed, lost, added) from choose_t.
// Scan the suffix in reverse: a match only counts if every larger T matches.
const observed = limits.map(([c1, l1, a1, c2, l2, a2], i) => ({
  t: i + minT,
  changed: [c1, c2],
  lost: [l1, l2],
  added: [a1, a2],
  mismatch: [l1 + a1, l2 + a2],
  stable: false,
}));
let suffix = true;
for (let i = observed.length - 1; i >= 0; i--) {
  const row = observed[i];
  suffix = suffix && row.mismatch.every((n) => n === 0);
  row.stable = suffix;
}
const threshold = observed.find((r) => r.stable)!.t;
const firstMatch = observed.find((r) => r.mismatch.every((n) => n === 0))!.t;
const relapse = observed.find((r) => r.t > firstMatch && r.mismatch.some((n) => n > 0))!.t;
const full = observed[observed.length - 1];

function sweep(p: number) {
  // Spend more time on the temporary agreement and on the last mismatch.
  const move = (a: number, b: number, from: number, to: number, log = false) => {
    const f = smoothstep(a, b, p);
    return Math.round(log ? from * (to / from) ** f : from + (to - from) * f);
  };
  if (p < 0.25) return move(0.035, 0.25, minT, firstMatch, true);
  if (p < 0.33) return move(0.25, 0.33, firstMatch, relapse - 1);
  if (p < 0.42) return move(0.33, 0.42, relapse, threshold - 1);
  if (p < 0.56) return move(0.42, 0.56, threshold, maxT, true);
  if (p < 0.72) return move(0.59, 0.72, maxT, threshold, true);
  if (p < 0.8) return threshold - 1;
  if (p < 0.87) return move(0.8, 0.87, threshold - 1, minT, true);
  return threshold;
}

function explanation(t: number, p: number, manual: boolean) {
  const row = observed[t - minT];
  if (!manual && p >= 0.56 && p < 0.72)
    return (
      <>Теперь идём от {maxT} к меньшим T. Зелёным отмечаем участок, где на каждом шаге совпали оба списка.</>
    );
  if (!manual && p >= 0.8 && p < 0.87)
    return (
      <>
        При T = {threshold - 1} уже есть потеря. Даже точное совпадение при меньшем T не продержится до конца.
      </>
    );
  if (t === threshold - 1)
    return (
      <>
        <b>T = {t}.</b> В первом списке не хватает одного сдвига. Последнее расхождение перед T = {threshold}.
      </>
    );
  if (t >= firstMatch && t < relapse)
    return (
      <>Оба списка совпали. Но рано останавливаться. Проверим, сохранится ли совпадение при T = {relapse}.</>
    );
  if (t >= relapse && t < threshold)
    return (
      <>
        При T = {relapse} из первого списка снова пропал один сдвиг. Совпадение при T от {firstMatch} до{' '}
        {relapse - 1} оказалось временным.
      </>
    );
  if (!manual && p < 0.56 && t >= threshold)
    return <>Оба списка снова совпали. Продолжаем расчёт до самого длинного хода в поисковых парах.</>;
  if (row.stable)
    return (
      <>
        <b>Порог T = {threshold}.</b> При {threshold - 1} словах теряется один сдвиг. От {threshold} до {maxT}{' '}
        оба списка полностью совпадают с результатами на целых репликах.
      </>
    );
  return (
    <>
      На каждом шаге добавляем по слову, если ход ещё не закончился. Считаем, сколько сдвигов исчезло и
      сколько новых появилось.
    </>
  );
}

export function LengthScan({ p, params, seek }: SceneProps) {
  const svg = useRef<SVGSVGElement>(null);
  const [[w, h], resize] = useState([940, 215]);
  const [selected, setSelected] = useState<number | null>(null);
  const priorLimit = useRef(params.wordLimitT);
  useEffect(() => {
    const observer = new ResizeObserver(([{ contentRect }]) => {
      if (contentRect.width && contentRect.height) resize([contentRect.width, contentRect.height]);
    });
    observer.observe(svg.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (p < 1) setSelected(null);
  }, [p]);
  useEffect(() => {
    if (priorLimit.current !== params.wordLimitT) {
      priorLimit.current = params.wordLimitT;
      setSelected(null);
      seek(1);
    }
  }, [params.wordLimitT, seek]);
  const manual = selected !== null || p === 1;
  const t = selected ?? (p === 1 ? params.wordLimitT : sweep(p));
  const row = observed[t - minT];
  const choose = (next: number) => {
    setSelected(clamp(Math.round(next), minT, maxT));
    seek(1);
  };
  const complete = manual || p >= 0.56;
  const fromRight = complete ? Math.max(threshold, t) : maxT;
  const stableSince = manual || p >= 0.72 ? threshold : fromRight;
  const left = 26,
    right = w - 17,
    bottom = h - 29;
  const x = (v: number) => left + ((right - left) * Math.log(v / minT)) / Math.log(maxT / minT);
  // A log(1+n) ordinate keeps zero visible and resolves the last single loss.
  const y = (n: number) => bottom - ((bottom - 12) * Math.log1p(n)) / Math.log1p(80);
  const ticks = w < 620 ? [3, 10, 30, 70, 161, 340, 674] : [3, 5, 10, 20, 40, 70, 121, 161, 300, 500, 674];
  const readPointer = (clientX: number) => {
    const bounds = svg.current!.getBoundingClientRect();
    const ratio = clamp((clientX - bounds.left - left) / (right - left), 0, 1);
    choose(minT * (maxT / minT) ** ratio);
  };
  const q = params.fdrQ;
  const totals = thresholds.map((d) =>
    [d.all, d.same, d.equal].map((values) => values.filter((v) => v < q).length),
  );
  return (
    <>
      <section className="graphic centered length-scan">
        <div className="scan-summary">
          <strong>T = {t}</strong>
          <div className="scan-counts">
            <div className="scan-row">
              <span>Сравнение</span>
              <span>Сдвигов</span>
              <span>Потеряно</span>
              <span>Новых</span>
            </div>
            {starts.map((label, i) => (
              <div className="scan-row" key={label}>
                <span>
                  <i />
                  {label}
                </span>
                <b>
                  {row.changed[i]} <small>/ {full.changed[i]}</small>
                </b>
                <b>{row.lost[i]}</b>
                <b>{row.added[i]}</b>
              </div>
            ))}
          </div>
        </div>
        <div className="scan-plot">
          <div className="scan-label">
            <span>Расхождения с полным списком</span>
            <b>
              {!complete
                ? '→ Добавляем слова'
                : manual || p >= 0.87
                  ? 'Порог найден'
                  : '← Проверяем совпадения'}
            </b>
          </div>
          <svg
            ref={svg}
            viewBox={'0 0 ' + w + ' ' + h}
            role="img"
            aria-label="Сумма потерянных и новых сдвигов при каждом T. С 161 слова оба списка совпадают с полными."
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              readPointer(e.clientX);
            }}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) readPointer(e.clientX);
            }}
          >
            {complete && (
              <g className="scan-pass">
                <rect x={x(stableSince)} y={5} width={right - x(stableSince)} height={bottom - 1} />
                <line x1={x(stableSince)} x2={x(stableSince)} y1={5} y2={bottom + 4} />
              </g>
            )}
            {[0, 1, 3, 10, 30, 80].map((tick) => (
              <g className="scan-grid" key={tick}>
                <line x1={left - 3} x2={right + 3} y1={y(tick)} y2={y(tick)} />
                <text x={left - 9} y={y(tick)} textAnchor="end" dominantBaseline="middle">
                  {tick}
                </text>
              </g>
            ))}
            {ticks.map((v) => (
              <text
                key={v}
                x={x(v)}
                y={bottom + 22}
                textAnchor="middle"
                className={complete && v === threshold ? 'scan-emphasis' : ''}
              >
                {v}
              </text>
            ))}
            {starts.map((key, i) => {
              const path = observed
                .slice(0, complete ? observed.length : t - minT + 1)
                .map((r, j) => (j ? 'H' + x(r.t) + 'V' : 'M' + x(r.t) + ' ') + y(r.mismatch[i]))
                .join('');
              return <path key={key} d={path} className={'scan-path scan-path-' + i} />;
            })}
            <line className="scan-cursor" x1={x(t)} x2={x(t)} y1={4} y2={bottom + 4} />
            {row.mismatch.map((value, i) => (
              <circle key={i} className={'scan-pin scan-path-' + i} cx={x(t)} cy={y(value)} r={i ? 4 : 7} />
            ))}
          </svg>
          <div className="scan-axis">T · Число авторских слов на ход</div>
        </div>
        <div className="scan-controls">
          <input
            type="range"
            min={minT}
            max={maxT}
            aria-label="T, авторских слов"
            value={t}
            onChange={(e) => choose(+e.target.value)}
          />
          <div>
            {[firstMatch, relapse, threshold - 1, threshold, maxT].map((v) => (
              <button key={v} onClick={() => choose(v)} aria-pressed={t === v}>
                {v}
              </button>
            ))}
          </div>
        </div>
        <p className="caption">{explanation(t, p, manual)}</p>
      </section>
      <Notes
        title="Проверка длины хода"
        source="H2 · choose_t · Таблица 6"
        tip={
          <>
            <h3>Как выбираем T</h3>
            <p>
              В каждом ходе оставляем первые T авторских слов. Для каждого признака пересчитываем знаки
              разностей частот в парах, где прибавилось слово. Повторяем критерий знаков с поправкой на
              множество проверок.
            </p>
            <p>
              Список с первого хода сверяем со своими {full.changed[0]} сдвигами, со второго — со своими{' '}
              {full.changed[1]}. Числа могут совпадать, даже когда одни признаки исчезли, а другие появились.
            </p>
            <p>
              Идём от {maxT} к {minT}. Длина подходит, если оба списка совпадают при ней и при всех больших T.
              Берём наименьшее подходящее значение.
            </p>
            <p>
              На графике по горизонтали логарифмическая шкала, по вертикали — log(1 + число расхождений). Так
              видны различия в один признак. Подписи показывают исходные значения.
            </p>
          </>
        }
      >
        <strong>{threshold} слово</strong>
        <p>Порог для этого корпуса при q &lt; 0,05. График рассчитан при этом пороге значимости.</p>
        <p>В таблице ниже можно менять порог q в параметрах. Сейчас q &lt; {String(q).replace('.', ',')}.</p>
        <table className="scan-checks">
          <thead>
            <tr>
              <th>Выборка</th>
              <th>С 1-го</th>
              <th>Со 2-го</th>
            </tr>
          </thead>
          <tbody>
            {['Все пары', 'Общие диалоги', 'Равная длина'].map((key, i) => (
              <tr key={key}>
                <td>{key}</td>
                <td>{totals[0][i]}</td>
                <td>{totals[1][i]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Notes>
    </>
  );
}
