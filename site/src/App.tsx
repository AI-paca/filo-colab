import { CoreSearch } from './canvas/CoreSearch';
import { Benchmark } from './canvas/Benchmark';
import { BioGroups } from './canvas/BioGroups';
import { Audit } from './canvas/Audit';
import { BioInside } from './canvas/BioInside';
import { CloseNotes } from './canvas/common';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { X, ChartColumn, ChevronLeft } from 'lucide-react';
import { steps, chapters } from './data/story';
import { clamp, DEFAULT_REPRO_PARAMS } from './utils/transitions';
import { Stage2Pipeline } from './canvas/Stage2Pipeline';
import { Stage3Discovery } from './canvas/Stage3Discovery';
import { Stage4StyleTone } from './canvas/Stage4StyleTone';
import { Stage5Verdicts } from './canvas/Stage5Verdicts';
import { TopBar } from './components/TopBar';
import { ResearchPanel, type ResearchTab } from './components/ResearchPanel';
import { Corpus } from './canvas/Corpus';

// Timeline anchors for the original continuous 3D camera. Intervening
// close-ups use their own local animation without changing the shot numbers.
const cameraShots = ['corpus', 'languages', 'russian', 'groups', 'sort', 'drop', 'keep'];
const legacy = [
  'corpus',
  'languages',
  'russian',
  'groups',
  'sort',
  'drop',
  'keep',
  'bio-groups',
  'bio',
  'bio-model',
  'heatmap',
  'author',
  'question',
  'length',
  'checks',
  'h5',
  'shuffle',
  'transitions',
  'results',
];
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
function initialIndex() {
  const hash = steps.findIndex(
    (s) => s.id === (location.hash === '#sample' ? 'question' : location.hash.slice(1)),
  );
  if (hash >= 0) return hash;
  const qs = new URLSearchParams(location.search);
  // Legacy bookmarks from the original 19-step prototype.
  const shot = qs.has('shot') ? Number(qs.get('shot')) - 1 : Number(qs.get('t'));
  return Math.max(
    0,
    steps.findIndex((s) => s.id === legacy[Math.round(shot)]),
  );
}

// The original archive moves one continuous timeline towards the wheel target.
// Keep the same RAF alive when playback updates the goal every frame.
function useTimeline(goal: number) {
  const [time, setTime] = useState(goal);
  const target = useRef(goal);
  const current = useRef(goal);
  const animation = useRef(0);

  useEffect(
    () => () => {
      cancelAnimationFrame(animation.current);
      animation.current = 0;
    },
    [],
  );

  useEffect(() => {
    target.current = goal;
    if (reduced.matches) {
      current.current = goal;
      setTime(goal);
      return;
    }
    if (animation.current || current.current === goal) return;
    let last = performance.now();
    function tick(now: number) {
      const dt = clamp((now - last) / 1000, 0, 0.05);
      last = now;
      const distance = target.current - current.current;
      current.current += distance * (1 - Math.exp(-9.5 * dt));
      if (Math.abs(target.current - current.current) < 0.0015) current.current = target.current;
      setTime(current.current);
      animation.current = current.current === target.current ? 0 : requestAnimationFrame(tick);
    }
    animation.current = requestAnimationFrame(tick);
  }, [goal]);
  return time;
}

const query = new URLSearchParams(location.search);
const frame = query.get('progress');
export function App() {
  const [activeId, setActiveId] = useState(() => steps[initialIndex()].id);
  const currentIndex = steps.findIndex((item) => item.id === activeId);
  const index = currentIndex < 0 ? initialIndex() : currentIndex;
  const startAt = activeId === 'styles' && query.get('sample') === 'all' ? 0.426 : 0;
  const [p, setP] = useState(frame !== null ? clamp(Number(frame) || 0, 0, 1) : reduced.matches ? 1 : startAt);
  const [playing, setPlaying] = useState(frame === null && !reduced.matches);
  const [auto, setAuto] = useState(false);
  const [params, setParams] = useState(DEFAULT_REPRO_PARAMS);
  const [panel, setPanel] = useState<'map' | null>(null);
  const [tab, setTab] = useState<ResearchTab | null>(null);
  const [contextHost, attachNotes] = useState<HTMLDivElement | null>(null);
  const closeTab = () => setTab(null);
  const selectTab = (next: ResearchTab) => setTab((v) => (v === next ? null : next));
  const progress = useRef(p);
  const view = useRef<HTMLDivElement>(null);
  const step = steps[index];
  const choice = step.id === 'bio' && p >= 0.68;
  const lead = choice
    ? 'Сравниваем обе разметки с человеческой на 289 сообщениях. F1 показывает, насколько точно удалось выделить речь пользователя.'
    : step.lead;
  const targetIndex = useRef(index);
  useEffect(() => {
    targetIndex.current = index;
  }, [index]);
  const dropTime = clamp((p - 0.11) / 0.89, 0, 1);
  const shot = cameraShots.indexOf(step.id);
  const goal = step.id === 'drop' ? index - 1 + dropTime : index;
  const cameraKeys = steps.map((s, i) => (s.id === 'bio-model' ? 6 : Math.max(0, cameraShots.indexOf(s.id))));
  const timelineT = useTimeline(goal);
  const left = Math.floor(timelineT);
  const alpha = timelineT - left;
  const cameraT = cameraKeys[left] * (1 - alpha) + (cameraKeys[left + 1] ?? cameraKeys[left]) * alpha;
  const offset = clamp(goal - timelineT, -1, 1);
  const transition = {
    '--step-offset': offset * 34 + 'px',
    '--step-opacity': 1 - Math.abs(offset) * 0.92,
  } as CSSProperties;
  const setProgress = useCallback((value: number, run = false) => {
    progress.current = clamp(value, 0, 1);
    setP(progress.current);
    setPlaying(run);
  }, []);
  const seek = useCallback(
    (value: number, run = false) => {
      setAuto(false);
      setProgress(value, run);
    },
    [setProgress],
  );
  const jump = useCallback(
    (to: number, run = !reduced.matches) => {
      const next = clamp(to, 0, steps.length - 1);
      // Returning from the archive shows the result of the cleanup; another
      // backward step reassembles the particles in the same coordinate system.
      if (steps[next].id === 'drop' && targetIndex.current > next) run = false;
      targetIndex.current = next;
      setPanel(null);
      setActiveId(steps[next].id);
      setProgress(run ? 0 : 1, run);
      history.replaceState(null, '', location.pathname + '#' + steps[next].id);
      view.current?.scrollTo(0, 0);
    },
    [setProgress],
  );
  const manual = useCallback(
    (to: number) => {
      setAuto(false);
      jump(to);
    },
    [jump],
  );
  const toggle = useCallback(() => {
    setAuto(false);
    if (progress.current >= 1) seek(0, true);
    else setPlaying((v) => !v);
  }, [seek]);
  const autoplay = () => {
    setAuto(!auto);
    if (auto) setPlaying(false);
    else if (progress.current >= 1) jump(index === steps.length - 1 ? 0 : index, true);
    else setPlaying(true);
  };
  const touch = useRef<[number, number] | null>(null);
  useEffect(() => {
    if (!playing || panel) return;
    let id = 0,
      last = performance.now();
    function tick(now: number) {
      const seconds = step.id === 'drop' && !auto ? 3.2 : step.seconds;
      const next = progress.current + clamp(now - last, 0, 100) / (1000 * seconds);
      last = now;
      progress.current = Math.min(next, 1);
      setP(progress.current);
      if (next < 1) id = requestAnimationFrame(tick);
      else if (auto && index < steps.length - 1) jump(index + 1, true);
      else {
        setAuto(false);
        setPlaying(false);
      }
    }
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [index, playing, step, auto, panel, jump]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape') {
        if (panel) setPanel(null);
        else setTab(null);
        return;
      }
      if (panel || (e.target as Element).closest('input,textarea,select,[data-grid]')) return;
      if (e.key === ' ' && !(e.target as Element).closest('button,a')) {
        e.preventDefault();
        toggle();
        return;
      }
      const dir = ['PageDown', 'ArrowDown', 'ArrowRight'].includes(e.key)
        ? 1
        : ['PageUp', 'ArrowUp', 'ArrowLeft'].includes(e.key)
          ? -1
          : 0;
      if (dir) {
        e.preventDefault();
        const next = targetIndex.current + dir;
        if (steps[next]) manual(next);
      }
      if (e.code === 'KeyR') manual(index);
    };
    const hash = () => manual(initialIndex());
    window.addEventListener('hashchange', hash);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('hashchange', hash);
    };
  }, [index, panel, manual, toggle]);
  const lock = useRef(0);

  useEffect(() => {
    const wheel = (e: WheelEvent) => {
      const el = view.current;
      if (!el || panel || e.ctrlKey || (e.target as Element).closest('[data-scroll],dialog')) return;
      const now = performance.now();
      // As in the archive: a single deliberate wheel notch advances one
      // checkpoint. Ignore trackpad inertia; leave side-panel scrolling local.
      if (now < lock.current || Math.abs(e.deltaY) < 28) return;
      if (
        el.scrollHeight > el.clientHeight + 2 &&
        (e.deltaY < 0 ? el.scrollTop > 1 : el.scrollTop + el.clientHeight < el.scrollHeight - 2)
      )
        return;
      const next = targetIndex.current + Math.sign(e.deltaY);
      if (steps[next]) {
        lock.current = now + 420;
        manual(next);
      }
    };
    window.addEventListener('wheel', wheel, { passive: true });
    return () => window.removeEventListener('wheel', wheel);
  }, [manual, panel]);
  const props = { id: step.id, p, params, seek, jump: manual };
  return (
    <div className="app" data-step={step.id}>
      <TopBar
        bioOpen={tab === 'bio'}
        onBio={() => selectTab('bio')}
        onParams={() => selectTab('params')}
        jump={manual}
        index={index}
        auto={auto}
        onAuto={autoplay}
        notes={tab === 'charts'}
        onNotes={() => selectTab('charts')}
        onMap={() => setPanel('map')}
      />
      <div className="layout" data-split={tab !== null}>
        {panel === 'map' && (
          <div className="dialog-wrap" onClick={() => setPanel(null)}>
            <nav className="settings steps-menu" aria-label="Карта исследования">
              <div className="settings-head">
                <h2>Карта исследования</h2>
                <button title="Закрыть">
                  <X />
                </button>
              </div>
              {steps.map((s, i) => (
                <button
                  key={s.id}
                  className="step-link"
                  aria-current={index === i ? 'step' : undefined}
                  onClick={() => manual(i)}
                >
                  <i>{String(i + 1).padStart(2, '0')}</i>
                  {s.name}
                  <small>{chapters[s.chapter]}</small>
                </button>
              ))}
            </nav>
          </div>
        )}
        <div
          className="viewport"
          ref={view}
          onTouchStart={(e) => {
            touch.current = (e.target as Element).closest('input,button,[data-scroll]')
              ? null
              : [e.touches[0].clientX, e.touches[0].clientY];
          }}
          onTouchEnd={(e) => {
            if (!touch.current || panel) return;
            const [x, y] = touch.current;
            touch.current = null;
            const dx = x - e.changedTouches[0].clientX,
              dy = y - e.changedTouches[0].clientY;
            if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy)) manual(index + Math.sign(dx));
            else if (Math.abs(dy) > 60 && e.currentTarget.scrollHeight <= e.currentTarget.clientHeight + 2)
              manual(index + Math.sign(dy));
          }}
        >
          <main
            className="scene"
            style={transition}
            key={shot >= 0 ? 'corpus' : step.chapter === 2 ? 'discovery' : step.id}
            data-notes={tab !== null}
          >
            {step.id !== 'results' && (
              <section className="scene-title" key={step.id}>
                <button className="eyebrow kicker" title="Карта исследования" onClick={() => setPanel('map')}>
                  <span />
                  {step.name}
                </button>
                <h1>{choice ? 'Чью разметку берём для обучения L(t)?' : step.title}</h1>
                <p>{lead}</p>
              </section>
            )}
            <CloseNotes.Provider value={{ id: step.id, host: contextHost }}>
              {shot >= 0 ? (
                <Corpus {...props} timelineT={Math.min(7, cameraT)} index={Math.max(0, shot - 1)} />
              ) : step.id === 'core' ? (
                <CoreSearch {...props} />
              ) : step.id === 'benchmark' ? (
                <Benchmark {...props} />
              ) : step.id === 'bio-groups' ? (
                <BioGroups {...props} />
              ) : step.id === 'panel' ? (
                <Audit {...props} />
              ) : step.id === 'bio-model' ? (
                <BioInside {...props} />
              ) : step.chapter === 1 ? (
                <Stage2Pipeline {...props} />
              ) : step.chapter === 2 ? (
                <Stage3Discovery {...props} />
              ) : step.chapter === 3 ? (
                <Stage4StyleTone {...props} />
              ) : (
                <Stage5Verdicts {...props} openParams={() => setTab('params')} />
              )}
            </CloseNotes.Provider>
          </main>
        </div>
        {tab ? (
          <ResearchPanel
            tab={tab}
            onTab={setTab}
            onClose={closeTab}
            params={params}
            onChange={setParams}
            id={step.id}
            chapter={step.chapter}
          >
            <div ref={attachNotes} />
          </ResearchPanel>
        ) : (
          <button
            className="open-research"
            aria-label="Графики исследования"
            onClick={() => setTab('charts')}
          >
            <ChevronLeft />
            <ChartColumn />
            Графики исследования
          </button>
        )}
      </div>
      {panel && <div className="shade" onClick={() => setPanel(null)} />}
    </div>
  );
}
export default App;
