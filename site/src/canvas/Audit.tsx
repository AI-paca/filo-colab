import { fmt, smoothstep } from '../utils/transitions';
import { Notes, type SceneProps } from './common';
import './audit.css';

// Aggregated cross-tabulation of the two agent strata against manual labels.
// Each tuple counts author only, both, context only and cleaning errors.
// Within a stratum, positions are shuffled for display and carry no identifiers.
const strata = [
  { label: 'Без контекста', counts: [132, 10, 0, 8] },
  { label: 'С контекстом', counts: [18, 128, 1, 3] },
];
const labels = ['Только речь', 'Речь и контекст', 'Только контекст', 'Ошибка очистки'];
const colors = ['#00977d', '#357aed', '#804ac7', '#d76433'];
const totals = labels.map((_, i) => strata[0].counts[i] + strata[1].counts[i]);
const n = totals.reduce((sum, count) => sum + count, 0);
const errors = totals[3];
const usable = n - errors;
const points = strata.flatMap(({ counts }, group) => {
  const count = counts.reduce((a, b) => a + b, 0);
  return Array.from({ length: count }, (_, index) => {
    let slot = (index * 137) % count;
    let part = 0;
    while (slot >= counts[part]) slot -= counts[part++];
    if (group === 1) slot += strata[0].counts[part];
    const x0 = 102 + group * 358 + (index % 15) * 16;
    const y0 = 10 + Math.floor(index / 15) * 16;
    const x1 = part === 3 ? 320 + 16 * slot : part === 2 ? 714 : 38 + part * 304 + (slot % 15) * 16;
    const y1 = part === 3 ? 192 : part === 2 ? 82 : 10 + Math.floor(slot / 15) * 16;
    return { x0, y0, x1, y1, part, slot };
  });
});

// Same 95% Wilson score interval as control.cleaning_quality in the notebook.
function errorRate(label: string, mistakes: number, size: number) {
  const z = 1.959963984540054;
  const rate = mistakes / size;
  const denom = 1 + (z * z) / size;
  const center = (rate + (z * z) / (2 * size)) / denom;
  const radius = (z * Math.sqrt((rate * (1 - rate)) / size + (z * z) / (4 * size * size))) / denom;
  return { label, mistakes, size, pct: 100 * rate, lo: 100 * (center - radius), hi: 100 * (center + radius) };
}
const rates = [
  ...strata.map((s) =>
    errorRate(
      s.label,
      s.counts[3],
      s.counts.reduce((a, b) => a + b, 0),
    ),
  ),
  errorRate('Вся выборка', errors, n),
];
const totalRate = rates[2];

export function Audit({ p, params }: SceneProps) {
  const sorted = smoothstep(0.4, 0.66, p);
  const approved = smoothstep(0.74, 0.86, p);
  const marked = points.filter((point) => point.part === 3 && p >= 0.09 + point.slot * 0.021).length;
  const rateText = fmt(totalRate.lo, 2) + '–' + fmt(totalRate.hi, 2) + ' %';
  return (
    <>
      <section className="graphic centered audit-story">
        <div className="audit-summary">
          <span>
            Проверено человеком <b>N = {n}</b>
          </span>
          <span>
            Ошибки очистки <b>{marked}</b>
          </span>
        </div>
        <div className="audit-flow">
          <div className="audit-groups">
            <div className="audit-agent" style={{ opacity: 1 - smoothstep(0.4, 0.53, p) }}>
              {strata.map((s) => (
                <span key={s.label}>{s.label} · 150</span>
              ))}
            </div>
            <div className="audit-human" style={{ opacity: smoothstep(0.52, 0.66, p) }}>
              {labels.slice(0, 3).map((label, i) => (
                <span key={label}>
                  <b style={{ color: colors[i] }}>{totals[i]}</b> {label}
                </span>
              ))}
            </div>
          </div>
          <svg
            viewBox="0 0 800 208"
            role="img"
            aria-label="Из 300 проверенных сообщений 11 с ошибками очистки, 150 содержат только речь, 138 речь и контекст, одно только контекст"
          >
            {points.map(({ x0, y0, x1, y1, part, slot }, i) => {
              const error = part === 3;
              const onset = error ? 0.09 + slot * 0.021 : 0.41 + (i % 15) * 0.006;
              const u = error
                ? smoothstep(onset + 0.025, onset + 0.14, p)
                : smoothstep(onset, onset + 0.23, p);
              const arc = Math.sin(Math.PI * u);
              const highlighted = error ? p >= onset : u > 0.1;
              return (
                <circle
                  key={i}
                  cx={x0 + (x1 - x0) * u}
                  cy={y0 + (y1 - y0) * u + arc * (error ? 22 : ((i % 5) - 2) * 5)}
                  r={5.9 + (error ? 2 * arc : 0) + (part === 2 ? 3 * u : 0)}
                  fill={highlighted ? colors[part] : '#459b9c'}
                />
              );
            })}
            <circle
              cx="714"
              cy="82"
              r={15 + 6 * (1 - approved)}
              fill="none"
              stroke={colors[2]}
              opacity={sorted * 0.64}
              strokeWidth="2"
            />
          </svg>
          <div className="audit-key">
            {p < 0.1 ? (
              'Одна точка — одно сообщение по разметке агента.'
            ) : (
              <>
                <i />
                {marked} из {n} исключено · {fmt((100 * marked) / n, 2)} %
              </>
            )}
          </div>
        </div>
        <div className="audit-verdict">
          <div className="audit-progress" style={{ opacity: 1 - approved }}>
            {p < 0.38
              ? 'Проверяем обе группы вручную. Человек отмечает ошибки очистки.'
              : 'После исключения ошибок человек разделяет оставшиеся сообщения по составу.'}
          </div>
          <div className="audit-ok" style={{ opacity: approved }}>
            <svg viewBox="0 0 64 64" aria-hidden="true">
              <circle cx="32" cy="32" r="31" fill="#06835f" />
              <path
                d="M16 33L27 44L49 21"
                fill="none"
                stroke="white"
                strokeWidth="6"
                strokeLinecap="round"
                strokeLinejoin="round"
                pathLength="1"
                strokeDasharray="1"
                strokeDashoffset={1 - smoothstep(0.77, 0.89, p)}
              />
            </svg>
            <div>
              <strong>
                {usable} из {n} пригодны для сравнения
              </strong>
              <span>На этих сообщениях сравним разметку BIO и агента с разметкой человека.</span>
            </div>
          </div>
        </div>
        <p className="caption" style={{ opacity: smoothstep(0.34, 0.45, p) }}>
          95%-й интервал Уилсона для доли ошибок в этой выборке — <b>{rateText}</b>. Доля пригодных сообщений{' '}
          {fmt((100 * usable) / n, 2)} % относится только к этим {n} проверкам. Общий порог качества очистки
          не задавали.
        </p>
      </section>
      <Notes
        title="Проверка очистки"
        source="Статья · Таблица 2 · cleaning_quality.csv"
        tip={
          <>
            <h3>Можно ли судить обо всём корпусе?</h3>
            <p>
              Для проверки взяли поровну сообщений двух типов среди прошедших очистку и принятых агентом. В
              полном корпусе доли этих типов другие. Чтобы узнать, сколько полезных сообщений потеряли при
              удалении, нужно отдельно проверить исключённые записи.
            </p>
            <p>
              Из 142 сообщений без контекста по агенту человек отнёс 10 к смешанным. Среди 147 с контекстом он
              выделил 18 только с речью и одно только с контекстом.
            </p>
            {params.N !== n && (
              <p>
                Вы задали N = {params.N}. Здесь результат исходных 300 проверок. Для новой выборки нужны
                ответы человека по {params.N / 2} сообщениям каждого типа.
              </p>
            )}
          </>
        }
      >
        <h3>Ошибки очистки по группам агента</h3>
        <p>
          Точка показывает долю ошибок. Линия — 95%-й доверительный интервал Уилсона на общей шкале от 0 до 12
          %.
        </p>
        <div className="audit-intervals">
          {rates.map(({ label, mistakes, size, pct, lo, hi }) => (
            <div key={label}>
              <div>
                <b>{label}</b>
                <span>
                  {mistakes} из {size}
                </span>
              </div>
              <div className="audit-estimate">
                <i style={{ left: (lo / 12) * 100 + '%', width: ((hi - lo) / 12) * 100 + '%' }} />
                <b style={{ left: (pct / 12) * 100 + '%' }} />
              </div>
              <div>
                <span>{fmt(pct, 2)} %</span>
                <span>
                  {fmt(lo, 2)}–{fmt(hi, 2)} %
                </span>
              </div>
            </div>
          ))}
        </div>
      </Notes>
    </>
  );
}
