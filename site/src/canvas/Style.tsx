import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { H5_DATA } from '../data/researchData';
import { styleKeys as styles } from '../data/styles';
import { approach, paired } from '../data/results.json';
import { fmt, outsideCount, smoothstep } from '../utils/transitions';
import { Bars, Notes, Switch, orange, teal, type SceneProps } from './common';
import './style5.css';

const { n, fixed, matched } = H5_DATA.coverage;
const StylePlanets = lazy(() => import('../three/StylePlanets').then((m) => ({ default: m.StylePlanets })));

// A manual switch interrupts playback and travels through the same intermediate
// frames as the original animation, including when the direction is reversed.
function useTransitionTo(p: number, seek: SceneProps['seek']) {
  const frame = useRef(0);
  const [motion, setMotion] = useState<{ to: number; at: number } | null>(null);
  const current = motion?.to === p ? motion.at : p;
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const transition = (to: number) => {
    cancelAnimationFrame(frame.current);
    seek(to);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || Math.abs(current - to) < 0.005) {
      setMotion(null);
      return;
    }
    const started = performance.now();
    const draw = (now: number) => {
      const u = Math.max(0, (now - started) / 1350);
      if (u >= 1) {
        setMotion(null);
        return;
      }
      setMotion({ to, at: current + (to - current) * u });
      frame.current = requestAnimationFrame(draw);
    };
    draw(started);
  };
  return [current, transition] as const;
}

function Boundary(props: SceneProps) {
  const [p, transition] = useTransitionTo(props.p, props.seek);
  const outside = outsideCount(p, fixed, matched);
  const phase = outside === fixed ? 0 : outside === matched ? 1 : -1;
  return (
    <>
      <section className="graphic space">
        <Switch
          values={['Эталон в 50 слов', 'По длине реплики']}
          selected={phase}
          change={(v) => transition(v ? 0.85 : 0.18)}
        />
        <Suspense fallback={<div className="planets" />}>
          <StylePlanets p={p} />
        </Suspense>
        <div className="caption">
          {phase === 0
            ? 'У 4 106 из 5 342 реплик точки лежат вне всех пяти границ. Короткие реплики сравнили с образцами по 50 слов.'
            : phase < 0
              ? 'Меняем длину образцов. Границы стилей сдвигаются, хотя мы сравниваем те же самые реплики.'
              : 'При равной длине за границами осталось 97 реплик. Отдельный стиль не обнаружили. Но к какому стилю речь приближается в самом диалоге?'}
        </div>
      </section>
      <Notes
        title="Границы пяти стилей"
        source="Статья · H5 · 5 342 последние реплики"
        tip={
          <>
            <h3>Что означают орбиты</h3>
            <p>
              Центр — средние частоты 13 групп частей речи. Для каждой реплики складываем абсолютные
              отклонения от этих частот. Внутри границы лежат 95 % образцов стиля.
            </p>
            <p>
              Орбиты и позиции точек условны. Нажмите на название планеты, чтобы увидеть число реплик, для
              которых этот стиль ближайший.
            </p>
            <p>
              Если пользователь сам пишет запрос и контекст, их стиль может совпадать. Тогда профиль L(t) вряд
              ли поможет найти границу контекста.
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
      </Notes>
    </>
  );
}

const percent = (n: number) => fmt(100 * n, 2) + ' %';
const signed = (n: number) => (n > 0 ? '+' : '') + fmt(n, 2).replace('-', '−');
const difference = ({ observed, background }: { observed: number; background: number }) =>
  (observed - background) * 100;

function StyleApproach(props: SceneProps) {
  const { params } = props;
  const [p, transition] = useTransitionTo(props.p, props.seek);
  const business = approach[0].ref_business;
  const threshold = String(params.fdrQ).replace('.', ',');
  const second = p >= 0.565;
  const current = approach[Number(second)];
  const passes = styles.filter(([key]) => current[key].q < params.fdrQ).length;
  const phase = smoothstep(0.455, 0.68, p);
  return (
    <>
      <section className="graphic centered approach" data-start={second ? 2 : 1}>
        <div className="shift-controls">
          <Switch
            values={['С 1-го хода', 'Со 2-го хода']}
            selected={Number(second)}
            change={(i) => transition(i ? 1 : 0.34)}
          />
          <span>{fmt(current.ref_business.n)} диалогов</span>
          <div>
            Значимых отличий при q &lt; {threshold} <b>{passes} из 5</b>
          </div>
        </div>
        <div className="shift-plot">
          <div className="shift-row shift-key">
            <span>
              Стиль <small>Фон → наблюдение</small>
            </span>
            <div className="shift-axis">
              <span>Реже</span>
              <b>Случайный фон</b>
              <span>Чаще</span>
            </div>
            <span>Разность, п. п.</span>
            <span>q</span>
          </div>
          {styles.map(([key, label], i) => {
            const before = difference(approach[0][key]),
              after = difference(approach[1][key]);
            const start = smoothstep(0.015 + i * 0.023, 0.178 + i * 0.023, p);
            const t = smoothstep(0.448 + i * 0.012, 0.653 + i * 0.012, p);
            const dx = start * (before + (after - before) * t);
            const datum = current[key];
            const pass = datum.q < params.fdrQ;
            const arrow =
              (approach[0][key].q < params.fdrQ ? 1 - t : 0) + (approach[1][key].q < params.fdrQ ? t : 0);
            return (
              <div
                key={key}
                className="shift-row shift-data"
                data-significant={pass}
                data-dir={dx > 0 ? 'more' : 'less'}
              >
                <div className="shift-name">
                  {label}
                  <small>
                    {percent(datum.background)} → {percent(datum.observed)}
                  </small>
                </div>
                <div className="shift-axis" aria-hidden="true">
                  <span className="shift-stem"></span>
                  <span
                    className="shift-trace"
                    style={{
                      width: (Math.abs(before) * 100) / 6 + '%',
                      left: 50 + (Math.min(before, 0) * 100) / 6 + '%',
                      opacity: phase * (1 - smoothstep(0.692, 0.855, p)),
                    }}
                  />
                  <div
                    className="shift-line"
                    style={{
                      width: (Math.abs(dx) * 100) / 6 + '%',
                      left: 50 + (Math.min(dx, 0) * 100) / 6 + '%',
                      opacity: 0.52 + 0.48 * arrow,
                    }}
                  >
                    <i
                      style={{ opacity: arrow, transform: 'scale(' + Math.min(1, Math.abs(dx) * 5) + ')' }}
                    />
                  </div>
                  <span
                    className="shift-dot"
                    style={{ left: 50 + (dx * 100) / 6 + '%', opacity: 1 - arrow }}
                  />
                </div>
                <strong>{signed(difference(datum))}</strong>
                <span className="shift-q">{datum.q < 0.001 ? '< 0,001' : fmt(datum.q, 3)}</span>
              </div>
            );
          })}
          <div className="shift-row shift-scale">
            <div className="shift-axis">
              {[-3, -2, -1, 0, 1, 2, 3].map((value) => (
                <span key={value} style={{ left: ((value + 3) * 100) / 6 + '%' }}>
                  {value > 0 ? '+' : ''}
                  {value}
                </span>
              ))}
            </div>
          </div>
        </div>
        <div className="caption">
          {p < 0.19 ? (
            <>
              В начале каждой стрелки — доля, которую ожидали бы при случайном порядке двух реплик. Стрелка
              показывает, на сколько процентных пунктов отличается наблюдаемая доля.
            </>
          ) : params.fdrQ !== 0.05 ? (
            <>
              При выбранном пороге q &lt; {threshold} стрелки показывают значимые отличия. Кружки отмечают
              остальные оценки. В статье принят порог 0,05.
            </>
          ) : !second ? (
            <>
              <b>С первого хода четыре стиля отличаются от фона.</b> Художественный и разговорный лидируют
              чаще ожидаемого, деловой и публицистический — реже.
            </>
          ) : (
            <>
              <b>Со второго хода значимых отличий от фона нет.</b> Выборки разные. На {paired.ref_business.n}{' '}
              общих диалогах влияние первого хода подтвердить не удалось.
            </>
          )}
        </div>
      </section>
      <Notes
        title="К какому стилю приблизилась речь"
        source="Статья · Таблица 12 и рисунок 7 · Блокнот · Рисунок 14"
        tip={
          <>
            <h3>Почему две выборки</h3>
            <p>
              Берём пары одной длины от 3 до 50 слов. Равенство длин первого и последнего ходов не гарантирует
              равенства длин второго и последнего. Поэтому состав диалогов при смене начала меняется.
            </p>
            <h3>Что даёт проверка на тех же диалогах</h3>
            <p>
              В {paired.ref_business.n} диалогах длины всех трёх ходов совпали. Проверяем, меняется ли
              отклонение от фона, когда начинаем со второго хода. Для каждого стиля 95%-й интервал разности
              включает ноль. Уверенно приписать различие первому ходу нельзя.
            </p>
            <table className="paired-details">
              <thead>
                <tr>
                  <th>Стиль</th>
                  <th>Разность, п. п.</th>
                  <th>95% интервал</th>
                </tr>
              </thead>
              <tbody>
                {styles.map(([key, label]) => {
                  const r = paired[key];
                  return (
                    <tr key={key}>
                      <td>{label}</td>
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
        <h3>Что меняется при выборе начала</h3>
        <p>
          Нулевая линия — случайный фон для каждого стиля. Разность равна наблюдаемой доле минус ожидаемая.
          Стрелки показывают значимые отклонения от фона, кружки — остальные. Пунктир во время перехода
          отмечает результат с первого хода.
        </p>
        <table className="paired-details">
          <thead>
            <tr>
              <th>Стиль</th>
              <th>Фон</th>
              <th>Доля</th>
              <th>Пар</th>
            </tr>
          </thead>
          <tbody>
            {styles.map(([key, label]) => (
              <tr key={key}>
                <td>{label}</td>
                <td>{percent(current[key].background)}</td>
                <td>{percent(current[key].observed)}</td>
                <td>{current[key].count}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3>Деловой стиль с первого хода</h3>
        <p>
          В прямом порядке деловой стиль лидирует в {business.count} парах, в обратном — в{' '}
          {fmt(business.reverse)}. Фон равен их среднему, делённому на число всех пар. Получается{' '}
          {percent(business.background)}.
        </p>
        <p>
          Расстояние до стиля — сумма абсолютных разностей частот 13 групп частей речи в реплике и в среднем
          по стилю. Выбираем стиль с наибольшим сокращением расстояния. Равенства и случаи без сближения
          остаются в знаменателе.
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
          Выделены различия при q &lt; {threshold} по двустороннему точному критерию с поправкой Бенджамини —
          Хохберга.
        </p>
      </Notes>
    </>
  );
}
export function Style(props: SceneProps) {
  return props.id === 'h5' ? <Boundary {...props} /> : <StyleApproach {...props} />;
}
