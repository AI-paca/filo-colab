import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { createPlanetMaterial } from './planetMaterial';
import { styles, type MapLayout } from '../utils/styleMap';

// This canvas draws only the five reference centres. Both the labels and
// the data layer use the same layout, including during a panel resize.
export function StylePlanets({
  layout,
  width,
  height,
}: {
  layout: MapLayout;
  width: number;
  height: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const view = useRef({ layout, width, height });
  const draw = useRef<() => void>(() => {});
  useEffect(() => {
    const canvas = ref.current!;
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true });
    if (!gl) return; // The radial gradients underneath also work without WebGL.
    const renderer = new THREE.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2000);
    camera.position.z = 1000;
    const geometry = new THREE.SphereGeometry(1, 56, 36);
    const bodies = styles.map(([, , color], i) => {
      const orb = new THREE.Mesh(geometry, createPlanetMaterial(color, i));
      scene.add(orb);
      return orb;
    });
    let lastW = 0,
      lastH = 0,
      frame = 0;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const start = performance.now();
    const paint = () => {
      const { layout, width: w, height: h } = view.current;
      if (!w || !h) return;
      if (lastW !== w || lastH !== h) {
        lastW = w;
        lastH = h;
        renderer.setSize(w, h, false);
        camera.left = 0;
        camera.right = w;
        camera.top = h;
        camera.bottom = 0;
        camera.updateProjectionMatrix();
      }
      const t = reduced.matches ? 0 : (performance.now() - start) / 1000;
      bodies.forEach((orb, i) => {
        const { x, y, radius } = layout.centers[i];
        orb.position.set(x, h - y, 0);
        orb.scale.setScalar(radius);
        orb.material.uniforms.uTime.value = t;
      });
      renderer.render(scene, camera);
    };
    draw.current = paint;
    const tick = () => {
      cancelAnimationFrame(frame);
      paint();
      if (!reduced.matches) frame = requestAnimationFrame(tick);
    };
    reduced.addEventListener('change', tick);
    tick();
    return () => {
      cancelAnimationFrame(frame);
      reduced.removeEventListener('change', tick);
      geometry.dispose();
      bodies.forEach((b) => b.material.dispose());
      renderer.dispose();
      draw.current = () => {};
    };
  }, []);
  useEffect(() => {
    view.current = { layout, width, height };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) draw.current();
  }, [width, height, layout]);
  return <canvas ref={ref} className="style-centers" aria-hidden="true" />;
}
