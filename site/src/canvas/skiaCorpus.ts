import { surfaceRadius } from '../utils/liquid';
import type { Draw } from './skia';
import { smoothstep } from '../utils/transitions';
export interface Body {
  x: number;
  y: number;
  r: number;
  phase: number;
  amplitude: number[];
  mass: number;
  burst: number;
  id: string;
  opacity: number;
}
const tau = Math.PI * 2;
const bright = ['#FF5738', '#FF306B', '#F44D79', '#FF7824', '#EC2353', '#FF9B13'];
export function corpusPaint(
  bodies: Body[],
  t: number,
  clock: number,
  box: number[],
  boxOpacity: number,
): Draw {
  return (kit, canvas, w, h) => {
    const paint = new kit.Paint();
    paint.setAntiAlias(true);
    paint.setStrokeCap(kit.StrokeCap.Round);
    const fill = (color: string, alpha = 1) => {
      paint.setStyle(kit.PaintStyle.Fill);
      paint.setColor(kit.parseColorString(color));
      paint.setAlphaf(alpha);
    };
    const stroke = (color: string, width: number, alpha = 1) => {
      fill(color, alpha);
      paint.setStyle(kit.PaintStyle.Stroke);
      paint.setStrokeWidth(width);
    };
    const group = smoothstep(3.45, 3.95, t) * boxOpacity;
    if (group) {
      const [x, y, bx, by] = box;
      const rect = kit.RRectXY(kit.LTRBRect(x, y, bx, by), 30, 30);
      fill('#ff6333', group * 0.062);
      canvas.drawRRect(rect, paint);
      stroke('#ff583d', 2.1, 0.9 * group);
      const dash = kit.PathEffect.MakeDash([9, 6], (clock * 18) % 15);
      paint.setPathEffect(dash);
      canvas.drawRRect(rect, paint);
      paint.setPathEffect(null);
      dash.delete();
    }
    const colorFor = (id: string) =>
      bright[['g_tr', 'g_seo', 'g_dup', 'g_cat', 'g_log', 'g_exm'].indexOf(id)];
    // Curved liquid necks between nearby drops. They narrow continuously
    // with distance and disappear as a droplet detaches.
    if (group > 0)
      for (let i = 0; i < bodies.length; i++)
        for (let j = i + 1; j < bodies.length; j++) {
          const a = bodies[i],
            b = bodies[j];
          const dx = b.x - a.x,
            dy = b.y - a.y,
            d = Math.hypot(dx, dy);
          const touch = 1 - smoothstep(1.02, 1.33, d / (a.r + b.r));
          const amount = touch * (1 - smoothstep(0.01, 0.19, Math.max(a.burst, b.burst))) * group;
          if (amount < 0.01 || !d) continue;
          const c = dx / d,
            s = dy / d;
          const neck = 0.64 * Math.sqrt(amount);
          const point = (side: number, end: boolean, offset: number): [number, number] => {
            const r = end ? b.r : a.r,
              along = (end ? d : 0) + (end ? -1 : 1) * r * offset;
            return [a.x + along * c - s * r * neck * side, a.y + along * s + c * r * neck * side];
          };
          const builder = new kit.PathBuilder();
          builder.moveTo(...point(1, false, 0.6));
          builder.cubicTo(...point(0.4, false, 1.08), ...point(0.4, true, 1.08), ...point(1, true, 0.6));
          builder.lineTo(...point(-1, true, 0.6));
          builder.cubicTo(...point(-0.4, true, 1.08), ...point(-0.4, false, 1.08), ...point(-1, false, 0.6));
          const path = builder.detach();
          builder.delete();
          const shader = kit.Shader.MakeLinearGradient(
            [a.x, a.y],
            [b.x, b.y],
            [kit.parseColorString(colorFor(a.id)), kit.parseColorString(colorFor(b.id))],
            null,
            kit.TileMode.Clamp,
          );
          fill('#ff4671', Math.min(1, amount * 3));
          paint.setShader(shader);
          canvas.drawPath(path, paint);
          paint.setShader(null);
          shader.delete();
          path.delete();
        }
    bodies.forEach(({ x, y, r, burst: u, id, opacity, phase, amplitude, mass }, index) => {
      if (!r || opacity <= 0) return;
      const isOcean = id === 'ocean',
        drop = id.startsWith('g_');
      const color = drop ? colorFor(id) : isOcean ? '#007FFF' : '#2976FF';
      const pressure = smoothstep(0.01, 0.19, u);
      const alpha = opacity * (1 - smoothstep(0.14, 0.24, u));
      // A periodic radial curve, interpolated through quadratic midpoints.
      const outline = (radius: number, wave: number, phase: number, sides: number) => {
        const v = Array.from({ length: 64 }, (_, i) => {
          const a = (tau * i) / 64;
          const rho = drop
            ? radius * surfaceRadius(a, phase, amplitude[0] - 0.21 * pressure, amplitude[1] + 0.06 * pressure)
            : radius *
              (1 +
                wave *
                  (Math.sin(a * sides + phase) +
                    0.45 * Math.sin(3 * a - phase * 0.73) +
                    0.18 * Math.cos(13 * a + phase)));
          return [x + Math.cos(a) * rho, y + Math.sin(a) * rho];
        });
        const builder = new kit.PathBuilder();
        builder.moveTo((v[0][0] + v[63][0]) * 0.5, (v[0][1] + v[63][1]) * 0.5);
        v.forEach(([px, py], i) => {
          const [qx, qy] = v[(i + 1) % v.length];
          builder.quadTo(px, py, (px + qx) * 0.5, (py + qy) * 0.5);
        });
        const path = builder.detach();
        builder.delete();
        canvas.drawPath(path, paint);
        path.delete();
      };
      if (!drop) {
        if (isOcean) {
          for (let j = 0; j < 3; j++) {
            stroke(j === 0 ? '#2680ff' : j === 1 ? '#00a896' : '#4075ff', 1.65, alpha * (0.75 - j * 0.15));
            outline(r * 1.19, 0.092, clock * (1.2 + j * 0.22) + j * 1.4, 7);
          }
          for (let k = 0; k < 20; k++) {
            const a = (k * tau) / 20 + clock * 0.28,
              R = r * (1.31 + 0.1 * Math.sin(a * 7 - clock));
            fill(k % 2 ? '#00b096' : '#3575ff', alpha * 0.82);
            canvas.drawCircle(x + R * Math.cos(a), y + R * Math.sin(a), (k % 4) + 1.5, paint);
          }
        }
        return;
      }
      if (alpha > 0) {
        const rad = r * (1 - 0.25 * pressure);
        fill(color, alpha);
        const shader = kit.Shader.MakeLinearGradient(
          [x - r, y - r],
          [x + r * 0.57, y + r],
          [kit.parseColorString('#ffcf58'), kit.parseColorString(color), kit.parseColorString('#ea155e')],
          [0, 0.56, 1],
          kit.TileMode.Clamp,
        );
        paint.setShader(shader);
        outline(rad, 0, phase, 0);
        paint.setShader(null);
        shader.delete();
        stroke('#ffffff', 1.25, alpha * 0.42);
        outline(rad * 0.945, 0, phase, 0);
      }
      if (u > 0.12 && u < 1) {
        const q = (u - 0.12) / 0.88,
          a = 1 - q;
        stroke(color, Math.max(1, 5 * a), 0.7 * a);
        outline(r * (1 + 1.23 * (1 - a ** 3)), 0.055, clock, 8);
        for (let k = 0; k < 27; k++) {
          const angle = k * 2.4 + index,
            c = Math.cos(angle),
            s = Math.sin(angle);
          const m =
            r * (0.53 + ((1 - Math.exp(-2.3 * q)) * (0.96 + (k % 5) * 0.44)) / Math.sqrt(0.68 + mass));
          const px = x + c * m,
            py = y + s * m + q * q * r * 1.74;
          stroke(k % 3 ? color : '#ff9f00', Math.max(0.2, r * (0.11 + 0.04 * (k % 4)) * a), a ** 0.5);
          canvas.drawLine(px, py, px + c * r * a * 0.22, py + s * r * a * 0.22, paint);
        }
      }
    });
    paint.delete();
  };
}
