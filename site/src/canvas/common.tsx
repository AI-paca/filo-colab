import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { ReproParams } from '../utils/transitions';
import { clamp, fmt } from '../utils/transitions';

export interface SceneProps {
  id: string;
  p: number;
  params: ReproParams;
  seek: (n: number, run?: boolean) => void;
  jump: (n: number) => void;
}
export const CloseNotes = createContext<{ id: string; host: HTMLDivElement | null }>({ id: '', host: null });
const hypothesis = [
  [
    'heatmap core reduction benchmark bio bio-model bio-groups panel author',
    'H1 · Можно ли по признакам окна выделить речь пользователя точнее, чем по меткам BIO?',
  ],
  [
    'question pairs sign-method signs length',
    'H2 · Меняется ли частота хотя бы одного признака между началом и концом диалога?',
  ],
  [
    'rank-method trend checks',
    'H3 · Повторится ли сдвиг и сохранится ли направление тренда на новых диалогах?',
  ],
  ['styles', 'H5 · Зависит ли сближение со стилем от выбора начального хода?'],
  ['h5', 'H5 · Выходят ли запросы за границы пяти стилей при равной длине текстов?'],
  [
    'profiles shuffle intent transitions score rarity tone',
    'H4 · Следует ли команда за просьбой чаще, чем при случайном порядке?',
  ],
];

export function Notes({
  title,
  children,
  tip,
  source,
}: {
  title: string;
  children: ReactNode;
  tip: ReactNode;
  source?: string;
}) {
  const { id, host } = useContext(CloseNotes);
  if (!host) return null;
  const question = hypothesis.find(([list]) => list.split(' ').includes(id))?.[1];
  return createPortal(
    <section className="notes" aria-label="Данные и метод">
      <div className="eyebrow">{title}</div>
      {question && <h3>{question}</h3>}

      <div className="figure">{children}</div>
      <div className="tip">{tip}</div>
      {source && <small>{source}</small>}
    </section>,
    host,
  );
}
export function Bars({
  rows,
  progress = 1,
  max,
}: {
  rows: [string, number, string?, string?][];
  progress?: number;
  max?: number;
}) {
  const top = max ?? Math.max(...rows.map((r) => r[1]));
  return (
    <div className="bars">
      {rows.map(([name, n, color, label]) => (
        <div key={name}>
          <div>
            <span>{name}</span>
            <b>{label ?? fmt(n)}</b>
          </div>
          <div className="track">
            <i
              style={{
                width: clamp((n / Math.max(top, 1)) * progress * 100, 0, 100) + '%',
                background: color,
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
export function Switch({
  values,
  selected,
  change,
}: {
  values: string[];
  selected: number;
  change: (i: number) => void;
}) {
  return (
    <div className="switch">
      {values.map((text, i) => (
        <button key={text} onClick={() => change(i)} aria-pressed={selected === i}>
          {text}
        </button>
      ))}
    </div>
  );
}
export const teal = '#00796e',
  orange = '#dc7722',
  purple = '#7763bd',
  gray = '#91a6ae';

export function QValue({ q }: { q: number }) {
  if (q >= 0.001) return <>{fmt(q, 5)}</>;
  const exponent = Math.floor(Math.log10(q));
  return (
    <>
      {fmt(q / 10 ** exponent, 2)}·10<sup>−{Math.abs(exponent)}</sup>
    </>
  );
}
