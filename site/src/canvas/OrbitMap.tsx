import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { StylePlanets } from '../three/StylePlanets';
import {
  motionColor,
  styleLayout,
  styles,
  styleIndex,
  samples,
  projectedPairs,
  type MapLayout,
  type MapPairs,
} from '../utils/styleMap';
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
  ctx.setLineDash([2, 4]);
  ctx.lineWidth = 1;
  for (let v = -1; v <= 1.25; v += 0.25) {
    ctx.strokeStyle = v === 0 ? '#7c94a95e' : '#7c94a938';
    ctx.beginPath();
    // Sample the original MDS grid through the same lens as the data.
    for (let j = 0; j <= 100; j++) {
      const a = view.project(v, mix(-1.19, 1.04, j / 100));
      if (v >= -0.75) j === 0 ? ctx.moveTo(a.x, a.y) : ctx.lineTo(a.x, a.y);
    }
    for (let j = 0; j <= 100; j++) {
      const a = view.project(mix(-0.82, 1.35, j / 100), v);
      if (v <= 1) j === 0 ? ctx.moveTo(a.x, a.y) : ctx.lineTo(a.x, a.y);
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

type Path = MapPairs[number];

// The hue at each end comes from the nearest centre in the original
// POS13 space. A coincident endpoint never receives a synthetic direction.
function arrow(ctx: Context, path: Path, t: number, r: number, alpha: number, focus = false) {
  if (!path.length || t <= 0) return;
  const { d, from, to, dx, dy, length } = path;
  const x = from.x + t * dx,
    y = from.y + t * dy;
  const origin = styles[d.start][2],
    destination = styles[d.end][2];
  const color = motionColor(d.start, d.end, t);
  if (d.start === d.end) ctx.strokeStyle = origin;
  else {
    const grad = ctx.createLinearGradient(from.x, from.y, to.x, to.y);
    grad.addColorStop(0, origin);
    grad.addColorStop(1, destination);
    ctx.strokeStyle = grad;
  }
  ctx.globalAlpha = alpha;
  ctx.lineWidth = r * 0.51;
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(x, y);
  if (focus) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,.82)';
    ctx.lineWidth += 2;
    ctx.stroke();
    ctx.restore();
  }
  ctx.stroke();
  const head = Math.min(length * t * 0.23, r * 1.6);
  if (head > 0.32) {
    const ux = dx / length,
      uy = dy / length;
    const bx = x - head * ux,
      by = y - head * uy;
    ctx.globalAlpha = focus ? alpha : Math.min(1, alpha * 2.25);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx - 2 * ux * head - uy * head, by - 2 * uy * head + ux * head);
    ctx.lineTo(bx - 1.42 * ux * head, by - 1.42 * uy * head);
    ctx.lineTo(bx - 2 * ux * head + uy * head, by - 2 * uy * head - ux * head);
    if (focus) {
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = 'white';
      ctx.stroke();
    }
    ctx.fill();
  }
  if (t < 1 || focus) {
    ctx.globalAlpha = focus ? alpha : Math.min(1, alpha * 3);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, tau);
    ctx.fillStyle = color;
    ctx.fill();
    if (focus) {
      ctx.lineWidth = 1.7;
      ctx.strokeStyle = 'white';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(from.x, from.y, r * 0.85, 0, tau);
      ctx.fillStyle = 'white';
      ctx.fill();
      ctx.strokeStyle = origin;
      ctx.lineWidth = r * 0.4;
      ctx.stroke();
    }
  }
}

function points(
  ctx: Context,
  view: MapLayout,
  paths: MapPairs,
  t: number,
  opacity: number,
  options: { population?: boolean; reference?: number; focus?: Path } = {},
) {
  if (opacity <= 0) return;
  const { population, reference, focus } = options;
  const r = Math.min(2.55, Math.max(1.45, view.unit * 0.0125));
  const groups = Array.from({ length: 6 }, () => new Map<number, { x: number; y: number; n: number }>());
  const active: { path: Path; travel: number }[] = [];
  ctx.lineCap = 'round';
  const density = Math.min(1, view.unit / 166);
  const tone = opacity * (focus ? 0.2 : 1);
  for (const path of paths) {
    const { d, from, to, delay } = path;
    const travel = path.length && population ? smoothstep(delay, delay + 0.16, t) : 1;
    if (population && path.length) {
      if (travel === 1) arrow(ctx, path, 1, r, tone * 0.044 * density);
      else if (travel > 0) {
        active.push({ path, travel });
        continue;
      }
    }
    const over = reference !== undefined && mix(d.fixed, d.ratio1, reference) > 1;
    const { x, y } = travel === 0 ? from : to;
    const k = Math.round(x * 100) * 1000000 + Math.round(y * 100);
    const group = groups[over ? 5 : travel === 0 ? d.start : d.end];
    const same = group.get(k);
    if (same) same.n++;
    else group.set(k, { x, y, n: 1 });
  }
  for (const [i, g] of groups.entries()) {
    ctx.fillStyle = i === 5 ? outsideColor : styles[i][2];
    ctx.globalAlpha = tone * (population ? 0.45 : i === 5 ? 0.89 : 0.73);
    ctx.beginPath();
    for (const { x, y, n } of g.values()) {
      const radius = r * (1 + 0.38 * Math.log2(n));
      ctx.moveTo(x + radius, y);
      ctx.arc(x, y, radius, 0, tau);
    }
    ctx.fill();
  }
  for (const { path, travel } of active) {
    const visibility = 0.075 + 0.14 * Math.sin(travel * Math.PI);
    arrow(ctx, path, travel, r * 1.02, tone * visibility * density);
  }
  // Every moving pair has a gradient arrow. Add a contrasting outline
  // to a regularly spaced subset during travel so a path can be followed.
  for (const { path, travel } of active) {
    if (path.accent && !focus)
      arrow(
        ctx,
        path,
        travel,
        r * 2.05,
        tone * smoothstep(0.02, 0.22, travel) * (1 - smoothstep(0.85, 1, travel)),
        true,
      );
  }
  if (focus) arrow(ctx, focus, 1, r * 2.7, 1, true);
  ctx.globalAlpha = 1;
}

const exampleProgress = (p: number) => smoothstep(0.02, 0.171, p);
function single(view: MapLayout, p: number) {
  const [first, , last] = example.map;
  const { x: sx, y: sy } = view.project(first[0], first[1]);
  const { x: ex, y: ey } = view.project(last[0], last[1]);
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

let selectedScale = true;
function useMapScale() {
  const [expanded, setExpanded] = useState(selectedScale);
  const [amount, setAmount] = useState(+expanded);
  useLayoutEffect(() => {
    selectedScale = expanded;
    if (amount === +expanded) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setAmount(+expanded);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const draw = (now: number) => {
      const u = smoothstep(0, 660, now - start);
      setAmount(mix(amount, +expanded, u));
      if (u < 1) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [expanded]);
  return { expanded, setExpanded, amount };
}

function Plot({ p, mode, second, counts }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLCanvasElement>(null);
  const [[w, h], setSize] = useState([0, 0]);
  const { expanded, setExpanded, amount } = useMapScale();
  const view = useMemo(() => styleLayout(w, h, amount), [w, h, amount]);
  const paths = useMemo(() => projectedPairs(view, +second), [view, second]);
  const [cursor, setCursor] = useState<{ x: number; y: number; paths: MapPairs } | null>(null);
  const sampleMove = Math.min(1, Math.max(0, second ? (p - 0.766) / 0.19 : (p - 0.455) / 0.19));
  const focus = useMemo(() => {
    if (mode !== 'all' || !cursor || cursor.paths !== paths || sampleMove !== 1) return;
    let best: Path | undefined;
    let distance = 18 ** 2;
    for (const path of paths) {
      if (!path.length) continue;
      const d = (path.to.x - cursor.x) ** 2 + (path.to.y - cursor.y) ** 2;
      if (d < distance) {
        best = path;
        distance = d;
      }
    }
    return best;
  }, [cursor, mode, paths, sampleMove]);
  const { sx, sy, ex, ey, move, fade: trailOpacity } = single(view, p);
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
    if (mode === 'boundary') points(ctx, view, paths, 1, 1, { reference: smoothstep(0.23, 0.8, p) });
    else if (mode === 'example') {
      points(ctx, view, paths, 1, 0.2);
      journey(ctx, view, p);
    } else points(ctx, view, paths, sampleMove, fade, { population: true, focus });
  }, [view, p, mode, second, w, h, sampleMove, fade, paths, focus]);
  const inspect = (e: React.PointerEvent<HTMLDivElement>) => {
    if (mode !== 'all' || e.target !== e.currentTarget || sampleMove !== 1) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setCursor({ x: e.clientX - rect.left, y: e.clientY - rect.top, paths });
  };
  return (
    <div
      className={'projection' + (mode === 'boundary' ? ' planets' : '')}
      ref={ref}
      data-outside={counts?.[5]}
      data-start={second ? 2 : 1}
      data-view={expanded ? 'expanded' : 'original'}
      onPointerMove={inspect}
      onPointerDown={inspect}
      onPointerLeave={() => setCursor(null)}
    >
      <canvas ref={layer} className="style-paths" aria-hidden="true" />
      {!!w && (
        <>
          {mode === 'example' && (
            <>
              <span
                className="route-tag"
                style={{
                  left: Math.min(w - 66, sx),
                  top: sy + (view.unit < 140 ? 22 : 28),
                  opacity: trailOpacity,
                }}
              >
                Первый запрос
              </span>
              <span
                className="route-tag arrival"
                style={{
                  left: Math.max(56, ex),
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
      <div className="projection-toggle" role="group" aria-label="Масштаб карты">
        <button className="projection-label" aria-pressed={!expanded} onClick={() => setExpanded(false)}>
          Проекция MDS · L₁
        </button>
        <button aria-pressed={expanded} onClick={() => setExpanded(true)}>
          Раздвинуть центры
        </button>
      </div>
      {focus && (
        <span className="projection-focus">
          {styles[focus.d.start][1]} → {styles[focus.d.end][1]}
        </span>
      )}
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
