import { H1_DATA } from '../data/researchData';
import tables from '../data/figureTables.json';
import { risks } from '../data/results.json';
import { fmt, smoothstep } from '../utils/transitions';
import { Notes, type SceneProps } from './common';
import './benchmark.css';

const { direct, panelUsable, risk } = H1_DATA;
const agent = direct.agent;
const pct = (n: number) => fmt(n, 2) + ' %';

// Table 5 uses the fastest R regression, not the original regression
// selected by agreement. The latter has F1 = 66.38% in the article.
function fit(name: string, branch: string, count: number, color: string) {
  const row = tables[2].find(([code, model]) => code === branch && model.startsWith(name))!;
  return {
    name: (name === 'Логистическая' ? 'Регрессия' : name) + (count ? ' · ' + branch : ''),
    count,
    color,
    ms: +row[3],
    acc: +row[4],
    f1: +row[5],
    method: row[2],
  };
}
const models = [
  fit('BIO', 'BIO', 0, '#8261c7'),
  fit('Логистическая', 'R', 11, '#68839c'),
  fit('CatBoost', 'K', 12, '#6096c9'),
  fit('CatBoost', 'R', 11, '#4989ce'),
  fit('CatBoost', 'P', 13, '#246ce0'),
  { name: 'GPT-6', count: 0, color: '#008373', ms: null, acc: agent.acc, f1: agent.f1, method: 'Агент' },
];
const winner = models.length - 1;
const ranked = models.slice(0, winner).sort((a, b) => b.f1 - a.f1);
const best = ranked[0];
const baseline = models[0];

// One path per layer avoids animating 1200 DOM nodes. Each grid is a separate
// count ordered by outcome. Positions do not identify individual messages.
const dots = Array.from(
  { length: 600 },
  (_, k) => 'M' + ((k % 60) * 6 + 1) + ' ' + (Math.floor(k / 60) * 6 + 1) + 'h4v4h-4z',
).join('');
function Errors({ index, p }: { index: number; p: number }) {
  const { errorsP, n } = risk[index];
  const shown = Math.round(errorsP * smoothstep(0.45 + index * 0.055, 0.605 + index * 0.055, p));
  const full = Math.floor(shown / 60);
  const rest = shown % 60;
  const cut = 'bench-error-' + index;
  return (
    <div className="bench-errors">
      <div>
        <span>{index ? 'Состав' : 'Границы'}</span>
        <b style={{ opacity: 0.55 + (0.45 * shown) / errorsP }}>
          {errorsP} из {n}
        </b>
      </div>
      <svg viewBox="0 0 360 60" role="img" aria-label={'Ошибок ' + errorsP + ' из ' + n}>
        <defs>
          <clipPath id={cut}>
            <rect width={360} height={full * 6} />
            <rect width={rest * 6} y={full * 6} height={6} />
          </clipPath>
        </defs>
        <path d={dots} fill="#c7d7e0" />
        <path d={dots} fill={index ? '#d47921' : '#cc5137'} clipPath={'url(#' + cut + ')'} />
      </svg>
    </div>
  );
}

export function Benchmark({ p, params, seek }: SceneProps) {
  const compared = smoothstep(0.18, 0.22, p);
  const reorder = smoothstep(0.245, 0.335, p);
  const promote = smoothstep(0.795, 0.895, p);
  const chosen = smoothstep(0.895, 0.96, p);
  const audit = smoothstep(0.375, 0.45, p);
  const safety = params.errorLimitPct;
  const passing = [...risks.speech, ...risks.classification].filter((x) => 100 * x < safety).length;
  return (
    <>
      <section className="graphic centered benchmark" aria-label="Выбор разметки для корпуса">
        <div className="bench-track">
          <button
            className="bench-head"
            title="Перейти к сравнению на ручной разметке"
            onClick={() => seek(0.36)}
          >
            <span>Модель</span>
            <span>F1 речи · {panelUsable} сообщений</span>
            <span>Время, мс</span>
          </button>
          <div className="bench-race">
            {models.map((model, i) => {
              const isAgent = i === winner;
              const enter = isAgent ? 0.695 : i * 0.033;
              const appear = smoothstep(enter, enter + 0.045, p);
              const progress = smoothstep(enter, enter + 0.115, p);
              const sorted = i + (ranked.indexOf(model) - i) * reorder;
              const position = isAgent ? winner * (1 - promote) : sorted + promote;
              return (
                <div
                  key={model.name}
                  className="bench-line"
                  data-agent={isAgent}
                  style={{
                    transform: 'translateY(' + 100 * position + '%)',
                    opacity: appear,
                    zIndex: isAgent ? 2 : model === best ? 1 : 0,
                  }}
                >
                  <div className="bench-name">
                    <b>
                      {model.name}
                      {isAgent && (
                        <svg viewBox="0 0 24 24" aria-hidden="true" style={{ opacity: chosen }}>
                          <circle cx="12" cy="12" r="12" fill="currentColor" />
                          <path
                            d="m6 12 4 4 8-8"
                            fill="none"
                            stroke="white"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth="2.5"
                            pathLength="1"
                            strokeDasharray="1"
                            strokeDashoffset={1 - chosen}
                          />
                        </svg>
                      )}
                    </b>
                    {model.count > 0 && <small>{model.count} признаков</small>}
                    {isAgent && <small>агент</small>}
                  </div>
                  <div className="bench-meter">
                    <div>
                      <i style={{ background: model.color, width: model.f1 * progress + '%' }} />
                    </div>
                    <b style={{ opacity: progress }}>{pct(model.f1)}</b>
                  </div>
                  <div
                    className="bench-time"
                    title={model.ms === null ? 'Скорость агента не замеряли' : model.method}
                  >
                    {model.ms === null ? '—' : fmt(model.ms, 3)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        <div className="bench-check">
          <div className="bench-vs bench-bases" style={{ opacity: 1 - compared }}>
            <span>
              <b>K</b> · всё ядро
            </span>
            <span>
              <b>P</b> · части речи и пунктуация
            </span>
            <span>
              <b>R</b> · пунктуация
            </span>
          </div>
          <div
            className="bench-vs"
            style={{
              opacity: compared - audit,
              transform: 'translateY(' + 15 * (1 - compared - audit) + 'px)',
            }}
          >
            <b>CatBoost P</b>
            <span>
              F1 выше BIO на <b>{fmt(best.f1 - baseline.f1, 2)} п. п.</b>
            </span>
            <span>
              Обработка в <b>{fmt(baseline.ms! / best.ms!, 1)} раза</b> быстрее
            </span>
          </div>
          <div
            className="bench-audit"
            style={{
              opacity: audit,
              transform: 'translateY(' + 15 * (1 - audit) + 'px)',
              visibility: audit ? 'visible' : 'hidden',
            }}
          >
            <button title="Посмотреть проверку ошибок" onClick={() => seek(0.67)}>
              Ошибки CatBoost P · 600 сообщений по разметке агента
            </button>
            <div>
              <Errors index={0} p={p} />
              <Errors index={1} p={p} />
            </div>
          </div>
        </div>
        <div className="caption">
          {p < 0.195 ? (
            <>
              К признакам окна L(t) добавили длину, структуру и состав символов сообщения. Для каждого набора
              подобрали модель и измерили время разметки.
            </>
          ) : p < 0.395 ? (
            <>
              На ручной разметке <b>CatBoost P</b> с 13 признаками обошёл BIO. Но можно ли доверить ему
              границы вставок?
            </>
          ) : p < 0.725 ? (
            <>
              Один лишний или пропущенный символ речи — ошибка границы. Даже нижняя граница
              <b> 95%-го интервала Клоппера — Пирсона</b> для худшего типа сообщений выше допуска 5 %.
            </>
          ) : (
            <>
              Для анализа диалогов <b>выбрали разметку GPT-6</b>. На тех же {panelUsable} сообщениях его F1
              составил {pct(agent.f1)}. У лучшей модели на L(t) — {pct(best.f1)}.
            </>
          )}
        </div>
      </section>
      <Notes
        title="Что сравнивали с человеком"
        source="Таблицы 3 и 5 · Рисунок 2 · H1.2"
        tip={
          <>
            <h3>Как проверяли ошибки</h3>
            <p>
              По разметке агента взяли по 200 сообщений каждого типа. Только речь, только контекст или обе
              части. Для каждого сообщения взяли отдельный диалог.
            </p>
            <p>
              Одна точка — одно сообщение. В каждой сетке сначала показаны ошибки. На трёх вариантах CatBoost
              доля ошибок границ составила 57,5–59,2 %, состава — 40,3–41,0 %.
            </p>
            <p>
              Для каждого типа сообщений рассчитали точный интервал Клоппера — Пирсона. Верхняя граница риска
              должна быть ниже 5 % для всех трёх типов. При выбранном пороге {fmt(safety)} % проходят{' '}
              {passing} из 6 проверок границ и состава.
            </p>
            <p>
              Для меток GPT-6 время не измеряли. Для остальных указано среднее время после прогрева от
              исходного текста до границ фрагментов.
            </p>
          </>
        }
      >
        <strong>{pct(agent.f1)}</strong>
        <p>
          F1 агента на {panelUsable} сообщениях, размеченных человеком. F1 учитывает и найденную долю
          авторской речи, и лишний текст, принятый за речь.
        </p>
        <table className="bench-data">
          <thead>
            <tr>
              <th>Модель</th>
              <th>Совпадение</th>
              <th>F1 речи</th>
            </tr>
          </thead>
          <tbody>
            {[models[winner], ...ranked].map((m) => (
              <tr key={m.name}>
                <td>{m.name}</td>
                <td>{pct(m.acc)}</td>
                <td>{pct(m.f1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          K включает всё ядро, P — части речи и пунктуацию, R — пунктуацию. К каждой основе подбирали
          дополнительные признаки. В таблице приведена быстрая регрессия R. У исходной регрессии F1 составил
          66,38 %.
        </p>
        <p>
          CatBoost P с разбором Natasha обошёл BIO по F1 на панели подбора. На этой же панели выбирали модели.
          Значимость разности и перенос результата на новые диалоги не проверяли.
        </p>
      </Notes>
    </>
  );
}
