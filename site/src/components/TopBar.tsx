import { ChartNoAxesCombined, Pause, Play, ScanText, SlidersHorizontal } from 'lucide-react';
import { chapters, steps } from '../data/story';
import '../header.css';

interface Props {
  onBio: () => void;
  bioOpen: boolean;
  onParams: () => void;
  jump: (n: number) => void;
  index: number;
  notes: boolean;
  onNotes: () => void;
  auto: boolean;
  onAuto: () => void;
  onMap: () => void;
}

const stages = chapters.map((title, chapter) => ({
  title,
  chapter,
  firstShot: steps.findIndex((s) => s.chapter === chapter),
}));

const utility =
  'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer';
const normal = 'bg-white border-[#DCE4EE] text-[#334155] hover:bg-[#F8FAFC]';
const pressed = 'bg-[#EFF6FF] border-[#93C5FD] text-[#1D4ED8]';

export function TopBar({
  onBio,
  bioOpen,
  onParams,
  jump,
  index,
  auto,
  onAuto,
  notes,
  onNotes,
  onMap,
}: Props) {
  return (
    <header className="filo-header z-30 px-4 sm:px-6 flex items-center justify-between gap-3 bg-white/95 border-b border-[#E2E8F0]">
      <button
        className="flex items-center gap-2.5 min-w-0 text-left"
        onClick={onMap}
        title="Карта исследования"
        aria-label="Карта исследования"
      >
        <span
          className="h-7 w-7 rounded-lg shrink-0 flex items-center justify-center shadow-xs"
          style={{ background: 'linear-gradient(135deg, #3B82F6 0%, #0F766E 100%)' }}
          aria-hidden="true"
        >
          <span className="h-2.5 w-2.5 rounded-full bg-white/90" />
        </span>
        <span className="filo-name min-w-0">
          <span className="block text-sm font-bold text-[#14202B] truncate leading-tight">
            Речевой портрет запроса
          </span>
          <span className="hidden md:block text-[11px] text-[#64748B] truncate leading-tight">
            FILO · От просьбы к команде в диалогах с ИИ
          </span>
        </span>
      </button>

      <nav
        aria-label="Этапы исследования"
        className="flex items-center gap-1 overflow-x-auto max-w-full py-1"
      >
        {stages.map(({ title, chapter, firstShot }) => {
          const active = chapter === steps[index].chapter;
          return (
            <button
              key={chapter}
              type="button"
              onClick={() => jump(firstShot)}
              aria-current={active ? 'step' : undefined}
              aria-label={`Этап ${chapter + 1} · ${title}`}
              title={title}
              className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                active ? 'bg-[#14202B] text-white' : 'text-[#526577] hover:bg-[#F1F5F9] hover:text-[#14202B]'
              }`}
            >
              <span className="filo-stage-word">Этап </span>
              {chapter + 1}
              <span className="hidden xl:inline font-normal opacity-80"> · {title}</span>
            </button>
          );
        })}
      </nav>

      <div className="filo-utilities flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onBio}
          aria-pressed={bioOpen}
          aria-label="BIO-сканер"
          className={`${utility} ${bioOpen ? pressed : normal}`}
          title="Открыть интерактивный BIO-сканер стыков"
        >
          <ScanText />
          <span className="filo-tool-label">BIO-сканер</span>
        </button>
        <button
          type="button"
          onClick={onParams}
          aria-label="Параметры"
          className={`${utility} ${normal}`}
          title="Константы и параметры исследования"
        >
          <SlidersHorizontal />
          <span className="filo-tool-label">Константы</span>
        </button>
        <button
          type="button"
          className={`facts ${utility} ${notes ? pressed : normal}`}
          onClick={onNotes}
          title="Графики и метод"
          aria-label="Графики и метод"
          aria-expanded={notes}
        >
          <ChartNoAxesCombined />
          <span className="filo-extra-label">Графики</span>
        </button>
        <button
          type="button"
          className={`autoplay ${utility} ${auto ? pressed : normal}`}
          onClick={onAuto}
          title={auto ? 'Пауза' : 'Автопоказ'}
          aria-label={auto ? 'Пауза' : 'Автопоказ'}
          aria-pressed={auto}
        >
          {auto ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
          <span className="filo-extra-label">{auto ? 'Пауза' : 'Автопоказ'}</span>
        </button>
      </div>
    </header>
  );
}
