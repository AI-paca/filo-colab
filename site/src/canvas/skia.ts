import init, { type CanvasKit, type Surface, type Canvas } from 'canvaskit-wasm';
import wasmUrl from 'canvaskit-wasm/bin/canvaskit.wasm?url';

let promise: Promise<CanvasKit> | undefined;
export type Draw = (kit: CanvasKit, canvas: Canvas, w: number, h: number) => void;

// Use Skia's CPU surface alongside the existing WebGL context. The two
// renderers share the same logical coordinates even at non-integral DPRs.
export async function attachSkia(layer: HTMLCanvasElement) {
  const kit = await (promise ??= init({ locateFile: () => wasmUrl }));
  let surface: Surface | null = null;
  let disposed = false;
  const draw = (paint: Draw) => {
    if (disposed) return;
    const w = layer.clientWidth,
      h = layer.clientHeight;
    if (!w || !h) return;
    const scale = Math.min(devicePixelRatio, 1.5);
    const width = Math.round(w * scale),
      height = Math.round(h * scale);
    if (!surface || layer.width !== width || layer.height !== height) {
      surface?.delete();
      layer.width = width;
      layer.height = height;
      surface = kit.MakeSWCanvasSurface(layer);
    }
    if (!surface) return;
    const ctx = surface.getCanvas();
    ctx.clear(kit.TRANSPARENT);
    ctx.save();
    ctx.scale(width / w, height / h);
    paint(kit, ctx, w, h);
    ctx.restore();
    surface.flush();
    layer.dataset.skia = 'ready';
  };
  return {
    draw,
    dispose() {
      disposed = true;
      surface?.delete();
      surface = null;
    },
  };
}
