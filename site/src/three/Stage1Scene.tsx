import { surface } from '../utils/liquid';
import { fmt } from '../utils/transitions';
import type { attachSkia } from '../canvas/skia';
import { corpusPaint, type Body } from '../canvas/skiaCorpus';
import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import './corpus-labels.css';
import { CLEAN_GROUPS, LANGUAGE_SPHERES, SKIA_TONES } from '../data/researchData';
import { clamp, smoothstep } from '../utils/transitions';
import {
  createSkiaOrbMaterial,
  createSkiaRingMaterial,
  createSkiaShadowMaterial,
  hexToSrgbVec3,
} from './skiaMaterial';

interface Stage1SceneProps {
  timelineT: number;
  active: boolean;
  onFailure: () => void;
  onPopFeedback?: (msg: string) => void;
  onRemoved?: (n: number) => void;
}

interface LabelEntry {
  id: string;
  label: string;
  val: string;
  dotColor: string;
  kind: 'ocean' | 'lang' | 'group' | 'clean' | 'vault';
}

interface ParticleBurst {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

const ALL_LABELS: LabelEntry[] = [
  {
    id: 'ocean',
    label: 'Весь корпус (WildChat + Arena)',
    val: '5 549 248',
    dotColor: SKIA_TONES.keepMint.dot,
    kind: 'ocean',
  },
  ...LANGUAGE_SPHERES.map((l) => ({
    id: l.id,
    label: l.label,
    val: l.isRu ? '732 406' : '',
    dotColor: l.tone.dot,
    kind: 'lang' as const,
  })),
  { id: 'cluster_drop', label: 'Удаляем', val: '121 713', dotColor: SKIA_TONES.dropCoral.dot, kind: 'group' },
  {
    id: 'cluster_review',
    label: 'Без допуска',
    val: '107 735',
    dotColor: SKIA_TONES.revIndigo.dot,
    kind: 'group',
  },
  {
    id: 'cluster_keep',
    label: 'Допускаем',
    val: '473 520',
    dotColor: SKIA_TONES.keepEmerald.dot,
    kind: 'group',
  },
  ...CLEAN_GROUPS.map((g) => ({
    id: g.id,
    label: g.label,
    val: g.count.toLocaleString('ru-RU'),
    dotColor: g.tone.dot,
    kind: 'group' as const,
  })),
  {
    id: 'clean_merged',
    label: 'Допущено',
    val: '473 520',
    dotColor: SKIA_TONES.keepEmerald.dot,
    kind: 'clean',
  },
  { id: 'db_vault', label: 'Без допуска', val: '107 735', dotColor: SKIA_TONES.revIndigo.dot, kind: 'vault' },
];

export const Stage1Scene: React.FC<Stage1SceneProps> = ({
  timelineT,
  active,
  onFailure,
  onPopFeedback,
  onRemoved,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const labelRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const tRef = useRef(timelineT);
  const activeRef = useRef(active);
  const feedbackRef = useRef(onPopFeedback);

  tRef.current = timelineT;
  activeRef.current = active;
  feedbackRef.current = onPopFeedback;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      onFailure();
      return;
    }

    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    const isSoftwareGl = /SwiftShader|llvmpipe|Software/i.test(rendererStr);

    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight,
    );
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping; // Skia shader outputs calibrated sRGB directly
    renderer.setClearColor(0x000000, 0);

    container.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    const layer = document.createElement('canvas');
    Object.assign(layer.style, {
      position: 'absolute',
      inset: '0',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
    });
    container.append(layer);
    let skia: Awaited<ReturnType<typeof attachSkia>> | undefined;
    import('../canvas/skia')
      .then(({ attachSkia }) => attachSkia(layer))
      .then((render) => {
        if (disposed) render.dispose();
        else skia = render;
      })
      .catch(() => (layer.dataset.skia = 'fallback'));
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      40,
      (container.clientWidth || 1440) / (container.clientHeight || 900),
      0.1,
      100,
    );
    camera.position.set(0, 0.3, 10.6);

    const sphereGeo = new THREE.SphereGeometry(1, isSoftwareGl ? 28 : 44, isSoftwareGl ? 20 : 32);
    const shadowGeo = new THREE.PlaneGeometry(2.6, 2.6);
    const ringGeo = new THREE.TorusGeometry(1.36, 0.032, 16, 72);
    const particleGeo = new THREE.SphereGeometry(0.075, 10, 8);
    const vaultGeo = new THREE.BoxGeometry(2.15, 2.05, 1.35);
    const boxEdges = new THREE.EdgesGeometry(vaultGeo);
    const vaultEdgeGeo = new LineSegmentsGeometry().fromEdgesGeometry(boxEdges);
    boxEdges.dispose();

    const disposables: Array<{ dispose: () => void }> = [
      sphereGeo,
      shadowGeo,
      ringGeo,
      particleGeo,
      vaultGeo,
      vaultEdgeGeo,
    ];

    const makeShadow = () => {
      const m = createSkiaShadowMaterial();
      disposables.push(m);
      const mesh = new THREE.Mesh(shadowGeo, m);
      mesh.rotation.x = -Math.PI * 0.38;
      scene.add(mesh);
      return { mesh, mat: m };
    };

    // 1. Ocean Sphere (Shot 01)
    const oceanMat = createSkiaOrbMaterial(SKIA_TONES.keepMint);
    disposables.push(oceanMat);
    const oceanMesh = new THREE.Mesh(sphereGeo, oceanMat);
    scene.add(oceanMesh);
    const oceanRingMat = createSkiaRingMaterial(SKIA_TONES.keepMint.mid);
    disposables.push(oceanRingMat);
    const oceanRing = new THREE.Mesh(ringGeo, oceanRingMat);
    oceanRing.rotation.set(1.18, 0.32, 0.1);
    oceanMesh.add(oceanRing);
    const oceanShadow = makeShadow();

    // 2. Language Spheres (Shot 02-03)
    const poppedLangIds = new Set<string>();
    const langNodes = LANGUAGE_SPHERES.map((spec) => {
      const mat = createSkiaOrbMaterial(spec.tone);
      disposables.push(mat);
      const mesh = new THREE.Mesh(sphereGeo, mat);
      mesh.userData = { id: spec.id, kind: 'lang', isRu: spec.isRu, label: spec.label, tone: spec.tone };
      scene.add(mesh);
      let ring: THREE.Mesh | null = null;
      if (spec.isRu) {
        const rMat = createSkiaRingMaterial(spec.tone.mid);
        disposables.push(rMat);
        ring = new THREE.Mesh(ringGeo, rMat);
        ring.rotation.set(1.22, -0.35, 0.15);
        mesh.add(ring);
      }
      const shadow = makeShadow();
      return { spec, mesh, mat, ring, shadow, popAnim: 0 };
    });

    // 3. 13 Clean Groups (Shot 04-07)
    let previousRemoved = 0;
    const poppedDropIds = new Set<string>();
    const popTime = new Map<string, number>();
    const groupNodes = CLEAN_GROUPS.map((spec) => {
      const mat = createSkiaOrbMaterial(spec.tone);
      disposables.push(mat);
      const mesh = new THREE.Mesh(sphereGeo, mat);
      mesh.userData = { id: spec.id, kind: spec.kind, label: spec.label, tone: spec.tone };
      scene.add(mesh);
      const shadow = makeShadow();
      const spray = new THREE.Group();
      const fragments = new THREE.MeshBasicMaterial({ color: spec.tone.mid, transparent: true });
      disposables.push(fragments);
      if (spec.kind === 'drop') {
        for (let k = 0; k < 32; k++) {
          const dot = new THREE.Mesh(particleGeo, fragments);
          spray.add(dot);
        }
        scene.add(spray);
      }
      return { spec, mesh, mat, shadow, popAnim: 0, spray, fragments, deform: surface(spec.count / 46142) };
    });

    // Only the back of the archive is tinted. Nothing is composited over
    // the spheres, even on a dark page. Keep edges in CSS pixels on mobile.
    const vaultMat = new THREE.MeshBasicMaterial({
      color: 0x8765f5,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const vaultLineMat = new LineMaterial({
      color: 0x8264ef,
      linewidth: 2.2,
      transparent: true,
      depthWrite: false,
      opacity: 0,
    });
    disposables.push(vaultMat, vaultLineMat);
    const vaultGroup = new THREE.Group();
    const vaultBox = new THREE.Mesh(vaultGeo, vaultMat);
    vaultBox.renderOrder = -1;
    const vaultEdges = new LineSegments2(vaultEdgeGeo, vaultLineMat);
    vaultGroup.add(vaultBox, vaultEdges);
    vaultGroup.position.set(-2.95, 0.0, 0.0);
    scene.add(vaultGroup);

    // 6. Subtle floating Skia confetti motes in background (soft pastel)
    const moteCount = isSoftwareGl ? 36 : 72;
    const moteGeo = new THREE.BufferGeometry();
    const motePos = new Float32Array(moteCount * 3);
    const moteCol = new Float32Array(moteCount * 3);
    const motePalette = [
      hexToSrgbVec3('#93C1FD'),
      hexToSrgbVec3('#86DFB2'),
      hexToSrgbVec3('#C4B5FD'),
      hexToSrgbVec3('#FDE08D'),
      hexToSrgbVec3('#F5A6C8'),
    ];
    for (let i = 0; i < moteCount; i++) {
      const seed = (i + 1) * 1.6180339;
      motePos[i * 3] = Math.sin(seed * 7.3) * 7.8;
      motePos[i * 3 + 1] = Math.cos(seed * 5.1) * 4.4;
      motePos[i * 3 + 2] = -2.2 - (i % 5) * 0.65;
      const c = motePalette[i % motePalette.length];
      moteCol[i * 3] = c.x;
      moteCol[i * 3 + 1] = c.y;
      moteCol[i * 3 + 2] = c.z;
    }
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    moteGeo.setAttribute('color', new THREE.BufferAttribute(moteCol, 3));
    const moteMat = new THREE.PointsMaterial({
      size: 0.095,
      vertexColors: true,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    disposables.push(moteGeo, moteMat);
    const motes = new THREE.Points(moteGeo, moteMat);
    scene.add(motes);

    // Particle Bursts on pop
    const bursts: ParticleBurst[] = [];
    const spawnBurst = (origin: THREE.Vector3, hexColor: string) => {
      const count = isSoftwareGl ? 23 : 36;
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(hexColor),
        transparent: true,
        opacity: 0.85,
      });
      disposables.push(mat);
      for (let i = 0; i < count; i++) {
        const m = new THREE.Mesh(particleGeo, mat);
        m.position.copy(origin);
        const theta = (i / count) * Math.PI * 2 + Math.random() * 0.4;
        const phi = (Math.random() - 0.5) * Math.PI;
        const speed = 1.6 + Math.random() * 2.2;
        const vel = new THREE.Vector3(
          Math.cos(theta) * Math.cos(phi) * speed,
          Math.sin(phi) * speed + 0.5,
          Math.sin(theta) * Math.cos(phi) * speed,
        );
        scene.add(m);
        bursts.push({ mesh: m, vel, life: 0, maxLife: 1.0 + Math.random() * 0.15 });
      }
    };

    // Raycaster & scratch vectors (zero allocations inside loop)
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2(-99, -99);
    const scratchProj = new THREE.Vector3();
    const scratchVec = new THREE.Vector3();
    const interactables: THREE.Object3D[] = [
      ...langNodes.map((n) => n.mesh),
      ...groupNodes.map((n) => n.mesh),
    ];

    const onPointerMove = (e: PointerEvent) => {
      if (!activeRef.current) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!activeRef.current) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactables, false);
      for (const hit of hits) {
        const obj = hit.object;
        if (!obj.visible || obj.scale.x < 0.08) continue;
        const ud = obj.userData;
        const t = tRef.current;
        if (ud.kind === 'lang' && !ud.isRu && t >= 0.65 && t <= 1.6) {
          if (!poppedLangIds.has(ud.id)) {
            poppedLangIds.add(ud.id);
            spawnBurst(obj.position, ud.tone.mid);
            feedbackRef.current?.(`Убран язык — ${ud.label}`);
          }
          break;
        }
        if (ud.kind === 'drop' && t >= 3.0 && t <= 5.2) {
          if (!poppedDropIds.has(ud.id)) {
            poppedDropIds.add(ud.id);
            popTime.set(ud.id, performance.now());
            if (!skia) spawnBurst(obj.position, ud.tone.mid);
            feedbackRef.current?.(`Удалена группа — ${ud.label}`);
          }
          break;
        }
      }
    };

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    const observer = new ResizeObserver(onResize);
    observer.observe(container);

    // Helper: position DOM label cleanly with viewport clamping (never hits top bar or bottom dock)
    const placedRects: Array<{ x: number; y: number; w: number; h: number }> = [];
    const positionLabel = (
      id: string,
      worldPos: THREE.Vector3,
      yOffsetWorld: number,
      alpha: number,
      vw: number,
      vh: number,
    ) => {
      const el = labelRefs.current[id];
      if (!el) return;
      if (alpha < 0.04) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        return;
      }
      scratchProj.copy(worldPos);
      scratchProj.y += yOffsetWorld;
      scratchProj.project(camera);
      let sx = (scratchProj.x * 0.5 + 0.5) * vw;
      let sy = (-scratchProj.y * 0.5 + 0.5) * vh - 18;

      const labelW = el.offsetWidth;
      const labelH = 30;
      sx = clamp(sx, labelW * 0.52 + 12, vw - labelW * 0.52 - 12);
      sy = clamp(sy, 35, vh - 5);

      // Simple vertical collision resolution against previously placed labels
      for (let k = 0; k < placedRects.length; k++) {
        const r = placedRects[k];
        if (Math.abs(sx - r.x) < (labelW + r.w) * 0.51 && Math.abs(sy - r.y) < labelH + 6) {
          sy = sy < r.y ? r.y - labelH - 8 : r.y + labelH + 8;
          sy = clamp(sy, 35, vh - 5);
        }
      }
      placedRects.push({ x: sx, y: sy, w: labelW, h: labelH });

      el.style.opacity = String(alpha.toFixed(3));
      el.style.transform = `translate3d(${Math.round(sx)}px, ${Math.round(sy)}px, 0) translate(-50%, -100%)`;
    };

    let rafId = 0;
    let timerId = 0;
    let disposed = false;
    let lastT = 0;
    let lastTime = performance.now();

    const renderFrame = (now: number) => {
      if (disposed) return;
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      const sec = now * 0.001;
      const t = tRef.current;

      // Reset manual pops when scrolling back before their shots
      if (t < 0.4 || t < lastT) poppedLangIds.clear();
      if (t < 3 || (t < lastT && t < 4.98)) poppedDropIds.clear();
      lastT = t;

      if (!activeRef.current && t > 7.6) {
        // Pause GPU work when Stage 2-5 is active
        timerId = window.setTimeout(() => {
          rafId = requestAnimationFrame(renderFrame);
        }, 120);
        return;
      }

      const vw = container.clientWidth || window.innerWidth;
      const vh = container.clientHeight || window.innerHeight;
      placedRects.length = 0;

      // Camera gentle framing across shots 0..7
      const camZoomRu = smoothstep(1.3, 2.0, t) * (1 - smoothstep(2.45, 3.1, t));
      const camZ = Math.max(10.2, (16.2 * vh) / vw) - camZoomRu * 3.1;
      const camX = camZoomRu * 0.22 + Math.sin(sec * 0.35) * 0.08;
      const camY = 0.15 + camZoomRu * 0.45 + Math.cos(sec * 0.28) * 0.04;
      camera.position.set(camX, camY, camZ);
      camera.lookAt(camZoomRu * 0.22, 0.15 + camZoomRu * 0.45, 0);

      camera.updateMatrixWorld();
      const bodies: Body[] = [];
      const project = (x: number, y: number, z = 0) => {
        const v = new THREE.Vector3(x, y, z).project(camera);
        return [((v.x + 1) * vw) / 2, ((1 - v.y) * vh) / 2];
      };
      const dot = (
        id: string,
        px: number,
        py: number,
        pz: number,
        radius: number,
        opacity: number,
        burst = 0,
        phase = 0,
        amplitude = [0, 0],
        mass = 1,
      ) => {
        const [x, y] = project(px, py, pz);
        const r = project(px + radius, py, pz)[0] - x;
        bodies.push({ id, x, y, r, phase, amplitude, mass, burst, opacity });
      };
      // Gentle background drift
      motes.rotation.z = sec * 0.015;

      // ---- SHOT 01: Ocean Sphere (t around 0) ----
      const oceanAlpha = 1 - smoothstep(0.28, 0.72, t);
      oceanMesh.visible = oceanAlpha > 0.01;
      oceanShadow.mesh.visible = oceanMesh.visible;
      if (oceanMesh.visible) {
        const s = 1.98 * (0.85 + 0.15 * oceanAlpha) + Math.sin(sec * 1.4) * 0.025;
        oceanMesh.scale.setScalar(s);
        oceanMesh.position.set(0, 0.15 + Math.sin(sec * 1.1) * 0.07, 0);
        dot('ocean', oceanMesh.position.x, oceanMesh.position.y, 0, s, oceanAlpha);
        oceanMat.uniforms.uOpacity.value = oceanAlpha;
        oceanMat.uniforms.uTime.value = sec;
        oceanRing.rotation.z = sec * 0.22;
        oceanRingMat.uniforms.uOpacity.value = 0.42 * oceanAlpha;

        oceanShadow.mesh.position.set(0, -s - 0.38, -0.4);
        oceanShadow.mesh.scale.setScalar(s * 0.92);
        oceanShadow.mat.uniforms.uOpacity.value = 0.15 * oceanAlpha;
      }
      positionLabel('ocean', oceanMesh.position, 2.05, oceanAlpha * (1 - smoothstep(0.2, 0.55, t)), vw, vh);

      // ---- SHOTS 02 & 03: Languages (t in [0.45, 3.2]) ----
      const langEnter = smoothstep(0.42, 0.92, t);
      const foreignExit = smoothstep(1.32, 1.88, t);
      const ruExitToGroups = smoothstep(2.45, 3.02, t);

      langNodes.forEach((node, idx) => {
        if (
          !node.spec.isRu &&
          t >= 1.18 + idx * 0.065 &&
          t < 1.84 &&
          !poppedLangIds.has(node.spec.id) &&
          node.mesh.visible
        ) {
          spawnBurst(node.mesh.position, node.spec.tone.mid);
          poppedLangIds.add(node.spec.id);
        }
        const isPopped = poppedLangIds.has(node.spec.id);
        if (isPopped) node.popAnim = Math.min(1, node.popAnim + dt * 5.2);
        else node.popAnim = 0;

        let vis = langEnter;
        if (node.spec.isRu) {
          vis *= 1 - ruExitToGroups;
        } else {
          vis *= (1 - foreignExit) * (1 - node.popAnim);
        }

        node.mesh.visible = vis > 0.01;
        node.shadow.mesh.visible = node.mesh.visible;

        if (node.mesh.visible) {
          const spread = smoothstep(0.45, 1.0, t);
          const tx = node.spec.pos[0] * spread;
          const ty = node.spec.pos[1] * spread + Math.sin(sec * 1.15 + idx * 1.3) * 0.06;
          const tz = node.spec.pos[2] * spread;

          // On Shot 03 (t ~ 2), center Russian orb nicely
          const ruCenter = node.spec.isRu ? smoothstep(1.45, 2.0, t) : 0;
          node.mesh.position.set(
            tx * (1 - ruCenter) + 0.12 * ruCenter,
            ty * (1 - ruCenter) + 0.12 * ruCenter,
            tz * (1 - ruCenter) + 0.45 * ruCenter,
          );
          const popScale = isPopped ? 1 + node.popAnim * 0.28 : 1;
          const ruGrow = node.spec.isRu ? 1 + ruCenter * 0.34 : 1;
          const finalR = node.spec.r * (0.35 + 0.65 * vis) * ruGrow * popScale;
          node.mesh.scale.setScalar(finalR);
          node.mat.uniforms.uOpacity.value = vis;
          node.mat.uniforms.uTime.value = sec;
          if (node.ring) {
            node.ring.rotation.z = sec * 0.25;
            (node.ring.material as THREE.ShaderMaterial).uniforms.uOpacity.value = 0.45 * vis;
          }

          node.shadow.mesh.position.set(
            node.mesh.position.x,
            node.mesh.position.y - finalR - 0.28,
            node.mesh.position.z - 0.35,
          );
          node.shadow.mesh.scale.setScalar(finalR * 0.88);
          node.shadow.mat.uniforms.uOpacity.value = 0.13 * vis;
        }

        const lblAlpha = node.spec.isRu
          ? vis * (1 - smoothstep(2.3, 2.75, t))
          : vis * smoothstep(0.72, 1.0, t) * (1 - smoothstep(1.22, 1.52, t));
        positionLabel(node.spec.id, node.mesh.position, node.mesh.scale.y + 0.06, lblAlpha, vw, vh);
      });

      // ---- SHOTS 04..07: 13 Cleaning Groups (t in [2.6, 7.2]) ----
      const grpEnter = smoothstep(2.44, 3, t);
      const t45 = smoothstep(3.35, 4.05, t);
      const t56 = smoothstep(4.73, 5.02, t);
      const t67 = smoothstep(5.35, 6.02, t);
      const t78 = smoothstep(6.38, 6.95, t);

      let boxOpacity = 0,
        remaining = 0;
      let cleanCenterX = 1.15;
      let cleanCenterY = 0.05;

      const labelTargets: {
        id: string;
        x: number;
        y: number;
        width: number;
        height: number;
        alpha: number;
      }[] = [];
      groupNodes.forEach((node, idx) => {
        const manual = poppedDropIds.has(node.spec.id);
        const moment =
          node.spec.id === 'g_dup'
            ? 3.12
            : 4.1 + ['g_tr', 'g_seo', 'g_cat', 'g_log', 'g_exm'].indexOf(node.spec.id) * 0.152;
        const elapsed = clamp(
          manual ? (now - (popTime.get(node.spec.id) ?? now)) / 920 : (t - moment) / 0.27,
          0,
          1,
        );
        if (node.spec.kind === 'drop' && node.spec.id !== 'g_dup') {
          boxOpacity = Math.max(boxOpacity, 1 - smoothstep(0.28, 0.95, elapsed));
          if (elapsed < 0.2) remaining += node.spec.count;
        }
        node.popAnim = manual ? Math.min(1, node.popAnim + dt * 5) : smoothstep(0, 0.2, elapsed);

        // Interpolate coordinates across p4 -> p5 -> p6 -> p7
        const p4 = node.spec.p4;
        const p5 = node.spec.p5;
        const p6 = node.spec.p6;
        const p7 = node.spec.p7;

        let px = p4[0] + (p5[0] - p4[0]) * t45;
        let py = p4[1] + (p5[1] - p4[1]) * t45;
        let pz = p4[2] + (p5[2] - p4[2]) * t45;

        px += (p6[0] - p5[0]) * t56;
        py += (p6[1] - p5[1]) * t56;
        pz += (p6[2] - p5[2]) * t56;

        px += (p7[0] - p6[0]) * t67;
        py += (p7[1] - p6[1]) * t67;
        pz += (p7[2] - p6[2]) * t67;

        // Explode gently from Russian orb origin on enter
        px *= grpEnter;
        py = py * grpEnter + Math.sin(sec * 1.1 + idx * 0.9) * 0.045;
        pz *= grpEnter;

        let vis = grpEnter * (1 - t78);
        if (node.spec.kind === 'drop') {
          const flow = smoothstep(3.38, 3.95, t) * (1 - smoothstep(0.08, 0.32, elapsed));
          const mass = node.spec.count / 46142;
          const phi = sec * (0.54 / (0.45 + Math.sqrt(mass))) + idx * 2.4;
          px += Math.cos(phi) * 0.106 * flow;
          py += Math.sin(phi * 1.45) * 0.085 * flow;
          const amplitude = node.deform(dt, phi, Math.sin(elapsed * Math.PI));
          if (skia && elapsed < 1 && vis > 0)
            dot(
              node.spec.id,
              px,
              py,
              pz,
              node.spec.r * (0.35 + 0.65 * grpEnter),
              vis,
              elapsed,
              phi,
              amplitude,
              mass,
            );
          node.mat.colorWrite = !skia;
          node.mat.depthWrite = false;
          vis *= 1 - node.popAnim;
          node.spray.visible = !skia && !manual && elapsed > 0 && elapsed < 1;
          if (node.spray.visible) {
            const launch = 1 - (1 - elapsed) ** 2;
            node.spray.position.set(px, py, pz);
            node.fragments.opacity = 1 - elapsed ** 1.35;
            node.spray.children.forEach((dot, k) => {
              const angle = k * 2.39996,
                distance = node.spec.r * (0.75 + launch * (1.1 + (k % 7) * 0.41));
              dot.position.set(
                Math.cos(angle) * distance,
                Math.sin(angle) * distance - 0.52 * elapsed ** 2,
                0.45 + Math.cos(2 * k) * launch,
              );
              dot.scale.setScalar((1.5 + 0.45 * Math.sin(k)) * (1 - elapsed));
            });
          }
        }
        if (node.spec.id === 'g_greet') {
          // Fuses into main keep sphere at Shot 07
          vis *= 1 - smoothstep(5.65, 6.0, t);
        }

        node.mesh.visible = vis > 0.01;
        node.shadow.mesh.visible =
          node.mesh.visible && node.spec.kind !== 'review' ? true : node.mesh.visible && t67 < 0.7;

        if (node.mesh.visible) {
          node.mesh.position.set(px, py, pz);
          let radius = node.spec.r;
          if (node.spec.kind === 'review') {
            radius *= 1 - t67 * 0.42; // compact neatly inside DB Archive vault
          }
          if (node.spec.id === 'g_auth') {
            radius *= 1 + t67 * 0.16; // grows slightly as greetings fuse in
            cleanCenterX = px;
            cleanCenterY = py;
          }
          const finalR = radius * (0.25 + 0.75 * vis + Math.sin(node.popAnim * Math.PI) * 0.39);
          node.mesh.scale.setScalar(finalR);
          node.mat.uniforms.uOpacity.value = vis;
          node.mat.uniforms.uTime.value = sec;

          node.shadow.mesh.position.set(px, py - finalR - 0.22, pz - 0.3);
          node.shadow.mesh.scale.setScalar(finalR * 0.84);
          node.shadow.mat.uniforms.uOpacity.value =
            0.12 * vis * (1 - (node.spec.kind === 'review' ? t67 : 0));
        }

        const label = labelRefs.current[node.spec.id];
        if (label) {
          const opacity = smoothstep(2.64, 2.97, t) * (1 - smoothstep(5.31, 5.69, t)) * vis;
          if (opacity < 0.035) label.style.opacity = '0';
          else {
            const [x, y] = project(px, py, pz);
            labelTargets.push({
              id: node.spec.id,
              x,
              y,
              width: label.offsetWidth,
              height: label.offsetHeight,
              alpha: opacity,
            });
          }
        }
      });
      // Let the callouts float apart when two centres approach, keeping them
      // near their own drops instead of pinning a list to the edge of the page.
      for (let k = 0; k < 12; k++) {
        for (const [i, a] of labelTargets.entries()) {
          for (let j = i + 1; j < labelTargets.length; j++) {
            const b = labelTargets[j];
            const ox = (a.width + b.width) / 2 + 5 - Math.abs(b.x - a.x);
            const oy = (a.height + b.height) / 2 + 5 - Math.abs(b.y - a.y);
            if (ox <= 0 || oy <= 0) continue;
            if (ox < oy) {
              const m = ox * 0.51 * (a.x > b.x ? 1 : -1);
              a.x += m;
              b.x -= m;
            } else {
              const m = oy * 0.51 * (a.y > b.y ? 1 : -1);
              a.y += m;
              b.y -= m;
            }
          }
          a.x = clamp(a.x, a.width * 0.5 + 1, vw - a.width * 0.5 - 1);
          a.y = clamp(a.y, a.height * 0.5 + 5, vh - a.height * 0.5 - 4);
        }
      }
      for (const a of labelTargets) {
        const el = labelRefs.current[a.id]!;
        el.style.opacity = String(a.alpha);
        el.style.transform =
          'translate3d(' + a.x.toFixed(1) + 'px,' + a.y.toFixed(1) + 'px,0) translate(-50%,-50%)';
      }
      const removed = 121713 - remaining;
      if (removed !== previousRemoved) {
        previousRemoved = removed;
        onRemoved?.(removed);
        const number = labelRefs.current.cluster_drop?.lastElementChild;
        if (number) number.textContent = fmt(remaining);
      }
      const clustered = smoothstep(3.65, 3.98, t) * (1 - smoothstep(5.28, 5.54, t));
      scratchVec.set(-3.08, 2.65, 0);
      positionLabel('cluster_drop', scratchVec, 0, clustered * boxOpacity, vw, vh);
      scratchVec.set(0.3 - 1.85 * t56, 2.27 - 0.6 * t56, 0);
      positionLabel('cluster_review', scratchVec, 0, clustered, vw, vh);
      scratchVec.set(3.06 - t56, 2.22, 0);
      positionLabel('cluster_keep', scratchVec, 0, clustered, vw, vh);
      // DB Archive Vault visibility (Shot 07)
      const vaultVis = smoothstep(5.45, 5.95, t) * (1 - smoothstep(6.35, 6.75, t));
      vaultGroup.visible = vaultVis > 0.01;
      if (vaultGroup.visible) {
        vaultMat.opacity = 0.085 * vaultVis;
        vaultLineMat.opacity = 0.95 * vaultVis;
        vaultGroup.rotation.x = -0.13;
        vaultGroup.rotation.y = Math.sin(sec * 0.5) * 0.08 + 0.12;
      }
      scratchVec.set(-2.95, 1.15, 0);
      positionLabel('db_vault', scratchVec, 0.15, vaultVis, vw, vh);
      scratchVec.set(cleanCenterX, cleanCenterY + 1.55, 0.35);
      positionLabel('clean_merged', scratchVec, 0.08, vaultVis, vw, vh);

      // Hover highlight via raycaster
      if (activeRef.current && pointer.x > -2) {
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(interactables, false);
        const hitMesh = hits.find((h) => h.object.visible && h.object.scale.x > 0.08)?.object ?? null;
        langNodes.forEach((n) => {
          const target = n.mesh === hitMesh && !n.spec.isRu ? 1 : 0;
          n.mat.uniforms.uHover.value += (target - n.mat.uniforms.uHover.value) * Math.min(1, dt * 10);
        });
        groupNodes.forEach((n) => {
          const target = n.mesh === hitMesh && n.spec.kind === 'drop' ? 1 : 0;
          n.mat.uniforms.uHover.value += (target - n.mat.uniforms.uHover.value) * Math.min(1, dt * 10);
        });
        renderer.domElement.style.cursor =
          hitMesh &&
          ((hitMesh.userData.kind === 'lang' && !hitMesh.userData.isRu && t >= 0.65 && t <= 1.6) ||
            (hitMesh.userData.kind === 'drop' && t >= 3.0 && t <= 5.2))
            ? 'pointer'
            : 'default';
      }

      // Update pop particle bursts
      for (let i = bursts.length - 1; i >= 0; i--) {
        const b = bursts[i];
        b.life += dt;
        if (b.life >= b.maxLife) {
          scene.remove(b.mesh);
          bursts.splice(i, 1);
          continue;
        }
        b.mesh.position.addScaledVector(b.vel, dt);
        b.vel.y -= 3.6 * dt;
        const p = 1 - b.life / b.maxLife;
        b.mesh.scale.setScalar(1.4 * Math.sqrt(p));
        (b.mesh.material as THREE.MeshBasicMaterial).opacity = p * 1.3;
      }

      renderer.render(scene, camera);
      if (skia) {
        const corners = [...project(-5.32, 2.7), ...project(-0.85, -1.17)];
        skia.draw(corpusPaint(bodies, t, sec, corners, boxOpacity));
      }

      if (isSoftwareGl) {
        // Software-WebGL friendly pacing so headless Chromium never stalls
        timerId = window.setTimeout(() => {
          rafId = requestAnimationFrame(renderFrame);
        }, 9);
      } else {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      disposed = true;
      skia?.dispose();
      layer.remove();
      cancelAnimationFrame(rafId);
      clearTimeout(timerId);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      observer.disconnect();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const stageOpacity = active ? 1 : 0;

  return (
    <div
      data-testid="stage1-3d-layer"
      className="absolute inset-0 bottom-10"
      style={{
        opacity: stageOpacity,
        pointerEvents: active ? 'auto' : 'none',
      }}
    >
      {/* Dedicated empty mount node for Three.js WebGL canvas */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Semantic crisp Skia-styled callout tags (updated via direct DOM refs, 0 React re-renders) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {ALL_LABELS.map((item) => (
          <div
            key={item.id}
            data-id={item.id}
            data-group-label={item.kind}
            ref={(el) => {
              labelRefs.current[item.id] = el;
            }}
            style={{ opacity: 0, willChange: 'transform, opacity' }}
            className="absolute left-0 top-0 flex items-center gap-2 rounded-lg bg-white/95 px-2.5 py-1 text-xs shadow-[0_2px_10px_rgba(20,32,43,0.08)] border border-[#DCE4EE] whitespace-nowrap"
          >
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ color: item.dotColor, backgroundColor: 'currentColor' }}
            />
            <span className="font-semibold text-[#14202B]">{item.label}</span>
            <span className="font-mono-code text-[11px] font-medium text-[#526577] tabular-nums">
              {item.val}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};
