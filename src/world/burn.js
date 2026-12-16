/**
 * Battle-damage material pass.
 * Takes an existing MeshStandardMaterial (keeps its maps, normal map, etc.)
 * and injects soot / char / rust / scratches / bullet-impact marks / embers
 * in the fragment shader. No extra geometry, one shared program for every
 * vehicle, so it is cheap on mobile.
 */
import * as THREE from 'three';

export const burnShared = {
  uTime: { value: 0 },
  uNoise: { value: null }
};

const NHOLES = 8;

/** Holes are WORLD-space points (vec4: xyz + radius). Vehicles are static. */
export function makeBurnMaterial(src, o = {}) {
  const mat = src.clone();
  const holes = [];
  for (let i = 0; i < NHOLES; i++) holes.push(new THREE.Vector4(0, 0, 0, 0));
  (o.holes || []).slice(0, NHOLES).forEach((h, i) => holes[i].set(h.x, h.y, h.z, h.w));

  const U = {
    uBurn: { value: o.burn ?? 0.5 },
    uRust: { value: o.rust ?? 0.5 },
    uEmber: { value: o.ember ?? 0 },
    uHeight: { value: o.height ?? 1.8 },
    uHoles: { value: holes }
  };
  mat.userData.burn = U;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = burnShared.uTime;
    shader.uniforms.uNoise = burnShared.uNoise;
    Object.assign(shader.uniforms, U);

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBP;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 bw = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          bw = instanceMatrix * bw;
        #endif
        vBP = (modelMatrix * bw).xyz;`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vBP;
        uniform sampler2D uNoise;
        uniform float uTime, uBurn, uRust, uEmber, uHeight;
        uniform vec4 uHoles[${NHOLES}];
        float bCover, bN1, bN2;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec2 nuv = vec2((vBP.x + vBP.z) * 0.31, vBP.y * 0.42);
          bN1 = texture2D(uNoise, nuv).r;
          bN2 = texture2D(uNoise, nuv * 3.7 + 0.31).r;
          float n3 = texture2D(uNoise, vBP.xz * 0.9).r;
          float h = clamp(vBP.y / uHeight, 0.0, 1.0);

          // char coverage: soot streaks running down from the top + around the bottom
          float cover = uBurn * 1.3 - (1.0 - bN1) * 0.65 - bN2 * 0.12 + h * 0.22 * uBurn;
          bCover = smoothstep(0.22, 0.78, cover);

          vec3 base = diffuseColor.rgb;
          float lum = dot(base, vec3(0.299, 0.587, 0.114));
          vec3 burnt = mix(vec3(lum) * 0.32, vec3(0.022, 0.02, 0.018), uBurn * 0.75);
          base = mix(base, burnt, bCover);

          // rust blooms along the edge of the burnt areas and in damp low spots
          float edge = smoothstep(0.0, 0.5, bCover) * (1.0 - smoothstep(0.5, 1.0, bCover));
          vec3 rust = vec3(0.20, 0.085, 0.035) * (0.5 + bN2 * 0.7);
          float rm = edge * 0.6 + smoothstep(0.62, 0.95, bN2) * 0.25 * (1.0 - bCover * 0.6);
          base = mix(base, rust, clamp(rm * uRust, 0.0, 0.9));

          // ground soot / mud splash
          float low = 1.0 - smoothstep(0.0, 0.75, vBP.y);
          base *= 1.0 - low * 0.55 * (0.4 + n3 * 0.6);

          // fine scratches
          float sc = texture2D(uNoise, vec2((vBP.x + vBP.z) * 2.3, vBP.y * 9.0)).r
                   * texture2D(uNoise, vBP.zx * 5.0).r;
          base = mix(base, base * 1.7 + 0.03, smoothstep(0.62, 0.9, sc) * 0.3);

          // bullet impacts: dark core, bright torn-metal rim, soot halo
          for (int i = 0; i < ${NHOLES}; i++) {
            vec4 hh = uHoles[i];
            if (hh.w > 0.0) {
              float dd = length(vBP - hh.xyz);
              float core = 1.0 - smoothstep(hh.w * 0.42, hh.w * 0.6, dd);
              float rim = smoothstep(hh.w * 0.55, hh.w * 0.78, dd) * (1.0 - smoothstep(hh.w * 0.78, hh.w * 1.25, dd));
              float halo = 1.0 - smoothstep(hh.w * 0.8, hh.w * 3.0, dd);
              base *= 1.0 - halo * 0.3;
              base = mix(base, vec3(0.62, 0.55, 0.46), rim * 0.55);
              base *= 1.0 - core * 0.94;
            }
          }
          diffuseColor.rgb = base;
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.96, bCover);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor *= 1.0 - bCover * 0.85;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (uEmber > 0.0) {
          float flick = 0.6 + 0.4 * sin(uTime * 3.1 + bN2 * 24.0) * sin(uTime * 1.7 + bN1 * 11.0);
          float emb = smoothstep(0.86, 0.97, bN2 * 0.6 + bN1 * 0.4) * smoothstep(0.5, 0.9, bCover)
                    * (1.0 - smoothstep(0.0, 1.0, vBP.y / uHeight) * 0.6) * uEmber;
          totalEmissiveRadiance += vec3(1.0, 0.34, 0.06) * emb * flick * 1.2;
        }`);
  };
  mat.customProgramCacheKey = () => 'battleburn';
  return mat;
}

/**
 * Swap every material under `root` for the battle-damage version and scatter
 * bullet impacts on the real surface (raycast from outside). `root` must already
 * be in the scene (world transform final) because holes are stored in world space.
 */
export function battleDamage(root, o = {}) {
  const mats = new Map();
  root.traverse((n) => {
    if (!n.isMesh) return;
    if (!mats.has(n.material)) mats.set(n.material, makeBurnMaterial(n.material, { ...o, holes: [] }));
    n.material = mats.get(n.material);
  });
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const c = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const R = Math.max(size.x, size.z) * 0.5 + 3;
  const rc = new THREE.Raycaster();
  const holes = [];
  let seed = o.seed || 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const want = Math.min(8, o.holes ?? 6);
  for (let k = 0; k < 80 && holes.length < want; k++) {
    const a = rnd() * Math.PI * 2;
    const y = box.min.y + size.y * (0.2 + rnd() * 0.55);
    const from = new THREE.Vector3(c.x + Math.cos(a) * R, y, c.z + Math.sin(a) * R);
    rc.set(from, new THREE.Vector3(c.x, y, c.z).sub(from).normalize());
    const hit = rc.intersectObject(root, true)[0];
    if (hit) holes.push(new THREE.Vector4(hit.point.x, hit.point.y, hit.point.z, 0.05 + rnd() * 0.04));
  }
  mats.forEach((m) => holes.forEach((h, i) => m.userData.burn.uHoles.value[i].copy(h)));
}
