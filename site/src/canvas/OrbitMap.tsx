import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { StylePlanets } from '../three/StylePlanets';
import { styleLayout, styles, styleIndex, samples, type MapLayout } from '../utils/styleMap';
import { approach } from '../data/results.json';
import { switchExample as example } from '../data/styleDistances.json';
import { fmt, smoothstep } from '../utils/transitions';

const tau = 2 * Math.PI;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const outsideColor = '#ed583d';
type Mode = 'boundary' | 'example' | 'all';
type Props = { p: number; mode: Mode; second?: boolean; threshold?: number; counts?: number[] };
type Context = CanvasRenderingContext2D;

function grid(ctx: Context, view: MapLayout) {
  const { x, y } = view;
  ctx.setLineDash([2, 4]);
  ctx.lineWidth = 1;
  for (let v = -1; v <= 1.25; v += 0.25) {
    ctx.strokeStyle = v === 0 ? '#7c94a977' : '#7c94a933';
    ctx.beginPath();
    if (v >= -0.75) {
      ctx.moveTo(x(v), y(1.04));
      ctx.lineTo(x(v), y(-1.19));
    }
    if (v <= 1) {
      ctx.moveTo(x(-0.82), y(v));
      ctx.lineTo(x(1.35), y(v));
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

// The cloud never receives random jitter. Equal vectors land on the same
// pixels. Radius indicates repeated projected positions, not significance.
function points(ctx: Context, view: MapLayout, s: number, t: number, opacity: number, reference?: number) {
  if (opacity <= 0) return;
  const r = Math.min(2.7, Math.max(1.5, view.unit * 0.012));
  const groups = Array.from({ length: 6 }, () => new Map<number, { x: number; y: number; n: number }>());
  // Stagger short interpolations so unrelated dialogues do not all
  // collapse towards the middle in a single, artificial third sample.
  const dots = samples[s].dots;
  for (let j = 0; j < dots.length; j++) {
    const d = dots[j];
    const delay = 0.76 * ((j * 0.61803398875) % 1);
    const travel = t === 1 || t === 0 ? t : smoothstep(delay, delay + 0.24, t);

    const over = reference !== undefined && mix(d.fixed, d.ratio1, reference) > 1;
    const x = view.x(mix(d.x0, d.x1, travel)),
      y = view.y(mix(d.y0, d.y1, travel));
    const k = Math.round(x * 100) * 1000000 + Math.round(y * 100);
    const group = groups[over ? 5 : travel < 0.5 ? d.start : d.end];
    const same = group.get(k);
    if (same) same.n++;
    else group.set(k, { x, y, n: 1 });
  }
  for (const [i, g] of groups.entries()) {
    ctx.fillStyle = i === 5 ? outsideColor : styles[i][2];
    ctx.globalAlpha = opacity * (i === 5 ? 0.89 : 0.73);
    ctx.beginPath();
    for (const { x, y, n } of g.values()) {
      const radius = r * (1 + 0.38 * Math.log2(n));
      ctx.moveTo(x + radius, y);
      ctx.arc(x, y, radius, 0, tau);
    }
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function single(view: MapLayout, p: number) {
  const [first, next, last] = example.map;
  const swap = smoothstep(0.207, 0.282, p);
  const sx = view.x(mix(first[0], next[0], swap)),
    sy = view.y(mix(first[1], next[1], swap));
  const ex = view.x(last[0]),
    ey = view.y(last[1]);
  return { sx, sy, ex, ey, swap, move: smoothstep(0.025, 0.16, p) };
}

function journey(ctx: Context, view: MapLayout, p: number) {
  const { sx, sy, ex, ey, move, swap } = single(view, p);
  const ax = mix(sx, ex, move),
    ay = mix(sy, ey, move);
  const radius = Math.max(4, view.unit * 0.037);
  const fg = styles[0][2],
    bg = styles[2][2];
  const grad = ctx.createLinearGradient(sx, sy, ex, ey);
  grad.addColorStop(0, bg);
  grad.addColorStop(1, fg);
  ctx.lineCap = 'round';
  ctx.lineWidth = 3;
  ctx.strokeStyle = grad;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ax, ay);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(sx, sy, radius, 0, tau);
  ctx.strokeStyle = swap > 0.5 ? fg : bg;
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.stroke();
  if (Math.hypot(sx - ax, sy - ay) > radius * 2) {
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(Math.atan2(ey - sy, ex - sx));
    ctx.beginPath();
    ctx.moveTo(-radius * 1.4, -radius);
    ctx.lineTo(0, 0);
    ctx.lineTo(-radius * 1.4, radius);
    ctx.strokeStyle = fg;
    ctx.stroke();
    ctx.restore();
  } else if (swap > 0.5) {
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.arc(sx, sy, radius * 0.55, 0, tau);
    ctx.fill();
  }
}

function Plot({ p, mode, second, counts }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLCanvasElement>(null);
  const [[w, h], setSize] = useState([0, 0]);
  const view = useMemo(() => styleLayout(w, h), [w, h]);
  const { sx, sy, ex, ey, move, swap } = single(view, p);
  const sampleMove = Math.min(1, Math.max(0, second ? (p - 0.77) / 0.145 : (p - 0.46) / 0.149));
  const fade = second
    ? smoothstep(0.73, 0.765, p)
    : smoothstep(0.425, 0.455, p) * (1 - smoothstep(0.69, 0.73, p));
  useLayoutEffect(() => {
    const node = ref.current!;
    const measure = () => setSize([node.clientWidth, node.clientHeight]);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!w || !h) return;
    const canvas = layer.current!;
    const dpr = Math.min(devicePixelRatio, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    grid(ctx, view);
    if (mode === 'boundary') points(ctx, view, 0, 1, 1, smoothstep(0.23, 0.8, p));
    else if (mode === 'example') {
      points(ctx, view, +second, 1, 0.2);
      journey(ctx, view, p);
    } else points(ctx, view, +second, sampleMove, fade);
  }, [view, p, mode, second, w, h, sampleMove, fade]);
  return (
    <div
      className={'projection' + (mode === 'boundary' ? ' planets' : '')}
      ref={ref}
      data-outside={counts?.[5]}
      data-start={second ? 2 : 1}
    >
      <canvas ref={layer} className="style-paths" aria-hidden="true" />
      {!!w && (
        <>
          {mode === 'example' && (
            <>
              <span className="route-tag" style={{ left: sx, top: sy + 22, opacity: 1 - swap }}>
                Первый ход
              </span>
              <span className="route-tag arrival" style={{ left: ex, top: ey - 23, opacity: move }}>
                {second ? 'Второй и последний' : 'Последний ход'}
              </span>
            </>
          )}
          {view.centers.map(({ x, y, radius }, i) => (
            <i
              key={i}
              title={styles[i][1]}
              className="center-back"
              style={{ left: x, top: y, width: radius * 2, height: radius * 2, background: styles[i][2] }}
            />
          ))}
          <StylePlanets layout={view} width={w} height={h} />
        </>
      )}
      <span className="projection-label">Проекция MDS · L₁</span>
      {mode === 'all' && (
        <span className="projection-phase">
          {sampleMove === 1
            ? 'Последний ход'
            : (second ? 'Второй' : 'Первый') + ' ход' + (sampleMove > 0 ? ' → последний' : '')}
        </span>
      )}
    </div>
  );
}

export function OrbitMap({ p, mode, second = false, threshold = 0.05, counts }: Props) {
  const boundary = mode === 'boundary',
    all = mode === 'all';
  const data = approach[+second];
  const total = samples[0].dots.length;
  const progress = mode === 'example' ? smoothstep(0.025, 0.16, p) : 1;
  const from = +second;
  const delta = (i: number) => {
    const row = data[styles[i][0]];
    return (row.observed - row.background) * 100;
  };
  return (
    <div className="style-map" data-sample={mode} data-start={from + 1}>
      <Plot p={p} mode={mode} second={second} counts={counts} />
      <div className="projection-data">
        <div className="projection-title">
          {boundary
            ? 'Где оказались реплики?'
            : all
              ? 'Наибольшее сближение со стилем'
              : 'Расстояние до центра стиля'}
        </div>
        <div className="projection-head">
          <span>{boundary ? 'Ближайший стиль' : all ? 'Стиль' : 'Стиль · L₁'}</span>
          <span>
            {boundary
              ? 'Число реплик'
              : all
                ? 'Разность с фоном, п. п.'
                : second
                  ? 'Второй → последний'
                  : 'Первый → последний'}
          </span>
          <span>{boundary ? 'Доля' : all ? 'q' : 'Сближение'}</span>
        </div>
        {(boundary ? [...styleIndex, 5] : styleIndex).map((i) => {
          const out = i === 5;
          const [key, label, color] = styles[i] ?? ['', 'Вне всех пяти', outsideColor];
          const stats = data[key];
          const pass = all && stats.q < threshold;
          const e = example[key];
          const val = all ? delta(i) : boundary ? counts[i] : e[from] - e[2];
          return (
            <div
              key={i}
              className="style-world"
              data-significant={pass}
              data-count={all ? stats.count : undefined}
              data-best={mode === 'example' && i === 0 && progress > 0.7 && !second}
              data-out={out}
            >
              <strong>
                <i style={{ backgroundColor: color }} />
                {label}
              </strong>
              {boundary ? (
                <>
                  <div className="coverage-bar">
                    <span style={{ backgroundColor: color, width: (100 * val) / total + '%' }} />
                    {fmt(val)}
                  </div>
                  <b>{fmt((100 * val) / total, 1)} %</b>
                </>
              ) : all ? (
                <>
                  <div className="difference">
                    <span className="delta">
                      {val > 0 ? '+' : '−'}
                      {fmt(Math.abs(val), 2)}
                    </span>
                    <div className="difference-axis">
                      <i
                        style={{
                          backgroundColor: pass ? color : undefined,
                          left: 50 + Math.min(0, val) * 17 + '%',
                          width: Math.abs(val) * 17 + '%',
                        }}
                      />
                      <b style={{ backgroundColor: pass ? color : undefined, left: 50 + val * 17 + '%' }} />
                    </div>
                  </div>
                  <b>{stats.q < 0.001 ? '< 0,001' : fmt(stats.q, 3)}</b>
                </>
              ) : (
                <>
                  <div className="example-distance">
                    <span>{fmt(e[from], 3)}</span> {second ? '=' : '→'} <span>{fmt(e[2], 3)}</span>
                  </div>
                  <b>
                    {val > 0 ? '+' : ''}
                    {fmt(val, 3)}
                  </b>
                </>
              )}
            </div>
          );
        })}
        {all && (
          <div className="map-note">
            {styles.some(([key]) => data[key].q < threshold)
              ? 'Цветом выделены различия при'
              : 'Нет значимых различий при'}{' '}
            q &lt; {String(threshold).replace('.', ',')}.
          </div>
        )}
      </div>
    </div>
  );
}
