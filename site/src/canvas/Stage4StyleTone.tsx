import { Transitions } from './ActTransitions';
import { lazy, Suspense, useState } from 'react';
import { Shuffle } from 'lucide-react';
import { H4_DATA } from '../data/researchData';
import tables from '../data/figureTables.json';
import { fmt, smoothstep, clamp, permuteKeepFirst, countAdjacentRepeats } from '../utils/transitions';
import { Bars, Notes, orange, purple, teal, gray, type SceneProps } from './common';
import './h4-steps.css';
import { Rarity } from './Rarity';
import { Score } from './Score';
const Style = lazy(() => import('./Style').then((m) => ({ default: m.Style })));

const labels = [
  'Глаголы 2-го лица',
  'Наречия',
  'Точки',
  '«не» и «ни»',
  'Императивы',
  'Сущ. в род. п.',
  'Неодуш. сущ.',
];
const tones = [teal, purple, '#3c89c9', orange, '#ae5180', gray];
import { Profiles } from './Profiles';
import { sequences } from '../data/results.json';

function Mixing({ p, params, seek }: SceneProps) {
  // Keep turn identities distinct even when adjacent profiles are identical.
  const [manual, setManual] = useState<string[] | null>(null);
  const observed = H4_DATA.observedChain;
  const original = observed.map((_, i) => String(i));
  const orders = manual
    ? [original, manual]
    : [original, Array.from('04123'), Array.from('03142'), Array.from('01324')];
  const tick = clamp((p - 0.015) * 12, 0, orders.length - 1);
  const frame = Math.min(orders.length - 2, Math.floor(tick));
  const t = smoothstep(0.02, 0.82, tick - frame);
  const before = orders[frame],
    after = orders[frame + 1];
  const order = t < 0.5 ? before : after;
  const positions = original.map((id) => before.indexOf(id) * (1 - t) + after.indexOf(id) * t);
  const colors = observed.map((label) => tones[H4_DATA.profiles.findIndex((g) => g.label === label)]);
  const bar = (shuffled: boolean) => {
    const turns = shuffled ? order : original;
    const chain = turns.map((id) => observed[+id]);
    return (
      <div className="h4-chain">
        <div className="h4-axis">
          <b>{shuffled ? 'После перемешивания' : 'Пример · 5 ходов'}</b>
          <span>
            Повторов <b>{countAdjacentRepeats(chain)}</b>
          </span>
        </div>
        <div className="h4-turns">
          {original.map((id, i) => {
            const j = turns.indexOf(id);
            const repeated = j > 0 && chain[j - 1] === chain[j];
            return (
              <div
                key={id}
                data-repeat={repeated}
                style={{
                  left: 20 * (shuffled ? positions[i] : i) + 10 + '%',
                  color: colors[i],
                  transform:
                    'translate(-50%,' +
                    (shuffled ? Math.sin(t * Math.PI) * (after.indexOf(id) - before.indexOf(id)) * 7 : 0) +
                    'px)',
                }}
              >
                <small>
                  Ход {i + 1}
                  {i === 0 ? ' · фикс.' : ''}
                </small>
                <b>{observed[i] === 'Существительные' ? 'Сущ.' : observed[i]}</b>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const names = H4_DATA.profiles.map((row) => row.label);
  const brief = ['Глаг.', 'Сущ.', 'Нар.', 'Точки', '«не»', 'Без'];
  const lookup = sequences.map((rows) => {
    const total = rows.reduce((sum, r) => sum + r.observed, 0);
    const matrix = names.map((_, from) =>
      names.map((_, to) => {
        const { observed, expected, q } = rows.find((r) => r.from === from && r.to === to)!;
        return {
          from,
          to,
          observed,
          q,
          share: (100 * observed) / total,
          base: (100 * expected) / total,
          pass: observed > expected && q < params.fdrQ,
        };
      }),
    );
    const repeats = matrix.map((r, i) => r[i]).sort((a, b) => b.observed - a.observed);
    const sums = repeats.reduce(
      (a, b) => ({ observed: a.observed + b.observed, share: a.share + b.share, base: a.base + b.base }),
      { observed: 0, share: 0, base: 0 },
    );
    return { total, matrix, repeats, sums };
  });
  const passed = lookup[0].matrix.flat().filter((r) => r.pass && lookup[1].matrix[r.from][r.to].pass);
  const repeatCount = passed.filter((r) => r.from === r.to).length;
  const switchCount = passed.length - repeatCount;
  const cuts = [4 / 14, 8 / 14];
  const phase = p < cuts[0] ? 0 : p < cuts[1] ? 1 : 2;
  const opacity =
    phase === 0
      ? 1 - smoothstep(0.259, cuts[0], p)
      : phase === 1
        ? smoothstep(cuts[0], 0.313, p) * (1 - smoothstep(0.549, cuts[1], p))
        : smoothstep(cuts[1], 0.61, p);
  const verdict = (
    <span>
      <b>{repeatCount} из 6</b> повторов и <b>{switchCount} из 30</b> смен значимо чаще фона в обоих отрезках.
    </span>
  );
  return (
    <>
      <div className="graphic h4-story h4-mixing">
        <div className="h4-act-switch">
          {['Перестановки', '36 сочетаний', 'Повторы'].map((title, i) => (
            <button key={title} aria-pressed={phase === i} onClick={() => seek([0.253, 0.545, 1][i])}>
              {title}
            </button>
          ))}
        </div>
        <div className="mix-stage" style={{ opacity }}>
          {phase === 0 && (
            <>
              <div className="h4-ribbons">
                {bar(false)}
                <svg viewBox="0 0 500 60" preserveAspectRatio="none" aria-hidden="true">
                  {positions.map((pos, i) => {
                    const x = 50 + i * 100,
                      y = 50 + pos * 100;
                    return (
                      <path
                        key={i}
                        d={'M' + x + ' 0 C' + x + ' 37 ' + y + ' 23 ' + y + ' 60'}
                        stroke={colors[i]}
                        fill="none"
                        strokeWidth="6"
                        opacity=".45"
                      />
                    );
                  })}
                </svg>
                {bar(true)}
              </div>
              <div className="h4-axis">
                <button
                  onClick={() => {
                    setManual(permuteKeepFirst(original));
                    seek(0, true);
                  }}
                >
                  <Shuffle />
                  Перемешать
                </button>
                <span>Рамка — тот же профиль, что у соседа слева.</span>
              </div>

              <p className="h4-summary">
                Первый ход отрезка всегда остаётся на месте. Если убираем первый ход диалога, фиксируем второй
                и перемешиваем ходы с третьего до конца.
              </p>
            </>
          )}
          {phase === 1 && (
            <>
              <h2>Какой профиль идёт следующим?</h2>
              <div className="mix-matrix">
                <div className="mix-matrix-line">
                  <span>
                    Сейчас ↓ <br />
                    Затем →
                  </span>
                  {names.map((name, i) => (
                    <b key={name}>
                      <span>{name}</span>
                      <small title={name}>{brief[i]}</small>
                    </b>
                  ))}
                </div>
                {names.map((name, from) => (
                  <div className="mix-matrix-line" key={name}>
                    <b>{name}</b>
                    {names.map((next, to) => {
                      const yes = lookup.every((set) => set.matrix[from][to].pass);
                      const fading = smoothstep(0.454 + from * 0.009, 0.504 + from * 0.009, p);
                      return (
                        <div key={next} data-pass={yes} style={{ opacity: yes ? 1 : 1 - 0.68 * fading }}>
                          {lookup.map(({ matrix }, k) => {
                            const r = matrix[from][to],
                              delay = 0.305 + k * 0.075 + from * 0.009 + to * 0.003;
                            const a = smoothstep(delay, delay + 0.045, p);
                            return (
                              <i
                                key={k}
                                title={
                                  name +
                                  ' → ' +
                                  next +
                                  ' · ' +
                                  (k ? 'со 2-го' : 'с 1-го') +
                                  ' · ' +
                                  fmt(r.share, 2) +
                                  ' % при фоне ' +
                                  fmt(r.base, 2) +
                                  ' % · q = ' +
                                  fmt(r.q, 6)
                                }
                                data-pass={r.pass}
                                style={{ transform: 'scale(' + a + ')' }}
                              >
                                {r.pass ? '✓' : '–'}
                              </i>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
              <p className="h4-caption">
                Слева в каждой ячейке — с первого хода, справа — со второго. Галочка означает, что доля выше
                фона и <b>q &lt; {String(params.fdrQ).replace('.', ',')}</b>.
              </p>
              <p className="h4-summary" style={{ opacity: smoothstep(0.41, 0.477, p) }}>
                {verdict}
              </p>
            </>
          )}
          {phase === 2 && (
            <>
              <h2>Как часто повторяется профиль реплики?</h2>
              <div className="mix-legend">
                <span>Фон после перемешивания</span>
                <span>В диалогах</span>
              </div>
              <div className="mix-plots">
                {lookup.map(({ total, repeats, sums }, k) => (
                  <section key={k}>
                    <h3>
                      {k ? 'Со второго' : 'С первого'} хода · {fmt(total)} пар
                    </h3>
                    {repeats.map(({ from, share, base, observed, q }, i) => {
                      const delay = 0.605 + k * 0.065 + i * 0.032;
                      const a = smoothstep(delay, delay + 0.125, p);
                      return (
                        <div
                          className="mix-line"
                          key={from}
                          title={
                            names[from] + ' · ' + fmt(observed) + ' из ' + fmt(total) + ' · q = ' + fmt(q, 6)
                          }
                        >
                          <span>{names[from]}</span>
                          <div className="mix-track">
                            <i className="mix-base" style={{ left: base * 6.25 + '%' }}>
                              <span>{fmt(base, 2)}%</span>
                            </i>
                            <i
                              className="mix-link"
                              style={{ left: base * 6.25 + '%', width: (share - base) * 6.25 * a + '%' }}
                            />
                            <i
                              className="mix-observed"
                              style={{ left: (base + (share - base) * a) * 6.25 + '%', opacity: a }}
                            >
                              <span>{fmt(share, 2)}%</span>
                            </i>
                          </div>
                        </div>
                      );
                    })}
                    <div className="mix-ticks">
                      {[0, 4, 8, 12, 16].map((v) => (
                        <span key={v}>{v}%</span>
                      ))}
                    </div>
                    <p className="mix-total">
                      {fmt(sums.observed)} повторов · <b>{fmt(sums.share, 2)} %</b> при фоне{' '}
                      {fmt(sums.base, 2)} %
                    </p>
                  </section>
                ))}
              </div>
              <p className="h4-summary" style={{ opacity: smoothstep(0.785, 0.9, p) }}>
                {verdict} <br />
                Для каждого повтора в обоих отрезках q = {fmt(lookup[0].repeats[0].q, 6)}.
              </p>
            </>
          )}
        </div>
      </div>
      <Notes
        title="Порядок ходов внутри диалога"
        tip="Оставляем первый ход на месте, остальные перемешиваем внутри диалога. Для всей матрицы сравниваем χ² Пирсона с его значениями в перестановках. Для каждой пары считаем двустороннее p и применяем поправку Бенджамини — Хохберга. Ищем превышение фона в обоих отрезках."
        source="Таблица 10 · Повторы профилей"
      >
        <strong>{fmt(H4_DATA.dialogsFull5)} диалога</strong>
        <p>
          В каждом не менее пяти ходов. Считаем долю от всех соседних пар. Для фона фиксируем первый ход
          каждого отрезка и перемешиваем только продолжение в этом же диалоге.
        </p>
        {lookup.map(({ total, repeats, sums }, k) => (
          <div key={k}>
            <h3>
              {k ? 'Со второго' : 'С первого'} хода · {fmt(total)} пар
            </h3>
            <table className="h4-qs mix-table">
              <thead>
                <tr>
                  <th>Профиль</th>
                  <th>Число</th>
                  <th>Доля, %</th>
                  <th>Фон, %</th>
                </tr>
              </thead>
              <tbody>
                {[...repeats, sums].map(({ observed, share, base }, i) => (
                  <tr key={i}>
                    <td>{i < 6 ? names[repeats[i].from] : 'Всего'}</td>
                    <td>{fmt(observed)}</td>
                    <td>{fmt(share, 2)}</td>
                    <td>{fmt(base, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
        <p>
          В статье 9 999 перестановок. При B = {fmt(params.permutations)} минимальное p перестановки равно 1 /{' '}
          {fmt(params.permutations + 1)}.
        </p>
      </Notes>
    </>
  );
}

function Intent({ p, seek }: SceneProps) {
  return (
    <>
      <div className="graphic h4-story h4-intent">
        <div className="eyebrow">Найдите команду · примеры из инструкции агенту</div>
        {['Постарайся найти…', 'Дай краткий ответ…'].map((s, i) => {
          const reveal = smoothstep(0.29 + i * 0.11, 0.43 + i * 0.11, p);
          const color = i ? '#ae5417' : teal;
          return (
            <button key={s} onClick={() => seek(1)}>
              <span>
                «
                <b style={{ backgroundSize: smoothstep(0.02, 0.24, p) * 100 + '% 34%' }}>{s.split(' ')[0]}</b>{' '}
                {s.slice(s.indexOf(' ') + 1)}»
              </span>
              <svg viewBox="0 0 240 20" preserveAspectRatio="none" aria-hidden="true">
                <path
                  d="M 0 10 H 232 L 222 3 M 232 10 L 222 17"
                  fill="none"
                  pathLength="1"
                  stroke={color}
                  strokeWidth="2"
                  strokeDasharray="1"
                  strokeDashoffset={1 - reveal}
                />
              </svg>
              <strong
                style={{ color, opacity: reveal, transform: 'translateX(' + (reveal - 1) * 12 + 'px)' }}
              >
                {i ? 'Команда' : 'Просьба'}
              </strong>
            </button>
          );
        })}
        <p className="h4-summary" style={{ opacity: smoothstep(0.43, 0.58, p) }}>
          Оба глагола стоят в повелительном наклонении. В инструкции для GPT-6 первый пример отнесён к
          просьбам, второй — к командам.
        </p>
        <p className="h4-summary" style={{ opacity: smoothstep(0.62, 0.78, p) }}>
          <b>Независимой ручной проверки этих меток не было.</b> По ним можно показать ход проверки. Для
          вывода о вежливости этого недостаточно.
        </p>
      </div>
      <Notes
        title="От формы к намерению"
        source="H4 · Инструкция агенту"
        tip="Форма глагола сама по себе не определяет, просьба перед нами или команда. Агент получил примеры явных просьб и команд, а также мог выбрать другой речевой акт."
      >
        <strong>2 императива</strong>
        <p>Одинаковая грамматическая форма получила разные метки в инструкции.</p>
        <Bars
          rows={[
            ['Просьба', 1, teal],
            ['Команда', 1, orange],
          ]}
          progress={smoothstep(0.4, 0.62, p)}
        />
        <p>
          Ручная проверка чистоты корпуса относится к разметке речи пользователя. Независимой ручной разметки
          тона в работе нет.
        </p>
      </Notes>
    </>
  );
}

// Fig. 6 uses Matplotlib's 256-bin RdBu scale, with fixed limits −1 and 1.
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
function toneColor(rho: number) {
  const x = (Math.min(255, Math.floor((1 + rho) * 128)) / 255) * 10;
  const index = Math.min(9, Math.floor(x));
  return 'color-mix(in srgb,' + rdBu[index + 1] + ' ' + (x - index) * 100 + '%,' + rdBu[index] + ')';
}
const toneRows = [0, 4, 5, 6, 1, 2, 3].map((i, row) => {
  const feature = tables[6][i + 1][1];
  const cells = ['Просьба', 'Команда', 'Просьба', 'Команда', 'Сравнение', 'Сравнение'].map((kind, j) => {
    const start = [1, 1, 2, 2, 1, 2][j];
    const [, , , n, rho, q] = tables[6].find((r) => +r[0] === start && r[1] === feature && r[2] === kind)!;
    return { start, kind, n: +n, rho: +rho, q: +q, color: toneColor(+rho) };
  });
  const name = i === 3 ? 'Частицы «не» и «ни»' : feature[0].toUpperCase() + feature.slice(1);
  return {
    label: labels[i],
    name,
    cells,
    pair: cells.slice(4),
    group: row < 2 ? '#00746e' : row < 4 ? '#764089' : '#465e6b',
  };
});

function Tone({ p, params }: SceneProps) {
  const threshold = params.fdrQ;
  const rows = toneRows.map((row) => ({
    ...row,
    pass: row.pair.every((r) => r.q < threshold) && row.pair[0].rho * row.pair[1].rho > 0,
  }));
  const passed = rows.filter((row) => row.pass).length;
  const thresholdLabel = String(threshold).replace('.', ',');
  const qLabel = (q: number) =>
    q === 0 ? '≈ 0' : q < 0.001 ? q.toExponential(2).replace('.', ',') : fmt(q, 4);
  return (
    <>
      <div className="graphic h4-story h4-tone">
        <div className="h4-tone-map">
          <div className="h4-tone-grid h4-tone-groups">
            <span />
            <b>С первого хода</b>
            <b>Со второго хода</b>
            <b>Прямое сравнение</b>
          </div>
          <div className="h4-tone-grid h4-tone-labels">
            <span />
            {[0, 1].map((i) => (
              <div key={i}>
                <span>Просьба</span>
                <span>Команда</span>
              </div>
            ))}
            <div>
              <span>С 1-го</span>
              <span>Со 2-го</span>
            </div>
          </div>
          {rows.map(({ label, name, cells, group }, i) => (
            <div key={label} className="h4-tone-grid h4-tone-data">
              <div className="h4-tone-title" style={{ borderLeftColor: group }}>
                <span>{name}</span>
                <small>{label}</small>
              </div>
              {[0, 1, 2].map((col) => (
                <div key={col}>
                  {cells.slice(2 * col, 2 * col + 2).map(({ kind, start, rho, color, q, n }, j) => {
                    const delay = 0.025 + col * 0.195 + i * 0.023 + j * 0.055;
                    const a = smoothstep(delay, delay + 0.115, p);
                    const significant = smoothstep(delay + 0.093, delay + 0.171, p);
                    const detail =
                      name +
                      ' · ' +
                      kind +
                      ' · ' +
                      (start === 1 ? 'с 1-го' : 'со 2-го') +
                      ' хода · ' +
                      fmt(n) +
                      ' диалогов · ρ = ' +
                      fmt(rho, 4) +
                      ' · q = ' +
                      qLabel(q);
                    return (
                      <span
                        className="h4-tone-cell"
                        key={j}
                        title={detail}
                        aria-label={detail}
                        style={{
                          background: color,
                          color: Math.abs(rho) > 0.52 ? 'white' : '#162e3e',
                          opacity: a,
                          transform: 'scale(' + (0.82 + 0.18 * a) + ')',
                        }}
                      >
                        {fmt(rho, 2).replace('-', '−')}
                        {q < threshold && <sup style={{ opacity: significant }}>*</sup>}
                      </span>
                    );
                  })}
                </div>
              ))}
            </div>
          ))}
        </div>
        <div className="h4-tone-legend">
          <span>Средняя ρ</span>
          <span>−1</span>
          <i style={{ background: 'linear-gradient(90deg,' + rdBu.join(',') + ')' }} />
          <span>1</span>
          <span>* q &lt; {thresholdLabel}</span>
        </div>
        <div className="h4-interpret">
          <strong style={{ opacity: smoothstep(0.72, 0.82, p) }}>{passed} из 7</strong>
          <p>
            {p < 0.46
              ? 'В каждом диалоге сопоставляем частоту признака с наличием одной метки. Левые четыре столбца показывают средние связи.'
              : threshold === 0.05
                ? 'В обоих отрезках наречия чаще встречаются в просьбах. Императивы, глаголы второго лица и неодушевлённые существительные — в командах.'
                : 'Здесь считаем признаки, у которых знак связи совпадает и оба значения q ниже выбранного порога.'}
          </p>
        </div>
        <p className="h4-caption">
          {p < 0.78 ? (
            <>
              <b>t = средняя ρ / стандартная ошибка.</b> Проверяем отличие от нуля с учётом разброса между
              диалогами.
            </>
          ) : (
            <>
              <b>Просьб всего 6,23 % ходов.</b> Сравнить их с командами можно лишь в 612 из 5 964 диалогов с
              первого хода. По этим данным объяснить общие изменения речи переходом к командам нельзя.
            </>
          )}
        </p>
      </div>
      <Notes
        title="Прямое сравнение с нулём"
        tip="Требуются минимум три хода с однозначной меткой, среди них хотя бы одна просьба и одна команда. В каждом диалоге считаем ρ Спирмена. Двусторонний t-критерий Стьюдента проверяет, отличается ли средняя ρ от нуля. Буква t в L(t) обозначала позицию в тексте."
        source="Таблица 11 · Рисунок 6"
      >
        <strong>{passed} из 7 признаков</strong>
        <p>
          С 1-го хода просьб 6,23 %, команд 43,35 %. Со 2-го — 5,93 % и 42,78 %. Поэтому для сравнения
          подходят лишь 612 и 470 диалогов из 5 964.
        </p>
        <p>
          В статье в прямом сравнении с просьбами связаны наречия. С командами — глаголы второго лица,
          императивы и неодушевлённые существительные.
        </p>
        <h3>q после поправки Бенджамини — Хохберга</h3>
        <table className="h4-qs">
          <thead>
            <tr>
              <th>Признак</th>
              <th>С 1-го</th>
              <th>Со 2-го</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ label, pair, pass }) => (
              <tr key={label} data-pass={pass}>
                <td>{label}</td>
                {pair.map((r) => (
                  <td key={r.start}>{qLabel(r.q)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          Поправка охватывает семь признаков, три сравнения и оба начала. Без звёздочки показаны результаты с
          q ≥ {thresholdLabel}. Без независимой ручной проверки меток нельзя оценить, как точно L(t)
          распознаёт просьбы и команды.
        </p>
      </Notes>
    </>
  );
}
export function Stage4StyleTone(props: SceneProps) {
  const Component =
    {
      profiles: Profiles,
      rarity: Rarity,
      shuffle: Mixing,
      intent: Intent,
      transitions: Transitions,
      score: Score,
      tone: Tone,
    }[props.id] ?? Style;
  return (
    <Suspense fallback={<div className="graphic" />}>
      <Component {...props} />
    </Suspense>
  );
}
