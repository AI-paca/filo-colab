import { useEffect, useRef, useState } from 'react';
import { raw, afterFirst } from '../data/profileCorrelations.json';
import { H4_DATA } from '../data/researchData';
import tables from '../data/figureTables.json';
import { repo } from '../data/story';
import { fmt, smoothstep } from '../utils/transitions';
import { Notes, type SceneProps } from './common';
import './profiles.css';

// raw_associations and associations_after_first, from the notebook tables.
const minimum = 0.3;
const first = tables[4].slice(1);
const keys = [...new Set(first.flatMap(([a, b]) => [a, b]))];
const associations = first.map(([a, b, n, rho], i) => ({
  a: keys.indexOf(a),
  b: keys.indexOf(b),
  n: [+n, afterFirst[i][0]],
  rho: [+rho, afterFirst[i][1]],
}));
const pair = (a: number, b: number) =>
  associations.find((row) => row.a === Math.min(a, b) && row.b === Math.max(a, b))!;
// membership and membership_after_first have identical observed signs for these features.
const directions = [-1, 1, -1, 1, -1, -1, -1];
const short = ['2-е лицо', 'Наречия', 'Точки', '«Не» и «ни»', 'Императивы', 'Род. падеж', 'Неодуш. сущ.'];
// Complete linkage on signed Spearman correlations. A cross-pair below
// the threshold precludes the entire merge, even if the others are strong.
function cluster(start: number) {
  const groups = keys.map((_, i) => [i]);
  for (;;) {
    let score = -Infinity,
      left = -1,
      right = -1;
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        const weakest = Math.min(
          ...groups[i].flatMap((a) =>
            groups[j].map((b) => (directions[a] === directions[b] ? pair(a, b).rho[start] : -Infinity)),
          ),
        );
        if (weakest >= minimum && weakest > score) {
          score = weakest;
          left = i;
          right = j;
        }
      }
    }
    if (left < 0) return groups;
    groups[left].push(...groups.splice(right, 1)[0]);
  }
}

const [fromFirst, fromSecond] = [cluster(0), cluster(1)];
const groups = fromFirst
  .flatMap((a) => fromSecond.map((b) => a.filter((k) => b.includes(k))))
  .filter((g) => g.length > 0)
  .sort((a, b) => b.length - a.length || a[0] - b[0]);
const checks = [pair(0, 4), pair(5, 6), pair(1, 3)];
const labels = [
  'Глаголы второго лица',
  'Наречия',
  'Точки',
  'Все частицы',
  'Частицы «не» и «ни»',
  'Императивы по категории',
  'Императивы по наклонению',
  'Сущ. в родительном падеже',
  'Неодушевлённые сущ.',
  'Все существительные',
];
const compact = [
  'Глаголы 2-го лица',
  'Наречия',
  'Точки',
  'Все частицы',
  '«не» и «ни»',
  'Импер. по категории',
  'Импер. по наклонению',
  'Сущ. в род. падеже',
  'Неодуш. сущ.',
  'Все сущ.',
];
const discarded = [6, 3, 9];
const kept = raw.map((_, i) => i).filter((i) => !discarded.includes(i));
const sorted = groups.flat().map((i) => kept[i]);
const colors = ['#006e65', '#8041a0', '#516d7c', '#516d7c', '#516d7c'];
const mix = (a: number, b: number, p: number) => a + (b - a) * p;
const number = (rho: number) => fmt(Math.abs(rho) < 0.005 ? 0 : rho, 2).replace('-', '−');

// Same diverging RdBu scale and masked diagonal as correlation_chart in group_review.py.
const rdBu = [
  '#67001f',
  '#b2182b',
  '#d6604d',
  '#f4a582',
  '#fddbc7',
  '#f7f7f7',
  '#d1e5f0',
  '#92c5de',
  '#4393c3',
  '#2166ac',
  '#053061',
];
const rgb = rdBu.map((c) => [1, 3, 5].map((j) => parseInt(c.slice(j, j + 2), 16)));
const values = raw.map((row) =>
  row.map((rho) => {
    if (rho === null) return { fill: '#ebeff1', value: '', text: '#17394d' };
    const f = (rho + 1) * 5,
      i = Math.min(9, Math.floor(f));
    const fill = 'rgb(' + rgb[i].map((v, j) => Math.round(mix(v, rgb[i + 1][j], f - i))).join(',') + ')';
    return { fill, value: number(rho), text: Math.abs(rho) > 0.56 ? 'white' : '#17394d' };
  }),
);
const phases = ['10 признаков', '7 после отбора', 'Группы · ρ ≥ 0,30'];
const stops = [0.04, 0.469, 1];

export function Profiles({ p, params, seek }: SceneProps) {
  const svg = useRef<SVGSVGElement>(null);
  const [[w, h], resize] = useState([940, 365]);
  useEffect(() => {
    const ro = new ResizeObserver(([{ contentRect: r }]) => {
      if (r.width && r.height) resize([r.width, r.height]);
    });
    ro.observe(svg.current!);
    return () => ro.disconnect();
  }, []);
  const small = w < 640;
  const shrink = smoothstep(0.335, 0.458, p);
  const sort = smoothstep(0.49, 0.692, p);
  const moveRows = smoothstep(0.49, 0.614, p);
  const moveCols = smoothstep(0.565, 0.692, p);
  // Three singleton rows pass behind the matched pairs. Move those rows
  // before their columns, so the pair values stay legible during the swap.
  const backRow = 1 - smoothstep(0.483, 0.507, p) + smoothstep(0.597, 0.623, p);
  const backCol = 1 - smoothstep(0.561, 0.586, p) + smoothstep(0.67, 0.697, p);
  const bound = smoothstep(0.67, 0.78, p);
  const phase = p < 0.403 ? 0 : p < 0.695 ? 1 : 2;
  const top = small ? 19 : 28;
  const bottom = small ? 107 : 5;
  const height = h - top - bottom;
  const width = small ? w - 23 : Math.min(w * 0.464, height * 1.38);
  const legend = small ? 0 : Math.min(w * 0.075, 80);
  const left = small
    ? 20
    : Math.min(
        w - width - 70,
        (w - width - legend + Math.min(286, w * 0.319)) / 2 + sort * Math.min(75, w * 0.087),
      );
  const side = Math.min(w * 0.175, 205);
  const stride = mix(10, 7, shrink);
  const cw = width / stride,
    ch = height / stride;
  const labelSize = small ? Math.min(11, w / 29) : Math.min(17, w / 56, ch * 0.535);
  const fontSize = small
    ? Math.min(cw * 0.34, ch * 0.63, 13)
    : Math.min(cw * 0.322, ch * 0.535, 15 + shrink * 3);
  const positions = raw.map((_, i) => {
    const d = discarded.indexOf(i);
    const k = kept.indexOf(i);
    const g = groups.findIndex((group) => group.includes(k));
    const fade = d >= 0 ? smoothstep(0.17 + d * 0.038, 0.316 + d * 0.038, p) : 0;
    const mark = d >= 0 ? smoothstep(0.063 + d * 0.033, 0.143 + d * 0.033, p) * (1 - fade) : 0;
    const first = k < 0 ? i : mix(i, k, shrink);
    const final = sorted.indexOf(i);
    const row = k < 0 ? i : mix(first, final, moveRows);
    const col = k < 0 ? i : mix(first, final, moveCols);
    const code = d >= 0 || shrink < 0.5 ? i : moveRows < 0.5 ? k : final;
    const columnCode = d >= 0 || shrink < 0.5 ? i : moveCols < 0.5 ? k : final;
    const rowAlpha = g > 1 ? backRow : 1;
    const colAlpha = g > 1 ? backCol : 1;
    const yy = top + (row + 0.5) * ch;
    const xx = left + (col + 0.5) * cw;
    const opacity = d >= 0 ? 1 - fade : 1;
    return { i, d, k, g, fade, mark, row, code, columnCode, rowAlpha, colAlpha, xx, yy, opacity };
  });
  const rowGroups = groups.map((group, g) => {
    const slot = sorted.indexOf(kept[group[0]]);
    const progress = smoothstep(0.667 + g * 0.037, 0.797 + g * 0.037, p);
    return { slot, group, g, progress, color: colors[g] };
  });
  return (
    <>
      <section className="graphic centered profmap-profiles" aria-label="Матрица средних корреляций Спирмена">
        <div className="profmap-steps">
          {phases.map((name, i) => (
            <button key={name} aria-pressed={phase === i} onClick={() => seek(stops[i])}>
              {name}
            </button>
          ))}
        </div>
        <svg
          className="profmap-heat"
          viewBox={'0 0 ' + w + ' ' + h}
          ref={svg}
          role="img"
          aria-label="Средняя корреляция Спирмена внутри диалогов с первого хода. Красный обозначает отрицательную связь, синий — положительную."
        >
          <defs>
            <linearGradient id="profmap-scale" x1="0%" x2="0%" y1="100%" y2="0%">
              {rdBu.map((color, i) => (
                <stop key={color} offset={i / 10} stopColor={color} />
              ))}
            </linearGradient>
            <clipPath id="profmap-clip">
              <rect x={left - 1} y={top - 1} width={width + 2} height={height + 2} />
            </clipPath>
          </defs>
          {!small && (
            <g transform={'translate(' + (left + width + 18) + ' ' + (top + height * 0.05) + ')'}>
              <rect width="13" height={height * 0.9} fill="url(#profmap-scale)" />
              {[-1, -0.5, 0, 0.5, 1].map((v) => (
                <text
                  key={v}
                  x="20"
                  y={(1 - v) * height * 0.45}
                  dominantBaseline="middle"
                  fontSize={labelSize * 0.88}
                >
                  {fmt(v, Number.isInteger(v) ? 0 : 1)}
                </text>
              ))}
              <text x="6.5" y="-10" textAnchor="middle" fontSize={labelSize}>
                ρ
              </text>
            </g>
          )}
          <g clipPath="url(#profmap-clip)">
            {positions.map(
              (r) =>
                r.opacity > 0 && (
                  <g
                    key={r.i}
                    transform={'translate(' + r.fade * width * 0.69 + ' ' + r.yy + ')'}
                    opacity={r.opacity * r.rowAlpha}
                  >
                    {positions.map((c) => {
                      if (c.opacity <= 0) return null;
                      const idx = r.i,
                        j = c.i;
                      const appearance = values[idx][j];
                      const diagonal = idx === j;
                      const group = diagonal && r.g >= 0 && r.g < 2 ? r.g : -1;
                      const y = -c.fade * height * 0.72;
                      return (
                        <g
                          key={j}
                          transform={'translate(' + c.xx + ' ' + y + ')'}
                          opacity={c.opacity * c.colAlpha}
                          className="profmap-cell"
                        >
                          <title>
                            {labels[idx]}
                            {diagonal ? '' : ' × ' + labels[j] + ' · ρ = ' + fmt(raw[idx][j]!, 3)}
                          </title>
                          <rect
                            x={-cw / 2 + 0.45}
                            y={-ch / 2 + 0.45}
                            width={cw - 0.9}
                            height={ch - 0.9}
                            fill={appearance.fill}
                          />
                          {group >= 0 && (
                            <rect
                              x={-cw / 2 + 0.45}
                              y={-ch / 2 + 0.45}
                              width={cw - 0.9}
                              height={ch - 0.9}
                              opacity={bound * 0.125}
                              fill={colors[group]}
                            />
                          )}
                          {(!diagonal || group >= 0) && (
                            <text
                              textAnchor="middle"
                              dominantBaseline="central"
                              fontSize={fontSize}
                              fontWeight={group >= 0 ? 800 : 500}
                              fill={group >= 0 ? colors[group] : appearance.text}
                              opacity={group >= 0 ? bound : 1 - Math.max(c.fade, r.fade)}
                            >
                              {group >= 0 ? 'Г' + (group + 1) : appearance.value}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </g>
                ),
            )}
          </g>
          {positions.map(({ i, xx, yy, mark, opacity, fade, g, code, columnCode, rowAlpha, colAlpha }) => {
            if (!opacity) return null;
            const color = mark > 0.16 ? '#b6401d' : bound > 0.5 && g >= 0 ? colors[g] : '#17394d';

            const miniLeft = code < (shrink < 0.5 ? 5 : 4) ? 0 : w * 0.51;
            const miniRow = code % (shrink < 0.5 ? 5 : 4);
            const dy = small ? top + height + 15 + miniRow * 18 : yy;
            const x = small ? miniLeft + 13 : left - side * 1.37;
            const visible = opacity * rowAlpha;
            return (
              <g key={i}>
                {small && (
                  <text
                    x={left - 5}
                    y={yy}
                    textAnchor="end"
                    dominantBaseline="central"
                    fontSize="10"
                    opacity={visible}
                    fill={color}
                  >
                    {code + 1}
                  </text>
                )}
                {mark > 0 && (
                  <g opacity={mark} stroke="#d6582c" strokeWidth="1.9" fill="#fb7952" fillOpacity=".16">
                    <rect x={left} y={yy - ch / 2} width={width} height={ch} />
                    <rect x={xx - cw / 2} y={top} width={cw} height={height} />
                  </g>
                )}
                <text
                  x={xx}
                  y={top * 0.43 - fade * top}
                  opacity={opacity * colAlpha}
                  fill={color}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontWeight={bound > 0.5 && g >= 0 && g < 2 ? 800 : 600}
                  fontSize={small ? 11 : labelSize}
                >
                  {columnCode + 1}
                </text>
                <g transform={'translate(' + (x - fade * w * 0.07) + ' ' + dy + ')'} opacity={visible}>
                  {small && bound > 0.5 && <path stroke={colors[g]} strokeWidth="2.4" d="M-9 -7 V7" />}
                  <text
                    fontSize={labelSize}
                    textAnchor="start"
                    dominantBaseline="central"
                    fill={color}
                    fontWeight={mark > 0.15 ? 720 : 560}
                    textDecoration={mark > 0.5 ? 'line-through' : 'none'}
                  >
                    {code + 1}. {small || w < 890 ? compact[i] : labels[i]}
                  </text>
                </g>
              </g>
            );
          })}
          {rowGroups.map(({ g, group, slot, progress, color }) => {
            if (!progress) return null;
            const x = left + slot * cw,
              y = top + slot * ch;
            const yMid = y + (group.length * ch) / 2;
            const bracket = left - side * 1.37 - 10;
            const title = group.length === 1 ? 'Отдельно' : 'Г' + (g + 1);
            return (
              <g key={g} opacity={progress}>
                {group.length > 1 && (
                  <rect
                    x={x}
                    y={y}
                    width={cw * group.length}
                    height={ch * group.length}
                    stroke={color}
                    strokeWidth={small ? 2 : 3}
                    fill="none"
                    pathLength={1}
                    strokeDasharray="1"
                    strokeDashoffset={1 - progress}
                  />
                )}
                {!small && (
                  <g>
                    <path
                      d={'M' + (bracket + 5) + ' ' + (y + 3) + ' h-5 v' + (ch * group.length - 6) + ' h5'}
                      fill="none"
                      stroke={color}
                      strokeWidth={2.8}
                    />
                    <text
                      x={bracket - 11}
                      y={yMid}
                      dominantBaseline="central"
                      textAnchor="end"
                      fill={color}
                      fontSize={labelSize * 0.9}
                      fontWeight={770}
                    >
                      {group.length === 1 ? (
                        title
                      ) : (
                        <>
                          <tspan x={bracket - 11} dy="-.7em">
                            {title}
                          </tspan>
                          <tspan x={bracket - 11} dy="1.35em">
                            {g === 0 ? 'Глагольные формы' : 'Существительные'}
                          </tspan>
                        </>
                      )}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>
        <div className="caption">
          {phase === 0 ? (
            <>
              Два счётчика императива совпадают. Убираем один из них и общие счётчики частиц и
              существительных, чтобы не учитывать одни слова дважды.
            </>
          ) : phase === 1 ? (
            <>
              Ставим рядом признаки с одинаковым направлением сдвига. Метод полной связи требует средней{' '}
              <b>ρ ≥ 0,30 у каждой пары</b> в группе.
            </>
          ) : (
            <>
              <b>Г1 — глагольные формы. Г2 — существительные.</b> Обе группы получились и с первого, и со
              второго хода. Наречия, точки и «не» с «ни» остаются отдельно.
            </>
          )}
        </div>
      </section>
      <Notes
        title="Как получены профили"
        source="Таблица 9 · Рисунок 4 · H4"
        tip={
          <>
            <h3>Почему полная связь</h3>
            <p>
              Хотим проверить, сменяют ли друг друга устойчивые сочетания признаков. Одной сильной связи
              недостаточно. Чтобы добавить точки к глагольным формам, нужны обе связи. Но с первого хода у
              точек с глаголами второго лица ρ = {fmt(pair(2, 0).rho[0], 3)}, с императивами —{' '}
              {fmt(pair(2, 4).rho[0], 3)}.
            </p>
            <p>
              В каждом диалоге считаем корреляцию Спирмена между частотами двух признаков по ходам. Когда одна
              из частот постоянна, для этой пары диалог пропускаем. Потом усредняем ρ по оставшимся диалогам.
            </p>
            <p>
              Объединяем признаки с одинаковым направлением сдвига. Для всех пар внутри группы нужна средняя ρ
              ≥ 0,30. Повторяем расчёт без первого хода и сохраняем общие группы.
            </p>
            <h3>Как выбрать профиль реплики</h3>
            <p>
              Из частоты каждого признака вычитаем среднюю по ходам и делим на стандартное отклонение. В
              группе усредняем эти z-оценки и снова стандартизуем. Побеждает единственный положительный
              максимум. Иначе ставим «Без перевеса».
            </p>
            <p>
              <a
                href={repo + '/blob/main/src/filo/request_to_command/profiles.py#L48-L86'}
                target="_blank"
                rel="noreferrer"
              >
                Алгоритм полной связи
              </a>
            </p>
          </>
        }
      >
        <strong>{fmt(H4_DATA.dialogsFull5)} диалога</strong>
        <p>
          Каждый диалог содержит не менее пяти ходов, все пригодны для анализа. Сравниваем отрезки с первого и
          со второго хода до конца.
        </p>
        {params.fdrQ !== 0.05 && (
          <p>
            Здесь зафиксированы десять признаков статьи при q &lt; 0,05. Для другого набора понадобится
            пересчёт связей.
          </p>
        )}
        <table className="profmap-rhos">
          <thead>
            <tr>
              <th>Средняя ρ</th>
              <th>С 1-го</th>
              <th>Со 2-го</th>
            </tr>
          </thead>
          <tbody>
            {checks.map(({ a, b, rho }) => (
              <tr key={a}>
                <td>
                  {short[a]} и {short[b].toLowerCase()}
                </td>
                <td>{fmt(rho[0], 3)}</td>
                <td>{fmt(rho[1], 3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <details>
          <summary>Связи между всеми парами (21)</summary>
          <table className="profmap-rhos">
            <thead>
              <tr>
                <th>Пара</th>
                <th>С 1-го</th>
                <th>Со 2-го</th>
              </tr>
            </thead>
            <tbody>
              {associations.map(({ a, b, n, rho }) => (
                <tr key={a + '-' + b}>
                  <td>
                    {short[a]} и {short[b].toLowerCase()}
                  </td>
                  {rho.map((r, i) => (
                    <td key={i}>
                      {fmt(r, 3)}
                      <small>n = {fmt(n[i])}</small>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </Notes>
    </>
  );
}
