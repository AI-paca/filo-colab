import { centers, pairs } from '../data/styleDistances.json';
import { styleKeys } from '../data/styles';
import { approach } from '../data/results.json';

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
  let switchedInside = 0;
  const dots = rows.map(([start, end, gain, x0, y0, x1, y1, ratio0, ratio1, fixed, mask0, mask1]) => {
    matrix[start][end]++;
    if (start !== end) {
      switched++;
      if (mask1) switchedInside++;
    }
    return { start, end, gain, x0, y0, x1, y1, ratio0, ratio1, fixed, mask0, mask1 };
  });
  return { matrix, switched, switchedInside, dots };
});

export type StyleDots = (typeof samples)[number]['dots'];

// Use the largest positive gain, even when another style is closest at the end.
const fiction = styles.findIndex(([key]) => key === 'ref_fiction');
export const fictionGains = samples[0].dots.filter((d) => d.gain === fiction);

export const significantStyles = (q: number) =>
  approach.map((sample) => styles.filter(([key]) => sample[key].q < q).length);

// With both orders equally likely, half-integer expectations are possible.
export const expectedCount = ({ count, reverse }: { count: number; reverse: number }) =>
  (count + reverse) / 2;

// Same independence statistic as register_comparison.h5._tests, for the
// nearest styles at the first and last turns of equal-length pairs.
export function pearsonChi2(matrix: number[][]) {
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const rows = matrix.map(sum);
  const columns = matrix[0].map((_, j) => sum(matrix.map((row) => row[j])));
  const total = sum(rows);
  let statistic = 0;
  for (const [i, row] of matrix.entries()) {
    for (const [j, observed] of row.entries()) {
      const expected = (rows[i] * columns[j]) / total;
      if (expected > 0) statistic += (observed - expected) ** 2 / expected;
    }
  }
  return statistic;
}

export function coverage(mix: number, dots = samples[0].dots) {
  const counts = [0, 0, 0, 0, 0, 0];
  for (const d of dots) counts[d.fixed * (1 - mix) + d.ratio1 * mix > 1 ? 5 : d.end]++;
  return counts;
}

// The azimuth is only for separating points. Rank distinct profiles by their
// bearing on the original map, once across both samples and both endpoints.
// Equal profiles keep their angle as the reference length changes.
// The export has five decimal places and both coordinates are in (-2, 2).
const key = (x: number, y: number) => Math.round(x * 1e5) * 1e6 + Math.round(y * 1e5);
const bearings = centers.map(() => new Map<number, number>());
function collect(style: number, x: number, y: number) {
  const [cx, cy] = centers[style];
  bearings[style].set(key(x, y), Math.atan2(cy - y, x - cx));
}
for (const { dots } of samples) {
  for (const d of dots) {
    collect(d.start, d.x0, d.y0);
    collect(d.end, d.x1, d.y1);
  }
}
// Clockwise from the top. Use the same local orientation relative to the
// orbit at every planet and keep it fixed between samples.
const slots = [3, 2, 1, 4, 0];
const directions = bearings.map((group, style) => {
  const order = [...group].sort(([a, u], [b, v]) => u - v || a - b);
  return new Map(
    order.map(([id], i) => {
      const a = (i / order.length + slots[style] / slots.length - 0.5) * Math.PI * 2;
      return [id, { x: Math.cos(a), y: Math.sin(a) }];
    }),
  );
});

export function styleLayout(w: number, h: number, spread = 0, comparison = false) {
  const unit = Math.min(Math.max(1, w - 30) / 2.25, Math.max(1, h - 60) / 2.23);
  const top = (w < 400 ? 27 : 32) + 22;
  const bottom = 22 + (comparison ? (h < 300 ? 29 : 50) : 0);
  const orbit = Math.max(1, Math.min((w - 14) / 2.98, (h - top - bottom) / 2.87));
  const cx = w / 2;
  // A pentagon with a vertex at the top extends farther above than below its centre.
  const cy = top + (h - top - bottom) / 2 + (orbit * (1 - Math.cos(Math.PI / slots.length))) / 2;
  const radius = unit * 0.043 * (1 - spread) + orbit * 0.145 * spread;
  const limit = orbit * 0.367;
  const ring = slots.map((i) => {
    const angle = (i / slots.length - 0.25) * Math.PI * 2;
    return { x: cx + orbit * Math.cos(angle), y: cy + orbit * Math.sin(angle) };
  });
  const plane = (x: number, y: number) => ({ x: w / 2 + (x - 0.245) * unit, y: h / 2 - (y + 0.065) * unit });
  const project = (x: number, y: number, style: number, ratio = 0) => {
    const { x: px, y: py } = plane(x, y);
    if (!spread) return { x: px, y: py };
    let { x: rx, y: ry } = ring[style];
    if (ratio > 0) {
      const dir = directions[style].get(key(x, y))!;
      // The 95th-percentile boundary is at ratio 1. Compress the outside
      // tail so even the most distant observations stay in their group.
      const r =
        ratio <= 1
          ? orbit * 0.17 + (limit - orbit * 0.17) * ratio
          : limit + orbit * 0.14 * (1 - Math.exp(-2.4 * (ratio - 1)));
      rx += r * dir.x;
      ry += r * dir.y;
    }
    return { x: px * (1 - spread) + rx * spread, y: py * (1 - spread) + ry * spread };
  };
  const planets = centers.map(([x, y], i) => ({ ...project(x, y, i), radius }));
  return { project, plane, unit, spread, centers: planets, cx, cy, orbit, limit };
}
export type MapLayout = ReturnType<typeof styleLayout>;

export function projectedPairs(view: MapLayout, dots: StyleDots, reference = 1) {
  return dots.map((d) => {
    const from = view.project(d.x0, d.y0, d.start, d.ratio0);
    const ratio = d.fixed * (1 - reference) + d.ratio1 * reference;
    const to = view.project(d.x1, d.y1, d.end, ratio);
    const dx = to.x - from.x,
      dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    return { d, from, to, dx, dy, length };
  });
}

export type MapPairs = ReturnType<typeof projectedPairs>;
