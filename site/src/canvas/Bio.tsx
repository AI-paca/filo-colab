import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { H1_DATA } from '../data/researchData';
import { fmt, smoothstep } from '../utils/transitions';
import { Bars, Notes, Switch, purple, teal, type SceneProps } from './common';
import { Connections } from './Connections';
import './bio-choice.css';

const choiceAt = 0.68;
const { bio, agent } = H1_DATA.direct;
const train = 306774;
const validation = 81991;

// The reviewer annotated [7, 36), the agent agreed and the saved BIO
// context_spans were empty. The words illustrate the spans, not hidden logits.
const parts = ['напиши', 'Добро', 'пожаловать', 'на', 'мой', 'сайт', '!', 'на', 'английском'];
const reference = parts.map((_, i) => (i === 1 ? 'B' : i > 1 && i < 7 ? 'I' : 'O'));
const total = parts.join('').length;
const intersection = parts.filter((_, i) => reference[i] === 'O').join('').length;

export function Bio({ p, seek }: SceneProps) {
  const [force, setForce] = useState<number | null>(null);
  useEffect(() => {
    if (p === 0) setForce(null);
  }, [p]);
  const t = p / choiceAt;
  const mode = p >= choiceAt ? 2 : (force ?? Number(t >= 0.65));
  const controls = (
    <Switch
      values={['Человек и GPT‑6', 'Если граница пропущена · BIO', 'Выбор разметки']}
      selected={mode}
      change={(v) => {
        if (v === 2) {
          setForce(null);
          const animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          seek(animate ? choiceAt : 1, animate);
        } else {
          setForce(v);
          seek(choiceAt * (v ? 0.9 : 0.59));
        }
      }}
    />
  );
  if (mode === 2)
    return (
      <>
        <section className="graphic centered bio-demo bio-choice">
          {controls}
          <Choice p={p} />
        </section>
        <Notes
          title="Согласие с человеком"
          source="Таблица 3 · 289 пригодных сообщений"
          tip={
            <>
              <h3>Как читали разметку</h3>
              <p>
                Сначала считали долю одинаково помеченных символов без пробелов в каждом сообщении. Затем
                усредняли доли по сообщениям.
              </p>
              <p>
                Для F1 удваиваем число символов, которые оба отнесли к речи пользователя, и делим на сумму
                длин выделенной ими речи. F1 учитывает и пропущенную речь, и лишние вставки.
              </p>
              <p>
                Коэффициент φ Пирсона показывает связь между двумя разметками символов. Для каждого символа
                есть два варианта — речь пользователя или контекст. Чем ближе φ к единице, тем сильнее
                согласие с человеком.
              </p>
              <h3>Ограничение проверки</h3>
              <p>
                Ручная панель помогала выбрать признаки и итоговую модель. Поэтому оценка качества на ней
                может быть завышена.
              </p>
            </>
          }
        >
          <p>Сколько сообщений совпало с ручной разметкой целиком</p>
          <Bars
            rows={[
              ['BIO', bio.exact, purple, fmt(bio.exact)],
              ['GPT‑6', agent.exact, teal, fmt(agent.exact)],
            ]}
            max={H1_DATA.panelUsable}
            progress={smoothstep(choiceAt, 0.78, p)}
          />
          <p>
            Из {H1_DATA.panelDrawn} сообщений {H1_DATA.panelDrawn - H1_DATA.panelUsable} исключили из
            сравнения из-за ошибок очистки. Все {H1_DATA.panelDrawn} оставили за пределами обучения и
            внутренней проверки.
          </p>
          <p>
            Для обучения взяли {fmt(126387)} диалогов, для внутренней проверки — {fmt(32863)}.
          </p>
        </Notes>
      </>
    );
  const n = Math.min(parts.length, Math.floor(t * 18) + 1);
  const tags = reference.map((t) => (mode ? 'O' : t));
  const missed = mode === 1;
  const groups = parts.slice(0, n).reduce<{ author: boolean; words: string[] }[]>((rows, word, i) => {
    const author = tags[i] === 'O';
    if (!rows.length || tags[i] === 'B' || rows.at(-1)!.author !== author) rows.push({ author, words: [] });
    rows.at(-1)!.words.push(word);
    return rows;
  }, []);
  return (
    <>
      <section className="graphic centered bio-demo">
        {controls}
        <div className="bio-flow">
          <div className="bio-line">
            {parts.map((word, i) => (
              <button
                key={i}
                className={i < n ? tags[i] + (missed && reference[i] !== 'O' ? ' error' : '') : ''}
                onClick={() => {
                  setForce(mode);
                  seek((choiceAt * (i + 0.25)) / 18);
                }}
                aria-current={i === n - 1 ? 'step' : undefined}
              >
                <span>{word}</span>
                <b>{i < n ? tags[i] : '·'}</b>
              </button>
            ))}
          </div>
          <div className="bio-spans">
            {groups.map(({ author, words }, i) => (
              <div key={i + '-' + mode} className={author ? 'author' : 'insert'}>
                <small>{author ? 'Речь пользователя' : 'Контекст'}</small>
                {words.join(' ').replace(' !', '!')}
              </div>
            ))}
          </div>
          <Connections
            from=".bio-line [aria-current]"
            to=".bio-spans div:last-child small"
            phase={Math.min(0.96, (t * 18) % 1)}
          />
        </div>
        <div className="bio-key">
          <span>
            <b>B</b> Начало контекста
          </span>
          <span>
            <b>I</b> Продолжение
          </span>
          <span>
            <b>O</b> Речь пользователя
          </span>
        </div>
        <p className="caption" aria-live="polite">
          {missed ? (
            <>
              BIO не нашла контекст. К речи пользователя ошибочно отнесли «Добро пожаловать на мой сайт!».
              Вместо {intersection} символов речи пользователя получили {total}.
            </>
          ) : n < 2 ? (
            'Метка O оставляет «напиши» в речи пользователя.'
          ) : n < 8 ? (
            'На слове «Добро» начинается контекст. Каждая метка I продолжает его.'
          ) : (
            'На втором «на» снова стоит O. К речи пользователя относятся две части сообщения «напиши … на английском».'
          )}
        </p>
      </section>
      <Notes
        title="Проверка границы"
        source="Таблица 3 · 289 сообщений"
        tip={
          <>
            <h3>Что такое индекс Жаккара</h3>
            <p>
              Считаем символы без пробелов. Сколько символов и человек, и модель отнесли к речи пользователя?
              Делим на число символов, которые к речи отнёс хотя бы один из них.
            </p>
            <p>
              Здесь совпали {intersection} из {total}. Индекс Жаккара для BIO равен{' '}
              {fmt((100 * intersection) / total, 2)} %. Для агента совпали все {intersection} из{' '}
              {intersection}.
            </p>
            <p>
              B и I задают границы контекста. После выбора цепочки алгоритм уточняет края. На экране показаны
              итоговые границы, токены объединены в слова.
            </p>
          </>
        }
      >
        <p>Индекс Жаккара по всей ручной панели</p>
        <Bars
          rows={[
            ['BIO', bio.jaccard, purple, fmt(bio.jaccard, 2) + ' %'],
            ['GPT‑6', agent.jaccard, teal, fmt(agent.jaccard, 2) + ' %'],
          ]}
          max={100}
          progress={smoothstep(0, 0.35, t)}
        />
        <p>
          Целиком совпали {bio.exact} разметки BIO и {agent.exact} разметок GPT‑6 из {H1_DATA.panelUsable}.
        </p>
      </Notes>
    </>
  );
}

function Choice({ p }: { p: number }) {
  const select = smoothstep(0.77, 0.82, p);
  const branch = smoothstep(0.8, 0.88, p);
  const split = smoothstep(0.835, 0.89, p);
  return (
    <div className="choice-body">
      <table aria-label="Согласие с ручной разметкой">
        <thead>
          <tr>
            <th>Разметка</th>
            <th>Совпадение</th>
            <th>Дайс (F1 речи)</th>
            <th>φ Пирсона</th>
          </tr>
        </thead>
        <tbody>
          {(
            [
              ['BIO', bio],
              ['GPT‑6', agent],
            ] as const
          ).map(([model, result], i) => (
            <tr key={model}>
              <th scope="row">
                {model}
                {i === 1 && (
                  <Check aria-hidden style={{ opacity: select, transform: 'scale(' + select + ')' }} />
                )}
              </th>
              {[result.acc, result.f1].map((value, j) => (
                <td key={j}>
                  <strong>{fmt(value, 2)} %</strong>
                  <div className="choice-track">
                    <i style={{ width: value * smoothstep(choiceAt + 0.03 * j, 0.75 + 0.03 * j, p) + '%' }} />
                  </div>
                </td>
              ))}
              <td className="choice-phi">
                <strong>{fmt(result.phi, 3)}</strong>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <strong
        className="choice-winner"
        style={{ opacity: select, transform: 'translateY(' + 8 * (1 - select) + 'px)' }}
      >
        У GPT‑6 выше все три оценки. На его разметке обучаем модель с признаками L(t).
      </strong>
      <svg viewBox="0 0 800 44" preserveAspectRatio="none" aria-hidden>
        {[-1, 1].map((dir) => (
          <path
            key={dir}
            d={'M400 0 C400 34 ' + (400 + dir * 200) + ' 10 ' + (400 + dir * 200) + ' 44'}
            pathLength="1"
            strokeDasharray="1"
            strokeDashoffset={1 - branch}
          />
        ))}
      </svg>
      <div className="choice-groups" style={{ opacity: split }}>
        <div>
          <b>{fmt(train)}</b>сообщения для обучения
        </div>
        <div>
          <b>{fmt(validation)}</b>сообщение для внутренней проверки
        </div>
      </div>
      <p style={{ opacity: smoothstep(0.86, 0.91, p) }}>
        В обе выборки не попали {H1_DATA.panelDrawn} сообщений ручной проверки, остальные ходы тех же диалогов
        и копии отложенных текстов.
      </p>
    </div>
  );
}
