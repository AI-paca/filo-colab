import { useEffect, useMemo, useRef, useState } from 'react';
import { H3_CANDIDATES } from '../data/researchData';
import { limits, features } from '../data/results.json';
import { checksFor, confirmations, smoothstep } from '../utils/transitions';
import { Notes, QValue, type SceneProps } from './common';
import './feature-flow.css';

// The search cohort is fixed to the published q < 0.05. Only the validation
// gates are adjustable. checksFor stores (endpoint, rank) for each start.
const [first, , , second] = limits[limits.length - 1];
const common = H3_CANDIDATES.length;
const one = first - common,
  two = second - common,
  neither = features.length - one - two - common;
const checks = [0, 2, 1, 3];
const gates = ['Сдвиг', 'Сдвиг', 'Тренд', 'Тренд'];
const names: Record<string, string> = {
  cnt_prcl_neg: 'Частицы «не» и «ни»',
  cnt_verb_2p: 'Глаголы второго лица',
  cnt_noun_gent: 'Существительные в родительном падеже',
  cnt_noun_inan: 'Неодушевлённые существительные',
  b_impr: 'Императивы по категории слова',
  cnt_verb_impr: 'Императивы по наклонению',
};
const displayName = (row: (typeof H3_CANDIDATES)[number]) => names[row.f] ?? row.label;
const drops = Array.from({ length: features.length }, (_, i) => {
  const bucket = i < common ? 0 : i < common + one ? 1 : i < common + one + two ? 2 : 3;
  const slot = i - [0, common, common + one, common + one + two][bucket];
  const count = [common, one, two, neither][bucket];
  return {
    bucket,
    slot,
    size: Math.sqrt((slot + 0.5) / count),
    phase: slot * 2.399963,
    // A fixed permutation keeps the 22 identified features distributed
    // throughout the starting cloud without changing their identity.
    seed: (i * 89) % features.length,
    pace: ((i * 47) % 103) / 103,
  };
});
const paints = [
  ['#71eed9', '#00a993', '#01685e'],
  ['#a2d9ff', '#4088ff', '#164ead'],
  ['#dbc7ff', '#885af6', '#4830a2'],
  ['#e4eff5', '#a6b9c7', '#7a8d9b'],
  ['#ffd599', '#f59b45', '#ab471a'],
];
const mix = (from: number, to: number, u: number) => from + (to - from) * u;
const gateTimes = [0.376, 0.46, 0.544, 0.628];
// Small variations in velocity keep neighbouring features from moving in lockstep.
const lift = (time: number) => time + 0.08 * Math.sin(Math.PI * time) * Math.sin(2 * Math.PI * time);
function validation(q: number) {
  const rejected = H3_CANDIDATES.map((row) => {
    const values = checksFor(row.f);
    return checks.findIndex((k) => values[k] >= q);
  });
  const remaining = gates.map((_, j) => rejected.filter((i) => i === -1 || i > j).length);
  const confirmed = confirmations(q);
  const sets = [confirmed.filter((r) => r.dir > 0), confirmed.filter((r) => r.dir < 0)];
  return { rejected, remaining, confirmed, sets };
}

function CheckTable({ rows, q }: { rows: typeof H3_CANDIDATES; q: number }) {
  return (
    <table className="checks-table">
      <thead>
        <tr>
          <th scope="col" rowSpan={2}>
            Признак
          </th>
          <th scope="colgroup" colSpan={2}>
            Сдвиг
          </th>
          <th scope="colgroup" colSpan={2}>
            Тренд
          </th>
        </tr>
        <tr>
          {['С 1-го', 'Со 2-го', 'С 1-го', 'Со 2-го'].map((text, i) => (
            <th scope="col" key={i}>
              {text}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const values = checksFor(row.f);
          return (
            <tr key={row.f} data-feature={row.f}>
              <th scope="row">
                <span className={row.dir > 0 ? 'checks-up' : 'checks-down'}>{row.dir > 0 ? '↑' : '↓'}</span>{' '}
                {displayName(row)}
              </th>
              {checks.map((k) => (
                <td key={k} data-pass={values[k] < q} title={'q = ' + String(values[k]).replace('.', ',')}>
                  <QValue q={values[k]} />
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function FeatureFlow({ p, params }: SceneProps) {
  const host = useRef<HTMLDivElement>(null);
  const [[w, h], resize] = useState([960, 360]);
  useEffect(() => {
    const observer = new ResizeObserver(([{ contentRect }]) => {
      if (contentRect.width && contentRect.height) resize([contentRect.width, contentRect.height]);
    });
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, []);
  const q = params.fdrQ,
    threshold = String(q).replace('.', ',');
  const { rejected, remaining, confirmed, sets } = useMemo(() => validation(q), [q]);
  const mobile = w < 655;
  const top = 0.44 * h;
  const scale = Math.min(w / 920, h / 360);
  const showVenn = smoothstep(0.065, 0.145, p) * (1 - smoothstep(0.24, 0.305, p));
  const showCourse = smoothstep(0.29, 0.35, p) * (1 - smoothstep(0.666, 0.725, p));
  const showSummary = smoothstep(0.698, 0.773, p);
  const xGate = (j: number) => w * (0.195 + 0.204 * j);
  const at = p < 0.05 ? 0 : p < 0.245 ? 1 : p < 0.342 ? 2 : p < 0.505 ? 3 : p < 0.683 ? 4 : 5;
  const stepTitle = [
    features.length + ' признаков речи',
    'Два начала одного диалога',
    'Оставляем ' + common + ' общих признака',
    'Сохранился ли сдвиг?',
    'Сохранился ли тренд?',
    'Подтвердились ' + confirmed.length + ' из ' + common,
  ];
  const lineStep = mobile
    ? Math.min(34, h / (confirmed.length + 3.4))
    : Math.min(49, h / (Math.max(...sets.map((s) => s.length)) + 1.55));
  const station = (group: number) => {
    const offset = mobile
      ? (h - lineStep * (confirmed.length + 2.6)) / 2
      : (h - lineStep * (Math.max(...sets.map((s) => s.length)) + 1)) / 2;
    return {
      x: mobile ? Math.max(15, w * 0.054) : w * (group === 0 ? 0.09 : 0.512),
      y: offset + lineStep * (0.5 + (mobile && group ? sets[0].length + 1.6 : 0)),
    };
  };
  const checklist = (
    <>
      <h3>Сколько признаков осталось после каждого условия</h3>
      <div className="feature-checklist">
        {gates.map((name, k) => (
          <div key={k} data-active={p >= gateTimes[k] - 0.012 && p < (gateTimes[k + 1] ?? 0.69) - 0.012}>
            <span>
              {name} {k % 2 ? 'со второго' : 'с первого'} хода
            </span>
            <b>{p >= gateTimes[k] + 0.015 ? remaining[k] : '·'}</b>
          </div>
        ))}
      </div>
    </>
  );
  const notes = [
    'Сравним начало и конец диалога. Каждая капля обозначает один языковой признак.',
    'С первого хода меняются ' +
      first +
      ' признаков, со второго — ' +
      second +
      '. В пересечение вошли ' +
      common +
      '.',
    'Переносим найденные направления на другую половину корпуса. Здесь 8 104 диалога, которые не участвовали в поиске.',
    'На 8 104 диалогах сверяем направление сдвига с результатом поиска. Отдельно сравниваем первый и второй ход с последним.',
    'Теперь учитываем все промежуточные ходы. Знак корреляции Спирмена должен подтвердить направление с обоих начал.',
    'Из ' +
      common +
      ' общих признаков сдвиг подтвердился у ' +
      remaining[1] +
      '. У ' +
      confirmed.length +
      ' совпало и направление тренда. Каждая проверка требует q < ' +
      threshold +
      '.',
  ];
  return (
    <>
      <section className="graphic centered feature-flow">
        <h2 key={at}>{stepTitle[at]}</h2>
        <div
          className="feature-river"
          ref={host}
          style={{
            minHeight: mobile
              ? Math.max(365, (confirmed.length + 3.4) * 26)
              : Math.max(270, (sets[1].length + 1.55) * 28),
          }}
        >
          <svg viewBox={'0 0 ' + w + ' ' + h} aria-hidden="true">
            <defs>
              {paints.map(([glow, mid, edge], i) => (
                <radialGradient id={'flow-ink-' + i} key={i} cx="30%" cy="20%" r="87%">
                  <stop offset="0" stopColor={glow} />
                  <stop offset=".6" stopColor={mid} />
                  <stop offset="1" stopColor={edge} />
                </radialGradient>
              ))}
              <linearGradient id="flow-ribbon">
                <stop stopColor="#4285ff" />
                <stop offset=".48" stopColor="#277ace" />
                <stop offset="1" stopColor="#04a58c" />
              </linearGradient>
            </defs>
            {showVenn > 0 && (
              <g opacity={showVenn}>
                {[1, 2].map((color, i) => (
                  <ellipse
                    key={i}
                    cx={w * (i ? 0.654 : 0.346)}
                    cy={top}
                    rx={w * 0.257}
                    ry={h * 0.331}
                    fill={paints[color][1]}
                    fillOpacity={0.075}
                    stroke={paints[color][1]}
                    strokeOpacity=".58"
                    strokeWidth="1.7"
                  />
                ))}
              </g>
            )}
            {showCourse > 0 && (
              <g opacity={showCourse}>
                {[0, 1, 2].map((k) => {
                  const dy = (k - 1) * h * 0.11;
                  return (
                    <path
                      key={k}
                      d={
                        'M ' +
                        w * 0.065 +
                        ' ' +
                        (h * 0.5 + dy) +
                        ' C ' +
                        w * 0.37 +
                        ' ' +
                        (h * 0.5 - dy * 1.78) +
                        ' ' +
                        w * 0.62 +
                        ' ' +
                        (h * 0.5 + dy * 1.9) +
                        ' ' +
                        w * 0.935 +
                        ' ' +
                        (h * 0.5 - dy)
                      }
                      fill="none"
                      stroke="url(#flow-ribbon)"
                      strokeLinecap="round"
                      strokeOpacity=".065"
                      strokeWidth={h * 0.114}
                    />
                  );
                })}
                {gateTimes.map((when, k) => {
                  const passed = smoothstep(when - 0.026, when + 0.023, p);
                  return (
                    <g key={k}>
                      <rect
                        x={xGate(k) - 9}
                        y={h * 0.207}
                        width={18}
                        height={h * 0.58}
                        rx="9"
                        fill={passed > 0.5 ? '#00a88b' : '#498dee'}
                        opacity={0.08 + 0.22 * Math.sin(passed * Math.PI)}
                      />
                      <line
                        x1={xGate(k)}
                        y1={h * 0.2}
                        x2={xGate(k)}
                        y2={h * 0.8}
                        stroke={passed > 0.5 ? '#00a88b' : '#498dee'}
                        strokeWidth="1.5"
                        strokeDasharray="4 4"
                      />
                    </g>
                  );
                })}
              </g>
            )}
            {drops.map(({ slot, seed, bucket, size, phase, pace }, i) => {
              if (i >= common && p > 0.345) return null;
              const frac = Math.sqrt((seed + 0.5) / features.length);
              const theta = seed * 2.399963 + p * 3.8;
              const originalX = w * 0.5 + Math.cos(theta) * w * 0.274 * frac;
              const originalY = h * 0.5 + Math.sin(theta) * h * 0.433 * frac;
              const split = lift(smoothstep(0.035 + pace * 0.028, 0.153 + pace * 0.018, p));
              const turn = phase + p * 1.3;
              const xSet =
                bucket === 0
                  ? w * (0.5 + 0.081 * size * Math.cos(turn))
                  : bucket === 1
                    ? w * (0.24 + 0.128 * size * Math.cos(turn))
                    : bucket === 2
                      ? w * 0.748
                      : w * (0.51 + 0.016 * slot);
              const ySet =
                bucket === 3
                  ? h * 0.926
                  : top + h * (bucket === 0 ? 0.198 : bucket === 1 ? 0.218 : 0) * size * Math.sin(turn);
              const x = mix(originalX, xSet, split);
              const y = mix(originalY, ySet, split) + Math.sin(Math.PI * split) * Math.sin(seed) * h * 0.095;
              const leave = smoothstep(0.237 + pace * 0.026, 0.31 + pace * 0.025, p);
              const color = split < 0.28 ? 1 : bucket;
              const radius =
                (mobile ? 3.2 : 6.2 * scale) *
                (1 + pace * 0.27) *
                (1 + (bucket === 2 ? 1.38 : bucket === 0 ? 0.27 : 0) * split);
              if (i >= common) {
                const dx = bucket === 1 ? -1 : 1;
                return (
                  <circle
                    key={i}
                    cx={x + dx * w * 0.28 * leave}
                    cy={y + Math.cos(phase) * h * 0.41 * leave}
                    r={radius * (1 - leave)}
                    opacity={1 - leave}
                    fill={'url(#flow-ink-' + color + ')'}
                  />
                );
              }
              const row = H3_CANDIDATES[i];
              const failure = rejected[i];
              const delayed = p + (pace - 0.5) * 0.038;
              const centerTime = failure === -1 ? 0.67 : gateTimes[failure];
              const passedTo = Math.min(centerTime, delayed);
              const along = (passedTo - gateTimes[0]) / 0.084;
              const xFlow = w * Math.max(0.069, 0.195 + 0.204 * along);
              const lane = ((i * 13) % common) / (common - 1) - 0.5;
              const yFlow = h * (0.5 + lane * 0.472 + 0.046 * Math.sin(along * 2.62 + lane * 4.5));
              const enter = lift(smoothstep(0.24 + pace * 0.012, 0.334 + pace * 0.007, p));
              const burst = failure < 0 ? 0 : smoothstep(centerTime, centerTime + 0.062, delayed);
              if (burst >= 1) return null;
              const exitSign = i % 2 === 0 ? 1 : -1;
              const xStart = mix(x, xFlow, enter) + w * (0.031 + 0.12 * pace) * burst;
              const yStart =
                mix(y, yFlow, enter) +
                Math.sin(Math.PI * enter) * h * 0.14 * Math.cos(phase) +
                exitSign * h * 0.42 * burst;
              const group = row.dir > 0 ? 0 : 1;
              const rank = sets[group].findIndex((r) => r.f === row.f);
              const home = station(group);
              const settle =
                failure >= 0 ? 0 : lift(smoothstep(0.675 + pace * 0.024, 0.782 + pace * 0.026, p));
              const xFinal = mix(xStart, home.x, settle);
              const yFinal =
                mix(yStart, home.y + (rank + 1) * lineStep, settle) +
                Math.sin(Math.PI * settle) * h * 0.158 * (group === 0 ? -1 : 1);
              const pigment = burst > 0 ? 3 : settle > 0.2 ? (group === 0 ? 0 : 4) : color;
              const rad =
                mix(mix(radius, mobile ? 4.3 : 6.6 * scale, enter), Math.min(lineStep * 0.244, 10), settle) *
                (1 - burst);
              const tip = group === 0 ? -1 : 1;
              return (
                <g key={row.f} opacity={1 - burst}>
                  {enter > 0.97 && settle < 0.91 && (
                    <path
                      d={
                        'M' +
                        (xFinal - w * 0.065 * (1 - settle) + settle * 8) +
                        ' ' +
                        (yFinal + 4 * Math.cos(phase)) +
                        ' Q' +
                        (xFinal - w * 0.035) +
                        ' ' +
                        yFinal +
                        ' ' +
                        xFinal +
                        ' ' +
                        yFinal
                      }
                      fill="none"
                      stroke={paints[pigment][1]}
                      strokeOpacity={0.18 * (1 - settle)}
                      strokeWidth={rad * 1.5}
                      strokeLinecap="round"
                    />
                  )}
                  <circle cx={xFinal} cy={yFinal} r={rad} fill={'url(#flow-ink-' + pigment + ')'} />
                  {settle > 0.85 && (
                    <path
                      d={
                        'M' +
                        (xFinal - rad * 0.5) +
                        ' ' +
                        yFinal +
                        'l' +
                        rad * 0.5 +
                        ' ' +
                        tip * rad * 0.48 +
                        ' ' +
                        rad * 0.5 +
                        ' ' +
                        -tip * rad * 0.48
                      }
                      stroke="white"
                      fill="none"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                </g>
              );
            })}
          </svg>
          {showVenn > 0 && (
            <div className="feature-sets" style={{ opacity: showVenn }}>
              <div style={{ left: '30%', top: '5%' }}>С 1-го хода · {first}</div>
              <div style={{ left: '70%', top: '5%' }}>Со 2-го хода · {second}</div>
              <b style={{ left: '23%', top: '72%' }}>{one} только с 1-го</b>
              <b style={{ left: '50%', top: '72%' }}>{common} общих</b>
              <b style={{ left: '77%', top: '72%' }}>{two} только со 2-го</b>
              <span style={{ left: '32%', top: '92.6%' }}>Без сдвига · {neither}</span>
            </div>
          )}
          {showCourse > 0 && (
            <div className="feature-gates" style={{ opacity: showCourse }}>
              {gates.map((name, j) => (
                <div
                  key={j}
                  className={p >= gateTimes[j] - 0.012 ? 'measured' : ''}
                  style={{ left: xGate(j) }}
                >
                  <span>
                    {name}
                    <small>{j % 2 ? 'Со 2-го' : 'С 1-го'}</small>
                  </span>
                  <b>{p >= gateTimes[j] + 0.015 ? remaining[j] : '·'}</b>
                </div>
              ))}
            </div>
          )}
          {showSummary > 0 && (
            <div className="feature-winners" style={{ opacity: showSummary }}>
              {sets.map((set, group) => {
                const { x, y } = station(group);
                return (
                  <div className={group ? 'rarer' : 'oftener'} key={group}>
                    <b style={{ top: y, left: x - 6 }}>
                      {group ? '↓ Реже' : '↑ Чаще'} · {set.length}
                    </b>
                    {set.map((r, k) => (
                      <span
                        key={r.f}
                        style={{
                          left: x + Math.min(20, lineStep * 0.49),
                          top: y + (k + 1) * lineStep,
                          opacity: smoothstep(0.74 + 0.007 * k, 0.785 + 0.007 * k, p),
                        }}
                      >
                        {displayName(r)}
                      </span>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <p className="caption" key={'explain' + at}>
          {notes[at]}
        </p>
      </section>
      <Notes
        title={at < 3 ? 'Отбор признаков' : 'Проверка сдвигов'}
        source="Статья · H3 · Таблица 8 · Отложенная половина корпуса"
        tip={
          <>
            <h3>Что значит «подтвердился»</h3>
            <p>
              Сдвиг — знак разницы частот между концом и началом. Для тренда смотрим знак корреляции Спирмена
              между частотой и номером хода в каждом диалоге.
            </p>
            <p>
              Проверяем направление, найденное на поиске, односторонним критерием знаков с поправкой
              Бенджамини — Хохберга. Нули пропускаем.
            </p>
            <p>
              Изменение порога q относится к проверке на отложенных данных. Исходные 22 кандидата отобраны в
              статье при q &lt; 0,05.
            </p>
          </>
        }
      >
        {at < 3 ? (
          <>
            <strong>
              {common} из {features.length}
            </strong>
            <p>
              Для проверки на новых диалогах нужны признаки, у которых сдвиг виден с обоих начал. Пересекаем
              списки из исследования при q &lt; 0,05.
            </p>
            <div className="feature-checklist">
              <div>
                <span>С первого хода</span>
                <b>{first}</b>
              </div>
              <div>
                <span>Со второго хода</span>
                <b>{second}</b>
              </div>
              <div>
                <span>В обоих списках</span>
                <b>{common}</b>
              </div>
            </div>
          </>
        ) : at < 5 ? (
          <>
            <strong>8 104 диалога</strong>
            <p>
              Начинаем с {common} признаков. После каждой проверки оставляем те, у которых q &lt; {threshold}{' '}
              для направления из поисковой выборки.
            </p>
            {checklist}
          </>
        ) : (
          <>
            <strong>
              {confirmed.length} из {common}
            </strong>
            <p>
              В 8 104 новых диалогах проверили направление каждого сдвига. Порог для всех четырёх проверок — q
              &lt; {threshold}.
            </p>
            <div className="checks-totals">
              <b className="checks-up">↑ Чаще · {sets[0].length}</b>
              <b className="checks-down">↓ Реже · {sets[1].length}</b>
            </div>
            <h3>
              {q === 0.05
                ? 'Таблица 8 · Подтверждённые изменения'
                : 'Подтверждённые изменения при выбранном пороге'}
            </h3>
            <p className="checks-description">Значения q для сдвига и тренда с первого и со второго хода.</p>
            {confirmed.length > 0 && <CheckTable rows={sets.flat()} q={q} />}
            {confirmed.length < common && (
              <details className="checks-rejected">
                <summary>Не прошли хотя бы одну проверку · {common - confirmed.length}</summary>
                <p>
                  Стрелка показывает направление, найденное при поиске. Выделены значения q, которые не прошли
                  порог.
                </p>
                <CheckTable rows={H3_CANDIDATES.filter((_, i) => rejected[i] !== -1)} q={q} />
              </details>
            )}

            <details className="checks-rejected">
              <summary>Этапы отбора</summary>
              {checklist}
            </details>
          </>
        )}
      </Notes>
    </>
  );
}
