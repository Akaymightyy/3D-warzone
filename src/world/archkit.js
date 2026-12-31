/**
 * ARCHKIT — architectural detailing kit for the zone polish pass.
 *
 * Real construction detail, not decoration stickers: window openings get
 * recessed glass + frames + sills + lintels, doors get frames and roller
 * shutters with ribs, facades get pilasters / trim bands / cladding
 * seams, roofs get parapet caps + plant (AC, vents, ducts, stacks,
 * antennas), walls get pipe runs with elbows/flanges/valves, steel gets
 * lattice trusses + ladders + cable trays.
 *
 * Design rules (performance + gameplay safety):
 *   - every builder produces plain static meshes tagged shootable so the
 *     existing mergeStatic() boot pass batches them into 32 m cells;
 *   - materials are cached and shared (few signatures = few batches);
 *   - NOTHING here registers obstacles or walkable surfaces — decorative
 *     detail can never block a door, a stair or a lane the horde
 *     pathfinds through;
 *   - small protrusions (pilasters, sills, caps) stay within ~0.3 m of
 *     the wall planes that already collide; bigger pieces (roof plant,
 *     signboards) sit above head height.
 *
 * Side convention (matches structures.js): N = min-z edge, S = max-z,
 * W = min-x, E = max-x. N/S walls run along X, E/W walls run along Z.
 */
import * as THREE from 'three';
import { pbr, normalFromAlbedo } from './pbr.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  concreteTexture, rustTexture, woodTexture
} from './textures.js';

/* runtime-loaded texture set from the supplied art pack */
const _loaded = new Map();
function loadTex(path, srgb = true) {
  if (!_loaded.has(path)) {
    const t = new THREE.TextureLoader().load(path);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    _loaded.set(path, t);
  }
  return _loaded.get(path);
}

/** dark room backdrop (T_dark_interior) for building cores seen through glass */
function darkInteriorTexture() { return loadTex('/textures/dark_interior.webp'); }

/** curtain atlas (T_Curtains): grey-on-black converted to alpha webp */
function curtainsTexture() { return loadTex('/textures/curtains.webp'); }
let _curtainRegion = null;
function curtainRegionTexture() {
  if (!_curtainRegion) {
    // top-right atlas cell: a single full-height curtain
    _curtainRegion = curtainsTexture().clone();
    _curtainRegion.offset.set(0.517, 0.550);
    _curtainRegion.repeat.set(0.455, 0.442);
    _curtainRegion.needsUpdate = true;
  }
  return _curtainRegion;
}

/* ------------------------------------------------------- texture gen */
const _tex = new Map();

function mulberry(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** distant skyline facade: window rows + floor bands, reads at range */
export function distantFacadeTexture(tint = '#a8a294', seed = 1) {
  const key = `distant_${tint}_${seed}`;
  if (_tex.has(key)) return _tex.get(key);
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  const rand = mulberry(seed);
  g.fillStyle = tint;
  g.fillRect(0, 0, 128, 128);
  // vertical pilaster striping
  for (let x = 0; x < 128; x += 32) {
    g.fillStyle = 'rgba(0,0,0,0.08)';
    g.fillRect(x + 26, 0, 6, 128);
  }
  // window rows (dark slots with faint reflections)
  for (let y = 10; y < 128; y += 18) {
    for (let x = 6; x < 122; x += 16) {
      const lit = rand();
      g.fillStyle = lit < 0.12 ? 'rgba(190,190,170,0.5)' : `rgba(28,32,38,${0.55 + rand() * 0.3})`;
      g.fillRect(x, y, 9, 10);
    }
    g.fillStyle = 'rgba(0,0,0,0.1)';
    g.fillRect(0, y + 12, 128, 2);
  }
  grime(g, 128, 128, rand, 8, '40,36,30', 0.22);
  const t = finishRepeat(c);
  _tex.set(key, t);
  return t;
}

/**
 * Hi-res curtain-wall / concrete office tower facade: 8x8 windows per tile with frames, mullions,
 * sky-reflecting glass, spandrel panels, floor slabs and grime streaks. Meant to be mapped in WORLD
 * size (see TOWER_TILE) so a window is ~3.2 x 3.8 m on every tower instead of stretching with it.
 * Row 0 of the canvas (top strip) is a solid parapet band that roofs sample.
 */
export const TOWER_TILE = { w: 25.6, h: 30.4 };   // metres covered by one texture tile
export function towerFacadeTexture(tint = '#8a929b', seed = 1, opts = {}) {
  const lit0 = opts.lit ?? 0.07, sky = opts.sky || '#7f93a4';
  const key = `tower_${tint}_${seed}_${lit0}_${sky}`;
  if (_tex.has(key)) return _tex.get(key);
  const S = 512, N = 8, cell = S / N;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  const rand = mulberry(seed + 11);
  g.fillStyle = tint; g.fillRect(0, 0, S, S);
  // subtle panel-to-panel tone variation
  for (let r = 0; r < N; r++) for (let k = 0; k < N; k++) {
    const v = (rand() - 0.5) * 0.10;
    g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
    g.fillRect(k * cell, r * cell, cell, cell);
  }
  for (let r = 1; r < N; r++) {                      // floor slab lines + shadow under them
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(0, r * cell - 2, S, 3);
    g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(0, r * cell + 1, S, 2);
  }
  for (let r = 1; r < N; r++) {
    for (let k = 0; k < N; k++) {
      const x = k * cell + 9, y = r * cell + 11, w = cell - 18, h = cell - 24;
      // recessed frame
      g.fillStyle = 'rgba(14,16,19,0.92)'; g.fillRect(x - 3, y - 3, w + 6, h + 6);
      // glass: sky reflection (bright top) fading to dark room
      const gl = g.createLinearGradient(0, y, 0, y + h);
      const lit = rand();
      if (lit < lit0) { gl.addColorStop(0, '#e6d29a'); gl.addColorStop(1, '#9a8550'); }          // lit office
      else if (lit < lit0 + 0.23) { gl.addColorStop(0, '#5f7488'); gl.addColorStop(0.55, '#34434f'); gl.addColorStop(1, '#161c22'); }
      else { gl.addColorStop(0, sky); gl.addColorStop(0.5, '#3c4c58'); gl.addColorStop(1, '#1b232a'); }
      g.fillStyle = gl; g.fillRect(x, y, w, h);
      // reveal depth: dark head shadow falling into the recess + lit sill lip
      const reveal = g.createLinearGradient(0, y - 3, 0, y + h * 0.34);
      reveal.addColorStop(0, 'rgba(6,8,10,0.78)');
      reveal.addColorStop(1, 'rgba(6,8,10,0)');
      g.fillStyle = reveal; g.fillRect(x - 3, y - 3, w + 6, h * 0.34 + 3);
      const sillGlow = g.createLinearGradient(0, y + h, 0, y + h + 3);
      sillGlow.addColorStop(0, 'rgba(236,232,222,0.34)');
      sillGlow.addColorStop(1, 'rgba(236,232,222,0)');
      g.fillStyle = sillGlow; g.fillRect(x - 3, y + h, w + 6, 3);
      // diagonal glare
      g.fillStyle = 'rgba(255,255,255,0.10)';
      g.beginPath(); g.moveTo(x, y + h); g.lineTo(x + w * 0.5, y); g.lineTo(x + w * 0.72, y); g.lineTo(x + w * 0.22, y + h); g.closePath(); g.fill();
      // mullion + transom
      g.fillStyle = 'rgba(14,16,19,0.85)';
      g.fillRect(x + w / 2 - 1, y, 2, h);
      if (rand() < 0.5) g.fillRect(x, y + h * 0.38, w, 2);
      // sill
      g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(x - 3, y + h + 3, w + 6, 2);
      // missing / blinded panes
      const m = rand();
      if (m < 0.06) { g.fillStyle = 'rgba(8,9,11,0.88)'; g.fillRect(x, y, w, h); }
      else if (m < 0.12) { g.fillStyle = 'rgba(190,180,160,0.55)'; g.fillRect(x, y, w, h * (0.3 + rand() * 0.5)); }
    }
  }
  // parapet band (roofs sample here)
  g.fillStyle = tint; g.fillRect(0, 0, S, cell - 14);
  g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, 0, S, cell - 14);
  // rain streaks
  for (let i = 0; i < 70; i++) {
    const x = rand() * S, y = cell + rand() * (S - cell), l = 30 + rand() * 120;
    const sg = g.createLinearGradient(0, y, 0, y + l);
    sg.addColorStop(0, 'rgba(25,22,18,0)'); sg.addColorStop(0.3, `rgba(25,22,18,${0.05 + rand() * 0.10})`); sg.addColorStop(1, 'rgba(25,22,18,0)');
    g.fillStyle = sg; g.fillRect(x, y, 2 + rand() * 4, l);
  }
  grime(g, S, S, rand, 14, '40,36,30', 0.16);
  const tex = finishRepeat(c);
  tex.anisotropy = 8;
  _tex.set(key, tex);
  return tex;
}

function finishRepeat(c) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  t.userData.canvas = c;   // kept for normalFromAlbedo() relief derivation
  return t;
}

function grime(ctx, w, h, rand, n, color, alphaMax) {
  for (let i = 0; i < n; i++) {
    const x = rand() * w, y = rand() * h;
    const r = 6 + rand() * 46;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const a = rand() * alphaMax;
    g.addColorStop(0, `rgba(${color},${a.toFixed(3)})`);
    g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
}

/** weathered Mediterranean plaster: tint wash, cracks, rain streaks, moss */
export function plasterTexture(tint = '#cfc4a8', seed = 1) {
  const key = `plaster_${tint}_${seed}`;
  if (_tex.has(key)) return _tex.get(key);
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  const rand = mulberry(seed);
  g.fillStyle = tint;
  g.fillRect(0, 0, 256, 256);
  // repaint patches + sun bleach
  for (let i = 0; i < 14; i++) {
    const x = rand() * 256, y = rand() * 256, r = 24 + rand() * 60;
    const rg = g.createRadialGradient(x, y, 0, x, y, r);
    const warm = rand() < 0.5;
    rg.addColorStop(0, warm ? `rgba(196,158,110,${0.10 + rand() * 0.14})` : `rgba(222,222,208,${0.10 + rand() * 0.14})`);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  // aggregate speckle
  for (let i = 0; i < 1600; i++) {
    const v = rand() * 46;
    g.fillStyle = `rgba(${v},${v},${v - 4},${(0.04 + rand() * 0.10).toFixed(2)})`;
    g.fillRect(rand() * 256, rand() * 256, 1 + rand() * 2, 1 + rand() * 2);
  }
  // hairline cracks
  g.strokeStyle = 'rgba(74,66,56,0.55)';
  for (let i = 0; i < 7; i++) {
    g.lineWidth = 0.6 + rand() * 1.1;
    g.beginPath();
    let x = rand() * 256, y = rand() * 256;
    g.moveTo(x, y);
    for (let s = 0; s < 4; s++) { x += (rand() - 0.5) * 56; y += (rand() - 0.5) * 56; g.lineTo(x, y); }
    g.stroke();
  }
  // rain drip streaks from the top edge
  for (let i = 0; i < 16; i++) {
    const x = rand() * 256;
    const lg = g.createLinearGradient(x, 0, x, 24 + rand() * 80);
    lg.addColorStop(0, `rgba(90,84,72,${0.16 + rand() * 0.16})`);
    lg.addColorStop(1, 'rgba(90,84,72,0)');
    g.fillStyle = lg;
    g.fillRect(x, 0, 1.2 + rand() * 2.2, 24 + rand() * 80);
  }
  // bottom splash / moss skirt + ground-in dirt band at the wall base
  for (let i = 0; i < 22; i++) {
    const x = rand() * 256, y = 210 + rand() * 46, r = 6 + rand() * 20;
    const rg = g.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, `rgba(${rand() < 0.6 ? '70,88,48' : '96,84,60'},${0.14 + rand() * 0.2})`);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  // rain-washed dirt rising from the base line (splash zone)
  const base = g.createLinearGradient(0, 256, 0, 196);
  base.addColorStop(0, 'rgba(58,52,42,0.30)');
  base.addColorStop(0.45, 'rgba(58,52,42,0.14)');
  base.addColorStop(1, 'rgba(58,52,42,0)');
  g.fillStyle = base;
  g.fillRect(0, 196, 256, 60);
  // rust streaks bleeding down from cracks and fastener points
  for (let i = 0; i < 9; i++) {
    const x = rand() * 256, y = 60 + rand() * 150;
    const lg = g.createLinearGradient(x, y, x, y + 26 + rand() * 60);
    lg.addColorStop(0, `rgba(${104 + (rand() * 44) | 0},52,20,${0.22 + rand() * 0.26})`);
    lg.addColorStop(1, 'rgba(104,52,20,0)');
    g.fillStyle = lg;
    g.fillRect(x, y, 1 + rand() * 2.4, 26 + rand() * 60);
  }
  grime(g, 256, 256, rand, 10, '52,48,40', 0.22);
  const t = finishRepeat(c);
  _tex.set(key, t);
  return t;
}

/** painted metal: panel seams, bolts, chips, rust streaks (cranes/doors) */
export function paintedMetalTexture(base = '#2c5d8e', seed = 1, seam = true) {
  const key = `pmetal_${base}_${seed}_${seam}`;
  if (_tex.has(key)) return _tex.get(key);
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  const rand = mulberry(seed);
  g.fillStyle = base;
  g.fillRect(0, 0, 256, 256);
  if (seam) {
    g.strokeStyle = 'rgba(14,20,26,0.5)';
    g.lineWidth = 2;
    g.strokeRect(6, 6, 244, 244);
    g.beginPath(); g.moveTo(128, 6); g.lineTo(128, 250); g.stroke();
    g.fillStyle = 'rgba(30,36,42,0.8)';
    for (let i = 0; i < 12; i++) {
      g.beginPath(); g.arc(128, 14 + i * 20, 2.2, 0, Math.PI * 2); g.fill();
    }
  }
  // vertical sun-fade sheeting bands
  for (let i = 0; i < 5; i++) {
    const x = rand() * 256, w = 30 + rand() * 60;
    g.fillStyle = `rgba(255,255,255,${0.04 + rand() * 0.06})`;
    g.fillRect(x, 0, w, 256);
  }
  // paint chips -> bare metal
  for (let i = 0; i < 30; i++) {
    const x = rand() * 256, y = rand() * 256, r = 1.6 + rand() * 7;
    g.fillStyle = `rgba(66,62,56,${0.4 + rand() * 0.4})`;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  // rust runs from seams
  for (let i = 0; i < 22; i++) {
    const x = rand() * 256, y = rand() * 128;
    g.strokeStyle = `rgba(${90 + (rand() * 50) | 0},42,16,${0.2 + rand() * 0.3})`;
    g.lineWidth = 1 + rand() * 2.4;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rand() - 0.5) * 8, y + 20 + rand() * 60); g.stroke();
  }
  for (let i = 0; i < 14; i++) {
    const x = rand() * 256, y = rand() * 256, r = 3 + rand() * 14;
    const rg = g.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, `rgba(${110 + (rand() * 40) | 0},${45 + (rand() * 20) | 0},18,${0.3 + rand() * 0.4})`);
    rg.addColorStop(1, 'rgba(90,40,15,0)');
    g.fillStyle = rg;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  grime(g, 256, 256, rand, 8, '24,22,18', 0.3);
  const t = finishRepeat(c);
  _tex.set(key, t);
  return t;
}

/** board-formed concrete: board marks, form-tie holes, rain streaks */
export function panelConcreteTexture(tint = '#9a948a', seed = 1) {
  const key = `pconc_${tint}_${seed}`;
  if (_tex.has(key)) return _tex.get(key);
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  const rand = mulberry(seed);
  g.fillStyle = tint;
  g.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    g.fillStyle = `rgba(${rand() < 0.5 ? '255,250,240' : '40,38,34'},${0.05 + rand() * 0.08})`;
    g.fillRect(0, y, 256, 32);
    g.fillStyle = 'rgba(56,52,46,0.35)';
    g.fillRect(0, y, 256, 1.4);
  }
  for (let i = 0; i < 40; i++) {
    const x = rand() * 256, y = Math.floor(rand() * 8) * 32 + rand() * 30;
    g.fillStyle = `rgba(${rand() < 0.5 ? '230,226,216' : '58,54,48'},${0.05 + rand() * 0.07})`;
    g.fillRect(x, y, 20 + rand() * 70, 2 + rand() * 4);
  }
  // form-tie holes on a grid
  for (let ty = 16; ty < 256; ty += 64) {
    for (let tx = 24; tx < 256; tx += 64) {
      g.fillStyle = 'rgba(44,42,38,0.75)';
      g.beginPath(); g.arc(tx + (rand() - 0.5) * 6, ty, 3, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(210,206,198,0.25)';
      g.beginPath(); g.arc(tx + 1.4, ty - 1.4, 1.6, 0, Math.PI * 2); g.fill();
    }
  }
  // streaks under the ties
  for (let i = 0; i < 18; i++) {
    const x = rand() * 256, y = rand() * 200;
    const lg = g.createLinearGradient(x, y, x, y + 30 + rand() * 50);
    lg.addColorStop(0, `rgba(60,58,52,${0.14 + rand() * 0.16})`);
    lg.addColorStop(1, 'rgba(60,58,52,0)');
    g.fillStyle = lg;
    g.fillRect(x, y, 1.4 + rand() * 2.4, 30 + rand() * 50);
  }
  grime(g, 256, 256, rand, 12, '48,44,38', 0.26);
  const t = finishRepeat(c);
  _tex.set(key, t);
  return t;
}

/** terracotta / concrete roof tiles */
export function tileRoofTexture(base = '#a3543c', seed = 1) {
  const key = `tile_${base}_${seed}`;
  if (_tex.has(key)) return _tex.get(key);
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  const rand = mulberry(seed);
  g.fillStyle = base;
  g.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 16) {
    for (let x = 0; x < 128; x += 16) {
      const v = (rand() - 0.5) * 30;
      g.fillStyle = `rgba(${v > 0 ? '255,220,190' : '40,16,10'},${Math.abs(v) / 110})`;
      g.beginPath();
      g.arc(x + 8, y + 8, 7.4, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(40,20,12,0.5)';
      g.lineWidth = 1.4;
      g.beginPath(); g.arc(x + 8, y + 8, 7.4, 0, Math.PI * 2); g.stroke();
    }
  }
  grime(g, 128, 128, rand, 8, '40,30,20', 0.3);
  const t = finishRepeat(c);
  _tex.set(key, t);
  return t;
}

/** corrugated sheet v2: regular ribs, seams + bolts, restrained rust runs */
export function corrugated2Texture(base = '#8f8a80', seed = 1) {
  const key = `corr2_${base}_${seed}`;
  if (_tex.has(key)) return _tex.get(key);
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  const rand = mulberry(seed);
  g.fillStyle = base;
  g.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 24) {
    g.fillStyle = 'rgba(255,255,250,0.13)';
    g.fillRect(x + 3, 0, 8, 256);
    g.fillStyle = 'rgba(18,18,18,0.18)';
    g.fillRect(x + 14, 0, 6, 256);
    g.fillStyle = 'rgba(255,255,250,0.07)';
    g.fillRect(x + 20, 0, 3, 256);
  }
  for (let y = 0; y < 256; y += 64) {
    g.fillStyle = 'rgba(20,20,20,0.4)';
    g.fillRect(0, y, 256, 2.4);
    g.fillStyle = 'rgba(30,30,30,0.8)';
    for (let x = 12; x < 256; x += 24) {
      g.beginPath(); g.arc(x, y + 6, 1.8, 0, Math.PI * 2); g.fill();
    }
  }
  for (let i = 0; i < 14; i++) {
    const x = rand() * 256, y = rand() * 64;
    g.strokeStyle = `rgba(${92 + (rand() * 44) | 0},40,16,${0.14 + rand() * 0.2})`;
    g.lineWidth = 1.2 + rand() * 2.4;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rand() - 0.5) * 6, y + 30 + rand() * 80); g.stroke();
  }
  grime(g, 256, 256, rand, 10, '34,30,24', 0.28);
  const t = finishRepeat(c);
  _tex.set(key, t);
  return t;
}

/* ----------------------------------------------------------- materials */
const _mats = new Map();
function mat(key, make) {
  if (!_mats.has(key)) _mats.set(key, make());
  return _mats.get(key);
}
const hex = (n) => '#' + (n | 0).toString(16).padStart(6, '0');

/** shared material palette, cached by key */
export const MATS = {
  glass: () => mat('glass', () => new THREE.MeshStandardMaterial({
    color: 0x131a20, roughness: 0.16, metalness: 0.7
  })),
  /** dark furnished room seen through the windows (supplied T_dark_interior) */
  darkCore: (tint) => mat('darkCore_' + (tint ?? 0), () => new THREE.MeshStandardMaterial({
    map: darkInteriorTexture(), color: tint ?? 0xffffff, roughness: 0.96
  })),
  /** hanging cloth curtain (supplied T_Curtains atlas) */
  curtain: () => mat('curtain', () => new THREE.MeshStandardMaterial({
    map: curtainRegionTexture(), color: 0xcfc9bd, roughness: 0.94,
    alphaTest: 0.45, side: THREE.DoubleSide
  })),
  glassLite: () => mat('glassLite', () => new THREE.MeshStandardMaterial({
    color: 0x31414c, roughness: 0.32, metalness: 0.45
  })),
  darkFrame: () => mat('darkFrame', () => new THREE.MeshStandardMaterial({
    color: 0x363a3e, roughness: 0.72, metalness: 0.3
  })),
  whiteFrame: () => mat('whiteFrame', () => new THREE.MeshStandardMaterial({
    color: 0xd9d2c2, roughness: 0.85
  })),
  steel: () => mat('steel', () => pbr(new THREE.MeshStandardMaterial({
    color: 0x9aa2a8, roughness: 0.55, metalness: 0.5
  }), 'wall', 2, 2)),
  galv: () => mat('galv', () => new THREE.MeshStandardMaterial({
    color: 0x8a9196, roughness: 0.58, metalness: 0.42
  })),
  rust: () => mat('rust', () => pbr(new THREE.MeshStandardMaterial({
    map: rustTexture('#8a5a30', 91), roughness: 0.85, metalness: 0.3
  }), 'wall', 2, 2)),
  oxide: () => mat('oxide', () => new THREE.MeshStandardMaterial({
    map: paintedMetalTexture('#7a3b2e', 12), roughness: 0.8, metalness: 0.3
  })),
  yellow: () => mat('yellow', () => new THREE.MeshStandardMaterial({
    map: paintedMetalTexture('#c99a2e', 14), roughness: 0.7, metalness: 0.25
  })),
  wood: () => mat('wood', () => pbr(new THREE.MeshStandardMaterial({
    map: woodTexture('#6a5136', 41), roughness: 0.9
  }), 'wall', 1, 1)),
  blackIron: () => mat('blackIron', () => new THREE.MeshStandardMaterial({
    color: 0x2a2c2e, roughness: 0.7, metalness: 0.45
  })),
  cable: () => mat('cable', () => new THREE.MeshStandardMaterial({
    color: 0x191a1c, roughness: 0.85
  })),
  insulator: () => mat('insulator', () => new THREE.MeshStandardMaterial({
    color: 0xc9c1b4, roughness: 0.35
  })),
  /** painted plant machine body (AC units, transformers, cabinets) */
  plant: (c) => mat('plant_' + c, () => new THREE.MeshStandardMaterial({
    map: paintedMetalTexture(hex(c), 31), roughness: 0.72, metalness: 0.25
  })),
  /** weathered plaster wall */
  plaster: (tint, seed) => mat(`plasterM_${tint}_${seed}`, () => pbr(new THREE.MeshStandardMaterial({
    map: plasterTexture(tint, seed), roughness: 0.94
  }), 'wall', 2, 2)),
  /** painted metal sheeting (cladding, doors) */
  pmetal: (c, seed) => mat(`pmetalM_${c}_${seed}`, () => {
    const t = paintedMetalTexture(hex(c), seed);
    const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.78, metalness: 0.22 });
    const n = normalFromAlbedo(t.userData.canvas, 1.1);
    n.repeat.copy(t.repeat);
    m.normalMap = n;
    m.normalScale = new THREE.Vector2(0.7, 0.7);
    m.needsUpdate = true;
    return m;
  }),
  /** board-formed concrete */
  pconc: (seed) => mat(`pconcM_${seed}`, () => pbr(new THREE.MeshStandardMaterial({
    map: panelConcreteTexture('#9d978c', seed), roughness: 0.95
  }), 'wall', 2, 2)),
  /** roof tiles */
  tile: (c, seed) => mat(`tileM_${c}_${seed}`, () => pbr(new THREE.MeshStandardMaterial({
    map: tileRoofTexture(hex(c), seed), roughness: 0.9
  }), 'roof', 3, 3, 0.5)),
  /** corrugated sheet v2 — Sobel relief from the rib canvas, real corrugation shading */
  corr2: (c, seed) => mat(`corr2M_${c}_${seed}`, () => {
    const t = corrugated2Texture(hex(c), seed);
    const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.85, metalness: 0.18 });
    const n = normalFromAlbedo(t.userData.canvas, 1.5);
    n.repeat.copy(t.repeat);
    m.normalMap = n;
    m.normalScale = new THREE.Vector2(0.85, 0.85);
    m.needsUpdate = true;
    return m;
  }),
  /** plain concrete with relief (global texture set) */
  concrete: (tint, seed) => mat(`concM_${tint}_${seed}`, () => pbr(new THREE.MeshStandardMaterial({
    map: concreteTexture(tint, seed), roughness: 0.95
  }), 'wall', 2, 2))
};

/* ------------------------------------------------------------- helpers */

/** outward normal sign for a facade side */
export function sideDir(side) {
  return side === 'S' ? [0, 1] : side === 'N' ? [0, -1] : side === 'E' ? [1, 0] : side === 'W' ? [-1, 0] : [0, 1];
}
/** true when the wall runs along X (N/S sides) */
export function alongX(side) { return side === 'N' || side === 'S'; }

/** static detail mesh; shootable+shadowed, never an obstacle */
export function detail(scene, shootables, geo, material, x, y, z, opts = {}) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  if (opts.rx) m.rotation.x = opts.rx;
  if (opts.ry) m.rotation.y = opts.ry;
  if (opts.rz) m.rotation.z = opts.rz;
  m.castShadow = opts.shadow !== false;
  m.receiveShadow = true;
  if (opts.shoot !== false) { m.userData.shootable = true; shootables.push(m); }
  scene.add(m);
  return m;
}

/** axis-aligned wall-box helper: [x0,z0,x1,z1] plan rect, y0..y1 */
export function wallBox(scene, shootables, x0, z0, x1, z1, y0, y1, material, opts = {}) {
  const w = Math.abs(x1 - x0), d = Math.abs(z1 - z0), h = Math.abs(y1 - y0);
  if (w < 0.02 || d < 0.02 || h < 0.02) return null;
  return detail(scene, shootables, new THREE.BoxGeometry(w, h, d), material,
    (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, opts);
}

/** merge already-translated geometries into ONE mesh (cheap draw) */
export function merged(scene, shootables, geos, material, opts = {}) {
  const g = mergeGeometries(geos);
  if (!g) return null;
  const m = new THREE.Mesh(g, material);
  m.castShadow = opts.shadow !== false;
  m.receiveShadow = true;
  if (opts.shoot !== false) { m.userData.shootable = true; shootables.push(m); }
  scene.add(m);
  return m;
}

/* ============================== WINDOW UNITS ========================== */

/**
 * Recessed window assembly on a facade side of rect [x0,z0,x1,z1],
 * centred at (cx, cz) on that wall line, pane centre height cy.
 * w = pane width along the wall, h = pane height.
 * Pure visual: frame + glass + sill + lintel + optional shutters.
 */
export function windowUnit(scene, shootables, side, cx, cy, cz, w, h, opts = {}) {
  const M = opts.mats || MATS;
  const frameMat = opts.frameMat || M.darkFrame();
  const glassMat = opts.glassMat || M.glass();
  const sillMat = opts.sillMat || M.pconc(opts.seed || 3);
  const ax = alongX(side);                 // wall runs along X?
  const [dx, dz] = sideDir(side);          // outward normal (sign only)
  const depth = opts.depth ?? 0.2;         // reveal depth into the wall
  const fw = 0.09;                         // frame bar thickness
  const geos = [];

  // pane dims: thin along the normal, w along the wall, h vertical
  const pane = new THREE.BoxGeometry(
    ax ? w - 0.16 : 0.05, h - 0.16, ax ? 0.05 : w - 0.16);
  pane.translate(cx - dx * depth * 0.55, cy, cz - dz * depth * 0.55);
  geos.push(pane);

  // frame: top/bottom bars (w long), side bars (h tall) at the wall face
  const tb = (yy) => {
    const g = new THREE.BoxGeometry(ax ? w : fw, fw, ax ? fw : w);
    g.translate(cx, yy, cz);
    geos.push(g);
  };
  tb(cy + h / 2 - fw / 2);
  tb(cy - h / 2 + fw / 2);
  for (const s of [-1, 1]) {
    const g = new THREE.BoxGeometry(ax ? fw : w, h, ax ? w : fw);
    g.translate(cx + (ax ? s * (w / 2 - fw / 2) : 0), cy, cz + (ax ? 0 : s * (w / 2 - fw / 2)));
    geos.push(g);
  }
  // centre mullion on wide panes
  if (w > 1.9) {
    const g = new THREE.BoxGeometry(ax ? 0.06 : w * 0.7, h - 0.18, ax ? w * 0.7 : 0.06);
    g.translate(cx, cy, cz);
    geos.push(g);
  }
  merged(scene, shootables, geos, frameMat, { shadow: false });

  // sill — protrudes outward, catches light (strong depth cue)
  const sill = new THREE.BoxGeometry(ax ? w + 0.26 : 0.3, 0.09, ax ? 0.3 : w + 0.26);
  sill.translate(cx + dx * 0.06, cy - h / 2 - 0.05, cz + dz * 0.06);
  detail(scene, shootables, sill, sillMat, 0, 0, 0, { shadow: false, shoot: false });

  // lintel band over the opening
  const lin = new THREE.BoxGeometry(ax ? w + 0.2 : 0.24, 0.12, ax ? 0.24 : w + 0.2);
  lin.translate(cx + dx * 0.04, cy + h / 2 + 0.06, cz + dz * 0.04);
  detail(scene, shootables, lin, sillMat, 0, 0, 0, { shadow: false, shoot: false });

  // faint reflection streak on the glass
  if (opts.streak !== false) {
    const st = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.8, h * 0.85),
      new THREE.MeshBasicMaterial({ color: 0x51667a, transparent: true, opacity: 0.15, depthWrite: false }));
    st.position.set(cx + dx * depth * 0.4, cy, cz + dz * depth * 0.4);
    st.rotation.y = side === 'S' ? 0 : side === 'N' ? Math.PI : side === 'E' ? Math.PI / 2 : -Math.PI / 2;
    scene.add(st);
  }

  // cloth curtain hanging inside the reveal, behind the glass
  if (opts.curtains) {
    const cq = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.92, h * 0.96), M.curtain());
    cq.position.set(cx - dx * depth * 0.2, cy, cz - dz * depth * 0.2);   // in front of the glass, inside the reveal
    cq.rotation.y = side === 'S' ? 0 : side === 'N' ? Math.PI : side === 'E' ? Math.PI / 2 : -Math.PI / 2;
    cq.castShadow = false;
    cq.receiveShadow = false;
    scene.add(cq);
  }

  // wooden shutters (Mediterranean) flanking the pane
  if (opts.shutters) {
    const shM = opts.shutterMat || M.wood();
    const sw = opts.shutterW ?? 0.42;
    for (const s of [-1, 1]) {
      const sh = new THREE.BoxGeometry(ax ? sw : 0.05, h * 0.94, ax ? 0.05 : sw);
      sh.translate(cx + (ax ? s * (w / 2 + sw / 2 + 0.04) : dx * 0.06), cy, cz + (ax ? dz * 0.06 : s * (w / 2 + sw / 2 + 0.04)));
      detail(scene, shootables, sh, shM, 0, 0, 0, { shadow: false, shoot: false });
    }
  }
  return null;
}

/**
 * Boarded window: rough plywood boards nailed across an opening.
 * `rand` (0..1 fn) optional for jitter.
 */
export function boardedWindow(scene, shootables, side, cx, cy, cz, w, h, opts = {}) {
  const M = opts.mats || MATS;
  const woodM = opts.boardMat || M.wood();
  const ax = alongX(side);
  const rand = opts.rand || Math.random;
  const geos = [];
  const n = opts.boards ?? 3;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const y = cy - h / 2 + h * t;
    const g = new THREE.BoxGeometry(ax ? w + 0.16 : 0.06, h / n - 0.045, ax ? 0.06 : w + 0.16);
    const j = (rand() - 0.5) * 0.16;
    if (ax) g.rotateZ((rand() - 0.5) * 0.24); else g.rotateX((rand() - 0.5) * 0.24);
    g.translate(cx + j * 0.5, y, cz + j * 0.5);
    geos.push(g);
  }
  return merged(scene, shootables, geos, woodM, { shadow: false });
}

/* =============================== DOORS ================================ */

/**
 * Roller-shutter hardware DRESSED ONTO an existing opening (the opening
 * itself stays clear for movement): open roll at the head, partial ribbed
 * skirt, guide rails, header box.
 */
export function rollerShutter(scene, shootables, side, cx, cz, w, headY, opts = {}) {
  const M = opts.mats || MATS;
  const rollMat = opts.rollMat || M.pmetal(0x6d7a72, 21);
  const ax = alongX(side);
  const [dx, dz] = sideDir(side);
  const inner = 0.2;                 // recessed into the reveal
  const geos = [];
  const r = Math.min(0.34, w * 0.14);
  // drawn-open roll across the top
  const roll = new THREE.CylinderGeometry(r, r, w - 0.06, 12);
  if (ax) roll.rotateZ(Math.PI / 2); else roll.rotateX(Math.PI / 2);
  roll.translate(cx, headY - r - 0.04, cz);
  geos.push(roll);
  // hanging skirt (top ~26% of the opening) with horizontal ribs
  const skirtH = headY * 0.26;
  const skirt = new THREE.BoxGeometry(ax ? w - 0.1 : 0.07, skirtH, ax ? 0.07 : w - 0.1);
  skirt.translate(cx - dx * inner, headY - skirtH / 2 - r - 0.08, cz - dz * inner);
  geos.push(skirt);
  for (let i = 0; i < 4; i++) {    // rib bars on the skirt
    const rib = new THREE.BoxGeometry(ax ? w - 0.16 : 0.1, 0.045, ax ? 0.1 : w - 0.16);
    rib.translate(cx - dx * (inner + 0.02), headY - r - 0.14 - i * (skirtH / 4.4), cz - dz * (inner + 0.02));
    geos.push(rib);
  }
  merged(scene, shootables, geos, rollMat);
  // guide rails
  for (const s of [-1, 1]) {
    const g = new THREE.BoxGeometry(ax ? 0.14 : 0.09, headY, ax ? 0.09 : 0.14);
    g.translate(cx + (ax ? s * (w / 2 + 0.09) : dx * (inner + 0.05)), headY / 2, cz + (ax ? dx * (inner + 0.05) : s * (w / 2 + 0.09)));
    detail(scene, shootables, g, M.darkFrame(), 0, 0, 0, { shadow: false });
  }
  // header box
  const hd = new THREE.BoxGeometry(ax ? w + 0.5 : 0.42, 0.42, ax ? 0.42 : w + 0.5);
  hd.translate(cx - dx * 0.17, headY + 0.22, cz - dz * 0.17);
  detail(scene, shootables, hd, M.pmetal(0x4e584f, 22), 0, 0, 0);
}

/**
 * Personnel door frame + steel panel + small canopy over an existing
 * doorway (opening stays open). open=false keeps the panel flat in the
 * frame (closed look); open=true swings it against the facade.
 */
export function doorFrame(scene, shootables, side, cx, cy, cz, w, h, opts = {}) {
  const M = opts.mats || MATS;
  const ax = alongX(side);
  const [dx, dz] = sideDir(side);
  const j = 0.1;
  const geos = [];
  for (const s of [-1, 1]) {
    const g = new THREE.BoxGeometry(ax ? j : 0.12, h, ax ? 0.12 : j);
    g.translate(cx + (ax ? s * (w / 2 + j / 2) : dx * 0.02), cy, cz + (ax ? dz * 0.02 : s * (w / 2 + j / 2)));
    geos.push(g);
  }
  const head = new THREE.BoxGeometry(ax ? w + j * 2 : 0.12, j, ax ? 0.12 : w + j * 2);
  head.translate(cx, cy + h / 2 + j / 2, cz);
  geos.push(head);
  merged(scene, shootables, geos, opts.frameMat || M.darkFrame(), { shadow: false });

  // hinged panel: pivot at one jamb, rotated toward the facade
  const grp = new THREE.Group();
  grp.position.set(cx, cy - h / 2, cz);
  if (ax) grp.position.x -= (w / 2) * (opts.swingSide ?? -1); else grp.position.z -= (w / 2) * (opts.swingSide ?? -1);
  const p = new THREE.Mesh(new THREE.BoxGeometry(ax ? w - 0.04 : 0.06, h - 0.06, ax ? 0.06 : w - 0.04),
    opts.panelMat || M.pmetal(0x5d6355, 23));
  p.position.set(ax ? (w / 2 - 0.02) : 0, h / 2, ax ? 0 : (w / 2 - 0.02));
  p.castShadow = true; p.receiveShadow = true; p.userData.shootable = true;
  grp.add(p);
  const baseYaw = ax ? 0 : Math.PI / 2;
  grp.rotation.y = baseYaw;
  if (opts.open !== false) grp.rotation.y = baseYaw + (opts.swing ?? 1.85) * (opts.swingSide ?? -1) * (ax ? 1 : -1);
  scene.add(grp);
  shootables.push(p);

  // canopy over the door
  const can = new THREE.BoxGeometry(ax ? w + 0.5 : 0.55, 0.05, ax ? 0.55 : w + 0.5);
  can.translate(cx + dx * 0.25, cy + h / 2 + 0.3, cz + dz * 0.25);
  detail(scene, shootables, can, opts.canopyMat || M.galv(), 0, 0, 0, { shadow: false });
}

/* ======================== FACADE ARTICULATION ========================= */

/** concrete pilasters protruding from a facade, evenly spread (no obstacles) */
export function pilasters(scene, shootables, side, rect, y0, y1, count, opts = {}) {
  const M = opts.mats || MATS;
  const m = opts.mat || M.pconc(opts.seed || 5);
  const [x0, z0, x1, z1] = rect;
  const L = alongX(side) ? x1 - x0 : z1 - z0;
  const pw = opts.w ?? 0.42, pd = opts.d ?? 0.2;
  const [dx, dz] = sideDir(side);
  const geos = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const a = (alongX(side) ? x0 : z0) + L * t;
    const cx = alongX(side) ? a : (side === 'E' ? x1 : x0) + dx * pd / 2;
    const cz = alongX(side) ? (side === 'S' ? z1 : z0) + dz * pd / 2 : a;
    const g = new THREE.BoxGeometry(alongX(side) ? pw : pd, y1 - y0, alongX(side) ? pd : pw);
    g.translate(cx, (y0 + y1) / 2, cz);
    geos.push(g);
    // capital band near the top
    const cap = new THREE.BoxGeometry(
      alongX(side) ? pw + 0.12 : pd + 0.08, 0.18, alongX(side) ? pd + 0.08 : pw + 0.12);
    cap.translate(cx, y1 - 0.09, cz);
    geos.push(cap);
    // plinth at the base
    const pl = new THREE.BoxGeometry(
      alongX(side) ? pw + 0.1 : pd + 0.06, 0.3, alongX(side) ? pd + 0.06 : pw + 0.1);
    pl.translate(cx, y0 + 0.15, cz);
    geos.push(pl);
  }
  return merged(scene, shootables, geos, m, { shadow: false });
}

/** horizontal trim band wrapping a building rect (slight outward set) */
export function trimBand(scene, shootables, rect, y, thickness, outset, material, opts = {}) {
  const [x0, z0, x1, z1] = rect;
  const o = outset;
  const geos = [];
  const mk = (ax0, az0, ax1, az1) => {
    const g = new THREE.BoxGeometry(Math.abs(ax1 - ax0), thickness, Math.abs(az1 - az0));
    g.translate((ax0 + ax1) / 2, y, (az0 + az1) / 2);
    geos.push(g);
  };
  mk(x0 - o, z0 - o, x1 + o, z0 + o);
  mk(x0 - o, z1 - o, x1 + o, z1 + o);
  mk(x0 - o, z0 + o, x0 + o, z1 - o);
  mk(x1 - o, z0 + o, x1 + o, z1 - o);
  return merged(scene, shootables, geos, material, opts);
}

/* ============================== ROOF PLANT ============================ */

/**
 * Roof dressing at roof height ry on rect x0..x1, z0..z1: parapet coping,
 * AC condensers, vent stacks, duct run, skylight, antenna/dish, hatch,
 * drains. Seeded → every roof reads differently.
 */
export function roofPack(scene, shootables, x0, z0, x1, z1, ry, opts = {}) {
  const M = opts.mats || MATS;
  const rand = mulberry(opts.seed || 7);
  const parH = opts.parH ?? 0.7;

  // parapet coping caps
  const g = [];
  const cap = (ax0, az0, ax1, az1) => {
    const cg = new THREE.BoxGeometry(Math.abs(ax1 - ax0), 0.1, Math.abs(az1 - az0));
    cg.translate((ax0 + ax1) / 2, ry + parH + 0.05, (az0 + az1) / 2);
    g.push(cg);
  };
  cap(x0 - 0.12, z0 - 0.12, x1 + 0.12, z0 + 0.02);
  cap(x0 - 0.12, z1 - 0.02, x1 + 0.12, z1 + 0.12);
  cap(x0 - 0.12, z0, x0 + 0.02, z1);
  cap(x1 - 0.02, z0, x1 + 0.12, z1);
  merged(scene, shootables, g, opts.capMat || M.pconc(opts.seed || 9), { shadow: false });

  // AC condensers with fan shrouds + pipe whips + pads
  const nAC = opts.ac ?? (1 + Math.floor(rand() * 2.4));
  for (let i = 0; i < nAC; i++) {
    const ax = x0 + 0.9 + rand() * Math.max(0.6, (x1 - x0) - 1.8);
    const az = z0 + 0.9 + rand() * Math.max(0.6, (z1 - z0) - 1.8);
    const w = 0.78 + rand() * 0.3, h = 0.62 + rand() * 0.3;
    const body = detail(scene, shootables, new THREE.BoxGeometry(w, h, w * 0.5), M.plant(0xb8bcc0), ax, ry + parH + h / 2 + 0.08, az);
    const sh = new THREE.CylinderGeometry(w * 0.34, w * 0.34, 0.1, 14);
    detail(scene, shootables, sh, M.plant(0x9aa0a4), ax, ry + parH + h + 0.14, az, { shadow: false });
    const pw = new THREE.CylinderGeometry(0.035, 0.035, 0.5, 6);
    detail(scene, shootables, pw, M.galv(), ax + w * 0.3, ry + parH + 0.3, az + w * 0.2, { shadow: false });
    for (const [ddx, ddz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const pad = new THREE.BoxGeometry(0.09, 0.08, 0.09);
      detail(scene, shootables, pad, M.blackIron(), ax + ddx * w * 0.34, ry + parH + 0.04, az + ddz * w * 0.17, { shadow: false, shoot: false });
    }
    body.castShadow = true;
  }

  // vent stacks with rain caps
  const nV = opts.vents ?? (2 + Math.floor(rand() * 3.2));
  for (let i = 0; i < nV; i++) {
    const vx = x0 + 0.7 + rand() * Math.max(0.4, (x1 - x0) - 1.4);
    const vz = z0 + 0.7 + rand() * Math.max(0.4, (z1 - z0) - 1.4);
    const h = 0.7 + rand() * 0.9;
    const r = 0.09 + rand() * 0.1;
    detail(scene, shootables, new THREE.CylinderGeometry(r, r, h, 8), M.galv(), vx, ry + parH + h / 2, vz);
    detail(scene, shootables, new THREE.CylinderGeometry(r * 1.7, r * 1.7, 0.06, 8), M.plant(0x9aa0a4), vx, ry + parH + h + 0.03, vz, { shadow: false });
  }

  // duct run along one edge with brackets
  if (opts.duct !== false && rand() < 0.75) {
    const dz = z0 + 0.55;
    const dx0 = x0 + 1.0, dx1 = x1 - 1.0;
    if (dx1 - dx0 > 1.5) {
      const dh = 0.34 + rand() * 0.2;
      const dw = 0.5 + rand() * 0.2;
      detail(scene, shootables, new THREE.BoxGeometry(dx1 - dx0, dh, dw), M.galv(), (dx0 + dx1) / 2, ry + parH + 0.5, dz);
      for (let bx = dx0 + 0.8; bx < dx1; bx += 1.9) {
        detail(scene, shootables, new THREE.BoxGeometry(0.06, 0.36, dw + 0.1), M.blackIron(), bx, ry + parH + 0.14, dz, { shadow: false, shoot: false });
      }
    }
  }

  // glazed skylight for big roofs
  if (opts.skylight && (x1 - x0) > 7 && (z1 - z0) > 6) {
    const sw = Math.min(2.4, (x1 - x0) * 0.22);
    const sx = (x0 + x1) / 2, sz = (z0 + z1) / 2;
    detail(scene, shootables, new THREE.BoxGeometry(sw, 0.3, sw * 0.8), M.pconc(11), sx, ry + parH + 0.15, sz);
    detail(scene, shootables, new THREE.BoxGeometry(sw - 0.2, 0.26, sw * 0.8 - 0.2), M.glassLite(), sx, ry + parH + 0.42, sz, { shadow: false });
    for (const s of [-1, 1]) {
      const b2 = new THREE.BoxGeometry(sw, 0.05, 0.05);
      detail(scene, shootables, b2, M.darkFrame(), sx, ry + parH + 0.56, sz + s * (sw * 0.4 - 0.1), { shadow: false, shoot: false });
    }
  }

  // antenna mast + optional dish
  if (opts.antenna !== false && rand() < 0.8) {
    const ax = x1 - 0.8, az = z1 - 0.8;
    const ah = 1.6 + rand() * 1.8;
    detail(scene, shootables, new THREE.CylinderGeometry(0.035, 0.05, ah, 6), M.galv(), ax, ry + parH + ah / 2, az);
    for (const s of [-1, 1]) {
      const arm = new THREE.BoxGeometry(0.05, 0.05, 0.7);
      detail(scene, shootables, arm, M.galv(), ax, ry + parH + ah * (0.6 + s * 0.14), az, { shadow: false, shoot: false });
    }
    if (rand() < 0.5) {
      const dish = new THREE.SphereGeometry(0.34, 12, 8, 0, Math.PI * 2, 0, Math.PI / 3);
      const dm = detail(scene, shootables, dish, M.plant(0xd6d2c8), ax + 0.15, ry + parH + ah * 0.8, az, { shadow: false });
      dm.rotation.set(-Math.PI / 2.4, rand() * Math.PI, 0);
    }
  }

  // roof hatch with open lid
  if (opts.hatch !== false) {
    const hx = x0 + 0.85, hz = z1 - 0.85;
    detail(scene, shootables, new THREE.BoxGeometry(1.0, 0.5, 0.9), M.pmetal(0x5d6355, 17), hx, ry + parH + 0.25, hz);
    const lid = new THREE.BoxGeometry(0.9, 0.06, 0.8);
    detail(scene, shootables, lid, M.pmetal(0x6d7a72, 18), hx - 0.38, ry + parH + 0.58, hz, { rz: -0.9, shadow: false });
  }

  // roof drains
  for (const [sx, sz] of [[x0 + 0.5, z0 + 0.5], [x1 - 0.5, z0 + 0.5], [x0 + 0.5, z1 - 0.5], [x1 - 0.5, z1 - 0.5]]) {
    if (rand() < 0.6) {
      detail(scene, shootables, new THREE.BoxGeometry(0.3, 0.05, 0.3), M.blackIron(), sx, ry + 0.03, sz, { shadow: false, shoot: false });
    }
  }
}

/* ============================== PIPE RUNS ============================= */

/**
 * Pipe run along a polyline (axis-aligned recommended): cylinders +
 * elbow spheres + flange rings. opts.wallDir = [sx, sz] pushes wall
 * brackets/studs toward the wall on straight segments.
 */
export function pipeRun(scene, shootables, points, r, material, opts = {}) {
  const geos = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, ay, az] = points[i], [bx, by, bz] = points[i + 1];
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.05) continue;
    const cyl = new THREE.CylinderGeometry(r, r, len, 10);
    const q = new THREE.Quaternion().setFromUnitVectors(up, new THREE.Vector3(dx, dy, dz).normalize());
    const m4 = new THREE.Matrix4().compose(
      new THREE.Vector3((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), q, new THREE.Vector3(1, 1, 1));
    cyl.applyMatrix4(m4);
    geos.push(cyl);
    if (i > 0) {
      const sp = new THREE.SphereGeometry(r * 1.12, 10, 8);
      sp.translate(ax, ay, az);
      geos.push(sp);
    }
    if (opts.flanges !== false && i % 2 === 0) {
      const t = 0.4;
      const fl = new THREE.CylinderGeometry(r * 1.5, r * 1.5, r * 0.5, 10);
      const m42 = new THREE.Matrix4().compose(
        new THREE.Vector3(ax + dx * t, ay + dy * t, az + dz * t), q, new THREE.Vector3(1, 1, 1));
      fl.applyMatrix4(m42);
      geos.push(fl);
    }
  }
  merged(scene, shootables, geos, material, { shadow: opts.shadow !== false });
  // brackets: studs + plates toward the wall
  if (opts.wallDir) {
    const [sx, sz] = opts.wallDir;
    const step = opts.bracketStep ?? 5;
    for (let i = 0; i < points.length - 1; i++) {
      const [ax, ay, az] = points[i], [bx, by, bz] = points[i + 1];
      const dx = bx - ax, dy = by - ay, dz = bz - az;
      const len = Math.hypot(dx, dy, dz);
      const n = Math.max(1, Math.round(len / step));
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const px = ax + dx * t, py = ay + dy * t, pz = az + dz * t;
        const stud = new THREE.BoxGeometry(
          Math.abs(sx) * (r + 0.2) || 0.07, 0.07, Math.abs(sz) * (r + 0.2) || 0.07);
        stud.translate(px + sx * (r / 2 + 0.06), py, pz + sz * (r / 2 + 0.06));
        detail(scene, shootables, stud, MATS.blackIron(), 0, 0, 0, { shadow: false, shoot: false });
        const plate = new THREE.BoxGeometry(
          Math.abs(sx) * 0.3 || 0.1, 0.12, Math.abs(sz) * 0.3 || 0.1);
        plate.translate(px + sx * (r + 0.14), py, pz + sz * (r + 0.14));
        detail(scene, shootables, plate, MATS.blackIron(), 0, 0, 0, { shadow: false, shoot: false });
      }
    }
  }
}

/** valve body + stem + handwheel on a pipe */
export function pipeValve(scene, shootables, x, y, z, r, material) {
  const M = MATS;
  detail(scene, shootables, new THREE.BoxGeometry(r * 2.6, r * 2.2, r * 2.6), material, x, y, z, { shadow: false });
  detail(scene, shootables, new THREE.CylinderGeometry(r * 0.3, r * 0.3, r * 1.6, 8), M.galv(), x, y + r * 1.6, z, { shadow: false, shoot: false });
  const wheel = new THREE.TorusGeometry(r * 0.9, r * 0.16, 8, 16);
  detail(scene, shootables, wheel, M.oxide(), x, y + r * 2.4, z, { rx: Math.PI / 2, shadow: false, shoot: false });
}

/** vertical access ladder: stringers + rungs + stand-offs (visual) */
export function ladder(scene, shootables, x, y0, y1, z, facingDeg, opts = {}) {
  const m = opts.mat || MATS.galv();
  const wdt = opts.w ?? 0.44;
  const geos = [];
  for (const s of [-1, 1]) {
    const st = new THREE.BoxGeometry(0.06, y1 - y0, 0.06);
    st.translate(s * wdt / 2, (y0 + y1) / 2, 0);
    geos.push(st);
  }
  const n = Math.max(2, Math.round((y1 - y0) / 0.3));
  for (let i = 0; i <= n; i++) {
    const y = y0 + ((y1 - y0) * i) / n;
    const rung = new THREE.BoxGeometry(wdt, 0.035, 0.035);
    rung.translate(0, y, 0);
    geos.push(rung);
  }
  const g = mergeGeometries(geos);
  const grp = new THREE.Group();
  grp.position.set(x, 0, z);
  grp.rotation.y = facingDeg * Math.PI / 180;
  const mesh = new THREE.Mesh(g, m);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.shootable = true;
  grp.add(mesh);
  for (const by of [Math.min(y0 + 1, y1 - 0.8), (y0 + y1) / 2, y1 - 0.5]) {
    const br = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.26), m);
    br.position.set(0, by, 0.16);
    grp.add(br);
  }
  scene.add(grp);
  shootables.push(mesh);
  return grp;
}

/* ============================== STEELWORK ============================= */

/**
 * Lattice truss between two points: 4 chords + zig-zag diagonals +
 * vertical posts. Depth w (vertical), width ww (side-to-side).
 */
export function truss(scene, shootables, ax, ay, az, bx, by, bz, material, opts = {}) {
  const w = opts.w ?? 0.9;
  const ww = opts.ww ?? 0.32;
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.3) return null;
  const panels = Math.max(2, Math.round(len / (opts.panel ?? 1.7)));
  const dir = new THREE.Vector3(dx, dy, dz).normalize();
  const up = opts.up || new THREE.Vector3(0, 1, 0);
  const sideV = new THREE.Vector3().crossVectors(dir, up).normalize();
  const geos = [];
  // 4 chords
  for (const s1 of [-1, 1]) {
    for (const s2 of [-1, 1]) {
      const ox = sideV.x * s2 * ww / 2, oz = sideV.z * s2 * ww / 2;
      const a2 = [ax + ox, ay + s1 * w / 2, az + oz];
      const b2 = [bx + ox, by + s1 * w / 2, bz + oz];
      const g = new THREE.BoxGeometry(
        Math.abs(b2[0] - a2[0]) || ww * 0.7,
        Math.abs(b2[1] - a2[1]) || ww * 0.7,
        Math.abs(b2[2] - a2[2]) || ww * 0.7);
      g.translate((a2[0] + b2[0]) / 2, (a2[1] + b2[1]) / 2, (a2[2] + b2[2]) / 2);
      geos.push(g);
    }
  }
  // diagonals + posts in both planes
  for (const s2 of [-1, 1]) {
    const ox = sideV.x * s2 * ww / 2, oz = sideV.z * s2 * ww / 2;
    for (let i = 0; i < panels; i++) {
      const t0 = i / panels, t1 = (i + 1) / panels;
      const p0 = [ax + dx * t0 + ox, az + dz * t0 + oz];
      const p1 = [ax + dx * t1 + ox, az + dz * t1 + oz];
      const y0 = ay + dy * t0, y1 = ay + dy * t1;
      const s = i % 2 === 0 ? 1 : -1;
      const a3 = new THREE.Vector3(p0[0], y0 - s * w / 2, p0[1]);
      const b3 = new THREE.Vector3(p1[0], y1 + s * w / 2, p1[1]);
      const seg = b3.clone().sub(a3);
      const cyl = new THREE.CylinderGeometry(0.045, 0.045, seg.length(), 6);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), seg.clone().normalize());
      const m4 = new THREE.Matrix4().compose(a3.clone().add(b3).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
      cyl.applyMatrix4(m4);
      geos.push(cyl);
      const vpost = new THREE.CylinderGeometry(0.04, 0.04, w, 6);
      vpost.translate(p1[0], y1, p1[1]);
      geos.push(vpost);
    }
  }
  return merged(scene, shootables, geos, material, opts);
}

/** cable tray run (U-channel) with support posts + cables */
export function cableTray(scene, shootables, points, y, opts = {}) {
  const M = MATS;
  const m = opts.mat || M.galv();
  const wdt = opts.w ?? 0.32;
  const geos = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i], [bx, bz] = points[i + 1];
    const dx = bx - ax, dz = bz - az;
    const alongX2 = Math.abs(dx) >= Math.abs(dz);
    const len = Math.hypot(dx, dz);
    if (len < 0.1) continue;
    const bottom = new THREE.BoxGeometry(alongX2 ? len : wdt, 0.04, alongX2 ? wdt : len);
    bottom.translate((ax + bx) / 2, y, (az + bz) / 2);
    geos.push(bottom);
    for (const s of [-1, 1]) {
      const rail = new THREE.BoxGeometry(alongX2 ? len : 0.03, 0.09, alongX2 ? 0.03 : len);
      rail.translate((ax + bx) / 2 + (alongX2 ? 0 : s * wdt / 2), y + 0.06, (az + bz) / 2 + (alongX2 ? s * wdt / 2 : 0));
      geos.push(rail);
    }
  }
  merged(scene, shootables, geos, m, { shadow: false });
  if (opts.posts !== false) {
    for (let i = 0; i < points.length - 1; i++) {
      const [ax, az] = points[i], [bx, bz] = points[i + 1];
      const dx = bx - ax, dz = bz - az;
      const len = Math.hypot(dx, dz);
      const n = Math.max(1, Math.round(len / 4));
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const px = ax + dx * t, pz = az + dz * t;
        detail(scene, shootables, new THREE.CylinderGeometry(0.05, 0.06, y, 6), m, px, y / 2, pz, { shadow: false });
        const seg = Math.hypot(dx, dz) / n;
        const alongX2 = Math.abs(dx) >= Math.abs(dz);
        const cab = new THREE.BoxGeometry(alongX2 ? seg : 0.05, 0.05, alongX2 ? 0.05 : seg);
        cab.translate(px, y + 0.1, pz);
        detail(scene, shootables, cab, M.cable(), 0, 0, 0, { shadow: false, shoot: false });
      }
    }
  }
}

/* ============================ SIGNAGE / DECALS ======================== */

/** painted text panel (signboards, unit numbers) — honest canvas text */
export function signPanel(scene, shootables, text, sub, w, h, x, y, z, ry, opts = {}) {
  const tex = canvasTex(512, 128, (c, cw, ch) => {
    c.clearRect(0, 0, cw, ch);
    if (opts.bg) { c.fillStyle = opts.bg; c.fillRect(0, 0, cw, ch); }
    c.font = `bold ${opts.size ?? 64}px Arial`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = opts.color ?? '#e8e4d2';
    c.fillText(text, cw / 2, sub ? ch / 2 - 18 : ch / 2);
    if (sub) {
      c.font = `bold ${opts.subSize ?? 30}px Arial`;
      c.fillStyle = opts.subColor ?? '#c9a227';
      c.fillText(sub, cw / 2, ch / 2 + 34);
    }
    const rand = mulberry(5);
    for (let i = 0; i < 26; i++) {
      c.fillStyle = `rgba(60,50,40,${0.12 + rand() * 0.2})`;
      c.fillRect(rand() * cw, rand() * ch, 1 + rand() * 4, 1 + rand() * 3);
    }
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({ map: tex, transparent: !opts.bg, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -1 }));
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.castShadow = false;
  m.receiveShadow = false;
  if (opts.shoot !== false) { m.userData.shootable = true; shootables.push(m); }
  scene.add(m);
  return m;
}

/** hazard stripe strip (diagonal yellow/black) as a decal quad */
export function hazardStrip(scene, x, y, z, w, d, ry = 0, vertical = false) {
  const tex = canvasTex(128, 32, (c, cw, ch) => {
    c.fillStyle = '#c9a227';
    c.fillRect(0, 0, cw, ch);
    c.fillStyle = '#1c1c1e';
    for (let i = -ch; i < cw; i += 24) {
      c.beginPath();
      c.moveTo(i, ch); c.lineTo(i + ch, 0); c.lineTo(i + ch + 10, 0); c.lineTo(i + 10, ch);
      c.closePath(); c.fill();
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(Math.max(1, Math.round(w / 1.2)), 1);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 }));
  if (vertical) {
    m.position.set(x, y, z);
    m.rotation.y = ry;
  } else {
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = ry;
    m.position.set(x, y, z);
  }
  scene.add(m);
  return m;
}
