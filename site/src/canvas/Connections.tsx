import { useEffect, useRef } from 'react';
import type { attachSkia } from './skia';
import { clamp } from '../utils/transitions';

// A link follows actual element positions, including wrapping on a narrow screen.
export function Connections({ phase, from, to }: { phase: number; from: string; to: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const run = useRef<() => void>(() => {});
  const state = useRef({ phase, from, to });
  state.current = { phase, from, to };
  useEffect(() => {
    const node = ref.current!;
    const root = node.parentElement!;
    let disposed = false;
    let surface: Awaited<ReturnType<typeof attachSkia>> | undefined;
    function render() {
      const { phase, from, to } = state.current;
      const origin = root.querySelector(from);
      if (!surface || !origin) return;
      const list = Array.from(root.querySelectorAll<HTMLElement>(to));
      const box = node.getBoundingClientRect();
      const start = origin.getBoundingClientRect();
      const x = start.x + start.width / 2 - box.x,
        y = start.bottom - box.y;
      surface.draw((kit, canvas) => {
        const pen = new kit.Paint();
        pen.setAntiAlias(true);
        pen.setStrokeCap(kit.StrokeCap.Round);
        list.forEach((el, i) => {
          const b = el.getBoundingClientRect(),
            X = b.x + b.width / 2 - box.x,
            Y = b.y + b.height / 2 - box.y;
          const dy = Y - y;
          const progress = clamp(phase * 1.65 - i * 0.025, 0, 1);
          const shader = kit.Shader.MakeLinearGradient(
            [x, y],
            [X, Y],
            [kit.parseColorString('#297aff'), kit.parseColorString('#00b483')],
            null,
            kit.TileMode.Clamp,
          );
          pen.setShader(shader);
          pen.setStyle(kit.PaintStyle.Stroke);
          pen.setStrokeWidth(1.65);
          pen.setAlphaf(0.44 * (1 - progress * 0.8));
          const path = new kit.PathBuilder();
          path.moveTo(x, y);
          path.cubicTo(x, y + dy * 0.5, X, Y - dy * 0.55, X, Y);
          const curve = path.detach();
          canvas.drawPath(curve, pen);
          path.delete();
          curve.delete();
          pen.setStyle(kit.PaintStyle.Fill);
          pen.setAlphaf(1 - progress ** 4);
          const u = progress,
            v = 1 - u;
          canvas.drawCircle(
            x + (X - x) * u * u * (3 - 2 * u),
            y + dy * (1.5 * v * v * u + 1.35 * v * u * u + u ** 3),
            4,
            pen,
          );
          pen.setShader(null);
          shader.delete();
        });
        pen.delete();
      });
    }
    run.current = render;
    const observer = new ResizeObserver(render);
    observer.observe(root);
    import('./skia')
      .then((m) => m.attachSkia(node))
      .then((s) => {
        if (disposed) s.dispose();
        else {
          surface = s;
          render();
        }
      })
      .catch(() => (node.dataset.skia = 'fallback'));
    return () => {
      disposed = true;
      observer.disconnect();
      surface?.dispose();
    };
  }, []);
  useEffect(() => run.current(), [phase, from, to]);
  return <canvas aria-hidden="true" ref={ref} className="connections" />;
}
