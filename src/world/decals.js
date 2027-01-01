/**
 * Ground realism layer: (1) soft contact shadows where walls / props meet the
 * ground, (2) scattered decals — cracks, oil, tyre marks, wet patches, leaf
 * litter, paper, dust drifts, grime — that break up the repeating photo floor.
 *
 * Both are ONE merged mesh each (1 draw call, 1 material), built after every
 * obstacle exists. Placement uses its own deterministic hash RNG, so no other
 * system's random sequence is touched. Nothing here casts or receives shadows.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';

function rng(seed) {
  let t = seed >>> 0;
  return () => { t = (Math.imul(t, 1664525) + 1013904223) >>> 0; return t / 4294967296; };
}

/* ------------------------------------------------------------ contact shadows */
function shadowTexture() {
  const S = 64, c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d'), img = ctx.createImageData(S, S);
  const a = (t) => { const k = Math.min(1, t / 0.5); return k * k * (3 - 2 * k); };    // 0 at the outer edge, 1 at the wall line
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = (x + 0.5) / S, v = (y + 0.5) / S;
    const al = a(Math.min(u, 1 - u)) * a(Math.min(v, 1 - v));
    const i = (y * S + x) * 4;
    img.data[i] = 8; img.data[i + 1] = 8; img.data[i + 2] = 9; img.data[i + 3] = Math.round(al * 255);
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 3x3 nine-slice quad: outer ring fades out, the inner rect (under the object) stays dark */
function pushNineSlice(pos, uv, idx, x0, z0, x1, z1, m, y) {
  const xs = [x0 - m, x0, x1, x1 + m], zs = [z0 - m, z0, z1, z1 + m], us = [0, 0.5, 0.5, 1];
  const base = pos.length / 3;
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { pos.push(xs[i], y, zs[j]); uv.push(us[i], us[j]); }
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
    const a = base + j * 4 + i, b = a + 1, c = a + 4, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
}

export function buildContactShadows(scene, obstacles) {
  const pos = [], uv = [], idx = [];
  let n = 0;
  for (const o of obstacles) {
    let x0, z0, x1, z1;
    if (o.rect) [x0, z0, x1, z1] = o.rect;
    else if (o.r != null && o.x != null) { x0 = o.x - o.r * 0.8; x1 = o.x + o.r * 0.8; z0 = o.z - o.r * 0.8; z1 = o.z + o.r * 0.8; }
    else continue;
    if (x1 < x0) [x0, x1] = [x1, x0];
    if (z1 < z0) [z0, z1] = [z1, z0];
    const w = x1 - x0, d = z1 - z0;
    if (w > 160 || d > 160 || (w < 0.15 && d < 0.15)) continue;         // map-edge walls / degenerate
    const m = Math.min(1.5, 0.45 + Math.min(w, d) * 0.05 + Math.max(w, d) * 0.004);
    pushNineSlice(pos, uv, idx, x0, z0, x1, z1, m, 0.019);
    n++;
    if (n >= 1400) break;
  }
  if (!n) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const mat = new THREE.MeshBasicMaterial({
    map: shadowTexture(), transparent: true, opacity: 0.68, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  mesh.userData.dynamic = true;                 // keep it out of the static batching pass
  scene.add(mesh);
  return mesh;
}

/* ------------------------------------------------------------------- decals */
const CELL = 256, COLS = 4;
// kind -> atlas cell
const K = { crack1: 0, crack2: 1, crack3: 2, oil: 3, tyre: 4, wet: 5, leaves: 6, paper: 7, dust: 8, smear: 9, scorch: 10, patch: 11, crack4: 12, leaves2: 13, stain: 14, grit: 15 };

function atlas() {
  const S = CELL * COLS, c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const r = rng(90210);
  const cell = (k, fn) => { ctx.save(); ctx.translate((k % COLS) * CELL, Math.floor(k / COLS) * CELL); ctx.beginPath(); ctx.rect(0, 0, CELL, CELL); ctx.clip(); fn(); ctx.restore(); };
  const blot = (x, y, rad, rgb, al) => { const g = ctx.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, `rgba(${rgb},${al})`); g.addColorStop(1, `rgba(${rgb},0)`); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.fill(); };
  const crack = (x, y, ang, len, w, depth) => {
    const pts = [[x, y]]; let a = ang;
    for (let d = 0; d < len; d += 9 + r() * 9) {
      a += (r() - 0.5) * 0.95; x += Math.cos(a) * 11; y += Math.sin(a) * 11; pts.push([x, y]);
      if (depth < 2 && r() < 0.16) crack(x, y, a + (r() < 0.5 ? 1 : -1) * (0.5 + r() * 0.8), len * 0.5, w * 0.65, depth + 1);
    }
    for (const [col, lw, off] of [['rgba(120,116,108,0.24)', w + 2.6, 1.2], ['rgba(4,4,5,0.92)', w, 0]]) {
      ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath(); pts.forEach(([px, py], i) => (i ? ctx.lineTo(px + off, py + off) : ctx.moveTo(px + off, py + off))); ctx.stroke();
    }
  };
  for (const [k, n] of [[K.crack1, 1], [K.crack2, 2], [K.crack3, 3], [K.crack4, 1]]) cell(k, () => { for (let i = 0; i < n; i++) crack(CELL * (0.15 + r() * 0.2), CELL * (0.3 + r() * 0.4), (r() - 0.5) * 0.8, 230 + r() * 40, 2.6 + r() * 2.4, 0); });
  cell(K.oil, () => { for (let i = 0; i < 7; i++) blot(CELL / 2 + (r() - 0.5) * 70, CELL / 2 + (r() - 0.5) * 60, 30 + r() * 42, '10,10,12', 0.7 + r() * 0.3); blot(CELL / 2, CELL / 2, 44, '96,104,126', 0.30); for (let i = 0; i < 3; i++) blot(CELL / 2 + (r() - 0.5) * 50, CELL / 2 + (r() - 0.5) * 40, 16, '10,10,12', 0.85); });
  cell(K.tyre, () => { for (const off of [-34, 34]) { const g = ctx.createLinearGradient(0, 0, 0, CELL); g.addColorStop(0, 'rgba(6,6,7,0)'); g.addColorStop(0.2, 'rgba(6,6,7,0.5)'); g.addColorStop(0.8, 'rgba(6,6,7,0.5)'); g.addColorStop(1, 'rgba(6,6,7,0)'); ctx.fillStyle = g; for (let y = 0; y < CELL; y += 6) { const jx = Math.sin(y * 0.05 + off) * 3; ctx.globalAlpha = 0.5 + r() * 0.5; ctx.fillRect(CELL / 2 + off - 16 + jx, y, 28 + r() * 8, 6); } ctx.globalAlpha = 1; } });
  cell(K.wet, () => { for (let i = 0; i < 9; i++) blot(CELL / 2 + (r() - 0.5) * 90, CELL / 2 + (r() - 0.5) * 70, 40 + r() * 40, '22,27,32', 0.55); blot(CELL * 0.45, CELL * 0.42, 70, '150,172,188', 0.34); });
  const leafCell = (k, cols) => cell(k, () => { for (let i = 0; i < 70; i++) { const x = 20 + r() * 216, y = 20 + r() * 216, a = r() * 6.28, s = 5 + r() * 8; ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.fillStyle = cols[Math.floor(r() * cols.length)]; ctx.beginPath(); ctx.ellipse(0, 0, s, s * 0.45, 0, 0, 7); ctx.fill(); ctx.strokeStyle = 'rgba(30,22,10,0.5)'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(-s, 0); ctx.lineTo(s, 0); ctx.stroke(); ctx.restore(); } });
  leafCell(K.leaves, ['#6b5a2c', '#7d6a30', '#4e4a22', '#8a6d35', '#59401f']);
  leafCell(K.leaves2, ['#4a4f25', '#5e5a28', '#6f5b2e', '#3f3f1e']);
  cell(K.paper, () => {
    for (let i = 0; i < 5; i++) {
      const x = 30 + r() * 196, y = 30 + r() * 196, w = 7 + r() * 8, h = 5 + r() * 6;
      ctx.save(); ctx.translate(x, y); ctx.rotate(r() * 6.28);
      ctx.fillStyle = `rgba(${128 + r() * 34 | 0},${124 + r() * 32 | 0},${110 + r() * 28 | 0},0.78)`;
      ctx.beginPath();                                   // ragged torn corners, not a clean rectangle
      ctx.moveTo(-w + r() * 3, -h + r() * 3); ctx.lineTo(w - r() * 4, -h + r() * 2); ctx.lineTo(w - r() * 2, h - r() * 4); ctx.lineTo(-w + r() * 4, h - r() * 2);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(30,28,24,0.4)'; ctx.lineWidth = 0.8; ctx.stroke();
      ctx.restore();
    }
    for (let i = 0; i < 6; i++) { ctx.fillStyle = `rgba(${50 + r() * 70 | 0},${48 + r() * 60 | 0},${40 + r() * 50 | 0},0.8)`; ctx.fillRect(20 + r() * 216, 20 + r() * 216, 3 + r() * 5, 2 + r() * 4); }
  });
  cell(K.dust, () => { for (let i = 0; i < 12; i++) blot(CELL / 2 + (r() - 0.5) * 130, CELL / 2 + (r() - 0.5) * 80, 40 + r() * 50, '186,164,124', 0.55); });
  cell(K.smear, () => { for (let i = 0; i < 10; i++) blot(CELL / 2 + (r() - 0.5) * 150, CELL / 2 + (r() - 0.5) * 60, 30 + r() * 40, '40,32,24', 0.45); });
  cell(K.scorch, () => { for (let i = 0; i < 10; i++) blot(CELL / 2 + (r() - 0.5) * 80, CELL / 2 + (r() - 0.5) * 80, 40 + r() * 50, '6,5,5', 0.7); });
  cell(K.patch, () => { ctx.fillStyle = 'rgba(12,12,14,0.5)'; ctx.fillRect(40, 60, 176, 136); ctx.strokeStyle = 'rgba(4,4,5,0.8)'; ctx.lineWidth = 4; ctx.strokeRect(42, 62, 172, 132); ctx.strokeStyle = 'rgba(110,106,98,0.3)'; ctx.lineWidth = 2; ctx.strokeRect(47, 67, 162, 122); });
  cell(K.stain, () => { for (let i = 0; i < 14; i++) blot(CELL / 2 + (r() - 0.5) * 140, CELL / 2 + (r() - 0.5) * 110, 20 + r() * 35, '22,20,18', 0.32 + r() * 0.25); });
  cell(K.grit, () => { for (let i = 0; i < 260; i++) { const x = r() * CELL, y = r() * CELL, s = 1 + r() * 3.2, g = 70 + r() * 90; ctx.fillStyle = `rgba(${g | 0},${g * 0.95 | 0},${g * 0.85 | 0},${0.5 + r() * 0.4})`; ctx.beginPath(); ctx.arc(x, y, s, 0, 7); ctx.fill(); } });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// [kind, min size, max size, weight, aligned to the road, y-stack offset]
const KINDS = [
  [K.crack1, 1.4, 3.2, 10, false], [K.crack2, 1.6, 3.6, 9, false], [K.crack3, 1.8, 3.8, 6, false], [K.crack4, 1.6, 3.4, 6, false],
  [K.oil, 0.9, 2.0, 8, false], [K.tyre, 2.6, 6.0, 7, true], [K.wet, 1.6, 3.6, 7, false], [K.leaves, 1.4, 2.8, 8, false], [K.leaves2, 1.4, 2.8, 6, false],
  [K.paper, 1.0, 2.0, 3, false], [K.dust, 2.4, 5.4, 9, false], [K.smear, 1.6, 3.4, 6, true], [K.scorch, 1.2, 3.0, 2, false],
  [K.patch, 1.6, 3.4, 4, true], [K.stain, 1.2, 2.8, 5, false], [K.grit, 1.2, 2.6, 6, false]
];
const WSUM = KINDS.reduce((s, k) => s + k[3], 0);

function inObstacle(obstacles, x, z, pad) {
  for (const o of obstacles) {
    if (o.rect) { if (x > o.rect[0] - pad && x < o.rect[2] + pad && z > o.rect[1] - pad && z < o.rect[3] + pad) return true; }
    else if (o.r != null && o.x != null) { const dx = x - o.x, dz = z - o.z; if (dx * dx + dz * dz < (o.r + pad) * (o.r + pad)) return true; }
  }
  return false;
}

export function buildDecals(scene, obstacles, quality) {
  const mul = (CONFIG.quality?.grassMul?.[quality?.current] ?? 0.75);
  const total = Math.floor((CONFIG.decalCount ?? 1100) * mul);
  const roads = CONFIG.nav.roads, walk = CONFIG.nav.walk || [], B = CONFIG.nav.bounds;
  const r = rng(424242);
  const pos = [], uv = [], idx = [];
  const inv = 1 / COLS;
  let made = 0, tries = 0;
  while (made < total && tries < total * 6) {
    tries++;
    let x, z, ns = true, road = false;
    const roll = r();
    if (roll < 0.55 && roads.length) {
      const rd = roads[Math.floor(r() * roads.length)];
      x = rd.x0 + r() * (rd.x1 - rd.x0); z = rd.z0 + r() * (rd.z1 - rd.z0); ns = (rd.x1 - rd.x0) < (rd.z1 - rd.z0); road = true;
    } else if (roll < 0.8 && walk.length) {
      const w = walk[Math.floor(r() * walk.length)];
      x = w.x0 + r() * (w.x1 - w.x0); z = w.z0 + r() * (w.z1 - w.z0); ns = (w.x1 - w.x0) < (w.z1 - w.z0);
    } else {
      x = B.x0 + r() * (B.x1 - B.x0); z = B.z0 + r() * (B.z1 - B.z0);
    }
    let pick = r() * WSUM, kd = KINDS[0];
    for (const k of KINDS) { pick -= k[3]; if (pick <= 0) { kd = k; break; } }
    if (kd[0] === K.tyre && !road) continue;                                  // tyre marks only where cars drive
    const size = kd[1] + r() * (kd[2] - kd[1]);
    if (inObstacle(obstacles, x, z, size * 0.25)) continue;
    const rot = kd[4] ? (ns ? 0 : Math.PI / 2) + (r() - 0.5) * 0.12 : r() * Math.PI * 2;
    const c = Math.cos(rot), s = Math.sin(rot), h = size / 2;
    const col = kd[0] % COLS, row = Math.floor(kd[0] / COLS);
    const u0 = col * inv, u1 = u0 + inv, v1 = 1 - row * inv, v0 = v1 - inv;
    const y = 0.012 + (made % 7) * 0.0006;                                    // tiny stagger so overlapping decals don't z-fight
    const base = pos.length / 3;
    for (const [lx, lz, uu, vv] of [[-h, -h, u0, v1], [h, -h, u1, v1], [h, h, u1, v0], [-h, h, u0, v0]]) {
      pos.push(x + lx * c - lz * s, y, z + lx * s + lz * c); uv.push(uu, vv);
    }
    idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    made++;
  }
  if (!made) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    map: atlas(), transparent: true, depthWrite: false, roughness: 0.95, metalness: 0,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  mesh.userData.dynamic = true;
  scene.add(mesh);
  return mesh;
}
