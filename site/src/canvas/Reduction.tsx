import { useEffect, useRef, useState } from 'react';
import { colab, repo } from '../data/story';
import { curve } from '../data/results.json';
import { fmt, smoothstep } from '../utils/transitions';
import { Notes, type SceneProps } from './common';
import './reduction.css';

const last = curve.length - 1;
const peak = curve.reduce((best, point, i) => (point.acc > curve[best].acc ? i : best), 0);
const core = curve.findIndex((point) => point.size === 8);
const loss = (i: number) => curve[peak].acc - curve[i].acc;
const pct = (value: number) => fmt(value, 2) + ' %';
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const compactTicks = new Set([1, 2, 3, 4, 6, 8, 11, 17, 27, 42, 64, 97, 148]);

// language.csv, importance sorted for each fitted model. The strip represents
// ranks, not identities. Rounding is only for drawing the bars, never for fitting.
// prettier-ignore
const ranks = [
  [4.062, 0.8244, 0.8056, 0.7155, 0.6862, 0.5444, 0.5234, 0.5111, 0.4667, 0.4017, 0.3921, 0.3822, 0.3782, 0.3507, 0.3369, 0.3347, 0.3099, 0.3099, 0.2906, 0.2899, 0.2813, 0.2709, 0.2663, 0.2418, 0.2413, 0.239, 0.2366, 0.2275, 0.222, 0.2211, 0.2101, 0.2101, 0.1929, 0.1856, 0.1846, 0.1846, 0.1821, 0.1821, 0.1815, 0.1793, 0.1765, 0.1732, 0.1661, 0.1657, 0.157, 0.1469, 0.146, 0.1431, 0.1404, 0.1404, 0.1326, 0.132, 0.1282, 0.1272, 0.1251, 0.123, 0.1197, 0.1191, 0.1172, 0.1172, 0.1166, 0.1164, 0.1158, 0.1152, 0.1131, 0.113, 0.1123, 0.1118, 0.1115, 0.1112, 0.1109, 0.1079, 0.105, 0.1048, 0.1039, 0.1033, 0.103, 0.1009, 0.1009, 0.0978, 0.0954, 0.095, 0.0947, 0.0899, 0.0873, 0.0872, 0.0872, 0.0853, 0.083, 0.0827, 0.0819, 0.0805, 0.0796, 0.078, 0.0774, 0.0762, 0.0724, 0.0724, 0.0719, 0.0705, 0.0705, 0.0693, 0.0681, 0.0679, 0.0678, 0.0622, 0.0614, 0.0613, 0.0595, 0.0591, 0.0591, 0.0521, 0.0521, 0.0513, 0.0513, 0.0512, 0.0508, 0.05, 0.0496, 0.0467, 0.0462, 0.0459, 0.0459, 0.045, 0.0443, 0.0432, 0.0403, 0.0378, 0.0378, 0.0368, 0.035, 0.0329, 0.031, 0.0298, 0.0294, 0.0277, 0.0265, 0.0258, 0.0248, 0.0235, 0.0231, 0.0213, 0.019, 0.016, 0.0147, 0.0142, 0.0125, 0.012],
  [4.0461, 0.8193, 0.8079, 0.7202, 0.6848, 0.5559, 0.5147, 0.499, 0.4709, 0.4121, 0.4031, 0.3851, 0.3759, 0.3631, 0.3477, 0.34, 0.3353, 0.3326, 0.3278, 0.3126, 0.2837, 0.279, 0.2747, 0.2683, 0.2533, 0.2388, 0.2241, 0.2202, 0.2172, 0.2111, 0.2087, 0.1963, 0.1962, 0.1901, 0.1865, 0.1865, 0.1826, 0.1791, 0.177, 0.177, 0.1763, 0.171, 0.1666, 0.1527, 0.1505, 0.1505, 0.1487, 0.1486, 0.1461, 0.1437, 0.1428, 0.1363, 0.1304, 0.1303, 0.1303, 0.1303, 0.1292, 0.1288, 0.1288, 0.1288, 0.1245, 0.1223, 0.1195, 0.1195, 0.1147, 0.1136, 0.1134, 0.1128, 0.1128, 0.1126, 0.1121, 0.1118, 0.1116, 0.1073, 0.1069, 0.1059, 0.1025, 0.1019, 0.1018, 0.1016, 0.1004, 0.0979, 0.0971, 0.095, 0.0878, 0.0875, 0.0835, 0.0817, 0.0793, 0.077, 0.0759, 0.0709, 0.0708, 0.0654, 0.0648, 0.0648, 0.0571],
  [4.012, 0.9032, 0.8159, 0.7251, 0.6789, 0.564, 0.5232, 0.5143, 0.5051, 0.499, 0.4988, 0.4788, 0.4393, 0.4254, 0.3944, 0.3827, 0.3672, 0.3513, 0.3359, 0.3131, 0.3095, 0.2993, 0.298, 0.288, 0.287, 0.2843, 0.2795, 0.2638, 0.2589, 0.254, 0.2501, 0.2405, 0.2389, 0.2287, 0.2271, 0.2193, 0.2173, 0.2161, 0.2136, 0.1969, 0.1928, 0.1837, 0.1757, 0.1757, 0.1749, 0.1749, 0.169, 0.1672, 0.166, 0.1514, 0.1459, 0.1433, 0.1367, 0.1365, 0.1318, 0.1317, 0.1192, 0.1192, 0.1147, 0.1004, 0.1004, 0.0935, 0.0935, 0.0812],
  [3.9671, 0.9506, 0.8298, 0.7292, 0.6769, 0.6476, 0.6416, 0.5615, 0.5533, 0.5135, 0.5065, 0.432, 0.4315, 0.4025, 0.4015, 0.3928, 0.3733, 0.3673, 0.3665, 0.3518, 0.3454, 0.3411, 0.3219, 0.3079, 0.3078, 0.3044, 0.3003, 0.3002, 0.2992, 0.2972, 0.2784, 0.265, 0.263, 0.2528, 0.2264, 0.2204, 0.2196, 0.2035, 0.1952, 0.1666, 0.1571, 0.1159],
  [4.0674, 0.9288, 0.8677, 0.7378, 0.7294, 0.7034, 0.6522, 0.5868, 0.5848, 0.5352, 0.5327, 0.5117, 0.5054, 0.4931, 0.4498, 0.4035, 0.3923, 0.3689, 0.3424, 0.3396, 0.3325, 0.3193, 0.2928, 0.2911, 0.2856, 0.1486, 0.1463],
  [4.2425, 0.8739, 0.7688, 0.7333, 0.7055, 0.6909, 0.6311, 0.6133, 0.584, 0.582, 0.5749, 0.5661, 0.4971, 0.4901, 0.4809, 0.3915, 0.3041],
  [4.2523, 1.0538, 1.0076, 0.9756, 0.9379, 0.8786, 0.8028, 0.7651, 0.7578, 0.7533, 0.6846],
  [4.0953, 1.2068, 1.083, 1.0765, 0.9357, 0.8857, 0.8766, 0.8447],
  [4.114, 1.4604, 1.3713, 1.2575, 0.9909, 0.9401, 0.9259],
  [4.1046, 1.6467, 1.4744, 1.2605, 1.0224, 0.9175],
  [4.1617, 1.6463, 1.4768, 1.2565, 1.0097],
  [4.2065, 1.8569, 1.5594, 1.3218],
  [4.3252, 2.1246, 2.0684],
  [4.4716, 2.8973],
  [5.1589],
];

// H1.1, search.prune. Pause before the switch to single removals. Every interval
// joins two adjacent fits on the recorded path, from 148 down to 1 exactly once.
function trace(p: number) {
  if (p < 0.39) return ((core - 1) * Math.max(0, p - 0.075)) / 0.315;
  if (p < 0.51) return core - 1 + (p - 0.39) / 0.12;
  if (p < 0.59) return core;
  return core + (last - core) * Math.min(1, (p - 0.59) / 0.24);
}

function RankStrip({ index, part }: { index: number; part: number }) {
  const now = ranks[index],
    next = ranks[Math.min(index + 1, last)];
  const morph = smoothstep(0.6, 1, part);
  const count = lerp(now.length, next.length, morph);
  return (
    <svg className="reduction-ranks" viewBox="0 0 980 60" preserveAspectRatio="none" aria-hidden="true">
      {now.map((weight, k) => {
        const drop = k >= next.length;
        const width = Math.min(60, 980 / count);
        const x = (980 - width * count) / 2 + width * k;
        const t = drop ? smoothstep(0.22, 0.65, part) : 0;
        const value = lerp(weight, next[k] ?? 0, morph);
        const height = 58 * Math.sqrt(value / 5.16);
        return (
          <rect
            key={k}
            x={x + width * 0.1}
            width={width * 0.8}
            y={60 - height + 60 * t}
            height={height}
            fill={drop ? 'var(--core)' : 'var(--curve)'}
            opacity={1 - t}
            rx={Math.min(4, width * 0.18)}
          />
        );
      })}
    </svg>
  );
}

export function Reduction({ p, seek, params }: SceneProps) {
  const svg = useRef<SVGSVGElement>(null);
  const [[w, h], resize] = useState([900, 280]);
  const [picked, pick] = useState<number | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([{ contentRect }]) => {
      if (contentRect.width > 0 && contentRect.height > 0) resize([contentRect.width, contentRect.height]);
    });
    observer.observe(svg.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (p < 1) pick(null);
  }, [p]);

  const margin = params.tolerancePp;
  const floor = curve[peak].acc - margin;
  const choose = (i: number) => {
    seek(1);
    pick(i);
  };
  const point = picked ?? trace(p);
  const current = Math.floor(point);
  const selected = curve[current];
  const next = Math.min(last, current + 1);
  const part = point - current;
  const progress = smoothstep(0.42, 1, part);
  const done = p >= 0.85 || picked !== null;
  const first = p < 0.075 && picked === null;
  const skipped = selected.size - curve[next].size;
  const calculated = Math.floor(selected.size * 0.66);
  const tolerance = String(margin).replace('.', ',');
  const measureLoss = (k: number) => fmt(loss(k), Math.abs(loss(k) - margin) < 0.005 ? 4 : 2);
  const compared = picked ?? core;
  const bestSeen = curve.reduce((best, row, k) => (k <= current && row.acc > curve[best].acc ? k : best), 0);
  const best = done ? peak : bestSeen;
  const band = smoothstep(0.84, 0.9, p);
  const formula =
    current === last
      ? '1'
      : selected.size <= 8
        ? selected.size + ' − 1 = ' + curve[next].size
        : selected.size + ' × 0,66 → ' + calculated + (calculated < 8 ? ' → 8' : '');
  const left = w < 500 ? 29 : 39;
  const right = w - (w < 500 ? 14 : 20);
  const top = 12,
    bottom = h - 30;
  const x = (k: number) => right - ((right - left) * Math.log(curve[k].size)) / Math.log(curve[0].size);
  const y = (a: number) => bottom - ((a - 66.7) / 15.8) * (bottom - top);
  const cx = lerp(x(current), x(next), progress);
  const cy = lerp(y(selected.acc), y(curve[next].acc), progress);
  const reference = y(curve[peak].acc);
  const highlight = y(curve[peak].acc - band * margin);
  const points = curve.map(({ acc }, k) => x(k) + ',' + y(acc));
  const visited = points.slice(0, done ? curve.length : current + 1);
  if (!done && current < last) visited.push(cx + ',' + cy);
  return (
    <>
      <section className="graphic centered reduction" aria-label="Сокращение набора признаков">
        <div className="reduction-numbers">
          <div>
            <span>{done ? 'Проверяем' : 'Признаков'}</span>
            <b>{curve[done ? compared : current].size}</b>
          </div>
          <div>
            <span>Совпадение</span>
            <b>{pct(curve[done ? compared : current].acc)}</b>
          </div>
          <div>
            <span>
              {done ? 'Лучший набор' : 'Пока лучшее'} · {curve[best].size}
            </span>
            <b>{pct(curve[best].acc)}</b>
          </div>
        </div>
        <div className="reduction-operation">
          {done ? (
            <div className="reduction-loss">
              {pct(curve[peak].acc)} − {pct(curve[compared].acc)} ≈ <b>{measureLoss(compared)} п. п.</b>
            </div>
          ) : (
            <>
              <div className="reduction-calc">
                <b>{first ? 'C + D + E' : formula}</b>
                <span>
                  {first
                    ? 'Лучший из 31 набора'
                    : current === last
                      ? 'Последняя модель'
                      : 'Убираем ' + skipped}
                </span>
              </div>
              <RankStrip index={current} part={first ? 0 : part} />
            </>
          )}
        </div>
        <div className="reduction-plot">
          <div className="reduction-y">Совпадение с ручной разметкой, %</div>
          <svg
            ref={svg}
            viewBox={'0 0 ' + w + ' ' + h}
            role="group"
            aria-label="Число признаков и доля совпадений. Выберите точку для сравнения с максимумом."
          >
            {[68, 72, 76, 80].map((tick) => (
              <g key={tick} className="reduction-grid">
                <line x1={left - 5} x2={right + 5} y1={y(tick)} y2={y(tick)} />
                <text x={left - 10} y={y(tick)} dominantBaseline="middle" textAnchor="end">
                  {tick}
                </text>
              </g>
            ))}
            <line x1={left - 5} x2={right + 5} y1={bottom} y2={bottom} stroke="currentColor" opacity=".6" />
            <g opacity={band} className="reduction-band">
              <rect x={left - 4} y={reference} width={right - left + 8} height={highlight - reference} />
              <line x1={left - 4} x2={right + 4} y1={highlight} y2={highlight} />
            </g>
            <line
              x1={x(core)}
              x2={x(core)}
              y1={top}
              y2={bottom}
              stroke="var(--core)"
              strokeDasharray="4 5"
              opacity=".55"
            />
            <polyline className="reduction-path" points={points.join(' ')} opacity=".10" />
            <polyline className="reduction-path" points={visited.join(' ')} />
            {done && (
              <g className="reduction-comparison" opacity={band} pointerEvents="none">
                <line x1={x(peak)} y1={reference} x2={x(compared)} y2={reference} />
                <line x1={x(compared)} y1={reference} x2={x(compared)} y2={y(curve[compared].acc)} />
                {[peak, compared].map((k, i) => (
                  <circle
                    key={i}
                    cx={x(k)}
                    cy={y(curve[k].acc)}
                    r={w < 500 ? 9 : 13}
                    stroke={k === peak ? 'var(--peak)' : 'var(--core)'}
                  />
                ))}
              </g>
            )}
            {(!done || picked !== null) && (
              <g className="reduction-marker" pointerEvents="none">
                <line x1={cx} x2={cx} y1={cy} y2={bottom} strokeDasharray="3 5" />
                <circle cx={cx} cy={cy} r={w < 500 ? 8 : 11} />
              </g>
            )}
            {curve.map((r, k) => {
              const special = k === best ? 'best' : k === core ? 'core' : '';
              const wide = w >= 510;
              const show =
                wide || (compactTicks.has(r.size) && !(w < 330 && [3, 6, 11, 97].includes(r.size)));
              const label = r.size + ' признаков, совпадение ' + pct(r.acc);
              return (
                <g
                  key={r.size}
                  className={'reduction-point ' + special}
                  role="button"
                  aria-label={label}
                  tabIndex={0}
                  aria-pressed={done ? compared === k : current === k}
                  onClick={() => choose(k)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.stopPropagation();
                      choose(k);
                    }
                  }}
                >
                  <title>{label}</title>
                  <circle cx={x(k)} cy={y(r.acc)} r={wide ? 13 : 8} fill="transparent" />
                  <circle
                    className="reduction-dot"
                    cx={x(k)}
                    cy={y(r.acc)}
                    opacity={done || k <= current ? 1 : 0.18}
                    r={special ? (wide ? 6 : 4.6) : wide ? 4 : 3}
                  />
                  {show && (
                    <text x={x(k)} y={bottom + 21} textAnchor="middle">
                      {r.size}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          <div className="reduction-x">Число признаков · логарифмическая шкала</div>
        </div>
        <div className="reduction-key">
          <button onClick={() => choose(core)}>
            <i className="core" />
            CORE_SIZE = 8
          </button>
          <button onClick={() => choose(best)}>
            <i className="best" />
            Лучший · {curve[best].size}
          </button>
          <span>
            <i className="band" />
            Допуск · {tolerance} п. п.
          </span>
        </div>
        <div className="caption">
          {done ? (
            <>
              {picked === null ? 'Восемь признаков' : 'Выбранный набор'}{' '}
              {loss(compared) <= margin ? 'в пределах допуска' : 'за пределами допуска'}. Потеря{' '}
              <b>{measureLoss(compared)} п. п.</b> при допуске {tolerance} п. п.
              {picked === null && ' Проверили все 15 наборов вплоть до одного признака.'}
            </>
          ) : first ? (
            <>
              Из 31 сочетания групп выбрали грамматику, одну категорию на слово и пунктуацию. Каждый столбик —
              признак. Чем он выше, тем больше вес.
            </>
          ) : current < core - 1 ? (
            <>
              Оставляем <b>66 %</b> признаков, округляя вниз. Убираем самые слабые по весу, заново обучаем
              регрессию и пересчитываем веса.
            </>
          ) : current === core - 1 ? (
            <>
              От 11 осталось бы 7. В коде нижняя граница крупного шага — <b>8</b>. Обучаем модель на восьми
              признаках и записываем результат.
            </>
          ) : (
            <>
              При восьми признаках совпало <b>{pct(curve[core].acc)}</b>. Продолжаем до одного, каждый раз
              убирая только один признак с наименьшим весом.
            </>
          )}
        </div>
      </section>
      <Notes
        title="Как сокращали набор"
        source="Рисунок 1 · H1.1 · Таблица 4"
        tip={
          <>
            <h3>Откуда взялась восьмёрка?</h3>
            <p>
              В разделе H1.1{' '}
              <a href={colab} target="_blank" rel="noreferrer">
                блокнота
              </a>{' '}
              до обучения заданы CORE_SIZE = 8 и TOLERANCE = 0,5 п. п. Так проверяли, хватит ли короткого
              набора для дальнейших сравнений. В раннем эксперименте с 141 признаком при этом размере
              наблюдался перелом. На итоговой кривой он пришёлся на 64 признака.
            </p>
            <p>
              <a
                href={repo + '/blob/main/src/filo/annotation/search.py#L129-L163'}
                target="_blank"
                rel="noreferrer"
              >
                Функция prune
              </a>{' '}
              оставляет 66 % признаков с округлением вниз, но не меньше восьми. После восьми убирает по
              одному. Граница смены шага задана в коде отдельно от CORE_SIZE. Если шаг перескочит через
              заданный размер, функция добавит его в расчёт.
            </p>
            <p>
              Столбики упорядочены по весу в текущей модели. Вес — длина вектора коэффициентов признака. После
              каждого обучения порядок может измениться. Высота пропорциональна квадратному корню из веса.
            </p>
            <p>
              Чтобы проверить другой размер, измените CORE_SIZE и повторите расчёт с H1.1. Во вкладке
              «Константы» можно менять допуск для сохранённых оценок.
            </p>
          </>
        }
      >
        <strong>{curve[done ? compared : current].size}</strong>
        <p>
          Признаков в {done ? 'проверяемой модели' : 'текущей модели'}. Совпадение с ручной разметкой —{' '}
          {pct(curve[done ? compared : current].acc)}.
        </p>
        <p>
          На одних и тех же 289 сообщениях сравнили 31 сочетание групп и все размеры набора. Для оценки на
          новых диалогах нужна независимая проверка.
        </p>
        {done && (
          <p>
            Лучший результат — {pct(curve[peak].acc)} при {curve[peak].size} признаках. Чтобы уложиться в
            допуск, нужно не менее {pct(floor)}. При восьми признаках получено {pct(curve[core].acc)}.
          </p>
        )}
      </Notes>
    </>
  );
}
