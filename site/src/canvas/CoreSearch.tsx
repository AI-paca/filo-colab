import early from '../data/early-curve.json';
import { curve } from '../data/results.json';
import { chord } from '../utils/knee';
import { fmt, smoothstep } from '../utils/transitions';
import { Notes, type SceneProps } from './common';
import './core-search.css';

const history = [chord(early), chord(curve)];
function SearchPlot({ i, t }: { i: number; t: number }) {
  const { points, knee } = history[i];
  const high = points[0].size;
  const x = (k: number) => 46 + (445 * (k - 1)) / (high - 1);
  const y = (n: number) => (i === 0 ? 230 - 5.2 * (n - 35) : 230 - 10 * (n - 65));
  const path = points.map((r) => [x(r.size), y(r.acc)].join(',')).join(' ');
  const mark = smoothstep(0.68, 0.8, t);
  const measure = smoothstep(0.24, 0.49, t);
  const max = points.length - 1;
  const stroke = i ? '#008676' : '#3266d5';
  return (
    <div className="core-plot">
      <h2>{i ? 'Совпадение с ручной разметкой' : 'Совпадение с разметкой агента'}</h2>
      <span>
        {i ? 'В статье · 289 сообщений · 148 признаков' : 'В раннем опыте · 300 сообщений · 141 признак'}
      </span>
      <svg
        viewBox="0 0 516 277"
        role="img"
        aria-label={'Наибольший отрыв от прямой при числе признаков ' + knee.size}
      >
        {(i ? [65, 70, 75, 80, 85] : [35, 45, 55, 65, 75]).map((a) => (
          <g key={a}>
            <text x={35} y={y(a) + 5} textAnchor="end">
              {a}%
            </text>
            <line x1={43} x2={495} y1={y(a)} y2={y(a)} stroke="var(--rule)" />
          </g>
        ))}
        {[1, 35, 70, 105, high].map((k) => (
          <text key={k} x={x(k)} y={250} textAnchor="middle">
            {k}
          </text>
        ))}
        <text x="269" y="273" textAnchor="middle">
          Число признаков
        </text>
        <polyline
          fill="none"
          stroke={stroke}
          strokeWidth={3.2}
          strokeLinejoin="round"
          points={path}
          pathLength={1}
          strokeDasharray="1"
          strokeDashoffset={1 - smoothstep(0.01, 0.23, t)}
        />
        <line
          x1={x(1)}
          x2={x(high)}
          y1={y(points[max].acc)}
          y2={y(points[0].acc)}
          stroke="var(--muted)"
          strokeWidth={2.1}
          strokeDasharray="7 5"
          opacity={measure}
        />
        {points.map((r, j) => {
          const visible = smoothstep(0.3 + 0.019 * j, 0.43 + 0.019 * j, t);
          const a = y(r.reference),
            b = y(r.acc);
          return (
            <g key={r.size}>
              <line
                x1={x(r.size)}
                x2={x(r.size)}
                y1={a}
                y2={a + (b - a) * visible}
                stroke={knee === r ? '#eb8124' : stroke}
                strokeWidth={knee === r ? 5 : 2}
                opacity={visible * (knee === r ? 1 : 0.46)}
              />
              <circle cx={x(r.size)} cy={b} r="4" fill={stroke} opacity={smoothstep(0.1, 0.25, t)} />
            </g>
          );
        })}
        <g opacity={mark}>
          <circle cx={x(knee.size)} cy={y(knee.acc)} r={7} fill="#ef8526" />
          <text
            x={x(knee.size) + 14}
            y={y(knee.acc) - 18}
            style={{ fontSize: 17, fontWeight: 800, fill: 'var(--ink)' }}
          >
            {knee.size} · {fmt(knee.acc, 2)} %
          </text>
        </g>
      </svg>
      <b style={{ opacity: mark }}>
        Перелом · {knee.size} признаков <em>+{fmt(knee.gap, 2)} п. п.</em>
      </b>
    </div>
  );
}

export function CoreSearch({ p }: SceneProps) {
  return (
    <>
      <section className="graphic centered core-search">
        <div className="core-plots">
          {history.map((_, i) => (
            <SearchPlot key={i} i={i} t={(p - i * 0.415) / 0.49} />
          ))}
        </div>
        <p className="caption">
          {p < 0.36 ? (
            <>
              Соединим крайние точки пунктиром. Для каждого размера набора измерим, насколько совпадение с
              разметкой выше этой линии. Самый большой отрыв даёт <b>точку перелома</b>.
            </>
          ) : p < 0.74 ? (
            <>
              <b>В первом опыте перелом пришёлся на 8 признаков.</b> При этом совпадение упало с 66,03 до
              59,53 %. При допуске потери 0,5 п. п. пришлось бы оставить все 141.
            </>
          ) : (
            <>
              <b>На ручной разметке перелом и максимум совпали при 64 признаках.</b> В статье восемь задали
              заранее, чтобы проверить потерю качества. Те же 289 сообщений использовали для выбора модели.
            </>
          )}
        </p>
      </section>
      <Notes
        title="Поиск точки перелома"
        source="Архив filo · cf1ba96, 9a216f3, 9c5ff81 · Статья · H1.1"
        tip={
          <>
            <h3>Что делает регрессия</h3>
            <p>
              Окно получает метку, которая покрывает больше всего непробельных символов по разметке агента. В
              обоих опытах логистическую регрессию с L2-регуляризацией обучали заново после каждого
              сокращения. Предсказания сравнивали посимвольно, затем усредняли долю совпадений по сообщениям.
            </p>
            <h3>Две разные задачи</h3>
            <p>
              В раннем опыте сверяли предсказания с готовой разметкой агента на 300 других сообщениях.
              Измеряли, насколько хорошо регрессия воспроизводит его решения. Наибольший отрыв от прямой дал
              набор B из восьми признаков. В допуск 0,5 п. п. вошла только полная модель.
            </p>
            <p>
              После добавления пунктуации перелом на разметке агента сдвинулся к 42. В следующем запуске в
              коде задали CORE_SIZE = 8. История показывает, где раньше встретилось число 8. Причину выбора
              константы код не документирует.
            </p>
            <p>
              В статье модели обучали по меткам GPT-6. На 289 сообщениях с ручной разметкой выбрали сочетание
              C+D+E из 31 варианта и сравнили размеры модели. Оценка может быть завышена, поскольку в подборе
              участвовала эта же ручная выборка. Прямое сравнение высоты двух кривых некорректно.
            </p>
            <p>
              На обеих осях масштабы линейные. Логарифмическая шкала на следующем графике помогает различить
              последние шаги сокращения.
            </p>
          </>
        }
      >
        <strong>8 → 64</strong>
        <p>
          Для каждого размера вычитаем из наблюдаемого совпадения значение на прямой между первой и последней
          точками. Точка с максимальной разностью даёт перелом. Это отдельная проверка от сравнения с лучшей
          моделью по допуску.
        </p>
      </Notes>
    </>
  );
}
