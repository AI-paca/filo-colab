import * as THREE from 'three';
import { SkiaToneRamp } from '../data/researchData';

/**
 * Parses a #RRGGBB hex string into exact normalized sRGB [0..1] components
 * (bypassing Three.js linear conversion so Skia tonal stops render 1:1 with zero blowout).
 */
export function hexToSrgbVec3(hex: string): THREE.Vector3 {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;
  return new THREE.Vector3(r, g, b);
}

const SKIA_VERTEX_SHADER = /* glsl */ `
  varying vec3 vViewNormal;
  varying vec3 vViewPosition;
  varying vec3 vLocalPos;

  void main() {
    vLocalPos = position;
    vViewNormal = normalize(normalMatrix * normal);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPosition = mvPos.xyz;
    gl_Position = projectionMatrix * mvPos;
  }
`;

/**
 * Google Skia / Material-3 Soft Matte-Satin Fragment Shader:
 * - Multi-stop perceptually balanced tonal gradient (deep -> mid -> highlight)
 * - Soft directional half-Lambert wrap lighting (zero harsh plastic specular hotspots)
 * - Crisp subtle Fresnel rim contour so even light slate spheres read cleanly on alabaster white
 * - Optional dual-tone BIO split seam (uSplitAmount) for the 47.8% speech+context orb
 * - Subtle Skia RuntimeEffect micro-grain dithering to eliminate gradient banding
 */
const SKIA_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColorLight;
  uniform vec3 uColorMid;
  uniform vec3 uColorDeep;
  uniform vec3 uColorRim;

  uniform vec3 uSplitLight;
  uniform vec3 uSplitMid;
  uniform vec3 uSplitDeep;
  uniform float uSplitAmount;

  uniform float uOpacity;
  uniform float uHover;
  uniform float uTime;

  varying vec3 vViewNormal;
  varying vec3 vViewPosition;
  varying vec3 vLocalPos;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec3 N = normalize(vViewNormal);
    vec3 V = normalize(-vViewPosition);

    // Soft studio key from upper-left-front (Skia elevation lighting)
    vec3 L = normalize(vec3(-0.46, 0.62, 0.64));
    float ndl = dot(N, L);
    float wrap = clamp(ndl * 0.5 + 0.5, 0.0, 1.0);

    // Optional clean diagonal BIO split seam (pure speech vs pasted context)
    float seamMask = 0.0;
    float seamEdge = 0.0;
    if (uSplitAmount > 0.01) {
      float diag = vLocalPos.x * 0.78 - vLocalPos.y * 0.62;
      seamMask = smoothstep(-0.04, 0.04, diag) * uSplitAmount;
      seamEdge = (1.0 - smoothstep(0.0, 0.065, abs(diag))) * uSplitAmount;
    }

    vec3 cLight = mix(uColorLight, uSplitLight, seamMask);
    vec3 cMid   = mix(uColorMid, uSplitMid, seamMask);
    vec3 cDeep  = mix(uColorDeep, uSplitDeep, seamMask);

    // 3-stop Skia tonal curve: shadow -> saturated core -> lifted pastel highlight
    float shadowToMid = smoothstep(0.08, 0.58, wrap);
    float midToLight  = smoothstep(0.54, 0.96, wrap);
    vec3 col = mix(cDeep, cMid, shadowToMid);
    col = mix(col, cLight, midToLight * 0.88);

    // Soft diffused velvet sheen (broad & satin, never glossy plastic)
    vec3 H = normalize(L + V);
    float sheen = pow(max(dot(N, H), 0.0), 7.0) * 0.13;
    col = mix(col, cLight + vec3(0.06), sheen);

    // Subtle cool alabaster floor bounce on underside
    float bounce = smoothstep(-0.15, -0.88, N.y) * 0.14;
    col = mix(col, vec3(0.92, 0.94, 0.97), bounce);

    // Crisp Skia Fresnel edge definition (keeps light orbs clearly contoured on light canvas)
    float ndv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(1.0 - ndv, 2.6);
    vec3 edgeShade = mix(cDeep * 0.86, uColorRim, 0.35);
    col = mix(col, edgeShade, fresnel * 0.28);

    // Subtle bright Skia divider band when BIO split is active
    if (seamEdge > 0.001) {
      col = mix(col, vec3(0.97, 0.98, 1.0), seamEdge * 0.72);
    }

    // Gentle hover lift
    col = mix(col, cLight, uHover * 0.18);

    // Subtle Skia RuntimeEffect fine paper grain to prevent 8-bit banding
    float grain = (hash12(gl_FragCoord.xy + fract(uTime * 0.05)) - 0.5) * 0.014;
    col = clamp(col + vec3(grain), 0.0, 0.985);

    gl_FragColor = vec4(col, uOpacity);
  }
`;

export function createSkiaOrbMaterial(tone: SkiaToneRamp, splitTone?: SkiaToneRamp): THREE.ShaderMaterial {
  const sTone = splitTone ?? tone;
  return new THREE.ShaderMaterial({
    uniforms: {
      uColorLight: { value: hexToSrgbVec3(tone.light) },
      uColorMid: { value: hexToSrgbVec3(tone.mid) },
      uColorDeep: { value: hexToSrgbVec3(tone.deep) },
      uColorRim: { value: hexToSrgbVec3(tone.rim) },
      uSplitLight: { value: hexToSrgbVec3(sTone.light) },
      uSplitMid: { value: hexToSrgbVec3(sTone.mid) },
      uSplitDeep: { value: hexToSrgbVec3(sTone.deep) },
      uSplitAmount: { value: 0.0 },
      uOpacity: { value: 1.0 },
      uHover: { value: 0.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: SKIA_VERTEX_SHADER,
    fragmentShader: SKIA_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: true,
    toneMapped: false,
  });
}

export function setSkiaTone(mat: THREE.ShaderMaterial, tone: SkiaToneRamp): void {
  (mat.uniforms.uColorLight.value as THREE.Vector3).copy(hexToSrgbVec3(tone.light));
  (mat.uniforms.uColorMid.value as THREE.Vector3).copy(hexToSrgbVec3(tone.mid));
  (mat.uniforms.uColorDeep.value as THREE.Vector3).copy(hexToSrgbVec3(tone.deep));
  (mat.uniforms.uColorRim.value as THREE.Vector3).copy(hexToSrgbVec3(tone.rim));
}

/**
 * Soft Gaussian ambient shadow disc rendered beneath floating Skia spheres
 * for tactile spatial grounding without harsh dark shadows.
 */
export function createSkiaShadowMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: 0.14 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float d = length((vUv - vec2(0.5)) * 2.0);
        float alpha = exp(-d * d * 3.1) * smoothstep(1.0, 0.55, d) * uOpacity;
        gl_FragColor = vec4(0.11, 0.19, 0.30, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
}

/**
 * Soft Skia frosted orbital ring around the Russian hero sphere.
 */
export function createSkiaRingMaterial(hexColor: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: hexToSrgbVec3(hexColor) },
      uOpacity: { value: 0.45 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float edge = sin(vUv.y * 3.14159265);
        gl_FragColor = vec4(uColor, uOpacity * (0.45 + 0.55 * edge));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}
