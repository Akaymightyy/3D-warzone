/**
 * Atmosphere around the burnt wrecks: scorched ground decals, charred debris,
 * a little smoke and a few floating embers. Everything is pooled / instanced
 * and sized by the quality tier so it stays cheap on phones.
 */
import * as THREE from 'three';
import { smokeTexture, scorchTexture } from './textures.js';

const SMOKE_PER_PLUME = [4, 6, 9];

function rng(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

export function buildWreckFx(scene, quality, wrecks) {
  const rand = rng(9157);
  const group = new THREE.Group();
  scene.add(group);

  /* ---- scorched ground: soft dark decal under every wreck */
  const scorchMat = new THREE.MeshBasicMaterial({
    map: scorchTexture(), transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, opacity: 0.95
  });
  const scorchGeo = new THREE.PlaneGeometry(1, 1);
  for (const w of wrecks) {
    const m = new THREE.Mesh(scorchGeo, scorchMat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = rand() * Math.PI * 2;
    const k = w.heavy ? 2.2 : 1.6;
    m.scale.set(w.length * k, w.length * k * 0.85, 1);
    m.position.set(w.x, 0.03, w.z);
    m.renderOrder = 2;
    group.add(m);
  }

  /* ---- charred debris: irregular chunks + torn metal sheets (instanced) */
  const chunkGeo = new THREE.IcosahedronGeometry(0.16, 0);
  const pos = chunkGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(i, pos.getX(i) * (0.7 + rand() * 0.7), pos.getY(i) * (0.5 + rand() * 0.6), pos.getZ(i) * (0.7 + rand() * 0.7));
  }
  chunkGeo.computeVertexNormals();
  const shape = new THREE.Shape();
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = 0.16 + rand() * 0.2;
    const x = Math.cos(a) * r * 1.4, y = Math.sin(a) * r;
    i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y);
  }
  const sheetGeo = new THREE.ShapeGeometry(shape);
  sheetGeo.rotateX(-Math.PI / 2);
  const charMat = new THREE.MeshStandardMaterial({ color: 0x1b1a18, roughness: 0.95, metalness: 0.1 });
  const sheetMat = new THREE.MeshStandardMaterial({ color: 0x2b2522, roughness: 0.8, metalness: 0.5, side: THREE.DoubleSide });

  const heavy = wrecks.filter((w) => w.heavy);
  const chunks = new THREE.InstancedMesh(chunkGeo, charMat, heavy.length * 16 + wrecks.length * 4);
  const sheets = new THREE.InstancedMesh(sheetGeo, sheetMat, heavy.length * 7 + wrecks.length * 2);
  let ci = 0, si = 0;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
  for (const w of wrecks) {
    const nc = w.heavy ? 20 : 4, ns = w.heavy ? 9 : 2;
    for (let i = 0; i < nc; i++) {
      const a = rand() * Math.PI * 2, d = w.length * 0.35 + rand() * w.length * 0.55;
      p.set(w.x + Math.cos(a) * d, 0.05, w.z + Math.sin(a) * d);
      e.set(rand() * 3, rand() * 6, rand() * 3); q.setFromEuler(e);
      const k = 0.5 + rand() * 1.1; s.set(k, k, k);
      chunks.setMatrixAt(ci++, m4.compose(p, q, s));
    }
    for (let i = 0; i < ns; i++) {
      const a = rand() * Math.PI * 2, d = w.length * 0.3 + rand() * w.length * 0.6;
      p.set(w.x + Math.cos(a) * d, 0.04 + rand() * 0.03, w.z + Math.sin(a) * d);
      e.set((rand() - 0.5) * 0.35, rand() * 6.28, (rand() - 0.5) * 0.35); q.setFromEuler(e);
      const k = 0.7 + rand() * 1.4; s.set(k, 1, k * (0.6 + rand() * 0.6));
      sheets.setMatrixAt(si++, m4.compose(p, q, s));
    }
  }
  chunks.count = ci; sheets.count = si;
  chunks.receiveShadow = sheets.receiveShadow = true;
  chunks.castShadow = false; sheets.castShadow = false;
  group.add(chunks, sheets);

  /* ---- smoke plumes (sprite pool) */
  const tex = smokeTexture();
  const per = SMOKE_PER_PLUME[Math.min(2, quality.current)];
  const plumes = [];
  for (const w of wrecks.filter((x) => x.smoke)) {
    const sprites = [];
    for (let i = 0; i < per; i++) {
      const mat = new THREE.SpriteMaterial({
        map: tex, color: 0x4a4c4f, transparent: true, opacity: 0, depthWrite: false,
        rotation: rand() * Math.PI * 2
      });
      const sp = new THREE.Sprite(mat);
      group.add(sp);
      sprites.push({ sp, t: i / per, drift: rand() * 6.28 });
    }
    plumes.push({ x: w.x, z: w.z, y: w.height || 1.0, sprites });
  }

  /* ---- embers (one Points object for every wreck) */
  const emberSrc = wrecks.filter((w) => w.ember);
  const PER_E = 9;
  const eCount = emberSrc.length * PER_E;
  let embers = null;
  const eData = [];
  if (eCount) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(eCount * 3), 3));
    embers = new THREE.Points(g, new THREE.PointsMaterial({
      color: 0xff7a24, size: 0.09, transparent: true, opacity: 0.9, depthWrite: false,
      blending: THREE.AdditiveBlending, sizeAttenuation: true
    }));
    embers.frustumCulled = false;
    group.add(embers);
    emberSrc.forEach((w) => {
      for (let i = 0; i < PER_E; i++) {
        eData.push({ w, t: rand(), sp: 0.5 + rand() * 0.9, ox: (rand() - 0.5) * w.length * 0.6, oz: (rand() - 0.5) * w.length * 0.4, ph: rand() * 6.28 });
      }
    });
  }

  function update(dt, t) {
    for (const pl of plumes) {
      for (const it of pl.sprites) {
        it.t += dt * 0.12;
        if (it.t > 1) it.t -= 1;
        const k = it.t;
        const sway = Math.sin(t * 0.5 + it.drift + k * 4) * (0.25 + k * 1.1);
        it.sp.position.set(pl.x + sway + k * 1.6, pl.y + k * 6.5, pl.z + sway * 0.5);
        const sc = 0.9 + k * 3.4;
        it.sp.scale.set(sc, sc, 1);
        it.sp.material.opacity = Math.sin(k * Math.PI) * 0.26;
        it.sp.material.rotation += dt * 0.1;
      }
    }
    if (embers) {
      const a = embers.geometry.attributes.position;
      for (let i = 0; i < eData.length; i++) {
        const d = eData[i];
        d.t += dt * 0.35 * d.sp;
        if (d.t > 1) d.t -= 1;
        a.setXYZ(i,
          d.w.x + d.ox + Math.sin(t * 1.3 + d.ph) * 0.25 * d.t,
          0.7 + d.t * 1.9 * d.sp,
          d.w.z + d.oz + Math.cos(t * 1.1 + d.ph) * 0.2 * d.t);
      }
      a.needsUpdate = true;
      embers.material.opacity = 0.65 + 0.3 * Math.sin(t * 9);
    }
  }
  return { update };
}
