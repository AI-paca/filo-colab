import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { createSkiaShadowMaterial, createSkiaRingMaterial, hexToSrgbVec3 } from './skiaMaterial';
import { createPlanetMaterial } from './planetMaterial';
import { H5_DATA } from '../data/researchData';
import { nearest } from '../data/results.json';
import { outsideCount, fmt } from '../utils/transitions';

const population = H5_DATA.coverage;
const palette = (mid: string, light: string, deep: string, rim: string) => ({
  mid,
  light,
  deep,
  rim,
  dot: mid,
});
const planets = [
  {
    name: 'Научный',
    count: nearest.ref_science,
    tone: palette('#4285FF', '#89C8FF', '#0935AD', '#D5F3FF'),
    tilt: -0.38,
  },
  {
    name: 'Художественный',
    count: nearest.ref_fiction,
    tone: palette('#7355FF', '#C2A2FF', '#321D99', '#ECE4FF'),
    tilt: 0.24,
  },
  {
    name: 'Деловой',
    count: nearest.ref_business,
    tone: palette('#00AC90', '#66F0D8', '#006170', '#BFFFEE'),
    tilt: -0.26,
  },
  {
    name: 'Разговорный',
    count: nearest.ref_spoken,
    tone: palette('#FF9D0D', '#FFDB4A', '#BA5200', '#FFF0B5'),
    tilt: 0.35,
  },
  {
    name: 'Публицистический',
    count: nearest.ref_journalism,
    tone: palette('#E3358C', '#FF90BE', '#8D0F62', '#FFD4F6'),
    tilt: -0.37,
  },
];
const wide = [
  [0.145, 0.35],
  [0.314, 0.65],
  [0.5, 0.34],
  [0.69, 0.65],
  [0.843, 0.35],
];
const tall = [
  [0.238, 0.17],
  [0.726, 0.22],
  [0.47, 0.47],
  [0.23, 0.75],
  [0.727, 0.76],
];
const spacing = (w: number, h: number) =>
  w / h < 1.4 ? Math.min(w / 11.25, h / 12.7) : Math.min(w / 19.4, h / 7.25);
const radius = (count: number) => 0.42 + 0.6 * Math.sqrt(count / nearest.ref_business);

// One point per last message. Only the totals by nearest style and the two
// coverage totals are observed. The orbital positions are schematic.
function particles() {
  let seed = 1049;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const order = Array.from({ length: population.n }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return planets.map((planet) =>
    Array.from({ length: planet.count }, () => ({
      rank: order.pop()!,
      angle: random() * Math.PI * 2,
      depth: (random() - 0.5) * 1.7,
      size: 0.78 + random() ** 3 * 2.15,
      speed: 0.36 + random() * 0.17,
    })),
  );
}
const paths = particles();

export function StylePlanets({ p }: { p: number }) {
  const mount = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState(-1);
  const [size, resize] = useState([1000, 450]);
  const paint = useRef<(t: number, i: number, seconds: number) => void>(() => {});
  const frame = useRef({ p, focus });
  const outside = outsideCount(p, population.fixed, population.matched);
  const [width, height] = size;
  const positions = width / height < 1.4 ? tall : wide;
  const unit = spacing(width, height);
  useEffect(() => {
    const node = mount.current!;
    const observer = new ResizeObserver(() => resize([node.clientWidth, node.clientHeight]));
    observer.observe(node);
    const canvas = document.createElement('canvas');
    node.prepend(canvas);
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true });
    if (!gl) {
      const fallback = document.createElement('canvas');
      node.prepend(fallback);
      paint.current = (time, selected, seconds) => {
        const w = node.clientWidth,
          h = node.clientHeight;
        const scale = Math.min(2, window.devicePixelRatio || 1);
        if (fallback.width !== Math.floor(w * scale) || fallback.height !== Math.floor(h * scale)) {
          fallback.width = w * scale;
          fallback.height = h * scale;
        }
        const ctx = fallback.getContext('2d')!;
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        ctx.clearRect(0, 0, w, h);
        const layout = w / h < 1.4 ? tall : wide;
        const u = spacing(w, h);
        const threshold = population.n - outsideCount(time, population.fixed, population.matched);
        planets.forEach((body, i) => {
          const x = layout[i][0] * w,
            y = layout[i][1] * h,
            r = u * radius(body.count);
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(body.tilt);
          const ring = (1.09 + 1.86 * (threshold / population.n) ** 0.86) * r;
          const faded = selected >= 0 && selected !== i;
          ctx.strokeStyle = body.tone.mid;
          ctx.lineWidth = 1.5;
          ctx.globalAlpha = faded ? 0.18 : 0.62;
          ctx.beginPath();
          ctx.ellipse(0, 0, ring, ring * 0.43, 0, 0, Math.PI * 2);
          ctx.stroke();
          for (const a of paths[i]) {
            const phase = a.angle + a.speed * seconds,
              dist = (1.09 + 1.86 * ((a.rank + 0.5) / population.n) ** 0.86) * r;
            ctx.fillStyle = a.rank < threshold ? body.tone.mid : '#97a2ba';
            ctx.globalAlpha = faded ? 0.17 : 0.68;
            ctx.beginPath();
            ctx.arc(
              Math.cos(phase) * dist,
              Math.sin(phase) * dist * 0.47 + a.depth * r * 0.58,
              a.size * Math.min(1, Math.max(0.48, u / 71)),
              0,
              Math.PI * 2,
            );
            ctx.fill();
          }
          const grad = ctx.createRadialGradient(-r * 0.34, -r * 0.5, 0, 0, 0, r);
          grad.addColorStop(0, body.tone.light);
          grad.addColorStop(0.85, body.tone.mid);
          grad.addColorStop(1, body.tone.deep);
          ctx.globalAlpha = 1;
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.clip();
          for (let j = 0; j < 44; j++) {
            const latitude = (((j * 13) % 45) - 22) / 24;
            const phase = seconds * (0.39 + 0.04 * latitude) + j * 1.125 + i;
            if (Math.cos(phase) < 0) continue;
            const extent = r * Math.sqrt(1 - latitude ** 2);
            ctx.globalAlpha = 0.38 * Math.cos(phase);
            ctx.fillStyle = j % 4 === 0 ? body.tone.deep : body.tone.rim;
            ctx.beginPath();
            ctx.ellipse(
              Math.sin(phase) * extent,
              latitude * r,
              extent * (0.14 + 0.07 * (j % 4)) * Math.cos(phase),
              r * (0.034 + 0.018 * (j % 3)),
              0.08 * Math.sin(j),
              0,
              Math.PI * 2,
            );
            ctx.fill();
          }
          ctx.restore();
        });
      };
      return () => {
        observer.disconnect();
        fallback.remove();
        canvas.remove();
      };
    }

    const renderer = new THREE.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true });
    const dpr = Math.min(2, devicePixelRatio || 1);
    renderer.setPixelRatio(dpr);
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2500);
    camera.position.z = 1000;
    const sphere = new THREE.SphereGeometry(1, 64, 44);
    const torus = new THREE.TorusGeometry(1, 0.012, 8, 160);
    const plane = new THREE.PlaneGeometry(2.8, 1);
    const geometry: THREE.BufferGeometry[] = [sphere, torus, plane];
    const materials: THREE.Material[] = [];
    const systems = planets.map((body, i) => {
      const group = new THREE.Group();
      const surface = createPlanetMaterial(body.tone.mid, i);
      const orb = new THREE.Mesh(sphere, surface);
      const disk = new THREE.Group();
      disk.rotation.z = -body.tilt;
      const ringMat = createSkiaRingMaterial(body.tone.mid);
      const ring = new THREE.Mesh(torus, ringMat);
      ring.rotation.x = 1.13;
      const shadowMat = createSkiaShadowMaterial();
      const shadow = new THREE.Mesh(plane, shadowMat);
      shadow.position.set(0, -1.16, -3);
      const dust = new THREE.BufferGeometry();
      const attributes = paths[i].flatMap((a) => [a.rank, a.angle, a.depth, a.speed]);
      dust.setAttribute('orbit', new THREE.Float32BufferAttribute(attributes, 4));
      dust.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(
          paths[i].flatMap((a) => [a.size, 0, 0]),
          3,
        ),
      );
      const dustMat = new THREE.ShaderMaterial({
        uniforms: {
          time: { value: 0 },
          inside: { value: 0 },
          paint: { value: hexToSrgbVec3(body.tone.mid) },
          scale: { value: dpr },
          fade: { value: 1 },
        },
        vertexShader: `
          uniform float time,inside,scale;
          attribute vec4 orbit;
          varying float lit,depth,contrast;
          void main(){
            float r=1.09+1.86*pow((orbit.x+.5)/${population.n}.0,.86);
            float t=orbit.y+time*orbit.w*sqrt(1.64/r);
            float z=sin(t)*r;
            vec3 pos=vec3(cos(t)*r,z*.47+orbit.z*.58,z*.88-orbit.z*.3);
            lit=1.-step(inside,orbit.x);
            depth=smoothstep(-3.,3.,pos.z);
            contrast=mix(.23,1.,smoothstep(.94,1.12,length(pos.xy)));
            gl_Position=projectionMatrix*modelViewMatrix*vec4(pos,1.);
            gl_PointSize=scale*position.x*(1.35+depth*.72);
          }`,
        fragmentShader: `
          uniform vec3 paint; uniform float fade;
          varying float lit,depth,contrast;
          void main(){
            float alpha=1.-smoothstep(.32,.5,length(gl_PointCoord-vec2(.5)));
            vec3 col=mix(vec3(.46,.52,.62),paint,lit);
            gl_FragColor=vec4(col,alpha*(.35+.55*depth)*fade*contrast);
          }`,
        transparent: true,
        depthWrite: false,
      });
      const points = new THREE.Points(dust, dustMat);
      points.frustumCulled = false;
      disk.add(points, ring);
      group.add(orb, disk, shadow);
      scene.add(group);
      geometry.push(dust);
      materials.push(surface, ringMat, dustMat, shadowMat);
      return { group, ring, ringMat, dustMat, surface, shadowMat };
    });
    let lastWidth = 0,
      lastHeight = 0;
    paint.current = (time, selected, seconds) => {
      const w = node.clientWidth,
        h = node.clientHeight;
      if (!w || !h) return;
      if (w !== lastWidth || h !== lastHeight) {
        renderer.setSize(w, h, false);
        camera.left = -w / 2;
        camera.right = w / 2;
        camera.top = h / 2;
        camera.bottom = -h / 2;
        camera.updateProjectionMatrix();
        lastWidth = w;
        lastHeight = h;
      }
      const layout = w / h < 1.4 ? tall : wide;
      const u = spacing(w, h);
      const inside = population.n - outsideCount(time, population.fixed, population.matched);
      systems.forEach(({ group, ring, ringMat, dustMat, surface, shadowMat }, i) => {
        const focus = selected === i;
        const faint = selected >= 0 && !focus;
        group.position.set(w * (layout[i][0] - 0.5), h * (0.5 - layout[i][1]), 0);
        group.scale.setScalar(radius(planets[i].count) * u);
        ring.scale.setScalar(1.09 + 1.86 * (inside / population.n) ** 0.86);
        ringMat.uniforms.uOpacity.value = faint ? 0.18 : 0.65;
        surface.uniforms.uHover.value = focus ? 1 : 0;
        surface.uniforms.uTime.value = seconds;
        shadowMat.uniforms.uOpacity.value = 0.14;
        dustMat.uniforms.time.value = seconds;
        dustMat.uniforms.inside.value = inside;
        dustMat.uniforms.fade.value = faint ? 0.25 : 1;
        dustMat.uniforms.scale.value = dpr * Math.min(1.35, Math.max(0.59, u / 61));
      });
      renderer.render(scene, camera);
    };
    return () => {
      observer.disconnect();
      geometry.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      renderer.dispose();
      canvas.remove();
    };
  }, []);
  useEffect(() => {
    frame.current = { p, focus };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) paint.current(p, focus, 0);
  }, [p, size, focus]);
  // Playback controls only move the measured boundary. The sky continues to
  // rotate while the reader studies a still frame or changes the selection.
  useEffect(() => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let id = 0;
    const origin = performance.now();
    const draw = (now: number) => {
      const current = frame.current;
      paint.current(current.p, current.focus, reduced.matches ? 0 : (now - origin) / 1000);
      if (!reduced.matches) id = requestAnimationFrame(draw);
    };
    const start = () => {
      cancelAnimationFrame(id);
      draw(performance.now());
    };
    reduced.addEventListener('change', start);
    start();
    return () => {
      cancelAnimationFrame(id);
      reduced.removeEventListener('change', start);
    };
  }, []);
  return (
    <div
      className="planets"
      ref={mount}
      data-outside={outside}
      aria-label="Пять стилей и 5 342 последние реплики"
    >
      {planets.map((body, i) => (
        <button
          key={body.name}
          aria-pressed={focus === i}
          onClick={() => setFocus(focus === i ? -1 : i)}
          style={{
            left: 'clamp(min(24%, 80px), ' + positions[i][0] * 100 + '%, max(76%, 100% - 80px))',
            top: positions[i][1] * height + unit * radius(body.count) * 1.33,
          }}
        >
          <i style={{ background: body.tone.mid }} />
          {body.name}
          {focus === i && <b>{fmt(body.count)}</b>}
        </button>
      ))}
    </div>
  );
}
