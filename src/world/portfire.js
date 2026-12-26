/**
 * Big fires for burning container stacks: layered flame, towering black smoke, rising sparks and a warm
 * glow at the base. Three Points objects with one tiny billboard shader (flames, smoke, sparks), so every
 * fire in the zone together costs ~3 draw calls. Counts scale with the quality tier.
 */
import * as THREE from 'three';
import { smokeTexture } from './textures.js';

const COUNTS = { flame: [5, 8, 10], smoke: [9, 13, 17], spark: [6, 10, 14] };

function rng(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

function flameTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 76, 4, 64, 70, 60);
  grad.addColorStop(0, 'rgba(255,244,190,1)');
  grad.addColorStop(0.25, 'rgba(255,180,70,0.95)');
  grad.addColorStop(0.55, 'rgba(235,84,20,0.55)');
  grad.addColorStop(1, 'rgba(120,20,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 1, 32, 32, 31);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

const VERT = /* glsl */`
  attribute float size;
  attribute float alpha;
  uniform float scale;
  varying float vA;
  #include <fog_pars_vertex>
  void main() {
    vA = alpha;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = min(size * scale / max(-mvPosition.z, 0.1), 256.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
const FRAG = /* glsl */`
  uniform sampler2D map;
  uniform vec3 tint;
  varying float vA;
  #include <fog_pars_fragment>
  void main() {
    vec4 t = texture2D(map, gl_PointCoord);
    gl_FragColor = vec4(tint * (t.rgb * 0.0 + 1.0), t.a * vA);
    #include <fog_fragment>
  }`;
const FRAG_FLAME = /* glsl */`
  uniform sampler2D map;
  varying float vA;
  void main() {
    vec4 t = texture2D(map, gl_PointCoord);
    gl_FragColor = vec4(t.rgb * vA * t.a, 0.0);
  }`;

function layer({ count, map, tint, additive, fog, frag, order }) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('size', new THREE.BufferAttribute(new Float32Array(count), 1));
  geo.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array(count), 1));
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { map: { value: map }, tint: { value: new THREE.Color(tint) }, scale: { value: 800 } }]);
  const mat = new THREE.ShaderMaterial({
    uniforms, vertexShader: VERT, fragmentShader: frag, transparent: true, depthWrite: false, fog,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = order;
  pts.onBeforeRender = (renderer, scene, camera) => {
    uniforms.scale.value = renderer.domElement.height * 0.5 / Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5);
  };
  return pts;
}

/** fires: [{ x, y, z, s }]  (y = height of the container roof, s = size multiplier) */
export function buildPortFire(scene, quality, fires = []) {
  if (!fires.length) return null;
  const q = Math.min(2, quality?.current ?? 1);
  const rand = rng(4242);
  const group = new THREE.Group();
  scene.add(group);

  const nFlame = fires.length * COUNTS.flame[q];
  const nSmoke = fires.length * COUNTS.smoke[q];
  const nSpark = fires.length * COUNTS.spark[q];
  const nGlow = fires.length;

  const smoke = layer({ count: nSmoke, map: smokeTexture(), tint: 0x0d0c0b, additive: false, fog: true, frag: FRAG, order: 3 });
  const flame = layer({ count: nFlame + nGlow, map: flameTexture(), tint: 0xffffff, additive: true, fog: false, frag: FRAG_FLAME, order: 4 });
  const spark = layer({ count: nSpark, map: glowTexture(), tint: 0xffffff, additive: true, fog: false, frag: FRAG_FLAME, order: 5 });
  group.add(smoke, flame, spark);

  const parts = (n, per, life0, life1) => Array.from({ length: n }, (_, i) => ({
    f: fires[Math.floor(i / per)], t: rand(), life: life0 + rand() * (life1 - life0), ox: (rand() - 0.5), oz: (rand() - 0.5), ph: rand() * 6.28, k: 0.6 + rand() * 0.8
  }));
  const sm = parts(nSmoke, COUNTS.smoke[q], 6, 9);
  const fl = parts(nFlame, COUNTS.flame[q], 0.7, 1.2);
  const sp = parts(nSpark, COUNTS.spark[q], 1.2, 2.6);

  const set = (obj, i, x, y, z, size, a) => {
    const p = obj.geometry.attributes.position, s = obj.geometry.attributes.size, al = obj.geometry.attributes.alpha;
    p.setXYZ(i, x, y, z); s.setX(i, size); al.setX(i, a);
  };

  function update(dt, t) {
    for (let i = 0; i < sm.length; i++) {
      const d = sm[i]; d.t += dt / d.life; if (d.t > 1) d.t -= 1;
      const k = d.t, f = d.f, s = f.s || 1;
      const sway = Math.sin(t * 0.35 + d.ph) * (0.6 + k * 4);
      set(smoke, i, f.x + d.ox * 2 * s + sway + k * 5, f.y + 1.0 + k * 22 * s, f.z + d.oz * 2 * s + sway * 0.4, (5 + k * 13) * s * d.k, Math.min(1, k * 6) * (1 - k) * 0.78);
    }
    for (let i = 0; i < fl.length; i++) {
      const d = fl[i]; d.t += dt / d.life; if (d.t > 1) d.t -= 1;
      const k = d.t, f = d.f, s = f.s || 1;
      const flick = 0.85 + 0.15 * Math.sin(t * 17 + d.ph * 5);
      set(flame, i, f.x + d.ox * 1.8 * s * (1 - k * 0.6), f.y + 0.5 + k * 4.6 * s, f.z + d.oz * 1.8 * s * (1 - k * 0.6), (5.6 - k * 3.4) * s * d.k * flick, Math.sin(k * Math.PI) * flick);
    }
    for (let j = 0; j < fires.length; j++) {          // soft glow on the roof / lane at each fire
      const f = fires[j], s = f.s || 1;
      set(flame, nFlame + j, f.x, f.y + 0.9, f.z, 14 * s, 0.22 + 0.06 * Math.sin(t * 9 + j * 3));
    }
    for (let i = 0; i < sp.length; i++) {
      const d = sp[i]; d.t += dt / d.life; if (d.t > 1) d.t -= 1;
      const k = d.t, f = d.f, s = f.s || 1;
      set(spark, i, f.x + d.ox * 2 * s + Math.sin(t * 1.7 + d.ph) * 1.5 * k, f.y + 0.8 + k * 7 * s * d.k, f.z + d.oz * 2 * s + Math.cos(t * 1.4 + d.ph) * 1.2 * k, 0.28, (1 - k) * 0.9);
    }
    for (const o of [smoke, flame, spark]) {
      o.geometry.attributes.position.needsUpdate = true;
      o.geometry.attributes.size.needsUpdate = true;
      o.geometry.attributes.alpha.needsUpdate = true;
    }
  }
  update(0, 0);
  return { update, group };
}
