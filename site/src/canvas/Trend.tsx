import { adverbs, checks } from '../data/results.json';
import { fmt, smoothstep } from '../utils/transitions';
import { Notes, Switch, type SceneProps } from './common';
import './trend.css';

const comparisons = adverbs.flatMap((row, start) =>
  [
    { method: 'Сдвиг', up: row.up, down: row.down },
    { method: 'Тренд', up: row.positive, down: row.negative },
  ].map(({ method, up, down }, kind) => ({
    method,
    start,
    up,
    down,
    total: up + down,
    share: (100 * up) / (up + down),
    q: checks.cnt_pos_advb[start][kind],
  })),
);

const signed = (n: number, digits = 1) => (n < 0 ? '−' : n > 0 ? '+' : '') + fmt(Math.abs(n), digits);

// The five observations share one x-axis. The regression uses percentages,
// whereas the Spearman coefficient uses midranks, including ties during motion.
function sample(spike: number) {
  const values = [1, spike, 4, 5, 6];
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const ranks = values.map(
    (v) => values.filter((w) => w < v).length + (1 + values.filter((w) => w === v).length) / 2,
  );
  const dot = (items: number[]) => items.reduce((sum, value, i) => sum + (i - 2) * value, 0);
  const sumSquares = ranks.reduce((sum, r) => sum + (r - 3) ** 2, 0);
  return { values, mean, ranks, slope: dot(values) / 10, rho: dot(ranks) / Math.sqrt(10 * sumSquares) };
}

function Spike({ p }: { p: number }) {
  const jump = smoothstep(0.14, 0.26, p);
  const { values, ranks, mean, slope, rho } = sample(2 + 16 * jump);
  const x = (i: number) => 82 + 121 * i;
  const y = (v: number) => 196 - 8.7 * v;
  const intro = smoothstep(0.005, 0.11, p);
  const label =
    jump < 0.01
      ? 'В учебном диалоге доля наречий растёт с каждым ходом. И наклон прямой, и ранговая корреляция положительны.'
      : jump < 1
        ? 'Меняем только второй ход. Всплеск тянет прямую вверх слева. Одновременно меняются места частот в ряду от меньшей к большей.'
        : 'У второго хода теперь высший ранг 5. Прямая пошла вниз, хотя остальные четыре точки идут вверх. Спирмен проверяет, растут ли значения по мере продвижения диалога. Такой рост может быть нелинейным.';
  return (
    <div className="trend-demo">
      <svg
        className="trend-spike"
        viewBox="0 0 614 268"
        role="img"
        aria-label={'Доля наречий по ходам в процентах. ' + values.map((v) => fmt(v, 1)).join(' · ')}
      >
        <defs>
          <linearGradient id="trend-curve">
            <stop stopColor="#407ceb" />
            <stop offset="1" stopColor="#008773" />
          </linearGradient>
          <linearGradient id="trend-wash" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="#478ef1" stopOpacity=".22" />
            <stop offset="1" stopColor="#008773" stopOpacity=".02" />
          </linearGradient>
        </defs>
        {[0, 5, 10, 15, 20].map((t) => (
          <g key={t}>
            <text x="49" y={y(t) + 5} textAnchor="end">
              {t} %
            </text>
            <line
              x1="63"
              x2="594"
              y1={y(t)}
              y2={y(t)}
              stroke="#ccd9df"
              strokeDasharray={t ? '3 5' : undefined}
            />
          </g>
        ))}
        <g opacity={intro}>
          <polygon
            fill="url(#trend-wash)"
            points={[[x(0), y(0)], ...values.map((v, i) => [x(i), y(v)]), [x(4), y(0)]]
              .map((a) => a.join(','))
              .join(' ')}
          />
          <path
            d={'M' + x(0) + ' ' + y(mean - 2 * slope) + ' L' + x(4) + ' ' + y(mean + 2 * slope)}
            stroke="#d57225"
            strokeWidth="3"
            strokeDasharray="7 5"
          />
        </g>
        <polyline
          points={values.map((v, i) => [x(i), y(v)].join(',')).join(' ')}
          pathLength={1}
          strokeDasharray="1 1"
          strokeDashoffset={1 - intro}
          fill="none"
          stroke="url(#trend-curve)"
          strokeWidth="3.5"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <text x="8" y="225">
          Ход
        </text>
        <text x="8" y="256">
          Ранг
        </text>
        {values.map((v, i) => {
          const alpha = smoothstep(0.02 * i, 0.02 * i + 0.025, p + 0.015);
          return (
            <g key={i}>
              <text x={x(i)} y="225" textAnchor="middle">
                {i + 1}
              </text>
              <g opacity={alpha}>
                {i === 1 && (
                  <>
                    <line
                      x1={x(i)}
                      x2={x(i)}
                      y1={y(2)}
                      y2={y(v)}
                      stroke="#4385ec"
                      strokeWidth="2"
                      strokeDasharray="4 4"
                      opacity={jump}
                    />
                    <circle
                      cx={x(i)}
                      cy={y(v)}
                      r={11 + 7 * Math.sin(jump * Math.PI)}
                      fill="#3b82f6"
                      opacity=".19"
                    />
                  </>
                )}
                <circle
                  cx={x(i)}
                  cy={y(v)}
                  r={6.5}
                  fill={i === 1 ? '#337de5' : '#008779'}
                  stroke="#fff"
                  strokeWidth="2"
                />
                <text className="trend-value" x={x(i)} y={y(v) - 14} textAnchor="middle">
                  {fmt(v, 0)} %
                </text>
                <circle cx={x(i)} cy="250" r="14" fill={i === 1 ? '#357edf' : '#008779'} fillOpacity=".17" />
                <text x={x(i)} y="256" className="trend-rank" textAnchor="middle">
                  {ranks[i]}
                </text>
              </g>
            </g>
          );
        })}
      </svg>
      <div className="trend-scores" style={{ opacity: intro }}>
        <span>
          Наклон прямой <b>{signed(slope)}</b> п. п. за ход
        </span>
        <span>
          ρ Спирмена <b>{signed(rho)}</b>
        </span>
      </div>
      <p className="caption">{label}</p>
    </div>
  );
}

function QValue({ q }: { q: number }) {
  if (q >= 0.001) return <>{fmt(q, 5)}</>;
  const exponent = Math.floor(Math.log10(q));
  return (
    <>
      {fmt(q / 10 ** exponent, 2)}·10<sup>−{Math.abs(exponent)}</sup>
    </>
  );
}

function Evidence({ p, threshold }: { p: number; threshold: number }) {
  const passed = comparisons.filter((r) => r.share > 50 && r.q < threshold).length;
  const active = comparisons.filter((_, i) => p >= 0.585 + 0.085 * i).length;
  return (
    <div className="trend-evidence">
      <div className="trend-evidence-head">
        <span>
          <b>{fmt(adverbs[0].n)}</b> диалогов
        </span>
        <span>
          Порог значимости <b>q &lt; {String(threshold).replace('.', ',')}</b>
        </span>
        <span>
          Значимы{' '}
          <b>{comparisons.slice(0, active).filter((r) => r.share > 50 && r.q < threshold).length} из 4</b>
        </span>
      </div>
      <div className="vote-table">
        <div className="vote-line vote-head">
          <span>Сравнение</span>
          <span>За рост / всего</span>
          <span className="vote-axis">
            <span>40 %</span>
            <b>50 %</b>
            <span>60 %</span>
          </span>
          <span>За рост</span>
          <span>q</span>
        </div>
        {comparisons.map(({ start, method, up, total, share, q }, i) => {
          const show = smoothstep(0.49 + i * 0.085, 0.585 + i * 0.085, p);
          const good = share > 50 && q < threshold;
          return (
            <div className="vote-line" key={i} style={{ opacity: 0.42 + 0.58 * show }}>
              <span className="vote-label">
                {method} <small>с {start + 1}-го хода</small>
              </span>
              <span className="vote-n">
                {fmt(up)} / {fmt(total)}
              </span>
              <span className="vote-rail">
                <i className={good ? '' : 'vote-weak'} style={{ width: (share - 50) * 5 * show + '%' }} />
              </span>
              <span className="vote-share" style={{ opacity: show }}>
                {fmt(share, 1)} %
              </span>
              <span className={'vote-q ' + (good ? 'vote-pass' : '')} style={{ opacity: show }}>
                <QValue q={q} /> <span className="pass-check">{good ? '✓' : '–'}</span>
              </span>
            </div>
          );
        })}
      </div>
      <p className="caption">
        {active < 4 ? (
          'Каждая строка считает только ненулевые голоса. При случайном направлении ожидаем поровну роста и спада. Сверяем начало с концом, затем проверяем знак ρ по всем ходам.'
        ) : (
          <>
            <b>
              {passed === 4
                ? 'Перевес небольшой, но статистически значим во всех четырёх проверках.'
                : 'Не все проверки прошли выбранный порог.'}
            </b>{' '}
            Доля голосов за рост — от {fmt(Math.min(...comparisons.map((r) => r.share)), 1)} до{' '}
            {fmt(Math.max(...comparisons.map((r) => r.share)), 1)} %. Буквой q обозначено значение p после
            поправки Бенджамини — Хохберга на множественные проверки.
          </>
        )}
      </p>
    </div>
  );
}

export function Trend({ p, seek, params }: SceneProps) {
  const demo = p < 0.46;
  return (
    <>
      <section className="graphic centered trend-story">
        <Switch
          values={['Пять ходов', 'Всплеск', '8 104 диалога']}
          selected={p < 0.14 ? 0 : demo ? 1 : 2}
          change={(i) => seek([0.13, 0.36, 1][i])}
        />
        <div className="trend-stage">
          <div className="trend-layer" aria-hidden={!demo} style={{ opacity: 1 - smoothstep(0.45, 0.47, p) }}>
            <Spike p={Math.min(0.43, p)} />
          </div>
          <div className="trend-layer" aria-hidden={demo} style={{ opacity: smoothstep(0.45, 0.47, p) }}>
            <Evidence p={p} threshold={params.fdrQ} />
          </div>
        </div>
      </section>
      <Notes
        title={demo ? 'Ранги и наклон' : 'Наречия · проверка H3'}
        source={demo ? 'Учебный пример · 5 ходов' : 'Таблица 8 · Отложенные диалоги'}
        tip={
          demo
            ? 'У прямой коэффициент наклона отвечает за среднее изменение доли на один шаг линейной модели. ρ Спирмена — корреляция рангов двух рядов. Наименьшей доле даём ранг 1, наибольшей ранг 5. При одинаковых значениях берём средний ранг.'
            : 'Направление задано на поиске. Для каждого отрезка и способа подсчёта проверяем перевес голосов за рост односторонним критерием знаков. q — значение p после поправки Бенджамини — Хохберга на множественные проверки.'
        }
      >
        {demo ? (
          <>
            <strong>2 % → 18 %</strong>
            <p>
              Меняем долю наречий только на втором ходу. До всплеска его ранг равен 2. После всплеска он
              занимает место 5.
            </p>
          </>
        ) : (
          <>
            <strong>q &lt; {String(params.fdrQ).replace('.', ',')}</strong>
            <p>
              Порог в статье — 0,05. Он задан в src/filo/verdicts.py константой FDR. Наибольшее q для наречий
              равно 0,00395.
            </p>
            <p>
              Сдвиг измеряем разностью частот между концом и началом. Тренд измеряем по ρ внутри диалога. У
              каждой проверки своё число ненулевых голосов.
            </p>
            {adverbs.map((r, i) => (
              <p key={i}>
                С {i + 1}-го хода ρ равен нулю в {fmt(r.rho_n - r.positive - r.negative)} диалогах, не
                определён в {fmt(r.n - r.rho_n)}. Исключаем их из проверки тренда.
              </p>
            ))}
          </>
        )}
      </Notes>
    </>
  );
}
