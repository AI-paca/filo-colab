import { centers, pairs } from '../data/styleDistances.json';
import { styleKeys } from '../data/styles';

// IDs are the positions in register_comparison.h5.STYLES.
export const styles = [styleKeys[0], styleKeys[2], styleKeys[1], styleKeys[4], styleKeys[3]] as const;
export const styleIndex = [0, 3, 4, 1, 2];
const rgb = styles.map(([, , hex]) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));

// Use the same sRGB interpolation as the gradient along the projected segment.
// Intermediate colours are frames of the animation, not extra classifications.
export function motionColor(start: number, end: number, t: number) {
  if (t <= 0 || start === end) return styles[start][2];
  if (t >= 1) return styles[end][2];
  const channels = rgb[start].map((v, i) => Math.round(v + (rgb[end][i] - v) * t));
  return 'rgb(' + channels.join(',') + ')';
}

export const samples = pairs.map((rows) => {
  const matrix = styles.map(() => styles.map(() => 0));
  let switched = 0;
  const dots = rows.map(([start, end, gain, x0, y0, x1, y1, ratio0, ratio1, fixed, mask0, mask1]) => {
    matrix[start][end]++;
    if (start !== end) switched++;
    return { start, end, gain, x0, y0, x1, y1, ratio0, ratio1, fixed, mask0, mask1 };
  });
  return { matrix, switched, dots };
});

export function coverage(mix: number) {
  const counts = [0, 0, 0, 0, 0, 0];
  for (const d of samples[0].dots) counts[d.fixed * (1 - mix) + d.ratio1 * mix > 1 ? 5 : d.end]++;
  return counts;
}

// Gradient of |p|²/2 + strength Σ sqrt(|p-c|² + ε²). Its Jacobian is
// identity plus a positive semidefinite term. The map is one-to-one and
// onto (bounded displacement), even partway through an animated change.
export function spreadPoint(x: number, y: number, strength: number) {
  let a = x,
    b = y;
  if (strength > 0)
    for (const [cx, cy] of centers) {
      const dx = x - cx,
        dy = y - cy;
      const k = strength / Math.sqrt(dx * dx + dy * dy + 0.065 ** 2);
      a += k * dx;
      b += k * dy;
    }
  return { x: a, y: b };
}

// Use a single transform for both samples, the grid and all five centres.
// Bounding the displacement avoids refitting the axes as dots move.
export function styleLayout(w: number, h: number, spread = 0) {
  const innerW = Math.max(1, w - 30);
  const innerH = Math.max(1, h - 60);
  const unit = Math.min(innerW / 2.25, innerH / 2.23);
  const strength = 0.65 * spread;
  const width = unit * 2.25 * (1 - spread) + innerW * spread;
  const height = unit * 2.23 * (1 - spread) + innerH * spread;
  const ax = width / (2.25 + 2 * centers.length * strength);
  const ay = height / (2.23 + 2 * centers.length * strength);
  const project = (x: number, y: number) => {
    const a = spreadPoint(x, y, strength);
    return { x: w / 2 + (a.x - 0.245) * ax, y: h / 2 - (a.y + 0.065) * ay };
  };
  const radius = unit * 0.043 * (1 - spread) + Math.min(w * 0.032, h * 0.054) * spread;
  return { project, unit, spread, centers: centers.map(([a, b]) => ({ ...project(a, b), radius })) };
}
export type MapLayout = ReturnType<typeof styleLayout>;
export function projectedPairs(view: MapLayout, sample: number) {
  return samples[sample].dots.map((d, j) => {
    const from = view.project(d.x0, d.y0);
    const to = view.project(d.x1, d.y1);
    const dx = to.x - from.x,
      dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    return {
      d,
      from,
      to,
      dx,
      dy,
      length,
      accent: j % 61 === 0,
      // Stable staging independent of direction, style or q.
      delay: 0.84 * ((j * 0.61803398875) % 1),
    };
  });
}

export type MapPairs = ReturnType<typeof projectedPairs>;
