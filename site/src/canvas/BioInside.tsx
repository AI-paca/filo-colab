import examples from '../data/inference.json';
import { decode, tags } from '../utils/viterbi';
import { clamp, fmt, smoothstep } from '../utils/transitions';
import { Notes, Switch, type SceneProps } from './common';
import './bio-inside.css';

const run = examples[0];
const { text, tokens, spans, trans } = run;
const { path, links, totals } = decode(run);
const words: number[][] = [];
tokens.forEach(({ a }, i) => {
  if (!i || text[a] === ' ' || text[a - 1] === '\n') words.push([]);
  words[words.length - 1].push(i);
});
const anchors = [
  [0, 0],
  [0.1, 0],
  [0.22, 14],
  [0.31, 14],
  [0.47, 36],
  [0.55, 36],
  [0.63, 52],
  [0.66, 52],
  [0.82, 0],
];
const label = ['Речь пользователя', 'Начало контекста', 'Продолжение контекста'];
const colors = ['#008f7d', '#8241e1', '#3875ee'];
const display = (word: string) => (word === '\n' ? '↵' : word.trim() || '␣');
const tokenName = (i: number) => display(text.slice(tokens[i].a, tokens[i].b));
const options = ['Исходный текст', 'Оценки модели', 'Выбор цепочки', 'Границы'];
function tokenCursor(p: number) {
  const i = anchors.findIndex(([t]) => p < t);
  if (i < 1) return 0;
  const [t, a] = anchors[i - 1],
    [end, b] = anchors[i];
  return a + (b - a) * smoothstep(t, end, p);
}
function tokenTime(index: number) {
  let a = 0.1,
    b = 0.63;
  for (let j = 0; j < 18; j++) {
    const m = (a + b) / 2;
    if (tokenCursor(m) < index) a = m;
    else b = m;
  }
  return b;
}
function explanation(p: number) {
  if (p < 0.1)
    return 'В коротком сообщении короче шести слов без признаков контекста сеть можно пропустить. Здесь 30 слов. Передаём исходный текст вместе с переносами ↵.';
  if (p < 0.21)
    return 'RuModernBERT видит весь текст и оценивает O, B и I для каждого токена. Дальше для каждой метки запоминаем лучший путь к ней слева.';
  if (p < 0.32)
    return 'У «Вчера» пока лидирует O. Путь к B тоже сохраняем. При обратном проходе именно он даст начало контекста. Из O сразу в I переходить нельзя.';
  if (p < 0.46)
    return 'Учитываем оценку метки и стоимость перехода с предыдущей. Точка между двумя предложениями о тюлене ещё не завершает контекст.';
  if (p < 0.56)
    return 'После «у воды.» лучший путь к O идёт из I. Дальше пользователь снова обращается к модели.';
  if (p < 0.66)
    return 'В конце выбираем метку с наибольшей суммой оценок. Видимые стрелки сохраняют для каждой метки лучший предыдущий вариант.';
  if (p < 0.82)
    return 'Идём справа налево по сохранённым переходам. Так алгоритм Витерби восстанавливает одну цепочку меток для всего сообщения.';
  return 'Объединяем B и следующие за ней I. Проверяем границы по предложениям и переносам в пределах двух слов. Здесь границы уже совпали. Учитываем речь пользователя до и после контекста.';
}
export function BioInside({ p, seek }: SceneProps) {
  const cursor = tokenCursor(p);
  const forward = p < 0.66,
    summary = p >= 0.82;
  const k = Math.round(cursor);
  const phase = summary ? 3 : !forward ? 2 : p < 0.1 ? 0 : 1;
  const offset = clamp(cursor - 3, 0, tokens.length - 7);
  const left = Math.max(0, Math.floor(offset) - 1);
  const best = (i: number) => (forward ? totals[i].indexOf(Math.max(...totals[i])) : path[i]);
  const x = (j: number) => 60 + 110 * (j - offset);
  const y = (i: number) => 48 + i * 39;
  const [a, b] = spans[0];
  const pick = (i: number) => seek(tokenTime(i));
  return (
    <>
      <section className="graphic centered bio-inside">
        <div className="inside-controls">
          <Switch values={options} selected={phase} change={(i) => seek([0.03, 0.26, 0.72, 1][i])} />
          <span>
            {summary ? (
              '1 фрагмент контекста'
            ) : phase === 0 ? (
              'Учебный пример'
            ) : (
              <>
                Токен{' '}
                <b>
                  {k + 1} / {tokens.length}
                </b>
              </>
            )}
          </span>
        </div>
        <div className="bio-reading" aria-label="Текст для разметки">
          {words.map((indices) => {
            const first = tokens[indices[0]],
              last = tokens[indices.at(-1)!];
            return (
              <span key={first.a}>
                {text[first.a] === ' ' && first.b - first.a > 1 ? ' ' : ''}
                <span className="bio-word">
                  {indices.map((i) => {
                    const chosen = summary || (!forward && i >= k);
                    const active = !summary && phase > 0 && i === k;
                    return (
                      <button
                        key={i}
                        className={
                          chosen ? 'tag-' + tags[path[i]] : i <= k && phase > 0 ? 'scanned' : 'future'
                        }
                        onClick={() => pick(i)}
                        aria-current={active ? 'step' : undefined}
                        aria-label={'Токен ' + (i + 1) + ' · ' + tokenName(i) + ' · ' + tags[path[i]]}
                      >
                        {tokenName(i) === '␣' ? '\u00a0' : tokenName(i)}
                      </button>
                    );
                  })}
                </span>
                {text[last.a] === '\n' ? <br /> : null}
              </span>
            );
          })}
        </div>
        <div className="chain-legend">
          {label.map((l, i) => (
            <span key={i}>
              <b style={{ color: colors[i] }}>{tags[i]}</b> {l}
            </span>
          ))}
        </div>
        {summary ? (
          <div className="bio-brackets">
            {[
              [0, a],
              [a, b],
              [b, text.length],
            ].map(([lo, hi], i) => (
              <div key={lo} className={i === 1 ? 'context' : ''}>
                <small>{i === 1 ? 'B → I · Контекст' : 'O · Речь пользователя'}</small>
                <b>{text.slice(lo, hi).trim()}</b>
              </div>
            ))}
          </div>
        ) : phase === 0 ? (
          <div className="bio-routing">
            <span>
              <b>30 слов</b>в исходном тексте
            </span>
            <i>→</i>
            <span>
              <b>RuModernBERT</b>разбиение на токены
            </span>
            <i>→</i>
            <span>
              <b>53 токена</b>включая два переноса
            </span>
          </div>
        ) : (
          <svg
            className="trellis"
            viewBox="0 0 780 147"
            role="img"
            aria-label="Расчёт оценок и обратный проход алгоритма Витерби"
            preserveAspectRatio="xMidYMid meet"
          >
            <defs>
              <clipPath id="trace-edge">
                <rect width="780" height="147" />
              </clipPath>
            </defs>
            <g clipPath="url(#trace-edge)">
              {links.slice(left, left + 9).map((row, n) =>
                row.map((source, dest) => {
                  const i = left + n;
                  const active = forward ? i === k - 1 && dest === best(k) : i >= k && dest === path[i + 1];
                  const end = x(i + 1) - 27;
                  return (
                    <g
                      key={i + '-' + dest}
                      fill="none"
                      stroke={active ? colors[dest] : '#8295ae'}
                      strokeWidth={active ? 3.5 : 1.6}
                      opacity={active ? 1 : forward && i >= k ? 0.13 : 0.48}
                    >
                      <path
                        d={
                          'M' +
                          (x(i) + 27) +
                          ',' +
                          y(source) +
                          ' C' +
                          (x(i) + 56) +
                          ',' +
                          y(source) +
                          ' ' +
                          (end - 29) +
                          ',' +
                          y(dest) +
                          ' ' +
                          end +
                          ',' +
                          y(dest)
                        }
                      />
                      <path d={'M' + (end - 6) + ',' + (y(dest) - 4) + ' l6 4 -6 4'} />
                    </g>
                  );
                }),
              )}
              {tokens.slice(left, left + 10).map((token, n) => {
                const i = left + n;
                return (
                  <g key={i} onClick={() => pick(i)} style={{ cursor: 'pointer' }}>
                    <text x={x(i)} y={17} textAnchor="middle" fontWeight={i === k ? 850 : 550}>
                      {tokenName(i)}
                    </text>
                    {tags.map((tag, j) => {
                      const selected = (forward ? i === k : i >= k) && j === best(i);
                      return (
                        <g key={tag} opacity={forward && i > k ? 0.46 : 1}>
                          <rect
                            x={x(i) - 27}
                            y={y(j) - 14}
                            width={54}
                            height={28}
                            rx={8}
                            fill={selected ? colors[j] : '#e5ebf1'}
                          />
                          <text
                            x={x(i)}
                            y={y(j) + 5}
                            fontSize={i === k && forward ? 13 : 16}
                            textAnchor="middle"
                            fill={selected ? '#fff' : '#536485'}
                          >
                            {tag}
                            {i === k && forward
                              ? token.scores[j] < -100
                                ? ' ×'
                                : ' ' + fmt(token.scores[j], 1)
                              : ''}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                );
              })}
              <rect
                x={x(k) - 29}
                width="58"
                y={y(best(k)) - 16}
                height="32"
                rx={9}
                fill="none"
                stroke="#f39818"
                strokeWidth="2"
              />
            </g>
          </svg>
        )}
        <div className="caption">{explanation(p)}</div>
      </section>
      <Notes
        title="RuModernBERT · алгоритм Витерби"
        source="cleaning/bio/model.py · router.py · веса e591427"
        tip={
          <>
            <h3>Что проверяет программа</h3>
            <p>
              Если слов меньше шести и нет признаков кода или контекста, программа возвращает пустой список
              границ. Такой путь прошли 100 754 сообщения из 473 520.
            </p>
            <p>
              Остальным сообщениям модель даёт три оценки на токен. Из оценок B и I вычитается 0,25. Метка I в
              начале и переход O → I запрещены.
            </p>
            <p>
              Алгоритм Витерби берёт максимум из сумм предыдущей оценки и перехода, затем прибавляет оценку
              текущей метки. Запоминает по одному предшественнику для O, B и I. Обратный проход даёт всю
              цепочку.
            </p>
            <p>
              Соседние фрагменты, разделённые только пробелами, объединяются. Границы уточняются по
              предложениям и переносам. Также проверяются короткие фрагменты между соседями, вводные фразы и
              вопросы.
            </p>
            <p>
              Вкладка «BIO-разбор» сравнивает два запуска модели на этом учебном тексте. В дополнительном
              запуске оба переноса заменены пробелами.
            </p>
          </>
        }
      >
        {summary ? (
          <>
            <strong>
              [{a}, {b})
            </strong>
            <p>Символы контекста, считая с нуля. Получили те же границы до и после уточнения.</p>
          </>
        ) : (
          <>
            <strong>
              {tokenName(k)} · {tags[best(k)]}
            </strong>
            <p>Оценки токена № {k + 1} после поправки</p>
            <div className="bio-scores">
              {tags.map((tag, i) => (
                <b key={i} style={{ color: colors[i] }}>
                  {tag} {tokens[k].scores[i] < -100 ? 'запрет' : fmt(tokens[k].scores[i], 2)}
                </b>
              ))}
            </div>
            {k > 0 && (
              <p>
                Путь к {tags[best(k)]} через {tags[links[k - 1][best(k)]]} имеет оценку{' '}
                {fmt(totals[k - 1][links[k - 1][best(k)]], 2)} + (
                {fmt(trans[links[k - 1][best(k)]][best(k)], 2)}) + ({fmt(tokens[k].scores[best(k)], 2)}) ≈{' '}
                {fmt(totals[k][best(k)], 2)}.
              </p>
            )}
          </>
        )}
      </Notes>
    </>
  );
}
