import { useEffect, useRef, useState } from 'react';
import tables from '../data/figureTables.json';
import { fmt, smoothstep } from '../utils/transitions';
import { Bars, Notes, orange, gray, type SceneProps } from './common';
import './act-transitions.css';

const colors = ['#008879', '#d45c18', '#7460b8'];
const labels = ['Просьба', 'Команда', 'Другое'];
const width = 540;
const blend = (a: number, b: number, t: number) => a + (b - a) * t;

// Each mark is one adjacent pair. Their initial positions encode counts only.
// The table gives all nine transitions for each of the two cuts of the same dialogues.
const samples = [1, 2].map((start) => {
  const all = tables[5].slice(1).filter((row) => +row[0] === start);
  const total = all.reduce((sum, row) => sum + Number(row[2]), 0);
  const branches = labels.map((name) => {
    const [, , observed, expected, q] = all.find((row) => row[1] === 'просьба → ' + name.toLowerCase())!;
    return { name, count: +observed, expected: +expected, q: +q };
  });
  const requests = branches.reduce((n, b) => n + b.count, 0);
  const cols = start === 1 ? 37 : 36;
  const rows = Math.ceil(total / cols);
  const cell = (id: number) => {
    const row = Math.floor(id / cols),
      col = id % cols;
    const length = Math.min(cols, total - row * cols);
    return { x: width / 2 + (col - (length - 1) / 2) * 12.8, y: row - (rows - 1) / 2 };
  };
  const selected = Array.from({ length: requests }, (_, k) =>
    Math.floor(((k + 0.1 + 0.8 * ((k * 0.618033989) % 1)) * total) / requests),
  );
  const paths = Array.from({ length: total }, (_, id) => id)
    .filter((id) => !selected.includes(id))
    .map((id) => {
      const { x, y } = cell(id);
      return 'M' + (x - 4) + ' ' + 12 * y + 'a4 4 0 1 0 8 0a4 4 0 1 0 -8 0';
    })
    .join('');
  const dots = branches.flatMap(({ count }, i) => {
    const offset = branches.slice(0, i).reduce((n, b) => n + b.count, 0);
    return Array.from({ length: count }, (_, j) => {
      const k = ((offset + j) * 8) % requests;
      const arc = k * 2.399963;
      const radius = Math.sqrt((k + 0.5) / requests) * 40;
      return {
        group: i,
        index: j,
        k,
        origin: cell(selected[k]),
        dx: radius * Math.cos(arc),
        dy: radius * Math.sin(arc),
      };
    });
  });
  return { start, total, branches, requests, paths, dots };
});

function Flow({ sample, p, height }: { sample: (typeof samples)[number]; p: number; height: number }) {
  const { start, total, requests, dots, branches, paths } = sample;
  const cmd = branches[1];
  const highlight = smoothstep(0.015, 0.13, p);
  const discard = smoothstep(0.15, 0.277, p);
  const gather = smoothstep(0.155, 0.333, p);
  const separate = smoothstep(0.306, 0.485, p);
  const compare = smoothstep(0.642, 0.75, p);
  const verdict = smoothstep(0.818, 0.9, p);
  const center = blend(height / 2, height / 2 - 45, compare);
  const source = blend(width / 2, 65, gather);
  const spread = Math.min(90, (height - 90 * compare) * 0.34);
  const branchY = (i: number) => center + (i - 1) * spread;
  const unit = Math.min(3.55, spread / 16);
  const bandTop = (i: number) =>
    center + unit * (branches.slice(0, i).reduce((n, b) => n + b.count, 0) - requests / 2);
  const spreadOut = smoothstep(0.195, 0.35, p);
  const ends = branches.map(({ count }, i) => {
    const a = bandTop(i),
      b = branchY(i) - (count * unit) / 2,
      d = count * unit;
    const ribbon =
      'M78 ' +
      a +
      ' C158 ' +
      a +
      ' 170 ' +
      b +
      ' 253 ' +
      b +
      ' v' +
      d +
      ' C170 ' +
      (b + d) +
      ' 158 ' +
      (a + d) +
      ' 78 ' +
      (a + d) +
      'Z';
    return { ribbon, center: branchY(i) };
  });
  const cloud = height / 2;
  const scale = 44;
  const barX = 169;
  const barY = height - 57;
  const barGap = 34;
  const focus = smoothstep(0.667, 0.75, p);
  const opacityFor = (i: number) => (i === 1 ? 1 : 1 - 0.12 * focus);
  const sink = 18 * (1 - compare);
  return (
    <section className="act-sample">
      <h2>
        {start === 1 ? 'С первого хода' : 'Со второго хода'}
        <span>
          {fmt(total)} {start === 1 ? 'пар' : 'пары'}
        </span>
      </h2>
      <svg
        viewBox={'0 0 ' + width + ' ' + height}
        role="img"
        aria-label={
          total +
          ' соседних пар. С просьбы начинаются ' +
          requests +
          '. ' +
          branches.map((b) => b.name + ' — ' + b.count).join(', ') +
          '. Ожидали команд ' +
          fmt(cmd.expected, 2) +
          '.'
        }
      >
        <defs>
          {colors.map((color, i) => (
            <linearGradient key={color} id={'acts-band-' + start + '-' + i} x1="0" y1="0" x2="1" y2="0">
              <stop stopColor={colors[0]} stopOpacity=".5" />
              <stop offset=".86" stopColor={color} stopOpacity=".5" />
              <stop offset="1" stopColor={color} stopOpacity=".25" />
            </linearGradient>
          ))}
          <clipPath id={'acts-reveal-' + start}>
            <rect x="0" y="0" width={78 + 175 * separate} height={height} />
          </clipPath>
        </defs>
        {discard < 1 && (
          <path
            d={paths}
            fill="#a6bbcb"
            transform={'translate(0 ' + (cloud + 60 * discard) + ')'}
            opacity={1 - discard}
          />
        )}
        {gather < 1 && (
          <g
            opacity={highlight * (1 - smoothstep(0.165, 0.26, p))}
            textAnchor="middle"
            fill={colors[0]}
            fontWeight="780"
            fontSize="21"
          >
            <text x="270" y={cloud + 116}>
              {requests} из {total} начинаются с просьбы
            </text>
          </g>
        )}
        {separate > 0 &&
          branches.map(({ count, name }, i) => {
            const { ribbon, center: y } = ends[i];
            const show = smoothstep(0.294 + i * 0.025, 0.432 + i * 0.025, p);
            return (
              <g key={name} opacity={opacityFor(i)}>
                <path
                  d={ribbon}
                  fill={'url(#acts-band-' + start + '-' + i + ')'}
                  clipPath={'url(#acts-reveal-' + start + ')'}
                />
                <g
                  opacity={show}
                  transform={'translate(' + (1 - show) * 10 + ' ' + y + ')'}
                  className={'act-label act-label-' + i}
                >
                  <text x="366" y="7" fontSize="21" fontWeight={i === 1 ? 800 : 710}>
                    {name}
                  </text>
                  <text x="530" y="10" textAnchor="end" fontSize="30" fontWeight="820">
                    {count}
                  </text>
                </g>
              </g>
            );
          })}
        <g transform={'translate(' + source + ' ' + center + ')'}>
          <circle
            r={44 * spreadOut}
            fill="#dcf3ef"
            stroke={colors[0]}
            strokeWidth="2.4"
            opacity={spreadOut}
          />
          <text
            y={-57}
            textAnchor="middle"
            fill={colors[0]}
            fontWeight="780"
            fontSize="22"
            opacity={spreadOut}
          >
            Просьба
          </text>
          <text
            y={13}
            textAnchor="middle"
            fill="#006c60"
            fontWeight="810"
            fontSize="38"
            opacity={smoothstep(0.437, 0.552, p)}
          >
            {requests}
          </text>
        </g>
        {dots.map(({ group: i, index: j, k, origin, dx, dy }) => {
          const delay = 0.329 + (0.144 * k) / requests;
          const t = smoothstep(delay, delay + 0.169, p);

          const x0 = blend(origin.x, source + dx, gather);
          const y0 = blend(cloud + origin.y * 12, center + dy, gather);
          const n = branches[i].count;
          const y1 = branchY(i) + (n > 7 ? (j >= 7 ? 7.1 : -7.1) : 0);
          const x1 = 265 + (j % 7) * 13;
          // Follow the same cubic as the ribbon. First leave the source cluster,
          // then spread out into one fixed position per observed pair.
          const u = Math.min(1, Math.max(0, (t - 0.12) / 0.64));
          const v = 1 - u;
          const xOnBand = 78 * v ** 3 + 3 * 158 * v * v * u + 3 * 170 * v * u * u + 253 * u ** 3;
          const lane = (j + 0.5 - n / 2) * unit * 0.72;
          const yOnBand = blend(bandTop(i) + (n * unit) / 2, branchY(i), smoothstep(0, 1, u)) + lane;
          const leave = smoothstep(0, 0.12, t);
          const arrive = smoothstep(0.76, 1, t);
          const x = blend(blend(x0, xOnBand, leave), x1, arrive);
          const y = blend(blend(y0, yOnBand, leave), y1, arrive);
          const radius = blend(4 + 2.7 * highlight, 5.9, t);
          return (
            <circle
              key={k}
              cx={x}
              cy={y}
              r={radius}
              fill={t < 0.23 ? colors[0] : colors[i]}
              opacity={opacityFor(i)}
              stroke="white"
              strokeWidth={1.25 * highlight}
            />
          );
        })}
        {compare > 0 && (
          <g opacity={compare} transform={'translate(0 ' + sink + ')'}>
            <line x1="4" x2="535" y1={barY - 28} y2={barY - 28} stroke="#c9d9e0" />
            {[cmd.count, cmd.expected].map((n, i) => {
              const t = smoothstep(0.664 + i * 0.067, 0.796 + i * 0.068, p);
              const y = barY + barGap * i;
              const color = i ? '#657e97' : colors[1];
              return (
                <g key={i}>
                  <text x="5" y={y + 7} fill={color} fontSize="18" fontWeight="730">
                    {i ? 'Случайный фон' : 'В диалогах'}
                  </text>
                  <rect x={barX} y={y - 7.5} width={6 * scale} height="15" fill="#e0e9ee" rx="5" />
                  <rect x={barX} y={y - 7.5} width={n * scale * t} height="15" fill={color} rx="5" />
                  <text x="530" y={y + 8} textAnchor="end" fontSize="25" fontWeight="780" fill={color}>
                    {fmt(n, i ? 2 : 0)}
                  </text>
                </g>
              );
            })}
            <line
              x1={barX + cmd.expected * scale}
              x2={barX + cmd.expected * scale}
              y1={barY - 14}
              y2={barY + barGap + 14}
              stroke="#294660"
              strokeWidth="2.5"
              opacity={verdict}
            />
          </g>
        )}
      </svg>
    </section>
  );
}

export function Transitions({ p, seek }: SceneProps) {
  const root = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(330);
  useEffect(() => {
    const observer = new ResizeObserver(([{ contentRect: r }]) => {
      if (r.width > 0 && r.height > 0) setHeight(Math.max(248, Math.min(403, (width * r.height) / r.width)));
    });
    observer.observe(root.current!.querySelector('svg')!);
    return () => observer.disconnect();
  }, []);
  const phase = p < 0.325 ? 0 : p < 0.644 ? 1 : 2;
  const [first, second] = samples;
  const steps = ['Все пары', 'После просьбы', 'Случайный фон'];
  return (
    <>
      <div ref={root} className="graphic h4-story act-flow">
        <div className="h4-act-switch">
          {steps.map((step, i) => (
            <button key={step} aria-pressed={phase === i} onClick={() => seek([0.14, 0.641, 1][i])}>
              {step}
            </button>
          ))}
        </div>
        <div className="act-samples">
          {samples.map((sample) => (
            <Flow key={sample.start} sample={sample} p={p} height={height} />
          ))}
        </div>
        <div className="act-storyline">
          {phase === 0 ? (
            <p>
              Одна точка — два соседних хода пользователя. <b>Выделяем пары, которые начинаются с просьбы.</b>
            </p>
          ) : phase === 1 ? (
            <p>
              За просьбой шла команда в{' '}
              <strong>
                {first.branches[1].count} случаях из {first.requests}
              </strong>
              . Если исключить первый ход каждого диалога — в{' '}
              <strong>
                {second.branches[1].count} из {second.requests}
              </strong>
              .
            </p>
          ) : p < 0.84 ? (
            <p>
              Первый ход каждого отрезка оставляем на месте. Считаем, сколько команд последовало бы за
              просьбой при случайном порядке остальных ходов.
            </p>
          ) : (
            <p>
              <b>Команды после просьб не встречались значимо чаще случайного.</b> В обоих отрезках q ={' '}
              {fmt(first.branches[1].q)}.
            </p>
          )}
        </div>
      </div>
      <Notes
        title="Команды после просьбы"
        source="Рисунок 5 · Метки агента"
        tip={
          <>
            <h3>Как получили случайный фон</h3>
            <p>
              Первый ход отрезка фиксируем. Число просьб в отрезке умножаем на долю команд среди остальных
              ходов. Складываем результаты по диалогам. Это точное математическое ожидание.
            </p>
            <p>
              Для расчёта p сделали 9 999 перестановок продолжения каждого диалога. После поправки на
              множественные сравнения в обоих отрезках q = 1.
            </p>
            <p>
              Агент размечал тон без независимой проверки человеком. Этот пример показывает способ сравнения и
              не позволяет делать вывод о вежливости.
            </p>
          </>
        }
      >
        <strong>94 из 100</strong>
        <p>диалогов с однозначными метками на всех ходах. В исходной выборке 650 ходов.</p>
        <Bars
          rows={samples.flatMap(({ start, branches }) => {
            const { count, expected } = branches[1];
            const prefix = start === 1 ? 'С 1-го' : 'Со 2-го';
            return [
              [prefix + ' · команды', count, orange],
              [prefix + ' · ожидали', expected, gray, fmt(expected, 2)],
            ] as [string, number, string, string?][];
          })}
          max={6}
        />
        <h3>Пример из пяти ходов</h3>
        <p>Просьба → другое → просьба → команда → другое.</p>
        <p>
          Из четырёх соседних пар две начинаются с просьбы. Если убрать первый ход, остаётся только одна такая
          пара — просьба и команда.
        </p>
      </Notes>
    </>
  );
}
