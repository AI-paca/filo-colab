import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ChartNoAxesCombined,
  Download,
  GripVertical,
  Minus,
  Plus,
  ScanText,
  SlidersHorizontal,
  X,
  ZoomIn,
} from 'lucide-react';
import { BioScannerDrawer } from './BioScannerDrawer';
import { ParamsDrawer } from './ParamsDrawer';
import { clamp, fmt, type ReproParams } from '../utils/transitions';
import { repo } from '../data/story';
import tables from '../data/figureTables.json';
import './research-panel.css';

// The scene clock advances every frame. Only its notes need to follow that clock.
const BioView = memo(BioScannerDrawer);
const SettingsView = memo(ParamsDrawer);

const tabs = [
  ['charts', 'Графики', ChartNoAxesCombined],
  ['bio', 'BIO-разбор', ScanText],
  ['params', 'Константы', SlidersHorizontal],
] as const;
export type ResearchTab = (typeof tabs)[number][0];

interface Props {
  tab: ResearchTab;
  onTab: (t: ResearchTab) => void;
  onClose: () => void;
  params: ReproParams;
  onChange: (p: ReproParams) => void;
  id: string;
  chapter: number;
  children: ReactNode;
}

const figures = [
  {
    number: 1,
    steps: 'heatmap core reduction',
    title: 'Совпадение с разметкой при сокращении набора языковых признаков',
  },
  {
    number: 2,
    steps: 'panel bio bio-model bio-groups benchmark author',
    title: 'Качество выделения речи и время обработки сообщения',
  },
  {
    number: 3,
    steps: 'question pairs sign-method signs length rank-method trend checks',
    title: 'Устойчивость вывода H2 при изменении числа диалогов',
  },
  { number: 4, steps: 'profiles', title: 'Средняя ρ Спирмена внутри диалогов после очистки' },
  {
    number: 5,
    steps: 'intent transitions score',
    title: 'Что следует за просьбой и за командой по разметке агента',
  },
  { number: 6, steps: 'rarity tone', title: 'Средняя ρ Спирмена внутри диалогов с разметкой речевых актов' },
  { number: 7, steps: 'h5 styles', title: 'Наблюдаемые доли сближения со стилями и случайный фон' },
];

function readable(value: string) {
  if (!value || !Number.isFinite(Number(value))) return value;
  const n = Number(value);
  if (n !== 0 && Math.abs(n) < 0.001) return n.toExponential(2).replace('.', ',');
  return fmt(n, Number.isInteger(n) ? 0 : 3);
}

const csvUrls = tables.map((rows) => {
  const csv = rows
    .map((row) => row.map((cell) => '"' + cell.replaceAll('"', '""') + '"').join(';'))
    .join('\r\n');
  return 'data:text/csv;charset=utf-8,%EF%BB%BF' + encodeURIComponent(csv);
});

function DataTable({ index }: { index: number }) {
  const [head, ...rows] = tables[index];
  return (
    <details className="research-data">
      <summary>Исходные данные</summary>
      <div className="research-rows" tabIndex={0}>
        <table>
          <thead>
            <tr>
              {head.map((key) => (
                <th scope="col" key={key}>
                  {key}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j} title={cell}>
                    {readable(cell)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <a href={csvUrls[index]} download={index ? 'figure-' + index + '.csv' : 'cleaning.csv'}>
        <Download />
        Скачать CSV
      </a>
    </details>
  );
}

const Illustration = memo(function Illustration({ figure }: { figure: (typeof figures)[number] }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [zoom, setZoom] = useState(false);
  const src = './figures/' + figure.number + '.png';
  const title = 'Рис. ' + figure.number + ' · ' + figure.title;
  return (
    <figure className="research-chart">
      <figcaption>{title}</figcaption>
      <button
        type="button"
        className="research-preview"
        title="Увеличить рисунок"
        aria-label={'Увеличить ' + title}
        onClick={() => ref.current?.showModal()}
      >
        <img src={src} alt={title} loading="lazy" />
        <ZoomIn />
      </button>
      {figure.number === 3 && (
        <p className="research-figure-note">
          Здесь H₁ обозначает альтернативу в проверке H2. Линии показывают, в какой доле повторных отборов
          удалось найти сдвиг хотя бы одного признака.
        </p>
      )}
      <DataTable index={figure.number} />
      <dialog
        className="research-zoom"
        ref={ref}
        onClose={() => setZoom(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) ref.current?.close();
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <div className="research-zoom-head">
          <b>{title}</b>
          <button aria-label="Закрыть рисунок" onClick={() => ref.current?.close()}>
            <X />
          </button>
        </div>
        <div className="research-zoom-view">
          <button
            onClick={() => setZoom(!zoom)}
            aria-label={zoom ? 'Уместить рисунок' : 'Показать в полном размере'}
            aria-pressed={zoom}
          >
            <img src={src} alt={title} loading="lazy" />
          </button>
        </div>
      </dialog>
    </figure>
  );
});

const Cleaning = memo(function Cleaning() {
  const rows = tables[0].slice(1);
  const totals = ['Удалено', 'Без допуска', 'Допущено'].map((name, i) => ({
    name,
    count: rows.reduce((sum, r) => sum + Number(r[i + 2]), 0),
    color: ['#dd6744', '#7656c8', '#008a77'][i],
  }));
  const total = totals.reduce((sum, r) => sum + r.count, 0);
  return (
    <figure className="research-chart">
      <figcaption>Баланс очистки · {fmt(total)} сообщений</figcaption>
      <div className="research-balance" aria-hidden="true">
        {totals.map((r) => (
          <span key={r.name} style={{ width: (100 * r.count) / total + '%', background: r.color }} />
        ))}
      </div>
      {totals.map((r) => (
        <div className="research-count" key={r.name}>
          <i style={{ background: r.color }} />
          {r.name}
          <b>{fmt(r.count)}</b>
        </div>
      ))}
      <DataTable index={0} />
    </figure>
  );
});

const widthKey = 'filo.research-panel.width';

function usePanelWidth() {
  const [viewport, setViewport] = useState(window.innerWidth);
  const [preferred, setPreferred] = useState<number | null>(() => {
    try {
      return Number(sessionStorage.getItem(widthKey)) || null;
    } catch {
      return null;
    }
  });
  const [drag, setDrag] = useState<{ id: number; x: number; width: number } | null>(null);
  const overlay = viewport < 1120;
  const max = overlay ? Math.min(800, viewport) : Math.min(960, viewport - 600);
  const min = Math.min(294, max);
  const initial = overlay ? Math.min(450, viewport - 30) : clamp(viewport * 0.34, 380, 460);
  const width = Math.round(clamp(preferred ?? initial, min, max));
  const change = (next: number) => setPreferred(Math.round(clamp(next, min, max)));
  const step = viewport < 500 ? 24 : 48;

  useEffect(() => {
    const resize = () => setViewport(window.innerWidth);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  useEffect(() => {
    if (drag) return;
    try {
      if (preferred === null) sessionStorage.removeItem(widthKey);
      else sessionStorage.setItem(widthKey, String(preferred));
    } catch {
      // In private browsing the in-memory preference still follows the scene.
    }
  }, [preferred, drag]);

  const grip = (
    <div
      className="research-grip"
      role="separator"
      tabIndex={0}
      aria-label="Ширина панели исследования"
      aria-orientation="vertical"
      aria-controls="research-materials"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={width}
      aria-valuetext={width + ' пикселей'}
      title="Потяните за край или нажимайте ← и →. Двойной щелчок или Enter вернёт исходную ширину."
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag({ id: e.pointerId, x: e.clientX, width: e.currentTarget.parentElement!.offsetWidth });
      }}
      onPointerMove={(e) => {
        if (drag?.id === e.pointerId) change(drag.width + drag.x - e.clientX);
      }}
      onLostPointerCapture={() => setDrag(null)}
      onDoubleClick={() => setPreferred(null)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') change(width + step);
        else if (e.key === 'ArrowRight') change(width - step);
        else if (e.key === 'Home') change(min);
        else if (e.key === 'End') change(max);
        else if (e.key === 'Enter') setPreferred(null);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <GripVertical aria-hidden="true" />
    </div>
  );
  const controls = (
    <>
      <button
        aria-label="Сузить панель"
        title="Сузить панель"
        disabled={width <= min}
        onClick={() => change(width - step)}
      >
        <Minus />
      </button>
      <button
        aria-label="Расширить панель"
        title="Расширить панель"
        disabled={width >= max}
        onClick={() => change(width + step)}
      >
        <Plus />
      </button>
    </>
  );
  return { width, dragging: !!drag, grip, controls };
}

export function ResearchPanel({ tab, onTab, onClose, params, onChange, id, chapter, children }: Props) {
  const { width, dragging, grip, controls } = usePanelWidth();
  const [all, setAll] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  // A chapter can cover more than one hypothesis (H4 and H5).
  const visible = all || id === 'results' ? figures : figures.filter((f) => f.steps.split(' ').includes(id));
  const context = tab === 'charts' && !all;
  useEffect(() => {
    scroller.current?.scrollTo(0, 0);
  }, [tab, all, context ? id : '']);
  return (
    <aside
      className="research-panel"
      id="research-materials"
      data-scroll=""
      data-dragging={dragging}
      style={{ width }}
      aria-label="Материалы и графики исследования"
    >
      {grip}
      <div className="research-head">
        <div>
          <h2>Материалы и графики исследования</h2>
          {controls}
          <button aria-label="Закрыть панель" title="Закрыть панель" onClick={onClose}>
            <X />
          </button>
        </div>
        <p>
          Из filo-colab ·{' '}
          <a target="_blank" rel="noreferrer" href={repo + '/blob/main/src/filo/figures.py'}>
            figures.py
          </a>{' '}
          и{' '}
          <a target="_blank" rel="noreferrer" href={repo + '/blob/main/user_speech_analysis.ipynb'}>
            user_speech_analysis.ipynb
          </a>
        </p>
      </div>
      <nav className="research-tabs" aria-label="Материалы исследования">
        {tabs.map(([key, label, Icon]) => (
          <button key={key} onClick={() => onTab(key)} aria-pressed={tab === key}>
            <Icon />
            {label}
          </button>
        ))}
      </nav>
      <div className="research-scroll" ref={scroller}>
        <section hidden={tab !== 'charts'}>
          <div className="research-filter">
            <span>Показать рисунки исследования</span>
            <button onClick={() => setAll(true)} aria-pressed={all}>
              Все (7)
            </button>
            <button onClick={() => setAll(false)} aria-pressed={!all}>
              {id === 'results' ? 'Итоги' : 'По теме'}
            </button>
          </div>
          {context && <div className="research-context">{children}</div>}
          {chapter === 0 && !all && <Cleaning />}
          {visible.map((figure) => (
            <Illustration key={figure.number} figure={figure} />
          ))}
        </section>
        <div hidden={tab !== 'bio'}>
          <BioView />
        </div>
        <div hidden={tab !== 'params'}>
          <SettingsView params={params} onChange={onChange} />
        </div>
      </div>
    </aside>
  );
}
