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
  type StyleDots,
} from '../utils/styleMap';
import { switchExample as example } from '../data/styleDistances.json';
import { fmt, smoothstep } from '../utils/transitions';

const tau = 2 * Math.PI;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const outsideColor = '#ed583d';
type Mode = 'boundary' | 'example' | 'all';
type Props = {
  p: number;
  mode: Mode;
  second?: boolean;
  blend?: number;
  outside?: number;
  dots?: StyleDots;
};
type Context = CanvasRenderingContext2D;

function grid(ctx: Context, view: MapLayout, mode: Mode) {
  const { cx, cy, spread, orbit, limit, centers, plane } = view;
  ctx.save();
  ctx.lineWidth = 1;
  if (spread < 1) {
    ctx.globalAlpha = 1 - spread;
    ctx.setLineDash([2, 4]);
    const topLeft = plane(-0.82, 1.04);
    const bottomRight = plane(1.35, -1.19);
    for (let v = -1; v <= 1.25; v += 0.25) {
      ctx.strokeStyle = v === 0 ? '#7c94a95e' : '#7c94a938';
      ctx.beginPath();
      const { x, y } = plane(v, v);
      if (v >= -0.75) {
        ctx.moveTo(x, topLeft.y);
        ctx.lineTo(x, bottomRight.y);
      }
      if (v <= 1) {
        ctx.moveTo(topLeft.x, y);
        ctx.lineTo(bottomRight.x, y);
      }
      ctx.stroke();
    }
  }
  if (spread > 0) {
    ctx.globalAlpha = spread;
    ctx.setLineDash([3, 5]);
    ctx.strokeStyle = '#7891a775';
    ctx.beginPath();
    ctx.arc(cx, cy, orbit, 0, tau);
    ctx.stroke();
    ctx.setLineDash([]);
    for (const [i, center] of centers.entries()) {
      ctx.beginPath();
      ctx.arc(center.x, center.y, limit, 0, tau);
      ctx.fillStyle = styles[i][2] + '0b';
      ctx.fill();
      if (mode === 'boundary') {
        ctx.strokeStyle = styles[i][2] + 'a6';
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

type Path = MapPairs[number];

// The hue at each end comes from the nearest centre in the original
// POS13 space. A coincident endpoint never receives a synthetic direction.
function arrow(ctx: Context, path: Path, r: number, alpha: number, focus = false) {
  if (!path.length) return;
  const { d, from, to, dx, dy, length } = path;
  const { x, y } = to;
  const origin = styles[d.start][2],
    destination = styles[d.end][2];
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
  const head = Math.min(length * 0.23, r * 1.6);
  if (head > 0.32) {
    const ux = dx / length,
      uy = dy / length;
    const bx = x - head * ux,
      by = y - head * uy;
    ctx.globalAlpha = focus ? alpha : Math.min(1, alpha * 2.25);
    ctx.fillStyle = destination;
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
  if (focus) {
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, tau);
    ctx.fillStyle = destination;
    ctx.fill();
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

function points(
  ctx: Context,
  view: MapLayout,
  paths: MapPairs,
  opacity: number,
  options: { population?: boolean; reference?: number; focus?: Path } = {},
) {
  if (opacity <= 0) return;
  const { population, reference, focus } = options;
  const r = mix(
    Math.min(2.55, Math.max(1.45, view.unit * 0.0125)),
    Math.max(0.76, Math.min(1.65, view.orbit * 0.011)),
    view.spread,
  );
  const groups = Array.from({ length: 6 }, () => new Map<number, { x: number; y: number; n: number }>());
  ctx.lineCap = 'round';
  const density = Math.min(1, view.unit / 166);
  const tone = opacity * (focus ? 0.2 : 1);
  for (const path of paths) {
    const { d, to } = path;
    if (population) arrow(ctx, path, r, tone * 0.044 * density);
    const over = reference !== undefined && mix(d.fixed, d.ratio1, reference) > 1;
    const { x, y } = to;
    const k = Math.round(x * 100) * 1000000 + Math.round(y * 100);
    const group = groups[over ? 5 : d.end];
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
  if (focus) arrow(ctx, focus, Math.max(4, r * 2.7), 1, true);
  ctx.globalAlpha = 1;
}

const exampleProgress = (p: number) => smoothstep(0.02, 0.171, p);
const examplePoint = (index: number) => {
  const [x, y] = example.map[index];
  const ratio = Math.min(...styles.map(([name]) => example[name][index] / example[name][3]));
  return [x, y, example.nearest[index], ratio] as const;
};
const firstPoint = examplePoint(0);
const lastPoint = examplePoint(2);
function single(view: MapLayout, p: number) {
  const { x: sx, y: sy } = view.project(...firstPoint);
  const { x: ex, y: ey } = view.project(...lastPoint);
  return { sx, sy, ex, ey, move: exampleProgress(p), fade: 1 - smoothstep(0.216, 0.26, p) };
}

function journey(ctx: Context, view: MapLayout, p: number) {
  const { sx, sy, ex, ey, move, fade } = single(view, p);
  const x = mix(sx, ex, move),
    y = mix(sy, ey, move);
  const r = Math.max(5, Math.min(12, view.unit * 0.057));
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

// Each sample is drawn once per layout. Cross-fade entire measured layers,
// because the membership changes and the two arrays cannot be paired by index.
function SampleLayer({
  view,
  w,
  h,
  mode,
  phase,
  dots,
  opacity,
  cursor,
}: {
  view: MapLayout;
  w: number;
  h: number;
  mode: Mode;
  phase: number;
  dots: StyleDots;
  opacity: number;
  cursor: { x: number; y: number } | null;
}) {
  const layer = useRef<HTMLCanvasElement>(null);
  const reference = mode === 'boundary' ? smoothstep(0.23, 0.8, phase) : 1;
  const paths = useMemo(() => projectedPairs(view, dots, reference), [view, dots, reference]);
  const focus = useMemo(() => {
    if (!cursor) return;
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
  }, [cursor, paths]);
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
    grid(ctx, view, mode);
    if (mode === 'boundary') points(ctx, view, paths, 1, { reference });
    else if (mode === 'example') {
      points(ctx, view, paths, 0.2);
      journey(ctx, view, phase);
    } else points(ctx, view, paths, 1, { population: true, focus });
  }, [view, phase, mode, w, h, paths, focus, reference]);
  return (
    <>
      <canvas
        ref={layer}
        className="style-paths"
        style={{ opacity }}
        data-pairs={paths.length}
        aria-hidden="true"
      />
      {focus && (
        <span className="projection-focus">
          {styles[focus.d.start][1]} → {styles[focus.d.end][1]}
        </span>
      )}
    </>
  );
}

export function Plot({ p, mode, second = false, outside, dots, blend = 0 }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [[w, h], setSize] = useState([0, 0]);
  const { expanded, setExpanded, amount } = useMapScale();
  const view = useMemo(() => styleLayout(w, h, amount, mode === 'all'), [w, h, amount, mode]);
  const [cursor, setCursor] = useState<{ x: number; y: number; start: number } | null>(null);
  const { sx, sy, ex, ey, move, fade: trailOpacity } = single(view, p);
  useLayoutEffect(() => {
    const node = ref.current!;
    const measure = () => setSize([node.clientWidth, node.clientHeight]);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const inspect = (e: React.PointerEvent<HTMLDivElement>) => {
    if (mode !== 'all' || e.target !== e.currentTarget || (blend > 0 && blend < 1)) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setCursor({ x: e.clientX - rect.left, y: e.clientY - rect.top, start: blend });
  };
  return (
    <div
      className={'projection' + (mode === 'boundary' ? ' planets' : '')}
      ref={ref}
      data-outside={outside}
      data-start={second ? 2 : 1}
      data-view={expanded ? 'circle' : 'original'}
      onPointerMove={inspect}
      onPointerDown={inspect}
      onPointerLeave={() => setCursor(null)}
    >
      {(mode === 'all' ? [0, 1] : [+second]).map((index) => (
        <SampleLayer
          key={index}
          view={view}
          w={w}
          h={h}
          mode={mode}
          phase={mode === 'all' ? 0 : p}
          dots={dots ?? samples[index].dots}
          opacity={mode !== 'all' ? 1 : index === 0 ? 1 - blend : blend}
          cursor={mode === 'all' && cursor?.start === index && blend === index ? cursor : null}
        />
      ))}
      {!!w && (
        <>
          {mode === 'example' && amount < 0.5 && (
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
          {amount > 0 &&
            view.centers.map(({ x, y }, i) => {
              const font = Math.min(15, Math.max(w < 295 ? 9 : 10.5, view.orbit * 0.105));
              const pad = (styles[i][1].length * 0.323 + 0.45) * font;
              const upper = y < view.cy;
              const side = Math.sign(x - w / 2);
              const offset =
                i === 4 ? 0 : Math.max(Math.abs(x - w / 2), upper ? view.orbit * 0.52 + pad : pad + 6);
              const anchor = w / 2 + side * offset;
              return (
                <span
                  key={i}
                  className="planet-label"
                  style={{
                    left: Math.max(pad, Math.min(w - pad, anchor)),
                    top: y + (upper ? -1 : 1) * (view.orbit * 0.51 + 3),
                    transform: upper ? 'translate(-50%, -100%)' : undefined,
                    opacity: smoothstep(0.55, 1, amount),
                    fontSize: font,
                  }}
                >
                  {styles[i][1]}
                </span>
              );
            })}
        </>
      )}
      <div className="projection-toggle" role="group" aria-label="Расположение стилей">
        <button
          className="projection-label"
          title="Многомерное шкалирование манхэттенских расстояний"
          aria-pressed={!expanded}
          onClick={() => setExpanded(false)}
        >
          Проекция расстояний
        </button>
        <button aria-pressed={expanded} onClick={() => setExpanded(true)}>
          По кругу
        </button>
      </div>
      {mode === 'all' && (
        <span className="projection-phase">
          Ближайший стиль сменился в{' '}
          <b>
            {fmt(samples[+second].switched)} из {fmt(samples[+second].dots.length)}
          </b>{' '}
          диалогов
        </span>
      )}
    </div>
  );
}

export function ExampleMap({ p, second }: { p: number; second: boolean }) {
  const from = +second;
  return (
    <div className="style-map" data-sample="example" data-start={from + 1}>
      <Plot p={p} mode="example" second={second} />
      <div className="projection-data">
        <div className="projection-title">Расстояние до центра стиля</div>
        <div className="projection-head">
          <span>Стиль · L₁</span>
          <span>{second ? 'Второй → последний' : 'Первый → последний'}</span>
          <span>Сближение</span>
        </div>
        {styleIndex.map((i) => {
          const [key, label, color] = styles[i];
          const e = example[key];
          const val = e[from] - e[2];
          return (
            <div
              key={i}
              className="style-world"
              data-best={i === example.nearest[2] && exampleProgress(p) > 0.7 && !second}
            >
              <strong>
                <i style={{ backgroundColor: color }} />
                {label}
              </strong>
              <div className="example-distance">
                <span>{fmt(e[from], 3)}</span> {second ? '=' : '→'} <span>{fmt(e[2], 3)}</span>
              </div>
              <b>
                {val > 0 ? '+' : ''}
                {fmt(val, 3)}
              </b>
            </div>
          );
        })}
      </div>
    </div>
  );
}
