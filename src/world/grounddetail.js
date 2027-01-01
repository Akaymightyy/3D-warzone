/**
 * Ground realism pass 2 — battlefield wear on top of the photo-PBR base
 * (Asphalt022 roads / Gravel025 dirt / Concrete047A yards, see ground.js).
 *
 * Additive decals only — the road network, nav rects, heights registry and
 * all gameplay geometry are untouched:
 *  - cracked / potholed asphalt patches on vehicle roads (irregular blobs)
 *  - dirt stains where building fronts meet the street (worn aprons)
 *  - dithered dirt transition fringes along road/yard boundaries
 *  - dirt stains + concrete pads mixed into military / industrial yards
 *
 * Everything is cutout (alphaTest, no alpha blending -> no sort issues),
 * merged into 3 draw calls, and placed from a local seeded RNG so the look
 * is deterministic per zone layout. vegetation.js's shared mulberry(505)
 * stream is never touched.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config.js';

/* ------------------------------------------------------------------ RNG */
function lcg(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664523) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/* --------------------------------------------------------------- canvas */
function canvasTex(size, draw, { srgb = true, repeat = false } = {}) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** erode the rim of a canvas with noisy bites -> organic cutout edges */
function erodeRim(ctx, size, rand, bites, shade) {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < bites; i++) {
    const a = rand() * Math.PI * 2;
    const r = size * (0.42 + rand() * 0.14);
    const x = size / 2 + Math.cos(a) * r;
    const y = size / 2 + Math.sin(a) * r;
    ctx.beginPath();
    ctx.ellipse(x, y, size * (0.05 + rand() * 0.11), size * (0.04 + rand() * 0.09), a, 0, Math.PI * 2);
    ctx.fillStyle = '#000';
    ctx.fill();
  }
  ctx.restore();
  void shade;
}

/** cracked potholed asphalt patch (dark repair material + spall chips) */
function patchTex() {
  return canvasTex(512, (ctx, S) => {
    const rand = lcg(4471);
    // body: layered repair asphalt — deliberately lighter than a hole so it
    // reads as old patching, letting the photo base show through
    for (let i = 0; i < 26; i++) {
      const a = rand() * Math.PI * 2, r = rand() * S * 0.30;
      const x = S / 2 + Math.cos(a) * r * 0.72, y = S / 2 + Math.sin(a) * r * 0.72;
      const rx = S * (0.10 + rand() * 0.16), ry = S * (0.07 + rand() * 0.12);
      const g = 34 + rand() * 26;
      ctx.fillStyle = `rgba(${g | 0},${(g + 3) | 0},${(g + 7) | 0},${0.42 + rand() * 0.28})`;
      ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rand() * 3, 0, Math.PI * 2); ctx.fill();
    }
    // pothole cores (small, dark but not black)
    for (let i = 0; i < 3; i++) {
      const a = rand() * Math.PI * 2, r = rand() * S * 0.20;
      ctx.fillStyle = 'rgba(16,17,19,0.72)';
      ctx.beginPath(); ctx.ellipse(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r, S * (0.04 + rand() * 0.05), S * (0.03 + rand() * 0.045), rand() * 3, 0, Math.PI * 2); ctx.fill();
    }
    // spall chips (lighter broken edges where the patch meets old asphalt)
    for (let i = 0; i < 60; i++) {
      const a = rand() * Math.PI * 2, r = S * (0.30 + rand() * 0.14);
      const x = S / 2 + Math.cos(a) * r, y = S / 2 + Math.sin(a) * r;
      ctx.fillStyle = `rgba(70,72,76,${0.5 + rand() * 0.4})`;
      ctx.beginPath(); ctx.ellipse(x, y, 2 + rand() * 6, 2 + rand() * 5, rand() * 3, 0, Math.PI * 2); ctx.fill();
    }
    // cracks radiating + branching
    ctx.strokeStyle = 'rgba(12,13,15,0.85)';
    for (let i = 0; i < 9; i++) {
      let x = S / 2 + (rand() - 0.5) * S * 0.36, y = S / 2 + (rand() - 0.5) * S * 0.36;
      const a0 = rand() * Math.PI * 2;
      ctx.lineWidth = 1 + rand() * 1.6;
      ctx.beginPath(); ctx.moveTo(x, y);
      let a = a0;
      for (let k = 0; k < 7; k++) {
        a += (rand() - 0.5) * 1.1;
        const len = S * (0.03 + rand() * 0.05);
        x += Math.cos(a) * len; y += Math.sin(a) * len;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // grain
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const img = ctx.getImageData(0, 0, S, S), d = img.data;
    let sd = 991;
    for (let k = 0; k < d.length; k += 4) {
      const a = d[k + 3];
      if (!a) continue;
      const n = ((sd = (Math.imul(sd, 1664523) + 1013904223) >>> 0) / 4294967296 - 0.5) * 22;
      d[k] = Math.max(0, Math.min(255, d[k] + n));
      d[k + 1] = Math.max(0, Math.min(255, d[k + 1] + n));
      d[k + 2] = Math.max(0, Math.min(255, d[k + 2] + n));
    }
    ctx.putImageData(img, 0, 0);
    erodeRim(ctx, S, lcg(3313), 34);
  });
}

/** dirt / mud stain (worn aprons, wash-out fringes, yard patches) */
function stainTex() {
  return canvasTex(512, (ctx, S) => {
    const rand = lcg(8123);
    for (let i = 0; i < 30; i++) {
      const a = rand() * Math.PI * 2, r = rand() * S * 0.32;
      const x = S / 2 + Math.cos(a) * r * 0.7, y = S / 2 + Math.sin(a) * r * 0.7;
      const g = 52 + rand() * 30;                       // dusty brown range
      ctx.fillStyle = `rgba(${(g + 14) | 0},${(g - 4) | 0},${(g - 22) | 0},${0.35 + rand() * 0.45})`;
      ctx.beginPath(); ctx.ellipse(x, y, S * (0.08 + rand() * 0.15), S * (0.06 + rand() * 0.12), rand() * 3, 0, Math.PI * 2); ctx.fill();
    }
    // dark wheel-track pairs through the stain
    ctx.strokeStyle = 'rgba(38,30,22,0.5)';
    for (let i = 0; i < 3; i++) {
      const y0 = S * (0.3 + rand() * 0.4), x0 = S * (0.15 + rand() * 0.2);
      const a = (rand() - 0.5) * 0.8;
      for (const off of [-14, 14]) {
        ctx.lineWidth = 7 + rand() * 5;
        ctx.beginPath();
        ctx.moveTo(x0, y0 + off);
        ctx.lineTo(x0 + Math.cos(a) * S * 0.6, y0 + off + Math.sin(a) * S * 0.6);
        ctx.stroke();
      }
    }
    erodeRim(ctx, S, lcg(5521), 40);
  });
}

/** pale concrete pad (compaction pads / spilt-cement patches in yards) */
function padTex() {
  return canvasTex(512, (ctx, S) => {
    const rand = lcg(6151);
    for (let i = 0; i < 22; i++) {
      const a = rand() * Math.PI * 2, r = rand() * S * 0.30;
      const x = S / 2 + Math.cos(a) * r * 0.7, y = S / 2 + Math.sin(a) * r * 0.7;
      const g = 118 + rand() * 30;
      ctx.fillStyle = `rgba(${g | 0},${(g - 2) | 0},${(g - 6) | 0},${0.4 + rand() * 0.4})`;
      ctx.beginPath(); ctx.ellipse(x, y, S * (0.09 + rand() * 0.15), S * (0.07 + rand() * 0.12), rand() * 3, 0, Math.PI * 2); ctx.fill();
    }
    // hairline cracks
    ctx.strokeStyle = 'rgba(70,70,72,0.7)';
    for (let i = 0; i < 6; i++) {
      let x = S / 2 + (rand() - 0.5) * S * 0.3, y = S / 2 + (rand() - 0.5) * S * 0.3;
      let a = rand() * Math.PI * 2;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let k = 0; k < 6; k++) {
        a += (rand() - 0.5) * 1.2;
        x += Math.cos(a) * S * 0.04; y += Math.sin(a) * S * 0.04;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    erodeRim(ctx, S, lcg(7789), 36);
  });
}

/* ------------------------------------------------------------- geometry */
/** irregular XZ blob (triangle fan, ~10 tris) with 0-1 UV across it */
function blobGeo(w, l, rand) {
  const n = 10;
  const pos = [0, 0, 0];
  const idx = [];
  const rr = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const j = 0.72 + rand() * 0.52;
    rr.push(j);
    pos.push(Math.cos(a) * w * 0.5 * j, 0, Math.sin(a) * l * 0.5 * j);
  }
  for (let i = 1; i <= n; i++) idx.push(0, i % n + 1, i);   // wound UP (+Y normal)
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(rr.flatMap((j, i) => {
    const a = (i / n) * Math.PI * 2;
    return [0.5 + Math.cos(a) * 0.48 * j, 0.5 + Math.sin(a) * 0.48 * j];
  }), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const decalMat = (map, rough = 0.92, name = 'gd') => new THREE.MeshStandardMaterial({
  map, roughness: rough, metalness: 0, transparent: false, alphaTest: 0.28,
  side: THREE.DoubleSide,
  polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  depthWrite: true, name,
});

/* ----------------------------------------------------------------- main */
export function buildGroundDetail(scene) {
  if (CONFIG.groundDetail === false) return;
  const roads = CONFIG.nav.roads;
  const walk = CONFIG.nav.walk;
  const theme = CONFIG.groundTheme;
  const rand = lcg(7321 + roads.length * 131 + (theme ? theme.length * 977 : 0));

  // spots a decal must not sit on (open ground where it would read wrong):
  const blocked = [];
  const block = (p, r) => { if (p) blocked.push([p[0], p[2] !== undefined ? p[2] : p[1], r]); };
  block(CONFIG.spawn.position, 8);
  block(CONFIG.truck?.position, 4.5);
  block(CONFIG.van?.position, 3.2);
  block(CONFIG.car?.position, 3.0);
  block(CONFIG.ferrari?.position, 3.0);
  (CONFIG.jeeps || []).forEach((j) => block(j.position, 2.8));
  (CONFIG.hmmwvSpots || []).forEach((h) => block(h.pos, 6.5));
  (CONFIG.relaySites || []).forEach((s) => block(s.position || [s.x, s.z], 7.5));
  (CONFIG.watchtowers || []).forEach((w) => block(w.position, 2.6));
  (CONFIG.sandbagWalls || []).forEach((w) => block(w.position, 2.2));
  const near = (x, z) => blocked.some(([bx, bz, br]) => (x - bx) * (x - bx) + (z - bz) * (z - bz) < br * br);

  const isRoadRect = (r) => roads.some((o) => o.x0 === r.x0 && o.x1 === r.x1 && o.z0 === r.z0 && o.z1 === r.z1);
  const inRect = (x, z, r, m = 0) => x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1 + m;

  const patchGeos = [], stainGeos = [], padGeos = [];
  const place = (list, x, z, w, l, ry, y) => {
    const g = blobGeo(w, l, rand);
    g.rotateY(ry);
    g.translate(x, y, z);
    list.push(g);
  };

  /* ---- 1. damaged road patches -------------------------------------- */
  // gate: only where ground.js actually paints asphalt (exact road rect in
  // walk, same isRoadRect contract) — otherwise the decal would sit on gravel
  const roadIsPainted = (r) => CONFIG.nav.walk.some((w) =>
    w.x0 === r.x0 && w.x1 === r.x1 && w.z0 === r.z0 && w.z1 === r.z1);
  let patches = 0;
  // military/industrial zones: gravel aprons visually cover the road rects
  // (ground.js paints yards over them), so asphalt patches would float on
  // gravel — those zones get mud/tire stains instead of tar patches.
  const muddy = theme === 'military' || theme === 'industrial';
  for (const r of roads) {
    if (!roadIsPainted(r)) continue;
    const ns = (r.x1 - r.x0) < (r.z1 - r.z0);
    const len = ns ? r.z1 - r.z0 : r.x1 - r.x0;
    const halfW = ns ? (r.x1 - r.x0) / 2 : (r.z1 - r.z0) / 2;
    const step = 21 + rand() * 9;
    for (let a = 9; a < len - 9 && patches < 12; a += step) {
      const lane = (rand() - 0.5) * halfW * 1.25;
      const x = ns ? (r.x0 + r.x1) / 2 + lane : r.x0 + a;
      const z = ns ? r.z0 + a : (r.z0 + r.z1) / 2 + lane;
      // keep clear of intersections, other roads and protected spots
      if (a < 7 || a > len - 7) continue;
      if (roads.some((o) => o !== r && inRect(x, z, o, 2.2))) continue;
      if (near(x, z)) continue;
      const w = Math.min(2.6 + rand() * 2.6, halfW * 2 - 1.4);
      place(muddy ? stainGeos : patchGeos, x, z, w, w * (0.7 + rand() * 0.5), rand() * Math.PI, 0.013 + patchGeos.length * 0.0002);
      patches++;
    }
  }

  /* ---- 2. dirt aprons at building fronts ----------------------------- */
  for (const b of CONFIG.buildings) {
    const rot = b.rotY || 0;
    // facade is local +X (or ±Z when facadeZ is set) — see buildings.js
    const fx = b.facadeZ === 1 ? Math.sin(rot) : b.facadeZ === -1 ? -Math.sin(rot) : Math.cos(rot);
    const fz = b.facadeZ === 1 ? Math.cos(rot) : b.facadeZ === -1 ? -Math.cos(rot) : -Math.sin(rot);
    const half = b.facadeZ ? b.d / 2 : b.w / 2;
    const px = b.x + fx * half, pz = b.z + fz * half;
    if (near(px, pz)) continue;
    let len = 2.2 + rand() * 2.4;
    // stop the apron before it runs onto a road (0.8 m short of the edge)
    for (const r of roads) {
      // ray from (px,pz) along (fx,fz) vs rect — cheap param check on both axes
      const tx = fx > 0 ? (r.x0 - px) / fx : fx < 0 ? (r.x1 - px) / fx : Infinity;
      const tz = fz > 0 ? (r.z0 - pz) / fz : fz < 0 ? (r.z1 - pz) / fz : Infinity;
      const t = Math.min(tx, tz);
      if (t > 0 && t < len) {
        const hx = px + fx * t, hz = pz + fz * t;
        if (inRect(hx, hz, r, 0)) len = Math.max(1.2, t - 0.8);
      }
    }
    // never push into another building
    const ex = px + fx * len, ez = pz + fz * len;
    if (CONFIG.buildings.some((o) => o !== b && Math.abs(ex - o.x) < o.w / 2 + 1.4 && Math.abs(ez - o.z) < o.d / 2 + 1.4)) continue;
    const w = Math.min(2.4 + rand() * 1.2, Math.max(1.8, (b.facadeZ ? b.w : b.d) * 0.42));
    place(stainGeos, px + fx * len * 0.45, pz + fz * len * 0.45, len * 1.35, w, Math.atan2(fx, fz), 0.0145);
    // a couple of foot-worn stains around the doorway itself
    if (rand() < 0.6) place(stainGeos, px + fx * 0.5, pz + fz * 0.5, 1.6 + rand(), 1.2 + rand() * 0.6, rand() * Math.PI, 0.015);
  }

  /* ---- 3. dithered transition fringes along road edges --------------- */
  const hasSidewalk = theme !== 'military' && theme !== 'industrial';
  for (const r of roads) {
    const ns = (r.x1 - r.x0) < (r.z1 - r.z0);
    const len = ns ? r.z1 - r.z0 : r.x1 - r.x0;
    const halfW = ns ? (r.x1 - r.x0) / 2 : (r.z1 - r.z0) / 2;
    for (const side of [-1, 1]) {
      for (let a = 4; a < len - 4;) {
        const seg = 2.0 + rand() * 4.6;                          // irregular dash length
        const gap = 4.5 + rand() * 7.5;                          // long organic gaps
        a += seg + gap;
        if (rand() < 0.22) continue;                             // some stretches stay clean
        const off = side * (halfW + (hasSidewalk ? 2.6 : 0) + 0.45 + (rand() - 0.5) * 0.5);
        const x = ns ? (r.x0 + r.x1) / 2 + off + (rand() - 0.5) * 0.4 : r.x0 + a - gap - seg / 2;
        const z = ns ? r.z0 + a - gap - seg / 2 : (r.z0 + r.z1) / 2 + off + (rand() - 0.5) * 0.4;
        if (roads.some((o) => o !== r && inRect(x, z, o, 2))) continue;
        if (near(x, z)) continue;
        place(stainGeos, x, z, ns ? 0.55 + rand() * 0.5 : seg, ns ? seg : 0.55 + rand() * 0.5, rand() * Math.PI, 0.0142);
      }
    }
  }

  /* ---- 4. yard patchwork: dirt stains + concrete pads ---------------- */
  const yards = walk.filter((r) => {
    if (isRoadRect(r)) return false;
    const w = r.x1 - r.x0, l = r.z1 - r.z0;
    return Math.min(w, l) > 4.2;                            // skip alleys
  });
  let mixed = 0;
  for (const r of yards) {
    const w = r.x1 - r.x0, l = r.z1 - r.z0;
    const n = Math.min(theme === 'military' || theme === 'industrial' ? 5 : 2, 12 - mixed);
    for (let i = 0; i < n && mixed < 12; i++) {
      const x = r.x0 + (0.2 + rand() * 0.6) * w;
      const z = r.z0 + (0.2 + rand() * 0.6) * l;
      if (CONFIG.buildings.some((b) => Math.abs(x - b.x) < b.w / 2 + 1 && Math.abs(z - b.z) < b.d / 2 + 1)) continue;
      if (near(x, z)) continue;
      const s = 2.6 + rand() * 3.4;
      if (theme === 'military' || theme === 'industrial') {
        // gravel yards get worn concrete pads + dirt stains (mixed surface)
        (rand() < 0.5 ? padGeos : stainGeos).push((() => { const g = blobGeo(s, s * (0.7 + rand() * 0.5), rand); g.rotateY(rand() * Math.PI); g.translate(x, 0.015, z); return g; })());
      } else {
        place(stainGeos, x, z, s, s * (0.7 + rand() * 0.5), rand() * Math.PI, 0.0148);
      }
      mixed++;
    }
  }

  const build = (geos, mat, shadow) => {
    if (!geos.length) return;
    const m = new THREE.Mesh(mergeGeometries(geos), mat);
    m.receiveShadow = shadow;
    scene.add(m);
  };
  build(patchGeos, decalMat(patchTex(), 0.9, 'gd_patch'), true);
  build(stainGeos, decalMat(stainTex(), 0.97, 'gd_stain'), true);
  build(padGeos, decalMat(padTex(), 0.85, 'gd_pad'), true);
}
