/**
 * Procedural canvas textures — realistic-looking PBR maps generated at
 * runtime (no network downloads, tiny memory footprint, Android friendly).
 *
 * Every texture is cached by name+args so materials can share them.
 */
import * as THREE from 'three';

const cache = new Map();

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function mulberry(seed) {
  let t = seed >>> 0;
  return function () {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function finish(canvas, { repeat = false, srgb = true, aniso = 4 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  }
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

/** grime blotches overlay */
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

/** shared roller-blind scan (from the supplied T_Blinds atlas), loaded once */
let blindImg = null;
const blindWaiters = [];
function withBlind(cb) {
  if (blindImg && blindImg.complete && blindImg.naturalWidth) return cb(blindImg);
  blindWaiters.push(cb);
  if (!blindImg) {
    blindImg = new Image();
    blindImg.onload = () => { for (const f of blindWaiters.splice(0)) f(blindImg); };
    blindImg.src = '/textures/blind.jpg';
  }
}

/* -------------------------------------------------------------- asphalt */
/** wrapped soft blotch (tile stays seamless) */
function wrapBlot(ctx, S, x, y, r, rgb, a) {
  for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
    const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
    g.addColorStop(0, `rgba(${rgb},${a.toFixed(3)})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2); ctx.fill();
  }
}

/** one crack: dark core + lighter spalled lip, random-walk with branches */
function crackPath(ctx, S, rand, x, y, ang, len, w, depth = 0) {
  const pts = [[x, y]];
  const step = 10 + rand() * 10;
  let a = ang;
  for (let d = 0; d < len; d += step) {
    a += (rand() - 0.5) * 0.9;
    x += Math.cos(a) * step; y += Math.sin(a) * step;
    pts.push([x, y]);
    if (depth < 2 && rand() < 0.12) crackPath(ctx, S, rand, x, y, a + (rand() < 0.5 ? 1 : -1) * (0.6 + rand() * 0.7), len * 0.45, w * 0.6, depth + 1);
  }
  const stroke = (style, lw, off) => {
    ctx.strokeStyle = style; ctx.lineWidth = lw; ctx.lineJoin = 'round';
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      ctx.beginPath();
      pts.forEach(([px, py], k) => (k ? ctx.lineTo(px + ox + off, py + oy + off) : ctx.moveTo(px + ox + off, py + oy + off)));
      ctx.stroke();
    }
  };
  stroke('rgba(120,118,112,0.35)', w + 2.2, 1.2);   // broken lip catching light
  stroke('rgba(6,6,7,0.92)', w, 0);                  // the crack itself
}

let asphaltSrc = null;
/** the source canvas of the (shared) asphalt albedo — for deriving its normal map */
export function asphaltSource() { return asphaltSrc; }

export function asphaltTexture(repeatX = 4, repeatY = 30) {
  const key = `asphalt_${repeatX}_${repeatY}`;
  if (cache.has(key)) return cache.get(key);
  const S = 1024;
  const [c, ctx] = makeCanvas(S, S);
  const rand = mulberry(7);

  ctx.fillStyle = '#34363a';
  ctx.fillRect(0, 0, S, S);
  // large tonal drift: older/newer pours, sun-bleached and tar-dark areas
  for (let i = 0; i < 40; i++) wrapBlot(ctx, S, rand() * S, rand() * S, 70 + rand() * 170, rand() < 0.5 ? '14,15,17' : '98,96,90', 0.10 + rand() * 0.16);
  // per-pixel grain + pebbles (the part that sells "asphalt" up close)
  const img = ctx.getImageData(0, 0, S, S), d = img.data;
  let sd = 12345;
  const hn = () => { sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0; return sd / 4294967296; };
  for (let k = 0; k < d.length; k += 4) {
    let n = (hn() - 0.5) * 34;
    if (hn() < 0.035) n += (hn() < 0.5 ? -1 : 1) * (28 + hn() * 40);    // aggregate stones
    d[k] = Math.max(0, Math.min(255, d[k] + n));
    d[k + 1] = Math.max(0, Math.min(255, d[k + 1] + n * 1.02));
    d[k + 2] = Math.max(0, Math.min(255, d[k + 2] + n * 1.06));
  }
  ctx.putImageData(img, 0, 0);
  // tar seams / sealed joints
  for (let i = 0; i < 3; i++) {
    const y0 = rand() * S;
    ctx.strokeStyle = 'rgba(8,8,9,0.6)'; ctx.lineWidth = 3 + rand() * 3;
    ctx.beginPath(); ctx.moveTo(0, y0);
    for (let x = 0; x <= S; x += 64) ctx.lineTo(x, y0 + Math.sin(x * 0.03 + i * 2) * 5 + (rand() - 0.5) * 2);
    ctx.stroke();
  }
  // repair patches: darker slabs, saw-cut border, tighter grain
  for (let i = 0; i < 5; i++) {
    const px = rand() * (S - 220), py = rand() * (S - 160), pw = 110 + rand() * 190, ph = 80 + rand() * 140;
    ctx.fillStyle = `rgba(10,11,12,${0.28 + rand() * 0.2})`; ctx.fillRect(px, py, pw, ph);
    ctx.strokeStyle = 'rgba(4,4,5,0.75)'; ctx.lineWidth = 3; ctx.strokeRect(px + 1.5, py + 1.5, pw - 3, ph - 3);
    ctx.strokeStyle = 'rgba(110,108,102,0.25)'; ctx.lineWidth = 1.4; ctx.strokeRect(px + 4.5, py + 4.5, pw - 9, ph - 9);
  }
  // alligator cracking clusters + long cracks
  for (let i = 0; i < 5; i++) {
    const cx = rand() * S, cy = rand() * S;
    for (let k = 0; k < 6; k++) crackPath(ctx, S, rand, cx + (rand() - 0.5) * 60, cy + (rand() - 0.5) * 60, rand() * 6.28, 50 + rand() * 90, 1.2 + rand() * 1.2);
  }
  for (let i = 0; i < 9; i++) crackPath(ctx, S, rand, rand() * S, rand() * S, rand() * 6.28, 180 + rand() * 320, 1.4 + rand() * 2.2);
  // potholes: dark core, lighter broken rim
  for (let i = 0; i < 4; i++) {
    const x = rand() * S, y = rand() * S, r = 14 + rand() * 24;
    wrapBlot(ctx, S, x, y, r * 1.5, '118,116,108', 0.22);
    wrapBlot(ctx, S, x, y, r, '5,5,6', 0.85);
  }
  // oil / fluid stains and tyre rubber
  for (let i = 0; i < 16; i++) wrapBlot(ctx, S, rand() * S, rand() * S, 14 + rand() * 40, '10,10,12', 0.28 + rand() * 0.25);
  for (let i = 0; i < 4; i++) {   // faint dark wheel paths (run along the street)
    const x = rand() < 0.5 ? 300 + rand() * 40 : 690 + rand() * 40;
    ctx.fillStyle = `rgba(8,8,10,${0.10 + rand() * 0.08})`;
    ctx.fillRect(x, 0, 46 + rand() * 20, S);
  }
  // faded lane line, chipped by traffic (tile maps along the street)
  ctx.fillStyle = 'rgba(205,190,120,0.34)';
  ctx.fillRect(494, 0, 28, S);
  ctx.globalCompositeOperation = 'source-over';
  for (let n = 0; n < 900; n++) {            // paint chips: put asphalt back over the line
    const g = 30 + rand() * 30;
    ctx.fillStyle = `rgba(${g},${g + 2},${g + 5},${0.55 + rand() * 0.4})`;
    ctx.fillRect(490 + rand() * 36, rand() * S, 2 + rand() * 7, 2 + rand() * 12);
  }
  ctx.fillStyle = 'rgba(40,42,46,0.9)';      // dash gaps
  for (let y = 80; y < S; y += 256) ctx.fillRect(494, y, 28, 70);
  wrapBlot(ctx, S, 508, rand() * S, 90, '40,38,32', 0.3);

  const tex = finish(c, { repeat: true, aniso: 8 });
  tex.repeat.set(repeatX, repeatY);
  asphaltSrc = c;
  cache.set(key, tex);
  return tex;
}

/* ------------------------------------------------------------- concrete */
export function concreteTexture(tint = '#8d8a83', seed = 3) {
  const key = `concrete_${tint}_${seed}`;
  if (cache.has(key)) return cache.get(key);
  const [c, ctx] = makeCanvas(512, 512);
  ctx.scale(2, 2);                    // drawn in 256-space, rendered at 512 px for close-up crispness
  const rand = mulberry(seed);
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, 256, 256);
  // broad pour-to-pour tonal drift
  for (let i = 0; i < 18; i++) wrapBlot(ctx, 256, rand() * 256, rand() * 256, 30 + rand() * 70, rand() < 0.5 ? '30,28,26' : '170,166,156', 0.08 + rand() * 0.12);
  for (let i = 0; i < 2600; i++) {
    const g = rand() * 60;
    ctx.fillStyle = `rgba(${g},${g},${g},${(0.05 + rand() * 0.12).toFixed(2)})`;
    ctx.fillRect(rand() * 256, rand() * 256, 1 + rand() * 3, 1 + rand() * 3);
  }
  grime(ctx, 256, 256, rand, 14, '40,38,34', 0.35);
  // hairline cracks
  ctx.strokeStyle = 'rgba(50,48,44,0.5)';
  ctx.lineWidth = 0.7;
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    let x = rand() * 256, y = rand() * 256;
    ctx.moveTo(x, y);
    for (let s = 0; s < 4; s++) { x += (rand() - 0.5) * 60; y += (rand() - 0.5) * 60; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  // expansion joints on the tile edges -> grid of pavement slabs
  ctx.fillStyle = 'rgba(40,38,34,0.5)';
  ctx.fillRect(0, 0, 256, 2.4);
  ctx.fillRect(0, 0, 2.4, 256);
  // water drip streaks below the joint line
  for (let i = 0; i < 9; i++) {
    const x = rand() * 256;
    const g = ctx.createLinearGradient(x, 0, x, 30 + rand() * 60);
    g.addColorStop(0, `rgba(52,50,46,${0.16 + rand() * 0.14})`);
    g.addColorStop(1, 'rgba(52,50,46,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 1.6 + rand() * 2.4, 30 + rand() * 60);
  }
  // fine sandy grain + stones (per pixel, after the vector work)
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const img = ctx.getImageData(0, 0, 512, 512), d = img.data;
  let sd = seed * 7919 + 17;
  const hn = () => { sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0; return sd / 4294967296; };
  for (let k = 0; k < d.length; k += 4) {
    let n = (hn() - 0.5) * 26;
    if (hn() < 0.02) n += (hn() < 0.5 ? -1 : 1) * (18 + hn() * 28);
    d[k] = Math.max(0, Math.min(255, d[k] + n));
    d[k + 1] = Math.max(0, Math.min(255, d[k + 1] + n));
    d[k + 2] = Math.max(0, Math.min(255, d[k + 2] + n));
  }
  ctx.putImageData(img, 0, 0);
  const tex = finish(c, { repeat: true, aniso: 8 });
  cache.set(key, tex);
  return tex;
}

/** worn road paint: opaque-ish white with chips, scuffs and fading (alpha carries the wear) */
export function paintTexture() {
  if (cache.has('paint')) return cache.get('paint');
  const [c, ctx] = makeCanvas(128, 256);
  const rand = mulberry(41);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 128, 256);
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 24; i++) {        // big worn areas
    const x = rand() * 128, y = rand() * 256, r = 14 + rand() * 40;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(0,0,0,${0.35 + rand() * 0.4})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  for (let i = 0; i < 700; i++) {       // chips and scuffs
    ctx.fillStyle = `rgba(0,0,0,${0.5 + rand() * 0.5})`;
    ctx.fillRect(rand() * 128, rand() * 256, 1 + rand() * 5, 1 + rand() * 8);
  }
  for (let i = 0; i < 6; i++) {         // tyre scuffs across the stripe
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(0, rand() * 256, 128, 3 + rand() * 8);
  }
  const tex = finish(c, { repeat: false });
  cache.set('paint', tex);
  return tex;
}

/**
 * Industrial yard slab: 2x2 poured slabs per tile (one tile = 6 m, so slabs are 3 x 3 m) with sunken
 * joints, per-slab tone shifts, tar-filled cracks, oil / coolant stains, tyre scuffs and patch repairs.
 */
export function slabTexture(tint = '#8a877f', seed = 21) {
  const key = `slab_${tint}_${seed}`;
  if (cache.has(key)) return cache.get(key);
  const S = 512, H = S / 2;
  const [c, ctx] = makeCanvas(S, S);
  const rand = mulberry(seed);
  ctx.fillStyle = tint; ctx.fillRect(0, 0, S, S);
  for (let sx = 0; sx < 2; sx++) for (let sy = 0; sy < 2; sy++) {      // each slab a slightly different pour
    const v = (rand() - 0.5) * 0.16;
    ctx.fillStyle = v > 0 ? `rgba(255,252,240,${v})` : `rgba(10,10,12,${-v})`;
    ctx.fillRect(sx * H, sy * H, H, H);
    const gl = ctx.createLinearGradient(sx * H, sy * H, sx * H + H, sy * H + H);   // trowel / curing gradient
    gl.addColorStop(0, 'rgba(255,255,255,0.05)'); gl.addColorStop(1, 'rgba(0,0,0,0.07)');
    ctx.fillStyle = gl; ctx.fillRect(sx * H, sy * H, H, H);
  }
  for (let i = 0; i < 9000; i++) {                                      // aggregate speckle
    const g = rand() * 70;
    ctx.fillStyle = `rgba(${g},${g},${g},${(0.04 + rand() * 0.10).toFixed(2)})`;
    ctx.fillRect(rand() * S, rand() * S, 1 + rand() * 2, 1 + rand() * 2);
  }
  grime(ctx, S, S, rand, 22, '38,34,30', 0.30);
  const stain = (x, y, r, col, a) => {                                  // oil / coolant pools
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(0.6, `rgba(${col},${a * 0.5})`); g.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(x + ox, y + oy, r, r * (0.55 + rand() * 0.4), rand() * 3, 0, 6.283); ctx.fill();
    }
  };
  for (let i = 0; i < 7; i++) stain(rand() * S, rand() * S, 14 + rand() * 40, '22,20,18', 0.22 + rand() * 0.2);
  for (let i = 0; i < 2; i++) stain(rand() * S, rand() * S, 18 + rand() * 24, '70,62,44', 0.18);   // rust bloom
  ctx.lineCap = 'round';                                                // tar-filled cracks
  for (let i = 0; i < 8; i++) {
    ctx.strokeStyle = `rgba(22,20,18,${0.35 + rand() * 0.3})`; ctx.lineWidth = 0.8 + rand() * 1.4;
    let x = rand() * S, y = rand() * S;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let s = 0; s < 6; s++) { x += (rand() - 0.5) * 70; y += (rand() - 0.5) * 70; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  for (let i = 0; i < 4; i++) {                                         // patch repairs
    const x = rand() * (S - 90), y = rand() * (S - 60), w = 40 + rand() * 50, h = 24 + rand() * 36;
    ctx.fillStyle = `rgba(${rand() < 0.5 ? '30,30,32' : '120,116,108'},0.38)`; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(20,18,16,0.45)'; ctx.lineWidth = 1.2; ctx.strokeRect(x, y, w, h);
  }
  ctx.strokeStyle = 'rgba(20,20,22,0.14)'; ctx.lineWidth = 6;           // tyre scuffs
  for (let i = 0; i < 3; i++) {
    ctx.beginPath(); const y = rand() * S, x = rand() * S;
    ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 80, y + (rand() - 0.5) * 70, x + 170, y + (rand() - 0.5) * 30); ctx.stroke();
  }
  for (const k of [0, H]) {                                             // joints: dark gap + lit edge
    ctx.fillStyle = 'rgba(18,17,15,0.78)'; ctx.fillRect(k - 1.6, 0, 3.2, S); ctx.fillRect(0, k - 1.6, S, 3.2);
    ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fillRect(k + 1.6, 0, 1.6, S); ctx.fillRect(0, k + 1.6, S, 1.6);
  }
  ctx.fillStyle = 'rgba(18,17,15,0.78)'; ctx.fillRect(S - 1.6, 0, 1.6, S); ctx.fillRect(0, S - 1.6, S, 1.6);
  const tex = finish(c, { repeat: true });
  tex.anisotropy = 8;
  cache.set(key, tex);
  return tex;
}

/* --------------------------------------------------------------- dirt */
export function dirtTexture(seed = 33) {
  const key = `dirt_${seed}`;
  if (cache.has(key)) return cache.get(key);
  const [c, ctx] = makeCanvas(1024, 1024);
  ctx.scale(4, 4);                    // authored in 256-space; rendered at 1024 px (a tile covers ~8 m, so 128 px/m)
  const rand = mulberry(seed);
  ctx.fillStyle = '#4c4438';
  ctx.fillRect(0, 0, 256, 256);
  // broad tonal blotches (wrapped so the tile stays seamless) break the flat, repeating look from a distance
  for (let i = 0; i < 16; i++) {
    const x = rand() * 256, y = rand() * 256, r = 36 + rand() * 60, dark = rand() < 0.5;
    const tone = dark ? '28,22,16' : '104,92,70', al = 0.10 + rand() * 0.14;
    for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) {
      const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      g.addColorStop(0, `rgba(${tone},${al.toFixed(2)})`);
      g.addColorStop(1, `rgba(${tone},0)`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2); ctx.fill();
    }
  }
  for (let i = 0; i < 3200; i++) {
    const v = rand();
    const g = 40 + v * 46;
    ctx.fillStyle = `rgba(${g | 0},${(g * 0.92) | 0},${(g * 0.72) | 0},${(0.08 + rand() * 0.2).toFixed(2)})`;
    ctx.fillRect(rand() * 256, rand() * 256, 1 + rand() * 3.2, 1 + rand() * 3.2);
  }
  // dead grass patches
  for (let i = 0; i < 26; i++) {
    const x = rand() * 256, y = rand() * 256, r = 8 + rand() * 30;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${64 + rand() * 20 | 0},${70 + rand() * 18 | 0},40,${0.16 + rand() * 0.2})`);
    g.addColorStop(1, 'rgba(60,66,38,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  // pebbles + debris
  for (let i = 0; i < 90; i++) {
    const g = 70 + rand() * 50;
    ctx.fillStyle = `rgba(${g | 0},${(g * 0.9) | 0},${(g * 0.8) | 0},0.5)`;
    ctx.fillRect(rand() * 256, rand() * 256, 1.4 + rand() * 2, 1 + rand() * 1.6);
  }
  grime(ctx, 256, 256, rand, 12, '30,26,20', 0.35);
  // real-resolution detail: gravel with a lit/shadow edge, soil grain
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  for (let i = 0; i < 2200; i++) {
    const x = rand() * 1024, y = rand() * 1024, r = 1.2 + rand() * 3.4, g = 74 + rand() * 60;
    ctx.fillStyle = 'rgba(14,11,8,0.45)'; ctx.beginPath(); ctx.ellipse(x + 0.8, y + 0.9, r, r * 0.8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = `rgba(${g | 0},${(g * 0.92) | 0},${(g * 0.8) | 0},0.85)`; ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.8, rand() * 3, 0, Math.PI * 2); ctx.fill();
  }
  const img = ctx.getImageData(0, 0, 1024, 1024), d = img.data;
  let sd = seed * 104729 + 5;
  const hn = () => { sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0; return sd / 4294967296; };
  for (let k = 0; k < d.length; k += 4) {
    const n = (hn() - 0.5) * 24;
    d[k] = Math.max(0, Math.min(255, d[k] + n));
    d[k + 1] = Math.max(0, Math.min(255, d[k + 1] + n * 0.95));
    d[k + 2] = Math.max(0, Math.min(255, d[k + 2] + n * 0.8));
  }
  ctx.putImageData(img, 0, 0);
  const tex = finish(c, { repeat: true, aniso: 8 });
  cache.set(key, tex);
  return tex;
}

/* ---------------------------------------------------------- brick facade
   Draws a full building facade: brick base, grime, window grid with
   broken / boarded panes, moss + ivy stains near edges and top.        */
export function facadeTexture({ floors = 4, cols = 4, seed = 1, brick = '#7a5a44', trim = '#a99a84' } = {}) {
  const key = `facade_${floors}_${cols}_${seed}`;
  if (cache.has(key)) return cache.get(key);
  const W = 512, H = 640;
  const [c, ctx] = makeCanvas(W, H);
  const rand = mulberry(seed);

  // ---- brick base
  ctx.fillStyle = brick;
  ctx.fillRect(0, 0, W, H);
  const bh = 14, bw = 42;
  for (let y = 0, row = 0; y < H; y += bh, row++) {
    for (let x = -(row % 2) * bw / 2; x < W; x += bw) {
      const v = (rand() - 0.5) * 34;
      ctx.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 230 : 0},${v > 0 ? 210 : 0},${Math.abs(v) / 160})`;
      ctx.fillRect(x + 1, y + 1, bw - 2, bh - 2);
    }
  }
  // mortar shade
  ctx.fillStyle = 'rgba(60,52,45,0.22)';
  for (let y = 0; y < H; y += bh) ctx.fillRect(0, y, W, 1.6);
  grime(ctx, W, H, rand, 26, '35,30,26', 0.2);

  // ---- stone floor bands
  ctx.fillStyle = trim;
  ctx.globalAlpha = 0.85;
  ctx.fillRect(0, 0, W, 10);
  ctx.globalAlpha = 1;

  // ---- windows
  const floorH = H / floors;
  const blinds = [];
  const winW = Math.floor(W / cols * 0.54);
  const winH = Math.floor(floorH * 0.56);
  for (let f = 0; f < floors; f++) {
    for (let col = 0; col < cols; col++) {
      const cx = Math.floor(W / cols * (col + 0.5));
      const cy = Math.floor(floorH * (f + 0.52));
      const x = cx - winW / 2, y = cy - winH / 2;
      // stone lintel + sill
      ctx.fillStyle = trim;
      ctx.fillRect(x - 6, y - 8, winW + 12, 7);
      ctx.fillRect(x - 6, y + winH + 2, winW + 12, 7);
      // dark interior
      const g = ctx.createLinearGradient(0, y, 0, y + winH);
      g.addColorStop(0, '#0b0e11');
      g.addColorStop(1, '#161a1d');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, winW, winH);
      const roll = rand();
      if (roll < 0.30) {
        // broken glass shards left
        ctx.fillStyle = 'rgba(150,165,175,0.5)';
        for (let s = 0; s < 5; s++) {
          ctx.beginPath();
          const sx = x + rand() * winW, sy = y + rand() * winH;
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + 4 + rand() * 14, sy + 2 + rand() * 8);
          ctx.lineTo(sx + 2 + rand() * 10, sy + 10 + rand() * 12);
          ctx.closePath(); ctx.fill();
        }
      } else if (roll < 0.45) {
        // boarded up
        ctx.fillStyle = '#5d4a34';
        ctx.fillRect(x, y + winH * 0.15, winW, winH * 0.28);
        ctx.fillRect(x, y + winH * 0.55, winW, winH * 0.3);
        ctx.strokeStyle = 'rgba(30,24,18,0.8)'; ctx.lineWidth = 2;
        ctx.strokeRect(x, y + winH * 0.15, winW, winH * 0.28);
        ctx.strokeRect(x, y + winH * 0.55, winW, winH * 0.3);
      } else {
        // half-drawn roller blind in some of the empty frames
        if (roll > 0.78) blinds.push([x, y, winW, winH * (0.3 + rand() * 0.55), rand() < 0.5]);
        // empty frame with faint reflection
        ctx.fillStyle = 'rgba(140,150,158,0.13)';
        ctx.beginPath();
        ctx.moveTo(x, y + winH);
        ctx.lineTo(x + winW * 0.45, y);
        ctx.lineTo(x + winW * 0.7, y);
        ctx.lineTo(x + winW * 0.25, y + winH);
        ctx.closePath(); ctx.fill();
      }
      // frame
      ctx.strokeStyle = 'rgba(30,26,22,0.9)';
      ctx.lineWidth = 3;
      ctx.strokeRect(x, y, winW, winH);
      ctx.beginPath(); ctx.moveTo(cx, y); ctx.lineTo(cx, y + winH); ctx.stroke();
    }
  }

  // ---- ground floor: dark storefronts / doorways
  const gh = floorH * 0.78;
  const g0 = ctx.createLinearGradient(0, H - gh, 0, H);
  g0.addColorStop(0, '#3e3833');
  g0.addColorStop(1, '#211f1b');
  ctx.fillStyle = g0;
  ctx.fillRect(0, H - gh, W, gh);
  ctx.fillStyle = trim;
  ctx.fillRect(0, H - gh - 8, W, 8);
  // doorways
  for (let col = 0; col < cols; col++) {
    if (rand() < 0.5) continue;
    const cx = W / cols * (col + 0.5);
    ctx.fillStyle = '#0a0b0c';
    ctx.fillRect(cx - 34, H - gh + 16, 68, gh);
  }
  grime(ctx, W, H, rand, 16, '20,18,16', 0.5);

  // ---- moss / ivy stains (heavier at bottom & top)
  const moss = (x, y, r, a) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(64,92,46,${a})`);
    g.addColorStop(0.6, `rgba(54,78,40,${a * 0.6})`);
    g.addColorStop(1, 'rgba(46,66,34,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  };
  for (let i = 0; i < 40; i++) {
    const bottomBias = rand() < 0.7 ? H - rand() * H * 0.3 : rand() * H * 0.2;
    moss(rand() * W, bottomBias, 10 + rand() * 40, 0.2 + rand() * 0.3);
  }
  // ivy climbing from corners
  const climb = (x0) => {
    let x = x0, y = H;
    while (y > rand() * H * 0.3) {
      moss(x, y, 8 + rand() * 22, 0.3 + rand() * 0.3);
      x += (rand() - 0.5) * 26;
      y -= 10 + rand() * 24;
    }
  };
  climb(rand() < 0.5 ? 8 : W - 8);
  climb(rand() < 0.5 ? 24 : W - 24);
  if (rand() < 0.6) climb(W / 2 + (rand() - 0.5) * 60);

  // ---- window sill shading (soft AO under every lintel/sill)
  ctx.fillStyle = 'rgba(20,18,16,0.22)';
  for (let f = 0; f < floors; f++) {
    for (let col = 0; col < cols; col++) {
      const cx = Math.floor(W / cols * (col + 0.5));
      const cy = Math.floor(floorH * (f + 0.52));
      ctx.fillRect(cx - winW / 2 - 6, cy + winH / 2 + 9, winW + 12, 5);
    }
  }

  // ---- weathering bands: dark skirt at the bottom, sun-bleached top
  const skirt = ctx.createLinearGradient(0, H - 90, 0, H);
  skirt.addColorStop(0, 'rgba(30,26,22,0)');
  skirt.addColorStop(1, 'rgba(30,26,22,0.42)');
  ctx.fillStyle = skirt;
  ctx.fillRect(0, H - 90, W, 90);
  const bleach = ctx.createLinearGradient(0, 0, 0, 60);
  bleach.addColorStop(0, 'rgba(214,210,196,0.14)');
  bleach.addColorStop(1, 'rgba(214,210,196,0)');
  ctx.fillStyle = bleach;
  ctx.fillRect(0, 0, W, 60);

  // ---- faded graffiti tags near the ground floor (30% of facades)
  if (rand() < 0.3) {
    const tags = ['rgba(146,58,48,0.5)', 'rgba(72,96,64,0.5)', 'rgba(58,72,110,0.5)'];
    ctx.strokeStyle = tags[Math.floor(rand() * tags.length)];
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    const tx = 40 + rand() * (W - 120), ty = H - gh * 0.45;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    for (let s = 0; s < 5; s++) {
      ctx.quadraticCurveTo(
        tx + s * 14 + rand() * 8, ty - 12 - rand() * 16,
        tx + s * 18 + 8, ty + (rand() - 0.5) * 14);
    }
    ctx.stroke();
    ctx.lineCap = 'butt';
  }

  const tex = finish(c);
  if (blinds.length) {
    withBlind((img) => {
      for (const [x, y, w, drop, tilt] of blinds) {
        ctx.save();
        ctx.beginPath(); ctx.rect(x + 1.5, y + 1.5, w - 3, drop); ctx.clip();
        // top of the panel only (so every blind reads as hung from the lintel)
        ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight * Math.min(1, drop / (w * 2.8)), x + 1.5, y + 1.5, w - 3, drop);
        ctx.restore();
        // dusty shade + torn lower edge
        ctx.fillStyle = 'rgba(20,16,12,0.28)';
        ctx.fillRect(x + 1.5, y + 1.5, w - 3, drop);
        if (tilt) {
          ctx.fillStyle = '#0d0f11';
          ctx.beginPath();
          ctx.moveTo(x + w * 0.5, y + drop); ctx.lineTo(x + w - 1.5, y + drop - 8); ctx.lineTo(x + w - 1.5, y + drop + 1);
          ctx.closePath(); ctx.fill();
        }
        ctx.strokeStyle = 'rgba(30,26,22,0.9)'; ctx.lineWidth = 3;
        ctx.strokeRect(x, y, w, drop + 1.5);
      }
      tex.needsUpdate = true;
    });
  }
  cache.set(key, tex);
  return tex;
}

/* ----------------------------------------------------------------- rust */
export function rustTexture(base = '#b98a35', seed = 5, plates = true) {
  const key = `rust_${base}_${seed}_${plates}`;
  if (cache.has(key)) return cache.get(key);
  const [c, ctx] = makeCanvas(256, 256);
  const rand = mulberry(seed);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);

  if (plates) {
    // panel seams
    ctx.strokeStyle = 'rgba(40,32,20,0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(10, 10, 236, 236);
    ctx.beginPath(); ctx.moveTo(128, 10); ctx.lineTo(128, 246); ctx.stroke();
  }
  // paint chips -> bare metal
  for (let i = 0; i < 26; i++) {
    const x = rand() * 256, y = rand() * 256, r = 4 + rand() * 22;
    ctx.fillStyle = `rgba(70,60,52,${0.35 + rand() * 0.4})`;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  // rust blooms
  for (let i = 0; i < 46; i++) {
    const x = rand() * 256, y = rand() * 256, r = 3 + rand() * 26;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${110 + rand() * 40 | 0},${45 + rand() * 20 | 0},18,${0.4 + rand() * 0.45})`);
    g.addColorStop(1, 'rgba(90,40,15,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  // drip streaks
  for (let i = 0; i < 22; i++) {
    const x = rand() * 256, y = rand() * 256;
    ctx.strokeStyle = `rgba(${80 + rand() * 50 | 0},38,14,${0.25 + rand() * 0.3})`;
    ctx.lineWidth = 1 + rand() * 3;
    ctx.beginPath(); ctx.moveTo(x, y);
    ctx.lineTo(x + (rand() - 0.5) * 10, y + 14 + rand() * 42);
    ctx.stroke();
  }
  grime(ctx, 256, 256, rand, 12, '30,26,22', 0.4);

  const tex = finish(c);
  cache.set(key, tex);
  return tex;
}

/* -------------------------------------------------------------- sandbag */
export function sandbagTexture() {
  if (cache.has('sandbag')) return cache.get('sandbag');
  const [c, ctx] = makeCanvas(128, 128);
  const rand = mulberry(9);
  ctx.fillStyle = '#5f5e42';
  ctx.fillRect(0, 0, 128, 128);
  // weave
  for (let i = 0; i < 128; i += 5) {
    ctx.fillStyle = `rgba(0,0,0,${0.06 + rand() * 0.05})`;
    ctx.fillRect(0, i, 128, 2);
    ctx.fillStyle = `rgba(255,255,240,${0.03 + rand() * 0.04})`;
    ctx.fillRect(i, 0, 2, 128);
  }
  grime(ctx, 128, 128, rand, 10, '40,38,26', 0.35);
  // mossy patches (they've been here a while)
  for (let i = 0; i < 8; i++) {
    const x = rand() * 128, y = rand() * 128, r = 6 + rand() * 18;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(70,90,45,${0.3 + rand() * 0.3})`);
    g.addColorStop(1, 'rgba(70,90,45,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  const tex = finish(c);
  cache.set('sandbag', tex);
  return tex;
}

/* ----------------------------------------------------------------- wood */
export function woodTexture(base = '#5e4a33', seed = 4) {
  const key = `wood_${base}_${seed}`;
  if (cache.has(key)) return cache.get(key);
  const [c, ctx] = makeCanvas(256, 128);
  const rand = mulberry(seed);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 40; i++) {
    ctx.strokeStyle = `rgba(${rand() < 0.5 ? '30,22,14' : '120,96,64'},${0.12 + rand() * 0.2})`;
    ctx.lineWidth = 0.6 + rand() * 1.6;
    ctx.beginPath();
    const y = rand() * 128;
    ctx.moveTo(0, y);
    for (let x = 0; x <= 256; x += 32) ctx.lineTo(x, y + Math.sin(x * 0.05 + i) * 2.4);
    ctx.stroke();
  }
  grime(ctx, 256, 128, rand, 8, '28,22,16', 0.4);
  const tex = finish(c, { repeat: true });
  cache.set(key, tex);
  return tex;
}

/* ------------------------------------------------------------ ivy card */
export function ivyLeafTexture() {
  if (cache.has('ivy')) return cache.get('ivy');
  const [c, ctx] = makeCanvas(128, 128);
  const rand = mulberry(21);
  ctx.clearRect(0, 0, 128, 128);
  // cluster of 6 leaves
  for (let i = 0; i < 7; i++) {
    const x = 24 + rand() * 80, y = 24 + rand() * 80;
    const s = 12 + rand() * 20;
    const hue = 88 + rand() * 26;
    const l = 24 + rand() * 16;
    ctx.fillStyle = `hsl(${hue},${44 + rand() * 18}%,${l}%)`;
    ctx.beginPath();
    ctx.ellipse(x, y, s, s * 0.72, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
    // vein
    ctx.strokeStyle = 'rgba(20,40,14,0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x - s * 0.6, y);
    ctx.lineTo(x + s * 0.6, y);
    ctx.stroke();
  }
  const tex = finish(c);
  cache.set('ivy', tex);
  return tex;
}

/* ---------------------------------------------------------- grass tuft */
export function grassBladeTexture() {
  if (cache.has('grass')) return cache.get('grass');
  const W = 256, H = 256;
  const [c, ctx] = makeCanvas(W, H);
  const rand = mulberry(31);
  ctx.clearRect(0, 0, W, H);
  // tapered blades: dark rooted base -> sun-lit tip, a pale midrib, some dry/yellowed blades
  for (let i = 0; i < 34; i++) {
    const x0 = 18 + rand() * (W - 36);
    const bend = (rand() - 0.5) * 90;
    const h = 90 + rand() * 150;
    const w = 3.5 + rand() * 6;
    const dry = rand() < 0.22;
    const hue = dry ? 48 + rand() * 14 : 82 + rand() * 38;
    const sat = dry ? 34 + rand() * 18 : 36 + rand() * 24;
    const g = ctx.createLinearGradient(0, H, 0, H - h);
    g.addColorStop(0, `hsl(${hue + 8},${sat}%,${dry ? 16 : 11}%)`);
    g.addColorStop(0.55, `hsl(${hue},${sat}%,${dry ? 34 : 24}%)`);
    g.addColorStop(1, `hsl(${hue - 6},${sat - 6}%,${dry ? 52 : 40}%)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x0 - w, H);
    ctx.quadraticCurveTo(x0 - w * 0.6 + bend * 0.35, H - h * 0.55, x0 + bend, H - h);            // tapers to a point
    ctx.quadraticCurveTo(x0 + w * 0.6 + bend * 0.45, H - h * 0.5, x0 + w, H);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = `hsla(${hue - 8},${sat - 8}%,${dry ? 58 : 46}%,0.38)`;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x0, H); ctx.quadraticCurveTo(x0 + bend * 0.4, H - h * 0.55, x0 + bend * 0.98, H - h * 0.96); ctx.stroke();
  }
  // soil-dark root shadow so the tuft sits in the ground
  const rg = ctx.createLinearGradient(0, H - 26, 0, H);
  rg.addColorStop(0, 'rgba(8,8,4,0)'); rg.addColorStop(1, 'rgba(8,8,4,0.55)');
  ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = rg; ctx.fillRect(0, H - 26, W, 26);
  const tex = finish(c, { aniso: 4 });
  cache.set('grass', tex);
  return tex;
}

/* --------------------------------------------------------------- smoke */
export function smokeTexture() {
  if (cache.has('smoke')) return cache.get('smoke');
  const [c, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(210,212,214,0.85)');
  g.addColorStop(0.45, 'rgba(170,174,178,0.42)');
  g.addColorStop(1, 'rgba(150,154,158,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = finish(c);
  cache.set('smoke', tex);
  return tex;
}

/* -------------------------------------------------------- muzzle flash */
export function flashTexture() {
  if (cache.has('flash')) return cache.get('flash');
  const [c, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 60);
  g.addColorStop(0, 'rgba(255,250,225,1)');
  g.addColorStop(0.3, 'rgba(255,196,96,0.9)');
  g.addColorStop(0.7, 'rgba(220,120,30,0.35)');
  g.addColorStop(1, 'rgba(200,90,20,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  // star spikes
  ctx.strokeStyle = 'rgba(255,230,170,0.9)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(64, 6); ctx.lineTo(64, 122);
  ctx.moveTo(6, 64); ctx.lineTo(122, 64);
  ctx.stroke();
  const tex = finish(c);
  cache.set('flash', tex);
  return tex;
}

/* --------------------------------------------------------- dust puff */
export function dustTexture() {
  if (cache.has('dust')) return cache.get('dust');
  const [c, ctx] = makeCanvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(178,170,158,0.75)');
  g.addColorStop(1, 'rgba(160,152,140,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = finish(c);
  cache.set('dust', tex);
  return tex;
}

/* ------------------------------------------------------------ dot (decals) */
export function bulletHoleTexture() {
  if (cache.has('hole')) return cache.get('hole');
  const [c, ctx] = makeCanvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 26);
  g.addColorStop(0, 'rgba(10,9,8,0.95)');
  g.addColorStop(0.4, 'rgba(30,26,22,0.75)');
  g.addColorStop(0.75, 'rgba(70,64,56,0.3)');
  g.addColorStop(1, 'rgba(80,74,64,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = finish(c);
  tex.transparent = true;
  cache.set('hole', tex);
  return tex;
}

/* ----------------------------------------------------------------- sky */
export function skyTexture() {
  if (cache.has('sky')) return cache.get('sky');
  const [c, ctx] = makeCanvas(1024, 512);
  const rand = mulberry(77);
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#4d5866');
  g.addColorStop(0.42, '#8f9aa6');
  g.addColorStop(0.72, '#c2c8cd');
  g.addColorStop(1, '#d4d8db');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1024, 512);

  // bright break in the clouds at center horizon
  const sun = ctx.createRadialGradient(512, 330, 10, 512, 330, 300);
  sun.addColorStop(0, 'rgba(245,246,244,0.95)');
  sun.addColorStop(0.5, 'rgba(226,229,228,0.5)');
  sun.addColorStop(1, 'rgba(226,229,228,0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, 1024, 512);

  // cloud banks
  const blob = (x, y, r, a) => {
    const cg = ctx.createRadialGradient(x, y, 0, x, y, r);
    cg.addColorStop(0, `rgba(${168 + rand() * 30 | 0},${172 + rand() * 26 | 0},${178 + rand() * 22 | 0},${a})`);
    cg.addColorStop(1, 'rgba(150,155,162,0)');
    ctx.fillStyle = cg;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  };
  for (let i = 0; i < 90; i++) {
    const x = rand() * 1024;
    const y = rand() * 190 + 10;                 // upper storm deck
    blob(x, y, 40 + rand() * 110, 0.16 + rand() * 0.3);
  }
  for (let i = 0; i < 55; i++) {
    const x = rand() * 1024;
    const y = 200 + rand() * 190;                // mid puffy layer
    blob(x, y, 30 + rand() * 90, 0.12 + rand() * 0.26);
  }
  // dark ominous corners
  grime(ctx, 1024, 512, rand, 22, '72,78,88', 0.5);

  const tex = finish(c);
  cache.set('sky', tex);
  return tex;
}

/* ------------------------------------------------------------ god ray */
export function rayTexture() {
  if (cache.has('ray')) return cache.get('ray');
  const [c, ctx] = makeCanvas(256, 256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, 'rgba(235,238,240,0.55)');
  g.addColorStop(0.6, 'rgba(225,230,232,0.18)');
  g.addColorStop(1, 'rgba(220,226,228,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  // soft edges horizontally
  const h = ctx.createLinearGradient(0, 0, 256, 0);
  h.addColorStop(0, 'rgba(0,0,0,1)');
  h.addColorStop(0.25, 'rgba(0,0,0,0)');
  h.addColorStop(0.75, 'rgba(0,0,0,0)');
  h.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = h;
  ctx.fillRect(0, 0, 256, 256);
  ctx.globalCompositeOperation = 'source-over';
  const tex = finish(c);
  cache.set('ray', tex);
  return tex;
}

/** blood splat for zombie hit feedback */
export function bloodTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const rad = g.createRadialGradient(32, 32, 3, 32, 32, 30);
  rad.addColorStop(0, 'rgba(150,18,10,0.95)');
  rad.addColorStop(0.55, 'rgba(110,12,6,0.5)');
  rad.addColorStop(1, 'rgba(90,10,5,0)');
  g.fillStyle = rad;
  g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 7; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 12 + Math.random() * 14;
    const x = 32 + Math.cos(a) * r, y = 32 + Math.sin(a) * r;
    g.fillStyle = 'rgba(120,14,8,0.7)';
    g.beginPath();
    g.arc(x, y, 2 + Math.random() * 4, 0, Math.PI * 2);
    g.fill();
  }
  return new THREE.CanvasTexture(c);
}

/* ------------------------------------------------------ scorch (ground) */
export function scorchTexture() {
  if (cache.has('scorch')) return cache.get('scorch');
  const [c, ctx] = makeCanvas(256, 256);
  const rand = mulberry(77);
  ctx.clearRect(0, 0, 256, 256);
  // irregular burn blotches, denser toward the centre
  for (let i = 0; i < 90; i++) {
    const a = rand() * Math.PI * 2;
    const d = Math.pow(rand(), 0.8) * 92;
    const x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d;
    const r = 14 + rand() * 40 * (1 - d / 130);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const k = 0.10 + rand() * 0.16;
    g.addColorStop(0, `rgba(12,10,8,${k.toFixed(3)})`);
    g.addColorStop(1, 'rgba(12,10,8,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  // ash flecks
  for (let i = 0; i < 160; i++) {
    const a = rand() * Math.PI * 2, d = rand() * 112;
    ctx.fillStyle = `rgba(${rand() < 0.5 ? '70,66,60' : '6,5,4'},${(0.12 + rand() * 0.25).toFixed(2)})`;
    ctx.fillRect(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 1 + rand() * 3, 1 + rand() * 2);
  }
  // fade the edge to nothing so the decal has no hard outline
  ctx.globalCompositeOperation = 'destination-in';
  const m = ctx.createRadialGradient(128, 128, 20, 128, 128, 126);
  m.addColorStop(0, 'rgba(0,0,0,1)');
  m.addColorStop(0.65, 'rgba(0,0,0,0.8)');
  m.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = m; ctx.fillRect(0, 0, 256, 256);
  const tex = finish(c);
  cache.set('scorch', tex);
  return tex;
}
