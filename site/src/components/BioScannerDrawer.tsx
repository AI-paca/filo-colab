import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import examples from '../data/inference.json';
import { repo } from '../data/story';
import { fmt } from '../utils/transitions';
import { tags } from '../utils/viterbi';

const runs = examples.map((run) => {
  const words: number[][] = [];
  run.tokens.forEach(({ a }, i) => {
    if (!i || run.text[a] === ' ' || run.text[a - 1] === '\n') words.push([]);
    words[words.length - 1].push(i);
  });
  return { ...run, words };
});
const names = ['С переносами', 'С пробелами'];
const roles = ['Речь пользователя', 'Начало контекста', 'Продолжение контекста'];
const value = (score: number) => (score <= -10000 ? 'Запрет' : fmt(score, 2));
const tokenName = (text: string) => (text === '\n' ? '↵' : text.trim() || '␣');

export function BioScannerDrawer() {
  const [variant, setVariant] = useState(0);
  // Both texts have the same character offsets but different token boundaries.
  const [position, select] = useState(runs[0].text.indexOf('Вчера'));
  const { text, tokens, trans, words, spans } = runs[variant];
  const index = tokens.findIndex(({ a, b }) => position >= a && position < b);
  const current = tokens[index];
  const previous = tokens[index - 1]?.tag;
  const before = tags.findIndex((t) => t === previous);

  return (
    <section className="research-bio" aria-label="BIO-разбор">
      <h3>Где модель увидела контекст?</h3>
      <p>
        Выберите часть слова и сравните два запуска RuModernBERT на одной фразе. Между ними заменили только
        два переноса строки.
      </p>
      <div className="research-bio-switch">
        {names.map((name, i) => (
          <button key={name} aria-pressed={variant === i} onClick={() => setVariant(i)}>
            {name}
          </button>
        ))}
      </div>
      <div className="research-bio-text">
        {words.map((group) => {
          const first = tokens[group[0]];
          const last = tokens[group[group.length - 1]];
          return (
            <span key={first.a}>
              {text[first.a] === ' ' && first.b - first.a > 1 ? ' ' : ''}
              <span className="research-word">
                {group.map((i) => {
                  const { a, b, tag } = tokens[i];
                  const raw = text.slice(a, b);
                  return (
                    <button
                      key={a}
                      data-tag={tag}
                      aria-pressed={i === index}
                      aria-label={'Токен ' + (i + 1) + ' · ' + tokenName(raw) + ' · ' + tag}
                      onClick={() => select(b - 1)}
                    >
                      {raw === ' ' ? '\u00a0' : tokenName(raw)}
                    </button>
                  );
                })}
              </span>
              {text[last.a] === '\n' && <br />}
            </span>
          );
        })}
      </div>
      <p className="research-outcome">
        {spans.length
          ? 'Модель выделила оба предложения о тюлене.'
          : 'Все метки O. В этом запуске модель пропустила контекст.'}
      </p>
      <h3>
        Токен {index + 1} из {tokens.length} · «{tokenName(text.slice(current.a, current.b))}» → {current.tag}
      </h3>
      <table className="research-scores">
        <thead>
          <tr>
            <th>Метка</th>
            <th>Оценка</th>
            <th>{previous ? 'Из ' + previous : 'Переход'}</th>
          </tr>
        </thead>
        <tbody>
          {tags.map((tag, i) => (
            <tr key={tag} data-current={tag === current.tag}>
              <td>
                <b data-tag={tag}>{tag}</b> {roles[i]}
              </td>
              <td>{value(current.scores[i])}</td>
              <td>{before < 0 ? '—' : value(trans[before][i])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Подсвечена метка из лучшей цепочки. Оценки токена и перехода складываются вдоль всего пути. Поэтому
        выбранная метка может уступать другой на одном токене.
      </p>
      <p>
        Здесь сохранены оценки двух запусков на учебном тексте. Их нельзя переносить на весь корпус. Нейросеть
        в браузере не запускается.
      </p>
      <a href={repo + '/blob/main/src/filo/cleaning/bio/model.py#L112-L121'} target="_blank" rel="noreferrer">
        Код функции classify <ExternalLink />
      </a>
    </section>
  );
}
