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

// The very same coordinate frame for every point, every mode and every turn.
// Isotropic scaling keeps the projection intact when the notes drawer resizes.
export function styleLayout(w: number, h: number) {
  const unit = Math.max(1, Math.min((w - 24) / 2.25, (h - 24) / 2.23));
  const x = (v: number) => w / 2 + (v - 0.245) * unit;
  const y = (v: number) => h / 2 - (v + 0.065) * unit;
  const radius = unit * 0.043;
  return { x, y, unit, centers: centers.map(([a, b]) => ({ x: x(a), y: y(b), radius })) };
}
export type MapLayout = ReturnType<typeof styleLayout>;
