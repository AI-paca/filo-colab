import { useEffect, useRef, useState } from 'react';
import {
  coverage,
  expectedCount,
  fictionGains,
  pearsonChi2,
  samples,
  significantStyles,
  styles,
  styleIndex,
  type StyleDots,
} from '../utils/styleMap';
import { ExampleMap, Plot } from './OrbitMap';
import { approach, paired } from '../data/results.json';
import { switchExample as example, crossing } from '../data/styleDistances.json';
import { fmt, smoothstep } from '../utils/transitions';
import { Bars, Notes, Switch, orange, teal, type SceneProps } from './common';
import './style5.css';

function referenceComparison(dots: StyleDots) {
  return { dots, n: dots.length, fixed: coverage(0, dots)[5], matched: coverage(1, dots)[5] };
}
const allReplies = referenceComparison(samples[0].dots);
const fictionReplies = referenceComparison(fictionGains);
const fiction = approach[0].ref_fiction;
const fictionInside = fictionReplies.n - fictionReplies.matched;
const fictionNearest = fictionGains.filter((d) => d.end === d.gain).length;
const background = expectedCount(fiction);
const qValue = (q: number) => (q < 0.001 ? 'q < 0,001' : 'q = ' + fmt(q, 3));
const countLabel = (count: number) => fmt(count, Number(!Number.isInteger(count)));

// A manual switch interrupts playback and travels through the same intermediate
// frames as the original animation, including when the direction is reversed.
function useTransitionTo(p: number, seek: SceneProps['seek']) {
  const frame = useRef(0);
  const [motion, setMotion] = useState<{ to: number; at: number } | null>(null);
  const current = motion?.to === p ? motion.at : p;
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const transition = (to: number, from = current, duration = 1350) => {
    cancelAnimationFrame(frame.current);
    seek(to);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || Math.abs(from - to) < 0.005) {
      setMotion(null);
      return;
    }
    const started = performance.now();
    const draw = (now: number) => {
      const u = Math.max(0, (now - started) / duration);
      if (u >= 1) {
        setMotion(null);
        return;
      }
      setMotion({ to, at: from + (to - from) * u });
      frame.current = requestAnimationFrame(draw);
    };
    draw(started);
  };
  return [current, transition] as const;
}

function MapMethod() {
  return (
    <>
      <p>
        На схеме «По кругу» планета обозначает стиль. Точки сгруппированы у ближайшего центра по L₁.
        Расположение самих планет условное. Расстояния между ними не показывают сходство стилей.
      </p>
      <p>
        Делим каждое из пяти расстояний на соответствующую границу. Для положения точки берём наименьшее
        отношение. Чем оно меньше, тем ближе точка к планете. Если все пять отношений больше единицы, точка за
        кольцом. Угол помогает различить точки. Крупнее показаны совпавшие позиции.
      </p>
      <p>
        «Проекция расстояний» показывает те же реплики и центры на общей плоскости. Многомерное шкалирование
        приближённо передаёт расстояния L₁ между ними. Выводы рассчитаны по исходным частотам всех 13 групп
        частей речи.
      </p>
    </>
  );
}

function Findings({
  threshold,
  focused,
  toggle,
}: {
  threshold: number;
  focused: boolean;
  toggle: () => void;
}) {
  const { n, fixed, matched } = focused ? fictionReplies : allReplies;
  return (
    <div className="h5-findings">
      <div>
        <h3>{focused ? 'За границами пяти стилей в этой группе' : 'За границами пяти стилей'}</h3>
        {(
          [
            ['Эталон в 50 слов', fixed],
            ['Равная длина', matched],
          ] as const
        ).map(([label, value]) => (
          <div className="h5-count" key={label}>
            <span>{label}</span>
            <div>
              <i style={{ width: (100 * value) / n + '%' }} />
            </div>
            <b>{fmt(value)}</b>
            <strong>{fmt((100 * value) / n, 1)} %</strong>
          </div>
        ))}
        <p>
          <b>
            {focused
              ? `При равной длине в границы хотя бы одного стиля попали ${matched ? fmt(n - matched) : 'все ' + fmt(n)} реплик.`
              : 'Оснований выделять особый стиль промтов нет.'}
          </b>
        </p>
      </div>
      <div>
        <h3>Сближение с художественным стилем</h3>
        <p>
          Сравним первый и последний ходы. В скольких диалогах расстояние до этого стиля сократилось сильнее
          всего?
        </p>
        <div className="h5-observed">
          <span>
            <b>{fmt(fiction.count)}</b>Из {fmt(fiction.n)} диалогов
          </span>
          <span>
            <b>{countLabel(background)}</b>При случайном порядке
          </span>
          <span>
            <b>
              {fiction.count > background ? '+' : ''}
              {countLabel(fiction.count - background)}
            </b>
            Разница
          </span>
        </div>
        <p>
          <b>Различие статистически {fiction.q < threshold ? 'значимо' : 'незначимо'}</b>{' '}
          <span>({qValue(fiction.q)}).</span>
        </p>
        <button type="button" className="h5-filter" onClick={toggle} aria-pressed={focused}>
          {focused
            ? `Вернуть все ${fmt(allReplies.n)} реплики`
            : `Показать эти ${fmt(fiction.count)} реплик на карте`}
        </button>
      </div>
    </div>
  );
}

function Boundary(props: SceneProps) {
  const [p, transition] = useTransitionTo(props.p, props.seek);
  const t = smoothstep(0.23, 0.8, p);
  const [focused, setFocused] = useState(false);
  const { dots, n, fixed, matched } = focused ? fictionReplies : allReplies;
  const counts = coverage(t, dots);
  const outside = counts[5];
  const phase = t === 0 ? 0 : t === 1 ? 1 : -1;
  return (
    <>
      <section className="graphic space approach">
        <div className="approach-controls boundary-control">
          <Switch
            values={['Эталон в 50 слов', 'По длине реплики']}
            selected={phase}
            change={(v) => transition(v ? 0.86 : 0.16)}
          />
          <span>
            <b>{fmt(outside)}</b> из {fmt(n)} вне всех пяти стилей
          </span>
        </div>
        <div className="style-legend">
          <span className="outer-key">Вне пяти стилей</span>
          <span>Цвет остальных точек — ближайший стиль</span>
        </div>
        <div className="style-map" data-sample="boundary">
          <Plot p={p} mode="boundary" outside={outside} dots={dots} />
          <Findings threshold={props.params.fdrQ} focused={focused} toggle={() => setFocused(!focused)} />
        </div>
        <div className="caption">
          {phase === 0 ? (
            <>
              В короткой реплике одно слово сильно меняет долю части речи. Сравним те же реплики с образцами
              той же длины.
            </>
          ) : phase === 1 ? (
            focused ? (
              <>
                Во всех {fmt(fiction.count)} диалогах речь сильнее всего приблизилась к художественному стилю.{' '}
                <b>Ближайшим в конце он был в {fmt(fictionNearest)} из них.</b>
              </>
            ) : (
              <>
                <b>
                  {fictionInside === fiction.count
                    ? `Во всех ${fmt(fictionInside)} диалогах`
                    : `В ${fmt(fictionInside)} из ${fmt(fiction.count)} диалогов`}
                </b>{' '}
                с наибольшим сближением с художественным стилем последняя реплика попала в границы хотя бы
                одного из пяти стилей.
              </>
            )
          ) : (
            <>
              Меняем только длину образцов. Точка меняет цвет, когда реплика попадает в область хотя бы одного
              стиля.
            </>
          )}
        </div>
      </section>
      <Notes
        title="Границы пяти стилей"
        source="Статья · H5 · Таблица 12. Для примера на карте отобраны диалоги с наибольшим сближением с художественным стилем."
        tip={
          <>
            <h3>Как построена карта</h3>
            <p>
              Центр каждого стиля задают средние доли 13 групп частей речи. Манхэттенское расстояние L₁ —
              сумма абсолютных разностей этих долей между репликой и центром.
            </p>
            <MapMethod />
            <p>
              Граница стиля — 95-й процентиль расстояний до его центра. Красным отмечены реплики, у которых
              все пять расстояний больше соответствующих радиусов. Остальные окрашены по ближайшему центру в
              исходных 13 измерениях.
            </p>
            <p>
              В промежуточных кадрах плавно меняем отношение расстояния к радиусу между двумя замерами.
              Отдельную кластеризацию оставшихся точек в статье не проводили.
            </p>
          </>
        }
      >
        <strong>{phase < 0 ? '…' : fmt(outside)}</strong>
        <p>{phase < 0 ? 'Переход между замерами' : 'реплик вне всех пяти стилей'}</p>
        <Bars
          rows={[
            ['По 50 слов', fixed, orange],
            ['Равная длина', matched, teal],
          ]}
          max={n}
        />
        <h3>Как считали сближения</h3>
        <p>
          В {fmt(fiction.count)} парах манхэттенское расстояние до художественного стиля сократилось сильнее
          всего. При обратном порядке таких пар {fmt(fiction.reverse)}. При случайном порядке ожидаем в
          среднем {countLabel(background)}. Точный двусторонний парный критерий с поправкой Бенджамини —
          Хохберга даёт {qValue(fiction.q)}.
        </p>
        <h3>В границах хотя бы одного стиля</h3>
        <p>Распределение по ближайшему центру при выбранной длине эталона.</p>
        <Bars
          rows={styleIndex.map((i) => [
            styles[i][1],
            counts[i],
            styles[i][2],
            fmt(counts[i]) + ' · ' + fmt((100 * counts[i]) / n, 1) + ' %',
          ])}
          max={n}
        />
        <h3>Ближайший центр по L₁ для {fmt(n)} реплик</h3>
        <Bars
          rows={styleIndex.map((i) => [styles[i][1], dots.filter((d) => d.end === i).length, styles[i][2]])}
          max={n}
        />
      </Notes>
    </>
  );
}

const percent = (n: number) => fmt(100 * n, 2) + ' %';
const signed = (n: number) => (n > 0 ? '+' : '') + fmt(n, 2).replace('-', '−');
const difference = ({ observed, background }: { observed: number; background: number }) =>
  (observed - background) * 100;

const commonN = paired.ref_business.n;
const rows = [0, 2, 1, 4, 3].map((i) => styles[i]); // Same order as the article.
// Use ±3 percentage points for full-sample estimates and paired intervals.
const widthPct = (delta: number) => (delta * 100) / 6;
const locationPct = (delta: number) => 50 + widthPct(delta) + '%';

function comparisonFrame(p: number) {
  const shift = smoothstep(0.24, 0.39, p);
  const check = smoothstep(0.59, 0.7, p);
  const stage = check >= 0.5 ? 2 : shift >= 0.5 ? 1 : 0;
  return { p, shift, check, stage };
}

function SampleComparison({
  frame,
  threshold,
}: {
  frame: ReturnType<typeof comparisonFrame>;
  threshold: number;
}) {
  const { p, shift, check, stage } = frame;
  const counts = significantStyles(threshold);
  return (
    <div className="h5-compare" data-stage={['first', 'second', 'paired'][stage]}>
      <div className="h5-labels">
        <div className="h5-colhead">
          <b>Стиль</b>
          <span>
            Отклонение, п. п.
            <br />
            Число диалогов
          </span>
        </div>
        {rows.map(([key, label, color]) => (
          <strong key={key}>
            <i style={{ backgroundColor: color }} />
            {label}
          </strong>
        ))}
      </div>
      {approach.map((sample, j) => (
        <div key={j} className="h5-sample" data-start={j + 1}>
          <div className="h5-colhead">
            <b>{j ? 'Со 2-го хода' : 'С 1-го хода'}</b>
            <span>{fmt(sample.ref_business.n)} диалогов</span>
            <strong>{counts[j] ? `Значимо для ${counts[j]} из 5` : 'Нет значимых отличий'}</strong>
          </div>
          {rows.map(([key, label, color]) => {
            const d = sample[key],
              value = difference(d),
              hit = d.q < threshold;
            const amount = j ? shift : smoothstep(0, 0.13, p);
            const expected = expectedCount(d);
            return (
              <div
                key={key}
                className="h5-estimate"
                data-significant={hit}
                data-count={d.count}
                title={
                  label +
                  ' · ' +
                  percent(d.observed) +
                  ' при фоне ' +
                  percent(d.background) +
                  ' · ' +
                  qValue(d.q)
                }
              >
                <div className="h5-axis" aria-hidden="true">
                  <i
                    style={{
                      left: locationPct(Math.min(0, value) * amount),
                      width: widthPct(Math.abs(value) * amount) + '%',
                      backgroundColor: hit ? color : undefined,
                    }}
                  />
                  <b style={{ left: locationPct(value), backgroundColor: hit ? color : undefined }} />
                </div>
                <span>{signed(value)}</span>
                <small>
                  {fmt(d.count)} против {countLabel(expected)}
                </small>
              </div>
            );
          })}
        </div>
      ))}
      <div className="h5-detail">
        {check < 1 && (
          <div className="h5-cloud" style={{ opacity: 1 - smoothstep(0, 0.57, check) }} inert={check > 0.5}>
            <Plot mode="all" p={0} second={shift >= 0.5} blend={shift} />
          </div>
        )}
        {check > 0 && (
          <div className="h5-paired" style={{ opacity: smoothstep(0.45, 1, check) }}>
            <div className="h5-colhead">
              <b>{fmt(commonN)} общих диалогов</b>
              <span>Оба отклонения считаем заново</span>
              <span>Со 2-го минус с 1-го, п. п. · 95% ДИ</span>
            </div>
            {rows.map(([key, label, color]) => {
              const d = paired[key];
              const span = smoothstep(0.66, 0.8, p);
              return (
                <div
                  className="h5-estimate"
                  key={key}
                  title={
                    label +
                    ' · ' +
                    signed(d.second_delta_pp) +
                    ' − (' +
                    signed(d.first_delta_pp) +
                    ') ≈ ' +
                    signed(d.difference_pp) +
                    ' п. п.'
                  }
                >
                  <strong>
                    <i style={{ backgroundColor: color }} />
                    {label}
                  </strong>
                  <div className="h5-axis" aria-hidden="true">
                    <i
                      style={{
                        left: locationPct(d.difference_pp + (d.ci_low_pp - d.difference_pp) * span),
                        width: widthPct((d.ci_high_pp - d.ci_low_pp) * span) + '%',
                      }}
                    />
                    <b style={{ left: locationPct(d.difference_pp) }} />
                  </div>
                  <span>
                    {signed(d.difference_pp)}
                    <small>
                      {signed(d.ci_low_pp)} … {signed(d.ci_high_pp)}
                    </small>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function SampleDetails({ index, threshold }: { index: number; threshold: number }) {
  const current = approach[index];
  const sample = current.ref_business.n;
  const { matrix, switched } = samples[index];
  const count = sample - current.tie.count - current.no_approach.count;
  return (
    <>
      <h3>
        {index ? 'Со второго' : 'С первого'} хода · {fmt(sample)} диалогов
      </h3>
      <table className="paired-details">
        <thead>
          <tr>
            <th>Стиль</th>
            <th>Фон</th>
            <th>Доля</th>
            <th>Δ, п. п.</th>
            <th>q</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([key, label]) => {
            const d = current[key];
            return (
              <tr key={key} className={d.q < threshold ? 'style-hit' : ''}>
                <td>{label}</td>
                <td>{percent(d.background)}</td>
                <td>{percent(d.observed)}</td>
                <td>{signed(difference(d))}</td>
                <td>{d.q < 0.001 ? '< 0,001' : fmt(d.q, 3)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p>
        Один стиль лидирует в {fmt(count)} парах. Без сближения — {fmt(current.no_approach.count)}, с равным
        результатом — {fmt(current.tie.count)}. В знаменателе все {fmt(sample)} пар.
      </p>
      <details>
        <summary>
          Смена ближайшего стиля · {fmt(switched)} из {fmt(sample)}
        </summary>
        <p>
          Строка — ближайший стиль в начале, столбец — в конце. В {fmt(samples[index].switchedInside)} из{' '}
          {fmt(switched)} диалогов со сменой ближайшего стиля последняя реплика попала в границы хотя бы
          одного из пяти стилей.{' '}
          {index === 0 && (
            <>
              Проверка независимости ближайших стилей первого и последнего ходов даёт χ² Пирсона ={' '}
              {fmt(pearsonChi2(matrix), 2)}.{' '}
            </>
          )}
          Значения q над таблицей относятся к частоте сближения со стилем. Смену ближайшего стиля считаем
          отдельно.
        </p>
        <table className="paired-details transition-grid">
          <thead>
            <tr>
              <th>Из / в</th>
              {styleIndex.map((i) => (
                <th key={i}>{styles[i][1][0]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {styleIndex.map((i) => (
              <tr key={i}>
                <td>{styles[i][1]}</td>
                {styleIndex.map((j) => (
                  <td key={j}>{fmt(matrix[i][j])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

function StyleApproach(props: SceneProps) {
  const { params } = props;
  const [p, transition] = useTransitionTo(props.p, props.seek);
  const [all, setAll] = useState(true);
  const second = p >= 0.238;
  const counts = significantStyles(params.fdrQ);
  const threshold = String(params.fdrQ).replace('.', ',');
  const business = approach[0].ref_business;
  const frame = comparisonFrame(p);
  const { stage } = frame;
  return (
    <>
      <section className="graphic centered approach">
        <div className="approach-controls">
          <Switch
            values={['Вся выборка', 'Один диалог']}
            selected={all ? 0 : 1}
            change={(i) => {
              setAll(!i);
              if (i) transition(0.19, 0, 1800);
              else {
                const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
                props.seek(reduce ? 1 : 0, !reduce);
              }
            }}
          />
          {all ? (
            <Switch
              values={['Карта с 1-го', 'Карта со 2-го', fmt(commonN) + ' общих']}
              selected={stage}
              change={(i) => transition([0.18, 0.47, 0.88][i], p, 800)}
            />
          ) : (
            <>
              <span>Три реплики по {example.words} слова</span>
              <Switch
                values={['С 1-го хода', 'Со 2-го хода']}
                selected={+second}
                change={(i) => transition(i ? 0.345 : 0.19, i ? p : 0)}
              />
            </>
          )}
        </div>
        {all ? (
          <>
            <SampleComparison frame={frame} threshold={params.fdrQ} />
            <div className="h5-key">
              {stage === 2 ? (
                <>
                  <span>Для двух выборок 0 — совпадение с фоном</span>
                  <span>Для общих диалогов 0 — нет разницы</span>
                </>
              ) : (
                <>
                  <span>− реже ожидаемого</span>
                  <span>+ чаще ожидаемого</span>
                  <span>Цветом выделены значимые отклонения от фона (q &lt; {threshold})</span>
                </>
              )}
            </div>
            <div className="caption" aria-live="polite">
              {stage === 2 ? (
                <>
                  <b>
                    Значимые отклонения от фона с первого хода — {counts[0]} из 5, со второго — {counts[1]} из
                    5.
                  </b>{' '}
                  На общих диалогах разница не подтвердилась. Все пять 95%-х доверительных интервалов включают
                  ноль.
                </>
              ) : stage === 1 ? (
                <>
                  <b>Со второго хода значимых отличий от фона нет.</b> Но состав выборки изменился. Что
                  получится, если оставить только общие диалоги?
                </>
              ) : (
                <>
                  <b>
                    С первого хода речь чаще ожидаемого сближается с художественным и разговорным стилями,
                  </b>{' '}
                  реже — с деловым и публицистическим.
                </>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="style-legend">
              <span className="trajectory-legend">
                {second ? (
                  'Второй и последний запросы совпадают на карте.'
                ) : (
                  <>
                    Первый запрос <i aria-hidden="true" /> Последний запрос
                  </>
                )}
              </span>
            </div>
            <ExampleMap p={p} second={second} />
            <div className="caption" aria-live="polite">
              {!second ? (
                <>
                  <b>Сначала ближе всего художественный стиль, в конце — деловой.</b> Расстояние до делового
                  центра сократилось с {fmt(example.ref_business[0], 2)} до {fmt(example.ref_business[2], 2)}.
                  В этом диалоге это наибольшее сближение.
                </>
              ) : (
                <>
                  <b>Второй и последний ходы совпали по всем 13 частотам.</b> У обоих ближайший стиль деловой.
                  Если начать со второго хода, сдвига в этом диалоге нет.
                </>
              )}
            </div>
          </>
        )}
      </section>
      <Notes
        title="К какому стилю приблизилась речь"
        source="Статья · Таблица 12 и рисунок 7 · Блокнот · Рисунок 14"
        tip={
          <>
            <h3>Ближайший стиль и наибольшее сближение</h3>
            <p>
              Эти результаты могут различаться. В другом диалоге по шесть слов в каждом ходе. В конце ближе
              всего публицистический центр (L₁ = {fmt(crossing.ref_journalism[2], 3)}), но сильнее всего
              сократилось расстояние до научного (на{' '}
              {fmt(crossing.ref_science[0] - crossing.ref_science[2], 3)}).
            </p>
            <p>Оба примера выбраны из {paired.ref_business.n} общих диалогов для объяснения метода.</p>
            <h3>Почему две выборки</h3>
            <p>
              Берём пары одной длины от 3 до 50 слов. Равенство длин первого и последнего ходов не гарантирует
              равенства длин второго и последнего. Поэтому состав диалогов при смене начала меняется.
            </p>
            <h3>Что даёт проверка на тех же диалогах</h3>
            <p>
              В {paired.ref_business.n} диалогах длины всех трёх ходов совпали. Проверяем, меняется ли
              отклонение от фона, когда начинаем со второго хода. Для каждого стиля 95%-й интервал разности
              включает ноль. Интервалы получены бутстрепом по целым диалогам в 5 000 повторах. Уверенно
              приписать различие первому ходу нельзя.
            </p>
            <table className="paired-details">
              <thead>
                <tr>
                  <th>Стиль</th>
                  <th>С 1-го</th>
                  <th>Со 2-го</th>
                  <th>Δ, п. п.</th>
                  <th>95% интервал</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(([key, label]) => {
                  const r = paired[key];
                  return (
                    <tr key={key}>
                      <td>{label}</td>
                      <td>{signed(r.first_delta_pp)}</td>
                      <td>{signed(r.second_delta_pp)}</td>
                      <td>{signed(r.difference_pp)}</td>
                      <td>
                        {signed(r.ci_low_pp)} … {signed(r.ci_high_pp)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        }
      >
        <h3>
          {all
            ? 'Сравнение с фоном для двух начал'
            : 'Один диалог · ' + (second ? 'со второго' : 'с первого') + ' хода'}
        </h3>
        {!all ? (
          <>
            <p>
              Каждой реплике отвечает одна точка на карте. Числа в таблице — расстояния L₁, то есть суммы
              абсолютных разностей частот 13 групп частей речи. Из начального расстояния вычитаем конечное.
              Самая большая положительная разность определяет стиль.
            </p>
            <table className="paired-details">
              <thead>
                <tr>
                  <th>Стиль</th>
                  <th>Начало</th>
                  <th>Конец</th>
                  <th>Разность</th>
                </tr>
              </thead>
              <tbody>
                {styles.map(([key, label]) => {
                  const d = example[key],
                    a = d[Number(second)],
                    b = d[2];
                  return (
                    <tr key={key}>
                      <td>{label}</td>
                      <td>{fmt(a, 3)}</td>
                      <td>{fmt(b, 3)}</td>
                      <td>{fmt(a - b, 4)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        ) : (
          <>
            <p>
              Ищем наибольшее положительное сокращение расстояния L₁. Под каждой шкалой — число таких диалогов
              и среднее при случайном порядке ходов. На шкале — разность долей в процентных пунктах. Цветом
              выделены отклонения при q &lt; {threshold}.
            </p>
            <SampleDetails index={0} threshold={params.fdrQ} />
            <SampleDetails index={1} threshold={params.fdrQ} />
            <h3>Откуда берётся фон</h3>
            <p>
              Берём первый и последний ходы. В прямом порядке деловой стиль лидирует в {fmt(business.count)}{' '}
              парах, в обратном — в {fmt(business.reverse)}. Оба порядка равновероятны. Их среднее делим на{' '}
              {fmt(business.n)} и получаем {percent(business.background)}.
            </p>
          </>
        )}
        <MapMethod />
        <p>
          Цвет стрелки меняется от ближайшего стиля в начале к ближайшему в конце. Соединяем две измеренные
          позиции, промежуточные ходы не восстанавливаем. Если позиции совпали, остаётся точка. При смене
          начала заменяем всю выборку сразу. Наведите указатель на конечную точку, чтобы увидеть одну пару.
        </p>
        <h3>Доля без сближения</h3>
        <Bars
          rows={approach.map((d, j) => [
            j ? 'Со второго' : 'С первого',
            d.no_approach.observed * 100,
            teal,
            fmt(d.no_approach.observed * 100, 2) + ' %',
          ])}
          max={100}
        />
        <p>
          Точный двусторонний парный критерий сравнивает прямой и обратный порядок ходов. После поправки
          Бенджамини — Хохберга порог значимости q &lt; {threshold}.
        </p>
      </Notes>
    </>
  );
}
export function Style(props: SceneProps) {
  return props.id === 'h5' ? <Boundary {...props} /> : <StyleApproach {...props} />;
}
