/**
 * PORT FX — burning container stacks with tall black smoke columns, embers
 * and a flickering ground glow (Salvage Yard, zone layout key `portFx`).
 *
 * Everything is animated on the GPU: each particle is a static vertex whose
 * position, size and colour are a pure function of (uTime, per-particle
 * attributes). So the whole effect is TWO draw calls (smoke + fire/embers/glow)
 * and zero per-frame JavaScript apart from three uniforms. No real lights.
 */
import * as THREE from 'three';

const COMMON_VS = `
attribute vec4 aP;   // phase, speed, size, rise
attribute vec4 aQ;   // sway, seed, kind (0 flame, 1 ember, 2 glow), -
uniform float uTime; uniform float uScale; uniform float uFogD; uniform vec2 uWind; uniform float uMax;
varying float vT; varying float vKind; varying float vSeed; varying float vFog;
`;

const FIRE_VS = COMMON_VS + `
void main(){
  float kind = aQ.z; float s = aQ.y * 6.2831853;
  float t = fract(uTime * aP.y + aP.x);
  vec3 p = position; float sz = aP.z;
  if (kind < 0.5) {                                  // flame tongue
    p.y += t * aP.w;
    float sw = aQ.x * (0.25 + t);
    p.x += sin(uTime * 2.7 + s + t * 5.0) * sw;
    p.z += cos(uTime * 2.1 + s * 1.3 + t * 4.0) * sw;
    sz *= (1.0 - 0.78 * t) * (0.88 + 0.12 * sin(uTime * 11.0 + s));
  } else if (kind < 1.5) {                           // ember
    p.y += t * aP.w;
    p.xz += uWind * (t * t * 7.0) + vec2(sin(uTime * 1.7 + s), cos(uTime * 1.3 + s * 2.0)) * aQ.x * t;
  } else {                                           // ground glow
    t = 0.5;
    sz *= 0.92 + 0.08 * sin(uTime * 7.0 + s) + 0.05 * sin(uTime * 13.0 + s * 2.0);
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float d = max(0.1, -mv.z);
  gl_PointSize = (mv.z < -0.1) ? clamp(sz * uScale / d, 0.0, uMax) : 0.0;
  gl_Position = projectionMatrix * mv;
  vT = t; vKind = kind; vSeed = aQ.y; vFog = exp(-uFogD * uFogD * d * d);
}`;

const FIRE_FS = `
varying float vT; varying float vKind; varying float vSeed; varying float vFog;
void main(){
  vec2 q = gl_PointCoord - 0.5; float d = length(q) * 2.0;
  if (d > 1.0) discard;
  float soft = pow(1.0 - d, 1.7);
  vec3 col; float a;
  if (vKind < 0.5) {
    float h = 1.0 - vT;
    col = mix(vec3(0.85, 0.10, 0.02), vec3(1.0, 0.62, 0.16), h * h);
    col = mix(col, vec3(1.0, 0.93, 0.62), h * h * h * 0.55);
    a = soft * smoothstep(0.0, 0.08, vT) * (1.0 - vT) * 0.85;
  } else if (vKind < 1.5) {
    col = vec3(1.0, 0.72, 0.28);
    a = (1.0 - vT) * (1.0 - d) * 1.3;
  } else {
    col = vec3(1.0, 0.40, 0.10);
    a = soft * 0.20;
  }
  gl_FragColor = vec4(col, a * vFog);
}`;

const SMOKE_VS = COMMON_VS + `
varying float vRot;
void main(){
  float s = aQ.y * 6.2831853;
  float t = fract(uTime * aP.y + aP.x);
  vec3 p = position;
  p.y += t * aP.w;
  p.xz += uWind * (t * t * aP.w * 0.55);
  p.x += sin(uTime * 0.35 + s + t * 4.0) * aQ.x * (0.4 + t);
  p.z += cos(uTime * 0.29 + s * 1.7 + t * 3.0) * aQ.x * (0.4 + t);
  float sz = aP.z * (0.35 + t * 1.9);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float d = max(0.1, -mv.z);
  gl_PointSize = (mv.z < -0.1) ? clamp(sz * uScale / d, 0.0, uMax) : 0.0;
  gl_Position = projectionMatrix * mv;
  vT = t; vKind = 0.0; vSeed = aQ.y; vRot = s + t * (aQ.y - 0.5) * 1.6;
  vFog = exp(-uFogD * uFogD * d * d);
}`;

const SMOKE_FS = `
uniform vec3 uFogCol;
varying float vT; varying float vKind; varying float vSeed; varying float vFog; varying float vRot;
void main(){
  vec2 q = gl_PointCoord - 0.5;
  float c = cos(vRot), sn = sin(vRot);
  vec2 r = vec2(c * q.x - sn * q.y, sn * q.x + c * q.y);
  float d = length(r) * 2.0;
  if (d > 1.0) discard;
  float lump = 0.72 + 0.28 * sin(r.x * 11.0 + vSeed * 20.0) * sin(r.y * 10.0 + vSeed * 13.0);
  float soft = smoothstep(1.0, 0.15, d) * lump;
  vec3 col = mix(vec3(0.055, 0.052, 0.05), vec3(0.40, 0.38, 0.36), vT * 0.9);
  col += vec3(0.42, 0.13, 0.02) * pow(1.0 - vT, 4.0) * (1.0 - d * 0.6);     // lit orange by the fire underneath
  float a = soft * smoothstep(0.0, 0.1, vT) * pow(1.0 - vT, 1.1) * 0.85;
  col = mix(uFogCol, col, vFog);
  gl_FragColor = vec4(col, a);
}`;

function rng(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

export function buildPortFx(scene, quality, spec) {
  if (!spec || !spec.fires || !spec.fires.length) return null;
  const qm = [0.5, 0.8, 1][quality.current] ?? 1;
  const rand = rng(40417);
  const fog = scene.fog;
  const fogD = fog && fog.density ? fog.density : 0.015;
  const fogCol = fog ? fog.color.clone() : new THREE.Color(0xbab2a6);
  const wind = new THREE.Vector2(...(spec.wind || [0.9, 0.35]));

  const fire = { pos: [], P: [], Q: [] };
  const smoke = { pos: [], P: [], Q: [] };
  const push = (b, x, y, z, ph, sp, sz, rise, sway, seed, kind) => {
    b.pos.push(x, y, z); b.P.push(ph, sp, sz, rise); b.Q.push(sway, seed, kind, 0);
  };

  for (const f of spec.fires) {
    const k = f.size ?? 2;
    const nF = Math.round(40 * qm), nE = Math.round(14 * qm), nS = Math.round(24 * qm);
    for (let i = 0; i < nF; i++) {
      const a = rand() * 6.283, r = Math.sqrt(rand()) * k * 0.55;
      push(fire, f.x + Math.cos(a) * r, f.y, f.z + Math.sin(a) * r,
        rand(), 0.7 + rand() * 0.7, k * (2.3 + rand() * 1.9), k * (3.2 + rand() * 2.6), k * 0.35, rand(), 0);
    }
    for (let i = 0; i < nE; i++) {
      const a = rand() * 6.283, r = rand() * k * 0.5;
      push(fire, f.x + Math.cos(a) * r, f.y + k * 0.8, f.z + Math.sin(a) * r,
        rand(), 0.16 + rand() * 0.3, 0.10 + rand() * 0.08, 5 + rand() * 9, 1.2 + rand() * 1.5, rand(), 1);
    }
    push(fire, f.x, f.y + 0.6, f.z, 0, 0, k * 7.0, 0, 0, rand(), 2);                // pool of light on the roof / ground
    for (let i = 0; i < nS; i++) {
      const a = rand() * 6.283, r = Math.sqrt(rand()) * k * 0.45;
      push(smoke, f.x + Math.cos(a) * r, f.y + k * 1.1, f.z + Math.sin(a) * r,
        rand(), 0.028 + rand() * 0.02, k * (4.2 + rand() * 2.6), 30 + rand() * 24, k * (0.9 + rand() * 1.0), rand(), 0);
    }
  }

  const mk = (b) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute('aP', new THREE.Float32BufferAttribute(b.P, 4));
    g.setAttribute('aQ', new THREE.Float32BufferAttribute(b.Q, 4));
    return g;
  };
  const uniforms = {
    uTime: { value: 0 }, uScale: { value: 600 }, uFogD: { value: fogD }, uWind: { value: wind },
    uMax: { value: 256 }, uFogCol: { value: fogCol }
  };
  const smokeMat = new THREE.ShaderMaterial({
    vertexShader: SMOKE_VS, fragmentShader: SMOKE_FS, uniforms, transparent: true, depthWrite: false
  });
  const fireMat = new THREE.ShaderMaterial({
    vertexShader: FIRE_VS, fragmentShader: FIRE_FS, uniforms, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const smokePts = new THREE.Points(mk(smoke), smokeMat);
  const firePts = new THREE.Points(mk(fire), fireMat);
  for (const p of [smokePts, firePts]) { p.frustumCulled = false; p.userData.dynamic = true; }
  smokePts.renderOrder = 6;
  firePts.renderOrder = 7;
  scene.add(smokePts, firePts);

  return {
    update(dt, t, camera, renderer) {
      uniforms.uTime.value = t;
      const h = renderer.domElement.height;
      uniforms.uScale.value = h / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5));
    }
  };
}
