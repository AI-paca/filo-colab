import * as THREE from 'three';
import { hexToSrgbVec3 } from './skiaMaterial';

// The same style keeps its clouds, spin axis and colour in both H5 views.
const worlds: Record<string, [number, string, string, number, number]> = {
  '#4285ff': [1, '#46d9fd', '#151c66', -0.38, 0.42],
  '#7355ff': [2, '#dc94ff', '#221760', 0.24, 0.36],
  '#00ac90': [3, '#9effd0', '#073463', -0.26, 0.34],
  '#ff9d0d': [4, '#ffe876', '#92262d', 0.35, 0.46],
  '#e3358c': [5, '#ffb382', '#531678', -0.37, 0.39],
};

const vertexShader = /*glsl*/ `
  varying vec3 localNormal;
  varying vec3 viewNormal;
  void main() {
    localNormal = normal;
    viewNormal = normalMatrix * normal;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
  }
`;

const fragmentShader = /*glsl*/ `
  varying vec3 localNormal;
  varying vec3 viewNormal;
  uniform float uTime, uHover, seed, tilt, rate;
  uniform vec3 paint, glow, night;

  mat2 spin(float a){
    float c=cos(a), s=sin(a);
    return mat2(c,s,-s,c);
  }

  // Continuous 3D noise on the unit sphere has no UV seam at the meridian.
  vec4 lattice(vec4 p){
    p=fract(p*.1031);
    p*=p+33.33;
    return fract(p*(p+p));
  }
  float noise3(vec3 p){
    vec3 cell=floor(p), t=fract(p);
    t=t*t*(3.-2.*t);
    vec4 grid=dot(cell,vec3(1.,71.,113.))+vec4(0.,1.,71.,72.);
    vec4 v=mix(lattice(grid),lattice(grid+113.),t.z);
    vec2 row=mix(v.xz,v.yw,t.x);
    return mix(row.x,row.y,t.y);
  }
  float turbulence(vec3 p){
    float a=.55*noise3(p);
    p=p.yzx*2.13+vec3(3.,9.,1.);
    a+=.27*noise3(p);
    p=p.zxy*2.17-vec3(2.,1.,6.);
    a+=.13*noise3(p);
    return a+.05*noise3(p*2.23);
  }

  void main(){
    vec3 N=normalize(viewNormal);
    vec3 q=normalize(localNormal);
    q.xy=spin(tilt)*q.xy;
    q.yz=spin(.16)*q.yz;
    float t=uTime*rate;
    q.xz=spin(seed*2.25+t)*q.xz;

    // The surface and a second layer of clouds move at different speeds.
    vec3 offsets=vec3(1.93,3.9,2.3)*seed;
    float base=turbulence(q*2.3+offsets);
    vec3 weather=q;
    weather.xz=spin(.14*t+.38*sin(q.y*6.4+seed))*weather.xz;
    float eddies=noise3(weather*3.1-offsets)-.5;
    vec3 wind=weather*vec3(3.4,6.2+mod(seed,3.),3.4);
    wind+=vec3(base*1.4,eddies*2.8,base*1.45)+offsets;
    float storms=turbulence(wind);
    float bands=sin(19.*q.y+seed+5.8*eddies+5.2*storms);
    float density=storms+.085*bands;
    float clouds=smoothstep(.48,.72,density);
    float jet=smoothstep(.61,.79,density);

    vec3 terrain=mix(night,paint,.26+.82*smoothstep(.28,.68,base));
    terrain=mix(terrain,glow,.58*smoothstep(.5,.8,base));
    vec3 vivid=mix(glow,vec3(1.),.38+.44*jet);
    vec3 cloudDeck=mix(terrain,vivid,clouds*.89);

    // Directional relief on cloud edges, fixed sunlight and a thin atmosphere.
    vec3 sun=normalize(vec3(-.58,.63,.57));
    float incidence=dot(N,sun);
    float day=smoothstep(-.32,.94,incidence);
    float relief=clamp(1.7*(dFdy(density)-dFdx(density)),-.14,.14);
    vec3 pigment=cloudDeck*(.78+.32*day+relief);
    vec3 color=mix(night*.45+paint*.09,pigment,.17+.83*day);
    float rim=pow(max(0.,1.-N.z),2.5);
    color=mix(color,mix(glow,vec3(1.),.5),rim*(.32+.55*day));
    color+=.12*glow*pow(max(0.,incidence),5.)+.1*uHover*glow;
    gl_FragColor=vec4(clamp(color,0.,1.),1.);
  }
`;

/** Use an unrotated sphere. Set uniforms.uTime.value to elapsed seconds in the render loop. */
export function createPlanetMaterial(hex: string, index = 0): THREE.ShaderMaterial {
  const [seed, light, dark, tilt, rate] = worlds[hex.toLowerCase()] ?? [
    index + 1,
    '#bfffea',
    '#201d52',
    -0.25,
    0.38,
  ];
  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    toneMapped: false,
    uniforms: {
      uTime: { value: 0 },
      uHover: { value: 0 },
      paint: { value: hexToSrgbVec3(hex) },
      glow: { value: hexToSrgbVec3(light) },
      night: { value: hexToSrgbVec3(dark) },
      seed: { value: seed },
      tilt: { value: tilt },
      rate: { value: rate },
    },
  });
}
