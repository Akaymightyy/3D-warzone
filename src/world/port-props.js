/**
 * PORT PROPS — wooden cargo crates, mast-mounted searchlights and planted C4
 * charges for the Salvage Yard (zone layout key `portProps`).
 *
 * Models (public/models/port/, see CREDITS.md):
 *   crate.glb       Poly Haven "wooden_crate_01"      CC0
 *   searchlight.glb Poly Haven "portable_searchlight" CC0
 *   c4.glb          Sketchfab C4 explosive            (see CREDITS.md)
 *
 * Everything is flattened into plain top-level meshes that share materials, so
 * merge.js folds them into the static batches (a few draw calls, not hundreds).
 * No real lights are created (a light-count change recompiles every lit
 * material): the "beams" are one additive cone mesh per mast and the pools on
 * the ground are one additive glow plane each.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const PORT_FILES = ['port/crate.glb', 'port/searchlight.glb', 'port/c4.glb'];

/** is (x,z) with clearance r inside any registered obstacle? */
function blocked(obstacles, x, z, r) {
  for (const o of obstacles) {
    if (o.rect) {
      if (x > o.rect[0] - r && x < o.rect[2] + r && z > o.rect[1] - r && z < o.rect[3] + r) return true;
    } else if (Math.hypot(x - o.x, z - o.z) < o.r + r) return true;
  }
  return false;
}

/** bake a group's world transforms into plain top-level meshes of `scene` */
function flatten(group, scene, shootables, { shoot = true, shadow = true } = {}) {
  group.updateMatrixWorld(true);
  const parts = [];
  group.traverse((n) => { if (n.isMesh) parts.push(n); });
  for (const n of parts) {
    const m = new THREE.Mesh(n.geometry, n.material);
    n.matrixWorld.decompose(m.position, m.quaternion, m.scale);
    m.castShadow = shadow;
    m.receiveShadow = true;
    if (shoot) { m.userData.shootable = true; shootables.push(m); }
    scene.add(m);
  }
}

/** a model's meshes, centred on its footprint with the bottom on y = 0 */
function prepared(src, sharedMats) {
  const o = src.clone(true);
  o.traverse((n) => {
    if (!n.isMesh) return;
    const mat = n.material;
    const key = mat.uuid;
    if (!sharedMats.has(key)) sharedMats.set(key, mat);
    n.material = sharedMats.get(key);
  });
  return o;
}

let glowTex = null;
function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,240,205,0.9)');
  g.addColorStop(0.45, 'rgba(255,230,180,0.28)');
  g.addColorStop(1, 'rgba(255,225,170,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

export function buildPortProps({ scene, shootables, obstacles, loaded, spec }) {
  if (!spec) return { crates: 0, masts: 0, c4: 0 };
  const stats = { crates: 0, masts: 0, c4: 0 };
  const mats = new Map();                         // shared across every clone → batchable

  // ------------------------------------------------------------ crates
  const crateSrc = loaded['port/crate.glb'];
  const tops = [];                                // [x, y, z] of each stack top (C4 sits here)
  if (crateSrc) {
    for (const s of spec.crates || []) {
      const scale = s.scale ?? 2.0;
      const layers = s.layers ?? 1;
      if (blocked(obstacles, s.x, s.z, 0.9)) continue;
      for (let i = 0; i < layers; i++) {
        const o = prepared(crateSrc, mats);
        o.scale.setScalar(scale);
        o.rotation.y = (s.rotY || 0) + (i ? (i % 2 ? 0.16 : -0.12) : 0);
        o.position.set(s.x + (i ? 0.05 : 0), i * 0.345 * scale, s.z + (i ? -0.04 : 0));
        flatten(o, scene, shootables);
        stats.crates++;
      }
      tops.push([s.x, layers * 0.345 * scale, s.z]);
      obstacles.push({ x: s.x, z: s.z, r: 0.95, low: layers === 1 });
    }
  }

  // ------------------------------------------------------------ C4 charges
  const c4Src = loaded['port/c4.glb'];
  if (c4Src) {
    for (const c of spec.c4 || []) {
      const top = c.onStack != null ? tops[c.onStack] : null;
      const x = top ? top[0] : c.x, z = top ? top[2] : c.z, y = top ? top[1] : 0;
      if (!top && blocked(obstacles, x, z, 0.4)) continue;
      const o = prepared(c4Src, mats);
      o.scale.setScalar(0.07);
      o.rotation.y = c.rotY || 0;
      o.position.set(x, y + 0.02, z);
      flatten(o, scene, shootables);
      stats.c4++;
    }
  }

  // ------------------------------------------------------ mast searchlights
  const lampSrc = loaded['port/searchlight.glb'];
  if (lampSrc) {
    const steel = new THREE.MeshStandardMaterial({ color: 0x4b4f52, roughness: 0.75, metalness: 0.35 });
    const lens = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xfff0c8, emissiveIntensity: 2.4, roughness: 0.3 });
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xffffff, vertexColors: true, transparent: true, opacity: 0.07, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide
    });
    const poolMat = new THREE.MeshBasicMaterial({
      map: glowTexture(), transparent: true, opacity: 0.55, depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const poleGeo = new THREE.CylinderGeometry(0.17, 0.3, 1, 8);
    const barGeo = new THREE.BoxGeometry(1, 0.16, 0.16);
    const aim = spec.aim || [0, 0, -32];
    const H = 10.5, LAMP = 4.6, BEAM = 20;

    for (const m of spec.masts || []) {
      if (blocked(obstacles, m.x, m.z, 0.7)) continue;
      const yaw = Math.atan2(aim[0] - m.x, aim[2] - m.z);        // lens (+Z) toward the yard
      const g = new THREE.Group();
      g.position.set(m.x, 0, m.z);
      g.rotation.y = yaw;
      const pole = new THREE.Mesh(poleGeo, steel);
      pole.scale.set(1, H, 1);
      pole.position.y = H / 2;
      g.add(pole);
      const bar = new THREE.Mesh(barGeo, steel);
      bar.scale.set(3.4, 1, 1);
      bar.position.y = H;
      g.add(bar);

      const beams = [];
      const pitch = 0.5;
      for (const dx of [-1.15, 0, 1.15]) {
        const lamp = prepared(lampSrc, mats);
        lamp.traverse((n) => { if (n.isMesh && /glass/i.test(n.material.name)) n.material = lens; });
        lamp.scale.setScalar(LAMP);
        lamp.rotation.order = 'YXZ';
        lamp.rotation.x = pitch;                                  // +Z tipped down at the yard
        lamp.position.set(dx, H + 0.55, 0.25);
        g.add(lamp);
        // beam cone: apex at the lens, opening toward +Z, same pitch
        const cone = new THREE.ConeGeometry(3.4, BEAM, 14, 1, true);
        cone.translate(0, -BEAM / 2, 0);
        // brightest at the lens, fading to nothing by the far end (additive: dark = clear)
        const pos = cone.attributes.position, col = new Float32Array(pos.count * 3);
        for (let i = 0; i < pos.count; i++) {
          const f = Math.pow(1 - Math.min(1, -pos.getY(i) / BEAM), 1.6);
          col[i * 3] = f; col[i * 3 + 1] = f * 0.94; col[i * 3 + 2] = f * 0.78;
        }
        cone.setAttribute('color', new THREE.BufferAttribute(col, 3));
        cone.rotateX(-Math.PI / 2);
        const mm = new THREE.Matrix4().compose(
          new THREE.Vector3(dx, H + 0.55, 0.25 + 0.6),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, 0, 0, 'YXZ')),
          new THREE.Vector3(1, 1, 1)
        );
        cone.applyMatrix4(mm);
        beams.push(cone);
      }
      flatten(g, scene, shootables);

      // one beam mesh per mast (three cones merged), in the mast's world frame
      const merged = mergeGeometries(beams);
      const beam = new THREE.Mesh(merged, beamMat);
      beam.position.copy(g.position);
      beam.rotation.y = yaw;
      beam.renderOrder = 4;
      beam.userData.dynamic = true;                              // transparent: keep out of static batches
      scene.add(beam);

      // pool of light where the beams land (≈ 11 m out along the aim)
      const out = H / Math.tan(pitch) * 0.62;
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(13, 13), poolMat);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(m.x + Math.sin(yaw) * out, 0.045, m.z + Math.cos(yaw) * out);
      pool.renderOrder = 3;
      pool.userData.dynamic = true;
      scene.add(pool);

      obstacles.push({ x: m.x, z: m.z, r: 0.45 });
      stats.masts++;
    }
  }
  return stats;
}
