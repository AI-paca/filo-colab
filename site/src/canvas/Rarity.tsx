import { useState } from 'react';
import { fmt, smoothstep, clamp } from '../utils/transitions';
import { Notes, Switch, type SceneProps } from './common';
import samples from '../data/actProfiles.json';
import labels from '../data/labels.json';
import './act-profiles.css';

const label: Record<string, string> = {
  ...labels,
  cnt_gerunds_all: 'все деепричастия',
  cnt_nouns_all: 'все существительные',
  cnt_participles_all: 'все причастия',
  cnt_pos_adjf: 'полные прилагательные',
  cnt_pos_adjs: 'краткие прилагательные',
  cnt_pos_advb: 'наречия',
  cnt_pos_conj: 'союзы',
  cnt_pos_infn: 'инфинитивы',
  cnt_pos_intj: 'междометия',
  cnt_pos_numr: 'числительные',
  cnt_pos_other: 'другие части речи',
  cnt_pos_prcl: 'частицы',
  cnt_pos_pred: 'предикативы',
  cnt_pos_prep: 'предлоги',
  cnt_pos_pron: 'местоимения',
  cnt_pos_prtf: 'полные причастия',
  cnt_pos_prts: 'краткие причастия',
  cnt_pos_verb: 'личные формы глаголов',
  cnt_verbs_all: 'все глаголы',
  pos_adjective: 'прилагательные',
  ru_oov_words: 'слова вне словаря',
  total_content_words: 'знаменательные слова',
  cnt_verb_impf: 'глаголы несовершенного вида',
  cnt_verb_intr: 'непереходные глаголы',
  b_indc_pres_futr: 'настоящее и будущее время',
  cnt_verb_impr_sing: 'императивы единственного числа',
};
const sign = (v: number, digits = 2) => (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v), digits);
const bounds = (interval: number[]) => interval.map((x) => 100 * x);
const digits = (value: number) =>
  Math.abs(value) > 0 && Math.abs(value) < 0.01
    ? Math.max(3, 1 - Math.floor(Math.log10(Math.abs(value))))
    : 2;
const signedValue = (value: number) => sign(value, digits(value));
const ciText = (ci: number[]) => ci.map(signedValue).join(' … ');
const names = ['Части речи', 'Сущ.', 'Глаголы', 'Прил.', 'Местоим.', 'Другие формы', 'Знаки'];
function family(k: string) {
  if (k.startsWith('cnt_noun_')) return 1;
  if (/^cnt_(verb|impr|infn)_/.test(k) || k === 'b_impr') return 2;
  if (k.startsWith('cnt_adj_')) return 3;
  if (k.startsWith('cnt_pron_')) return 4;
  if (/^cnt_(grnd|prtf|prcl)_/.test(k)) return 5;
  if (k.startsWith('raw_')) return 6;
  return 0;
}
type Key = keyof (typeof samples)[number]['request'];
const keys = Object.keys(samples[0].request) as Key[];
// Fix feature positions across both starts. Neither series determines the order on its own.
const total = (k: Key) => samples[0].request[k] + samples[0].command[k];
keys.sort((a, b) => family(a) - family(b) || total(b) - total(a));
const groups = names.map((name, i) => ({
  name,
  offset: keys.findIndex((k) => family(k) === i),
  n: keys.filter((k) => family(k) === i).length,
}));
const models = samples.map((s) => {
  const values = keys.map((k, i) => ({
    i,
    key: k,
    name: label[k],
    req: 100 * s.request[k],
    cmd: 100 * s.command[k],
    gap: 100 * (s.command[k] - s.request[k]),
    requestCI: bounds(s.requestCI[k]),
    commandCI: bounds(s.commandCI[k]),
    interval: bounds(s.gapCI[k]),
  }));
  const ranked = [...values].sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));
  const low = ranked.filter((d) => Math.abs(d.gap) < 1).length;
  const csv = [
    [
      'Признак',
      'Код',
      'Просьба на 100 слов',
      'Низ 95% просьба',
      'Верх 95% просьба',
      'Команда на 100 слов',
      'Низ 95% команда',
      'Верх 95% команда',
      'Команда минус просьба',
      'Низ 95% разность',
      'Верх 95% разность',
      'ДИ исключает ноль',
    ],
    ...values.map((d) => [
      d.name,
      d.key,
      d.req,
      ...d.requestCI,
      d.cmd,
      ...d.commandCI,
      d.gap,
      ...d.interval,
      d.interval[0] > 0 || d.interval[1] < 0 ? 'да' : 'нет',
    ]),
  ]
    .map((row) => row.join(';'))
    .join('\r\n');
  return {
    ...s,
    values,
    ranked,
    inCommands: ranked.filter((d) => d.interval[0] > 0),
    inRequests: ranked.filter((d) => d.interval[1] < 0),
    low,
    download: 'data:text/csv;charset=utf-8,%EF%BB%BF' + encodeURIComponent(csv),
  };
});
const maximum =
  Math.ceil(Math.max(...models.flatMap((s) => s.values.map((d) => Math.max(d.req, d.cmd)))) / 10) * 10;
const limit = Math.ceil(
  Math.max(...models.flatMap((s) => s.values.flatMap((d) => d.interval.map(Math.abs)))),
);
const focus = ['cnt_verb_impr', 'cnt_verb_2p', 'cnt_pos_advb'];
const xs = 8,
  h = 136,
  wide = keys.length * xs;
type Model = (typeof models)[number];
function Differences({
  row,
  reveal,
  expanded,
  onSelect,
}: {
  row: Model;
  reveal: number;
  expanded: boolean;
  onSelect: (index: number) => void;
}) {
  return (
    <div className="ap-intervals" data-expanded={expanded}>
      {[row.inRequests, row.inCommands].map((group, j) => (
        <section key={j} className={j ? 'ap-cmd' : 'ap-req'}>
          <h3>
            Чаще в {j ? 'командах' : 'просьбах'} <b>{group.length}</b>
          </h3>
          <div className="ap-list" data-scroll={expanded ? '' : undefined} key={String(expanded) + row.turns}>
            {(expanded ? group : group.slice(0, 4)).map((d, i) => {
              const [lo, hi] = d.interval;
              const k = smoothstep(0.1 + Math.min(i, 3) * 0.11, 0.64 + Math.min(i, 3) * 0.11, reveal);
              const offset = (100 * k) / limit;
              return (
                <button key={d.key} className="ap-gap" onClick={() => onSelect(d.i)} style={{ opacity: k }}>
                  <span className="ap-feature">{d.name}</span>
                  <span className="ap-effect">
                    <b>{signedValue(d.gap)}</b> <small>{ciText(d.interval)}</small>
                  </span>
                  <span className="ap-ruler" aria-hidden="true">
                    <i className="ap-distance" style={{ width: Math.abs(d.gap) * offset + '%' }} />
                    <i
                      className="ap-range"
                      style={{
                        left: Math.min(Math.abs(lo), Math.abs(hi)) * offset + '%',
                        width: (hi - lo) * offset + '%',
                      }}
                    />
                    <i className="ap-point" style={{ left: Math.abs(d.gap) * offset + '%' }} />
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

export function Rarity({ p, seek }: SceneProps) {
  const [start, choose] = useState(0);
  const [manual, select] = useState<number | null>(null);
  const row = models[start];
  const [expanded, setExpanded] = useState(false);
  const { values, ranked } = row;
  const matched = row.inCommands.length + row.inRequests.length;
  const reveal = smoothstep(0.705, 0.905, p);
  const showResults = p >= 0.722;
  const merge = smoothstep(0.14, 0.31, p);
  const diffs = smoothstep(0.31, 0.43, p);
  const active =
    manual ??
    (p < 0.31
      ? -1
      : p < 0.42
        ? values.findIndex((d) => d.key === focus[2])
        : p < 0.51
          ? values.findIndex((d) => d.key === focus[1])
          : ranked[0].i);
  const selected = values[Math.max(0, active)];
  const requestBase = h + 6,
    commandBase = requestBase + 158 * (1 - merge);
  const describe = (count: number) => fmt(count) + ' · ' + fmt((100 * count) / row.turns, 2) + ' %';
  const baseline = 236;
  return (
    <>
      <section className="graphic centered act-profiles">
        <div className="ap-head">
          <span className="ap-req">
            Просьбы <b>{describe(row.requests)}</b>
          </span>
          <Switch
            values={['С 1-го хода', 'Со 2-го хода']}
            selected={start}
            change={(i) => {
              choose(i);
              select(null);
              setExpanded(false);
              seek(showResults ? 1 : 0, !showResults);
            }}
          />
          <span className="ap-cmd">
            Команды <b>{describe(row.commands)}</b>
          </span>
        </div>
        <div className="ap-nav">
          <Switch
            values={['Профили', 'Различия · ' + matched + '/148']}
            selected={showResults ? 1 : 0}
            change={(i) => {
              select(null);
              setExpanded(false);
              seek(i ? 1 : 0.65);
            }}
          />
          {showResults ? (
            <>
              <span className="ap-guide">Команды минус просьбы на 100 слов · 95%-й ДИ не включает ноль</span>
              <button className="ap-all" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                {expanded ? 'Крупнейшие отличия' : 'Все отличия (' + matched + ')'}
              </button>
            </>
          ) : (
            <div className="ap-mode">
              <span>{merge === 1 ? 'Общая часть профилей' : 'Среднее на 100 слов'}</span>
              <span>{diffs === 1 ? 'Внизу — разность и 95%-й ДИ' : 'Столбец — признак'}</span>
            </div>
          )}
        </div>
        <div className="ap-stage">
          {showResults && (
            <Differences
              row={row}
              reveal={reveal}
              expanded={expanded}
              onSelect={(i) => {
                select(i);
                seek(0.65);
              }}
            />
          )}
          <div
            className="ap-overview"
            inert={showResults}
            style={{
              opacity: 1 - smoothstep(0.687, 0.742, p),
              transform: 'translateY(' + -12 * reveal + 'px)',
            }}
          >
            <div
              className="ap-chart"
              role="slider"
              tabIndex={0}
              data-grid=""
              aria-label="Признак"
              aria-valuemin={1}
              aria-valuemax={keys.length}
              aria-valuenow={Math.max(1, active + 1)}
              aria-valuetext={
                selected.name +
                ', разность ' +
                signedValue(selected.gap) +
                ', 95% ДИ ' +
                ciText(selected.interval)
              }
              onPointerMove={(e) => {
                const box = e.currentTarget.getBoundingClientRect();
                select(
                  clamp(Math.floor(((e.clientX - box.x) / box.width) * keys.length), 0, keys.length - 1),
                );
              }}
              onPointerLeave={() => select(null)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                  e.preventDefault();
                  select(clamp(active + (e.key === 'ArrowLeft' ? -1 : 1), 0, keys.length - 1));
                }
              }}
            >
              <svg viewBox={'0 0 ' + wide + ' 310'} preserveAspectRatio="none" aria-hidden="true">
                {groups.map((g, i) => (
                  <rect
                    key={g.name}
                    x={xs * g.offset}
                    width={xs * g.n}
                    height="310"
                    fill="currentColor"
                    opacity={i % 2 ? 0.056 : 0.016}
                  />
                ))}
                {[requestBase, commandBase].map((base, i) => (
                  <g key={i} opacity={i ? 1 - merge : 1}>
                    <path d={'M0 ' + base + 'h' + wide} stroke="currentColor" opacity=".38" />
                    <path
                      d={'M0 ' + (base - h / 2) + 'h' + wide + ' M0 ' + (base - h) + 'h' + wide}
                      stroke="currentColor"
                      opacity=".19"
                      strokeDasharray="3 5"
                    />
                  </g>
                ))}
                <g opacity={diffs}>
                  <path d={'M0 ' + baseline + 'h' + wide} stroke="currentColor" opacity=".45" />
                </g>
                {values.map(({ i, req, cmd, gap, key, interval }) => {
                  const scale = (smoothstep(0.001 + i * 0.00042, 0.13 + i * 0.00042, p) * h) / maximum;
                  const delta = (gap * diffs * 63) / limit;
                  const top = baseline - (interval[1] * diffs * 63) / limit;
                  const bottom = baseline - (interval[0] * diffs * 63) / limit;
                  const common = Math.max(
                    0,
                    Math.min(req * scale, cmd * scale - (commandBase - requestBase)),
                  );
                  return (
                    <g key={key} transform={'translate(' + (i * xs + 1) + ',0)'}>
                      {i === active && (
                        <rect x="-2" width="10" height="310" rx="3" fill="currentColor" opacity=".13" />
                      )}
                      <rect width="6" y={requestBase - req * scale} height={req * scale} fill="#3182ed" />
                      <rect width="6" y={commandBase - cmd * scale} height={cmd * scale} fill="#f68d2a" />
                      <rect width="6" y={requestBase - common} height={common} fill="#78949f" />
                      <rect
                        width="6"
                        y={baseline - Math.max(0, delta)}
                        height={Math.abs(delta)}
                        fill={delta < 0 ? '#3182ed' : '#f68d2a'}
                        opacity={interval[0] <= 0 && interval[1] >= 0 ? 0.34 : 1}
                      />
                      <path
                        className="ap-whisker"
                        d={'M.6 ' + top + 'h4.8 M3 ' + top + ' V' + bottom + ' M.6 ' + bottom + 'h4.8'}
                        fill="none"
                        stroke="var(--ink)"
                        strokeWidth={active === i ? 1.85 : 1.15}
                        opacity={smoothstep(0.395, 0.49, p)}
                      />
                    </g>
                  );
                })}
              </svg>
              <div className="ap-tick" style={{ top: '2%' }}>
                {maximum}
              </div>
              <div className="ap-tick" style={{ top: '46%' }}>
                0
              </div>
              <div className="ap-tick" style={{ top: '53%', opacity: 1 - merge }}>
                {maximum}
              </div>
              <div className="ap-tick" style={{ top: '97%', opacity: 1 - merge }}>
                0
              </div>
              <div className="ap-tick" style={{ top: '55%', opacity: diffs }}>
                +{limit}
              </div>
              <div className="ap-tick" style={{ top: '76%', opacity: diffs }}>
                0
              </div>
              <div className="ap-tick" style={{ top: '96%', opacity: diffs }}>
                −{limit}
              </div>
              {groups.map((g) => (
                <div
                  className="ap-label"
                  key={g.name}
                  style={{ left: (100 * (g.offset + g.n / 2)) / keys.length + '%' }}
                >
                  {g.name}
                </div>
              ))}
            </div>
            <div className="ap-readout">
              {active >= 0 ? (
                <>
                  <strong>{selected.name}</strong>
                  <span className="ap-req">
                    Просьбы <b>{fmt(selected.req, 2)}</b>
                  </span>
                  <span className="ap-cmd">
                    Команды <b>{fmt(selected.cmd, 2)}</b>
                  </span>
                  <span>
                    Δ <b>{signedValue(selected.gap)}</b>
                  </span>
                  <span>
                    95% ДИ <b>{ciText(selected.interval)}</b>
                  </span>
                </>
              ) : (
                <>У каждой реплики 148 значений. Совместим столбцы одного и того же признака.</>
              )}
            </div>
          </div>
        </div>
        <div className="caption">
          {showResults ? (
            <>
              <b>В командах больше императивов и меньше наречий. К концу диалога всё наоборот.</b> Переход от
              просьб к командам сам по себе не объясняет этих изменений.
              <small className="ap-caveat">
                У {matched} из 148 признаков 95%-й интервал разности не включает ноль. Поправку на 148
                сравнений не применяли.
              </small>
            </>
          ) : p < 0.4 ? (
            <>
              У {fmt(row.mixed)} ходов есть обе метки. Они входят в обе группы. Всего в этом отрезке{' '}
              {fmt(row.turns)} ходов.
            </>
          ) : (
            <>
              <b>У {row.low} из 148 признаков разница меньше одного случая на 100 слов.</b> Самое большое
              расхождение — {ranked[0].name}. Средние по группам ещё не показывают, можно ли узнать просьбу по
              одной реплике.
            </>
          )}
        </div>
      </section>
      <Notes
        title="Два средних профиля L(t)"
        source="Дополнительный расчёт · Таблица 11 · act_profiles.py"
        tip={
          <>
            <p>
              Для каждого хода берём до 161 русского слова пользователя. Делим число событий на длину хода в
              словах и умножаем на 100. Затем усредняем по ходам, чтобы длинные сообщения не получали большего
              веса.
            </p>
            <p>
              У 148 признаков анализа речи есть пересечения. Один глагол может попасть сразу в несколько
              столбцов. Разность в один случай на 100 слов — ориентир для чтения графика. Статистическую
              проверку по диалогам проводим отдельно.
            </p>
            <h3>Как рассчитаны 95%-е интервалы</h3>
            <p>
              5 000 раз выбираем с возвращением {fmt(row.dialogs)} диалога целиком. В каждом повторе по тем же
              диалогам считаем обе средние и вычитаем частоту в просьбах из частоты в командах. Берём границы
              на уровнях 2,5 и 97,5 процента. Смешанные ходы остаются в обеих группах.
            </p>
            <p>
              Чёрточки показывают 95%-й доверительный интервал разности. Отбор по нулю сделан для каждого
              признака отдельно. При 148 сравнениях часть отличий может возникнуть случайно. Метки GPT-6
              считаем заданными.
            </p>
            <p>
              При прямом сравнении оставляем только ходы с одной из двух меток. Нужны хотя бы три таких хода в
              диалоге и оба вида обращений. Подходят {row.eligible} из {fmt(row.dialogs)} диалогов.
            </p>
          </>
        }
      >
        <h3>Сравним с изменениями к концу диалога</h3>
        <p>
          В командах на 100 слов в среднем на{' '}
          {fmt(100 * (row.command.cnt_verb_impr - row.request.cnt_verb_impr), 2)} больше императивов и на{' '}
          {fmt(100 * (row.request.cnt_pos_advb - row.command.cnt_pos_advb), 2)} меньше наречий. В H3 оба
          сдвига идут в обратную сторону. По средним нельзя определить тон отдельной реплики.
        </p>
        <strong>Просьбы · {fmt(row.requests)}</strong>
        <p>
          По меткам GPT-6 команд в {fmt(row.commands / row.requests, 1)} раза больше, чем просьб. Метки
          вручную не проверялись.
        </p>
        <table className="paired-details">
          <thead>
            <tr>
              <th>На 100 слов</th>
              <th>Просьба</th>
              <th>Команда</th>
              <th>Δ</th>
            </tr>
          </thead>
          <tbody>
            {ranked.slice(0, 7).map((d) => (
              <tr key={d.key}>
                <td>{d.name}</td>
                <td>{fmt(d.req, 2)}</td>
                <td>{fmt(d.cmd, 2)}</td>
                <td>{sign(d.gap)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <a href={row.download} download={'L-acts-' + (start + 1) + '.csv'}>
          Скачать 148 признаков с интервалами · CSV
        </a>
      </Notes>
    </>
  );
}
