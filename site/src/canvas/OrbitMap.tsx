import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { StylePlanets } from '../three/StylePlanets';
import { motionColor, styleLayout, styles, styleIndex, samples, type MapLayout } from '../utils/styleMap';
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
  const moving: { x: number; y: number; dx: number; dy: number; color: string }[] = [];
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
    if (travel > 0 && travel < 1 && (d.x0 !== d.x1 || d.y0 !== d.y1)) {
      const dx = view.unit * (d.x1 - d.x0),
        dy = view.unit * (d.y0 - d.y1);
      const tail = Math.min(0.085, 14 / Math.hypot(dx, dy)) * Math.sin(Math.PI * travel);
      moving.push({ x, y, dx: dx * tail, dy: dy * tail, color: motionColor(d.start, d.end, travel) });
      continue;
    }
    const k = Math.round(x * 100) * 1000000 + Math.round(y * 100);
    const group = groups[over ? 5 : travel === 0 ? d.start : d.end];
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
  ctx.lineCap = 'round';
  ctx.lineWidth = r;
  for (const { x, y, dx, dy, color } of moving) {
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.globalAlpha = 0.21 * opacity;
    ctx.beginPath();
    ctx.moveTo(x - dx, y - dy);
    ctx.lineTo(x, y);
    ctx.stroke();
    ctx.globalAlpha = 0.86 * opacity;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, tau);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

const exampleProgress = (p: number) => smoothstep(0.02, 0.171, p);
function single(view: MapLayout, p: number) {
  const [first, , last] = example.map;
  const sx = view.x(first[0]),
    sy = view.y(first[1]);
  const ex = view.x(last[0]),
    ey = view.y(last[1]);
  return { sx, sy, ex, ey, move: exampleProgress(p), fade: 1 - smoothstep(0.216, 0.26, p) };
}

function journey(ctx: Context, view: MapLayout, p: number) {
  const { sx, sy, ex, ey, move, fade } = single(view, p);
  const x = mix(sx, ex, move),
    y = mix(sy, ey, move);
  const r = Math.max(6, Math.min(14, view.unit * 0.065));
  const [first, , last] = example.nearest;
  const origin = styles[first][2];
  const destination = styles[last][2];
  const tone = motionColor(first, last, move);
  const direction = Math.atan2(ey - sy, ex - sx);
  const length = Math.hypot(x - sx, y - sy);
  const gradient = ctx.createLinearGradient(sx, sy, ex, ey);
  gradient.addColorStop(0, origin);
  gradient.addColorStop(1, destination);

  // The only two observations are the ends of the segment. The point
  // reveals the gradient as it travels, leaving a hollow origin behind.
  ctx.save();
  ctx.globalAlpha = fade;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(x, y);
  ctx.lineWidth = r * 0.86;
  ctx.strokeStyle = 'rgba(255,255,255,.77)';
  ctx.stroke();
  ctx.lineWidth = r * 0.55;
  ctx.strokeStyle = gradient;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(sx, sy, r * 0.68, 0, tau);
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.lineWidth = r * 0.28;
  ctx.strokeStyle = origin;
  ctx.stroke();
  // Keep a visible directional head just behind the travelling point.
  if (length > r * 3) {
    ctx.translate(x, y);
    ctx.rotate(direction);
    ctx.globalAlpha *= smoothstep(3, 5, length / r);
    ctx.beginPath();
    ctx.moveTo(-1.25 * r, 0);
    ctx.lineTo(-3.35 * r, -1.13 * r);
    ctx.lineTo(-2.84 * r, 0);
    ctx.lineTo(-3.35 * r, 1.13 * r);
    ctx.closePath();
    ctx.strokeStyle = 'rgba(255,255,255,.9)';
    ctx.lineWidth = r * 0.15;
    ctx.stroke();
    ctx.fillStyle = tone;
    ctx.fill();
  }
  ctx.restore();

  ctx.save();
  ctx.translate(x, y);
  const ball = ctx.createRadialGradient(-r * 0.35, -r * 0.45, 0, 0, 0, r);
  ball.addColorStop(0, '#ffffff');
  ball.addColorStop(0.52, tone);
  ball.addColorStop(1, tone);
  ctx.shadowColor = tone;
  ctx.shadowBlur = r * 1.4;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, tau);
  ctx.fillStyle = ball;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'white';
  ctx.lineWidth = Math.max(1.6, r * 0.18);
  ctx.stroke();
  ctx.restore();
}

function Plot({ p, mode, second, counts }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLCanvasElement>(null);
  const [[w, h], setSize] = useState([0, 0]);
  const view = useMemo(() => styleLayout(w, h), [w, h]);
  const { sx, sy, ex, ey, move, fade: trailOpacity } = single(view, p);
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
              <span
                className="route-tag"
                style={{ left: sx, top: sy + (view.unit < 140 ? 22 : 28), opacity: trailOpacity }}
              >
                Первый запрос
              </span>
              <span
                className="route-tag arrival"
                style={{
                  left: ex,
                  top: ey + (view.unit < 140 ? 22 : -28),
                  opacity: smoothstep(0.7, 1, move),
                }}
              >
                {second ? 'Второй и последний' : 'Последний запрос'}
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
  const progress = mode === 'example' ? exampleProgress(p) : 1;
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
              data-best={mode === 'example' && i === example.nearest[2] && progress > 0.7 && !second}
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
