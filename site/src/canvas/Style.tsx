import { useEffect, useRef, useState } from 'react';
import { H5_DATA } from '../data/researchData';
import { coverage, samples, styles, styleIndex } from '../utils/styleMap';
import { OrbitMap } from './OrbitMap';
import { approach, paired } from '../data/results.json';
import { switchExample as example, crossing } from '../data/styleDistances.json';
import { fmt, smoothstep } from '../utils/transitions';
import { Bars, Notes, Switch, orange, teal, type SceneProps } from './common';
import './style5.css';

const { n, fixed, matched } = H5_DATA.coverage;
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
        Для сайта построили общую двумерную проекцию методом классического многомерного шкалирования (MDS).
        Взяли 17 524 хода из 8 302 диалогов и пять центров. Для каждой пары сложили абсолютные разности 13
        частот частей речи (L₁).
      </p>
      <p>
        В режиме «Раздвинуть центры» растягиваем плоскость сильнее вблизи пяти эталонов. Одно обратимое
        преобразование сдвигает центры, точки и сетку. Кнопка «Проекция MDS» возвращает исходный масштаб.
      </p>
      <p>
        Две главные координаты приблизительно передают взаимные расстояния. Совпадающие точки крупнее. И
        границы, и сближение, и статистические проверки рассчитаны по исходным частотам в 13 измерениях.
        Расстояние на экране может отличаться от исходного.
      </p>
    </>
  );
}

function Boundary(props: SceneProps) {
  const [p, transition] = useTransitionTo(props.p, props.seek);
  const t = smoothstep(0.23, 0.8, p);
  const counts = coverage(t);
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
        <OrbitMap p={p} mode="boundary" counts={counts} />
        <div className="caption">
          {phase === 0 ? (
            <>
              <b>За границами оказалось большинство реплик.</b> В короткой реплике одно слово сильно меняет
              долю части речи. Возьмём образцы той же длины.
            </>
          ) : phase === 1 ? (
            <>
              <b>
                За границей осталось {fmt(matched)} реплик из {fmt(n)}.
              </b>{' '}
              Остальные попали хотя бы в одну из пяти областей. Оснований выделить отдельный стиль промтов по
              этому признаку нет.
            </>
          ) : (
            <>
              Меняется только длина образцов. Точка меняет цвет, когда реплика попадает в область хотя бы
              одного стиля.
            </>
          )}
        </div>
      </section>
      <Notes
        title="Границы пяти стилей"
        source="Статья · H5 · 5 342 последние реплики"
        tip={
          <>
            <h3>Как построена карта</h3>
            <p>
              Центр каждого стиля задают средние доли 13 групп частей речи. Манхэттенское расстояние L₁ —
              сумма абсолютных разностей этих долей между репликой и центром.
            </p>
            <MapMethod />
            <p>
              Граница стиля — радиус, который охватывает 95 % его образцов. Красным отмечены реплики, у
              которых все пять расстояний больше соответствующих радиусов. Остальные окрашены по ближайшему
              центру в исходных 13 измерениях.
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
        <h3>Ближайший центр по L₁</h3>
        <Bars
          rows={styleIndex.map((i) => [
            styles[i][1],
            samples[0].matrix.reduce((a, r) => a + r[i], 0),
            styles[i][2],
          ])}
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
  const all = p >= 0.425;
  const second = all ? p >= 0.73 : p >= 0.238;
  const current = approach[Number(second)];
  const threshold = String(params.fdrQ).replace('.', ',');
  const passes = styles.filter(([key]) => current[key].q < params.fdrQ).length;
  const sample = current.ref_business.n;
  const count = sample - current.tie.count - current.no_approach.count;
  const business = current.ref_business;
  const { matrix, switched } = samples[+second];
  const seekMap = (many: boolean, fromSecond: boolean) => {
    const end = many ? (fromSecond ? 1 : 0.656) : fromSecond ? 0.345 : 0.193;
    const begin = many ? (fromSecond ? 0.731 : 0.426) : fromSecond ? 0.238 : 0;
    // Replay the selected window forwards, even if it was already active.
    if (many) transition(end, begin, 3600);
    else transition(end, !fromSecond ? 0 : many === all ? p : begin);
  };
  return (
    <>
      <section className="graphic centered approach" data-start={second ? 2 : 1}>
        <div className="approach-controls">
          <Switch
            values={['Один диалог', 'Вся выборка']}
            selected={Number(all)}
            change={(i) => seekMap(!!i, second)}
          />
          <span>{all ? fmt(sample) + ' диалогов' : 'Три реплики по ' + example.words + ' слова'}</span>
          <Switch
            values={['С 1-го хода', 'Со 2-го хода']}
            selected={Number(second)}
            change={(i) => seekMap(all, !!i)}
          />
        </div>
        <div className="style-legend">
          {all ? (
            <span>
              Стрелка — от {second ? 'второго' : 'первого'} запроса к последнему. Цвет показывает ближайший
              стиль.
            </span>
          ) : (
            <span className="trajectory-legend">
              {second ? (
                'Второй и последний запросы совпадают на карте.'
              ) : (
                <>
                  Художественный <i aria-hidden="true" /> Деловой
                </>
              )}
            </span>
          )}
        </div>
        <OrbitMap p={p} mode={all ? 'all' : 'example'} second={second} threshold={params.fdrQ} />
        <div className="caption" aria-live="polite">
          {!all ? (
            !second ? (
              <>
                <b>Сначала ближе всего художественный стиль, в конце — деловой.</b> Расстояние до делового
                центра сократилось с {fmt(example.ref_business[0], 2)} до {fmt(example.ref_business[2], 2)}. В
                этом диалоге это наибольшее сближение.
              </>
            ) : (
              <>
                <b>Второй и последний ходы совпали по всем 13 частотам.</b> У обоих ближайший стиль деловой.
                Если начать со второго хода, сдвига в этом диалоге нет.
              </>
            )
          ) : (
            <>
              {passes === 0 ? (
                <b>Ни один стиль значимо не отличается от случайного фона.</b>
              ) : (
                <b>От фона отличаются {passes} из 5 стилей.</b>
              )}{' '}
              {params.fdrQ === 0.05
                ? second
                  ? 'Со второго хода для всех пяти стилей q ≥ 0,782. На 920 общих диалогах разница между двумя началами не подтверждена.'
                  : 'С первого хода чаще ожидаемого сближались с художественным и разговорным стилями, реже — с деловым и публицистическим.'
                : 'Порог в статье равен 0,05.'}
            </>
          )}
        </div>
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
        <h3>
          {all ? 'Вся выборка' : 'Один диалог'} · {second ? 'со второго' : 'с первого'} хода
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
            <h3>Где сильнее всего сократилось расстояние</h3>
            <p>
              Доли считаем по всем {fmt(sample)} парам. В {fmt(count)} есть один максимум, без сближения —{' '}
              {fmt(current.no_approach.count)}, с равным результатом — {fmt(current.tie.count)}.
            </p>
            <p>
              Сравниваем долю наибольших сближений с каждым стилем с тем, что получили бы при случайном выборе
              порядка двух реплик.
            </p>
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
                {styles.map(([key, label]) => {
                  const d = current[key];
                  return (
                    <tr key={key} className={d.q < params.fdrQ ? 'style-hit' : ''}>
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
            <h3>Деловой стиль · {second ? 'со второго' : 'с первого'} хода</h3>
            <p>
              В прямом порядке он лидирует в {fmt(business.count)} парах, в обратном — в{' '}
              {fmt(business.reverse)}. Фон равен их среднему, делённому на число всех пар. Получается{' '}
              {percent(business.background)}.
            </p>
            <h3>Сменился ли ближайший центр</h3>
            <p>
              Строка — ближайший стиль в начале, столбец — в конце. Ближайший центр сменился в {fmt(switched)}{' '}
              из {fmt(sample)} диалогов. В одной и той же области могут находиться реплики с разными
              ближайшими центрами.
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
            <p>
              Это описательные количества. Для них здесь нет проверки значимости. Когда каждая из двух реплик
              попадала ровно в одну область, в обоих случаях это был один и тот же стиль.
            </p>
          </>
        )}
        <MapMethod />
        <p>
          Цвет стрелки меняется от ближайшего стиля в начале к ближайшему в конце. Соединяем две измеренные
          позиции, промежуточные ходы не восстанавливаем. Если позиции совпали, остаётся точка. Во время
          движения отдельные стрелки выделяются для наглядности. Статистическую значимость показывает q.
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
          Порог значимости q &lt; {threshold} по двустороннему точному критерию с поправкой Бенджамини —
          Хохберга.
        </p>
      </Notes>
    </>
  );
}
export function Style(props: SceneProps) {
  return props.id === 'h5' ? <Boundary {...props} /> : <StyleApproach {...props} />;
}
