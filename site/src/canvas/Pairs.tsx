import { ArrowRight } from 'lucide-react';
import { smoothstep } from '../utils/transitions';
import { Bars, Notes, Switch, type SceneProps } from './common';
import './pairs.css';

const turns = [
  { text: 'Объясни закон инерции.', adverb: '' },
  { text: 'Подробно разбери один пример.', adverb: 'Подробно' },
  { text: 'Кратко повтори главное правило.', adverb: 'Кратко' },
].map(({ text, adverb }) => {
  const words = text.split(' ');
  const count = words.filter((word) => word === adverb).length;
  return { words, adverb, count, percent: (100 * count) / words.length };
});

export function Pairs({ p, seek }: SceneProps) {
  const second = p >= 0.62;
  const start = second ? 1 : 0;
  const firstPair = smoothstep(0.3, 0.42, p) * (1 - smoothstep(0.535, 0.63, p));
  const secondPair = smoothstep(0.69, 0.81, p);
  const joined = firstPair + secondPair;
  const result = smoothstep(0.43, 0.5, p) * (1 - smoothstep(0.53, 0.6, p)) + smoothstep(0.82, 0.9, p);
  const from = turns[start].percent;
  const to = turns[2].percent;
  const equal = from === to;

  return (
    <>
      <section className="graphic centered pair-example">
        <Switch
          values={['Все три хода', 'Первый и последний', 'Второй и последний']}
          selected={joined > 0.15 ? start + 1 : 0}
          change={(i) => seek([0.29, 0.52, 1][i])}
        />
        <div className="pair-board">
          {turns.map(({ words, adverb, count, percent }, i) => {
            const reveal = smoothstep(0.015 + i * 0.08, 0.11 + i * 0.08, p);
            const hide = smoothstep(0, 0.58, i === 0 ? secondPair : i === 1 ? firstPair : 0);
            const dy = [0.5 * firstPair, -0.5 * secondPair, -0.5 * joined][i];
            return (
              <div
                className="pair-turn"
                key={i}
                style={{ transform: 'translate(' + -hide * 8 + '%, ' + 100 * dy + '%)', opacity: 1 - hide }}
                aria-hidden={hide === 1}
              >
                <b className="pair-index">Ход {i + 1}</b>
                <div className="pair-words">
                  {words.map((word, j) => (
                    <span
                      key={j}
                      className={word === adverb ? 'pair-adverb' : ''}
                      style={
                        word === adverb
                          ? {
                              backgroundSize: reveal * 100 + '% 100%',
                              color: reveal > 0.45 ? '#006559' : 'inherit',
                              transform: 'translateY(' + -Math.sin(Math.PI * reveal) * 6 + 'px)',
                            }
                          : undefined
                      }
                    >
                      {word}
                    </span>
                  ))}
                </div>
                <div
                  className="pair-share"
                  style={{ opacity: reveal, transform: 'translateY(' + 8 * (1 - reveal) + 'px)' }}
                >
                  <span>
                    {count} из {words.length}
                  </span>
                  <strong>{percent} %</strong>
                </div>
              </div>
            );
          })}
        </div>
        <div className="pair-outcome" aria-live="polite">
          <div
            className="pair-equation"
            style={{ opacity: result, transform: 'translateY(' + 10 * (1 - result) + 'px)' }}
          >
            <b>{from} %</b>
            <ArrowRight />
            <b>{to} %</b>
            <span>{equal ? 'Поровну · без голоса' : 'Голос за рост'}</span>
          </div>
          <span className="pair-guide" style={{ opacity: 1 - smoothstep(0.1, 0.9, joined) }}>
            Доля наречий = число наречий / число авторских слов
          </span>
        </div>
        <p className="caption">
          В L(t) мы считали признаки окна. Теперь считаем их для всей речи пользователя в ходе. Для каждого
          начала ведём отдельный подсчёт. Если хотя бы в одном ходе пары меньше трёх русских слов автора, эту
          пару пропускаем.
        </p>
      </section>
      <Notes
        title="Один диалог · два сравнения"
        source="Статья · H2 · Таблица 6"
        tip="В каждом сравнении у диалога не больше одного голоса. Рост даёт плюс, снижение даёт минус. При равных долях пара остаётся в выборке, но не участвует в подсчёте знаков. Номера ходов сохраняются после очистки."
      >
        <strong>24 221 и 16 216</strong>
        <p>пар в двух поисковых выборках</p>
        <Bars
          rows={[
            ['Первый и последний', 24221],
            ['Второй и последний', 16216],
            ['Общие диалоги', 12633],
          ]}
        />
        <p>
          Реплики на экране составлены для объяснения. В обоих сравнениях последний ход один и тот же. Ответы
          модели и контекст в расчёт не входят.
        </p>
      </Notes>
    </>
  );
}
