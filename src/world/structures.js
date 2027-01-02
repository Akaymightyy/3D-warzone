/**
 * STRUCTURES KIT — parametric multi-storey buildings with REAL climbable
 * staircases, balconies, rooftops and elevated walkways.
 *
 * Everything is data-driven from CONFIG.structures (one spec per building)
 * and registers:
 *   - walkable surfaces  → heights.addSurface   (floors, roofs, decks)
 *   - stair ramps        → heights.addRamp      (linear, visual steps dress it)
 *   - stair AI links     → heights.addStairLink (horde routing per floor)
 *   - y-ranged obstacles → { rect, y0, y1 }     (walls only block their floor)
 *
 * The stair core is a single-straight-flight shaft: odd flights rise
 * south→north, even flights north→south, meeting flush at each slab — a
 * classic dogleg without the landing slab. Entries happen through the
 * shaft END faces; the inner side is a solid shaft wall; a y-gated end
 * rail guards the non-entry edge of every slab. All of it is sampled
 * through heights.groundAt() every frame by player and zombies alike.
 *
 * Styles (military / urban / industrial) only swap materials and trim —
 * the zone layouts make the three bases look nothing alike.
 */
import * as THREE from 'three';
import { pbr, pbrReal, worldUV } from './pbr.js';
import { CONFIG } from '../config.js';
import { addSurface, addRamp, addStairLink, resetHeights } from './heights.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  concreteTexture, facadeTexture, rustTexture
} from './textures.js';
import {
  MATS, windowUnit, boardedWindow, rollerShutter, doorFrame,
  pilasters, trimBand, roofPack, hazardStrip, signPanel, ladder as akLadder
} from './archkit.js';

const T = 0.28;            // wall thickness
const RISE = 0.19;         // visual step rise
let _corrugated = null;

function corrugatedTexture() {
  if (_corrugated) return _corrugated;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#8a8378';
  g.fillRect(0, 0, 128, 128);
  for (let x = 0; x < 128; x += 16) {
    g.fillStyle = '#9a948a';
    g.fillRect(x, 0, 7, 128);
    g.fillStyle = '#6f6a61';
    g.fillRect(x + 10, 0, 3, 128);
  }
  for (let i = 0; i < 340; i++) {
    g.fillStyle = `rgba(${40 + Math.random() * 60},${30 + Math.random() * 40},${20 + Math.random() * 30},${0.25 + Math.random() * 0.4})`;
    const s = 1 + Math.random() * 4;
    g.fillRect(Math.random() * 128, Math.random() * 128, s, s * (1 + Math.random() * 3));
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  _corrugated = t;
  return t;
}

/** material set per zone style (+ real surface relief on the concrete / plaster parts) */
function makeStyle(kind) {
  const M = makeStyleRaw(kind);
  for (const k of ['wall', 'wallIn', 'floor', 'stair']) {
    if (kind === 'industrial' && (k === 'wall' || k === 'wallIn')) continue;   // corrugated sheet metal stays as is
    pbr(M[k], 'wall', 2, 2);
  }
  if (kind !== 'industrial') { pbr(M.trim, 'wall', 2, 1); pbr(M.roof, 'roof', 3, 3, 0.6); M.roof.color.setHex(0x9a9a9a); }

  // photo surfaces (ambientCG). Sheet-metal walls stay metal; flat walkable roofs stay as they are.
  const photo = (key, set, color) => {
    const m = pbrReal(new THREE.MeshStandardMaterial(), set, 1, 1);
    m.color.setHex(color);
    m.userData.uvTile = 2.6;      // metres per texture repeat, applied to box geometry in mesh()
    M[key] = m;
  };
  if (kind === 'military') {
    photo('wall', 'concrete012', 0xdcdfd0); photo('wallIn', 'concrete012', 0xd6d6d6);
  } else if (kind === 'urban') {
    photo('wall', 'stone106', 0xe6ddd0); photo('wallIn', 'concrete012', 0xf0eeea);
  }
  photo('floor', 'concrete012', kind === 'industrial' ? 0xb8b6b0 : 0xc8c6c0);
  return M;
}
function makeStyleRaw(kind) {
  if (kind === 'military') {
    return {
      wall: new THREE.MeshStandardMaterial({ map: concreteTexture('#97907e', 61), roughness: 0.96 }),
      wallIn: new THREE.MeshStandardMaterial({ map: concreteTexture('#8d8779', 62), roughness: 0.97 }),
      floor: new THREE.MeshStandardMaterial({ map: concreteTexture('#7f7b6e', 63), roughness: 0.98 }),
      roof: new THREE.MeshStandardMaterial({ color: 0x4c473f, roughness: 1 }),
      trim: new THREE.MeshStandardMaterial({ color: 0x5d6355, roughness: 0.9, metalness: 0.15 }),
      metal: new THREE.MeshStandardMaterial({ map: rustTexture('#666d5e', 64), roughness: 0.75, metalness: 0.35 }),
      stair: new THREE.MeshStandardMaterial({ map: concreteTexture('#8a8578', 65), roughness: 0.97 }),
      rail: new THREE.MeshStandardMaterial({ color: 0x3d4038, roughness: 0.7, metalness: 0.4 })
    };
  }
  if (kind === 'urban') {
    return {
      wall: new THREE.MeshStandardMaterial({ map: facadeTexture({ floors: 3, cols: 5, seed: 71, brick: '#a08a72' }), roughness: 0.93 }),
      wallIn: new THREE.MeshStandardMaterial({ map: concreteTexture('#a39a8c', 72), roughness: 0.95 }),
      floor: new THREE.MeshStandardMaterial({ map: concreteTexture('#8d8577', 73), roughness: 0.97 }),
      roof: new THREE.MeshStandardMaterial({ color: 0x4a443e, roughness: 1 }),
      trim: new THREE.MeshStandardMaterial({ color: 0xb0a08a, roughness: 0.9 }),
      metal: new THREE.MeshStandardMaterial({ map: rustTexture('#7d7468', 74), roughness: 0.8, metalness: 0.25 }),
      stair: new THREE.MeshStandardMaterial({ map: concreteTexture('#948d80', 75), roughness: 0.96 }),
      rail: new THREE.MeshStandardMaterial({ color: 0x2e2e30, roughness: 0.8, metalness: 0.4 })
    };
  }
  if (kind === 'industrial' && CONFIG.structureDetail) {
    // polish pass: regular-rib sheet metal (v2) instead of the noisy camo
    // blotch version — same family, far cleaner read at combat distance
    return {
      wall: MATS.corr2(0x9a8f84, 1),
      wallIn: MATS.corr2(0x8a8078, 2),
      floor: new THREE.MeshStandardMaterial({ map: concreteTexture('#6f6b62', 81), roughness: 0.98 }),
      roof: MATS.corr2(0x6d655c, 3),
      trim: new THREE.MeshStandardMaterial({ map: rustTexture('#8a5a30', 82), roughness: 0.85, metalness: 0.3 }),
      metal: new THREE.MeshStandardMaterial({ map: rustTexture('#845430', 83), roughness: 0.8, metalness: 0.35 }),
      stair: new THREE.MeshStandardMaterial({ map: rustTexture('#6d6258', 84), roughness: 0.85, metalness: 0.3 }),
      rail: new THREE.MeshStandardMaterial({ map: rustTexture('#5a4a3a', 85), roughness: 0.7, metalness: 0.5 })
    };
  }
  return {   // industrial
    wall: new THREE.MeshStandardMaterial({ map: corrugatedTexture(), color: 0x9a8f84, roughness: 0.85, metalness: 0.2 }),
    wallIn: new THREE.MeshStandardMaterial({ map: corrugatedTexture(), color: 0x8a8078, roughness: 0.9, metalness: 0.15 }),
    floor: new THREE.MeshStandardMaterial({ map: concreteTexture('#6f6b62', 81), roughness: 0.98 }),
    roof: new THREE.MeshStandardMaterial({ map: corrugatedTexture(), color: 0x6d655c, roughness: 0.9, metalness: 0.25 }),
    trim: new THREE.MeshStandardMaterial({ map: rustTexture('#8a5a30', 82), roughness: 0.85, metalness: 0.3 }),
    metal: new THREE.MeshStandardMaterial({ map: rustTexture('#845430', 83), roughness: 0.8, metalness: 0.35 }),
    stair: new THREE.MeshStandardMaterial({ map: rustTexture('#6d6258', 84), roughness: 0.85, metalness: 0.3 }),
    rail: new THREE.MeshStandardMaterial({ map: rustTexture('#5a4a3a', 85), roughness: 0.7, metalness: 0.5 })
  };
}

/* -------------------------------------------------------- helpers */

function makeKit(scene, shootables, obstacles, M) {
  const detailOn = !!CONFIG.structureDetail;
  const dressRand = (() => {
    let t = 0x9e3779b9;
    return () => {
      t += 0x6D2B79F5;
      let r = Math.imul(t ^ (t >>> 15), 1 | t);
      r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  })();

  /** dress one opening with real hardware (visual only — opening stays open) */
  const dressOpening = (side, x0, z0, x1, z1, y0, y1, o, opts = {}) => {
    if (!detailOn) return;
    const sill = o.sill ?? 1.05, head = o.head ?? 2.35;
    const w = o.w, h = head - sill;
    if (w < 0.6 || h < 0.5) return;
    const alongNS = side === 'N' || side === 'S';
    const cx = alongNS ? x0 + o.at : (side === 'E' ? x1 - T / 2 : x0 + T / 2);
    const cz = alongNS ? (side === 'S' ? z1 - T / 2 : z0 + T / 2) : z0 + o.at;
    const cy = y0 + (sill + head) / 2;
    const seed = ((o.at * 91 + y0 * 37) | 0) % 997;
    if (sill <= 0.25) {
      // ground level: door or loading shutter
      if (w >= 3.2 && head >= 3.4) {
        rollerShutter(scene, shootables, side, cx, cz, w, head + y0, { mats: MATS, open: true });
        if (opts.hazard !== false) hazardStrip(scene, cx + (side === 'E' ? 0.32 : side === 'W' ? -0.32 : 0), 0.035,
          cz + (side === 'S' ? 0.32 : side === 'N' ? -0.32 : 0), w + 0.9, 0.5,
          alongNS ? 0 : Math.PI / 2, false);
      } else if (w <= 2.6) {
        doorFrame(scene, shootables, side, cx, cy, cz, w, head - sill, {
          mats: MATS, open: dressRand() < 0.75, swing: 1.7 + dressRand() * 0.3
        });
      }
      return;
    }
    // window opening: recessed glass + frame, or boarded when derelict
    if (opts.boarded || dressRand() < 0.16) {
      boardedWindow(scene, shootables, side, cx, cy, cz, w, h, { mats: MATS, rand: dressRand, boards: 2 + (seed % 2) });
    } else {
      windowUnit(scene, shootables, side, cx, cy, cz, Math.min(w, 1.7), h, {
        mats: MATS, sillMat: M.trim, seed, streak: dressRand() > 0.55
      });
    }
  };
  const mesh = (geo, mat, x, y, z, opts = {}) => {
    if (mat.userData?.uvTile && geo.parameters?.depth) worldUV(geo, mat.userData.uvTile);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    if (opts.ry) m.rotation.y = opts.ry;
    if (opts.rz) m.rotation.z = opts.rz;
    m.castShadow = opts.shadow !== false;
    m.receiveShadow = true;
    if (opts.shoot !== false) { m.userData.shootable = true; shootables.push(m); }
    scene.add(m);
    return m;
  };

  /** axis-aligned wall piece: mesh + y-ranged obstacle */
  const wall = (x0, z0, x1, z1, y0, y1, mat, opts = {}) => {
    const w = Math.abs(x1 - x0), d = Math.abs(z1 - z0), h = Math.abs(y1 - y0);
    if (w < 0.05 || d < 0.05 || h < 0.05) return null;
    const m = mesh(new THREE.BoxGeometry(w, h, d), mat,
      (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, opts);
    if (opts.obstacle !== false) {
      obstacles.push({
        rect: [Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)],
        y0: Math.min(y0, y1), y1: Math.max(y0, y1)
      });
    }
    return m;
  };

  /** flat slab: mesh + walkable surface at its TOP face */
  const slab = (x0, z0, x1, z1, yTop, mat, opts = {}) => {
    const th = opts.th ?? 0.24;
    const w = Math.abs(x1 - x0), d = Math.abs(z1 - z0);
    if (w < 0.05 || d < 0.05) return null;
    mesh(new THREE.BoxGeometry(w, th, d), mat,
      (x0 + x1) / 2, yTop - th / 2, (z0 + z1) / 2, opts);
    if (opts.surface !== false) addSurface(x0, z0, x1, z1, yTop);
    return null;
  };

  /** railing: visual bars + knee guard (blocks falling, not bullets) */
  const rail = (x0, z0, x1, z1, yBase, opts = {}) => {
    const h = opts.h ?? 1.02;
    const axisX = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
    const len = axisX ? Math.abs(x1 - x0) : Math.abs(z1 - z0);
    if (len < 0.1) return;
    mesh(new THREE.BoxGeometry(axisX ? len : 0.06, 0.07, axisX ? 0.06 : len), M.rail,
      (x0 + x1) / 2, yBase + h, (z0 + z1) / 2, { shadow: false });
    mesh(new THREE.BoxGeometry(axisX ? len : 0.05, 0.05, axisX ? 0.05 : len), M.rail,
      (x0 + x1) / 2, yBase + h * 0.55, (z0 + z1) / 2, { shadow: false, shoot: false });
    const n = Math.max(2, Math.round(len / 1.6));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      mesh(new THREE.BoxGeometry(axisX ? 0.06 : 0.05, h, axisX ? 0.05 : 0.06), M.rail,
        x0 + (x1 - x0) * t, yBase + h / 2, z0 + (z1 - z0) * t, { shadow: false, shoot: false });
    }
    obstacles.push({
      rect: [Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)],
      y0: yBase + 0.15, y1: yBase + h + 0.05
    });
  };

  /** merged visual steps under a registered ramp */
  const steps = (geos) => {
    const m = new THREE.Mesh(mergeGeometries(geos), M.stair);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.shootable = true;
    scene.add(m);
    shootables.push(m);
    return m;
  };

  return { scene, shootables, obstacles, M, mesh, wall, slab, rail, steps, dressOpening, dressRand, detailOn };
}

/* ---------------------------------------------------- stairwell shaft */

/**
 * Stair shaft inside a tower: strip along one side wall, straight flights
 * alternating direction per storey, solid shaft wall on the inner side,
 * y-gated end rails guarding every slab's non-entry edge.
 */
function buildShaft(K, ix0, iz0, ix1, iz1, floors, fh, side) {
  const roofY = floors * fh;
  let sx0, sz0, sx1, sz1, ax;
  const LEN = Math.min(6.9, (side === 'E' || side === 'W' ? iz1 - iz0 : ix1 - ix0) - 1.0);
  if (side === 'E') { sx0 = ix1 - 1.7; sx1 = ix1; sz0 = iz0 + 0.6; sz1 = sz0 + LEN; ax = 'z'; }
  else if (side === 'W') { sx0 = ix0; sx1 = ix0 + 1.7; sz0 = iz0 + 0.6; sz1 = sz0 + LEN; ax = 'z'; }
  else if (side === 'N') { sx0 = ix0 + 0.6; sx1 = sx0 + LEN; sz0 = iz1 - 1.7; sz1 = iz1; ax = 'x'; }
  else { sx0 = ix0 + 0.6; sx1 = sx0 + LEN; sz0 = iz0; sz1 = iz0 + 1.7; ax = 'x'; }

  const inner = side === 'E' ? sx0 : side === 'W' ? sx1 : side === 'N' ? sz0 : sz1;
  const cx = (sx0 + sx1) / 2, cz = (sz0 + sz1) / 2;

  // shaft wall (inner side): solid, full height
  if (ax === 'z') K.wall(inner - 0.07, sz0, inner + 0.07, sz1, 0.55, roofY + 1.05, K.M.wallIn);
  else K.wall(sx0, inner - 0.07, sx1, inner + 0.07, 0.55, roofY + 1.05, K.M.wallIn);

  const lo = ax === 'z' ? sz0 : sx0;
  const hi = ax === 'z' ? sz1 : sx1;
  for (let k = 1; k <= floors; k++) {
    const odd = k % 2 === 1;
    const yL = (k - 1) * fh, yH = k * fh;

    // collision ramp: y0 at the rect's min side, y1 at its max side
    addRamp(sx0, sz0, sx1, sz1, odd ? yL : yH, odd ? yH : yL, ax);

    // AI link: entry just INSIDE the shaft at the low end (reachable from
    // the room floor through the open end face), exit near the high end
    const lowPt = ax === 'z'
      ? [cx, odd ? lo + 0.6 : hi - 0.6]
      : [odd ? lo + 0.6 : hi - 0.6, cz];
    const highPt = ax === 'z'
      ? [cx, odd ? hi - 0.6 : lo + 0.6]
      : [odd ? hi - 0.6 : lo + 0.6, cz];
    addStairLink(sx0, sz0, sx1, sz1, lowPt, highPt, yL, yH);

    // visual steps: odd flights build from lo, even flights from hi
    const run = hi - lo;
    const n = Math.max(10, Math.round(fh / RISE));
    const stepRun = run / n, stepRise = fh / n;
    const geos = [];
    for (let i = 0; i < n; i++) {
      const s = lo + (i + 0.5) * stepRun;
      const h = stepRise * (i + 1);
      const g = new THREE.BoxGeometry(
        ax === 'z' ? (sx1 - sx0) : stepRun + 0.03, h, ax === 'z' ? (stepRun + 0.03) : (sz1 - sz0));
      const px = ax === 'z' ? cx : s;
      const pz = ax === 'z' ? s : cz;
      g.translate(px, yL + h / 2, pz);
      geos.push(g);
    }
    K.steps(geos);

    // end rail at the slab's non-entry edge (odd k → min side, even k → max)
    const railAt = odd ? lo : hi;
    const ry = k * fh;
    if (ax === 'z') K.wall(sx0, railAt - 0.12, sx1, railAt + 0.12, ry - 0.3, ry + 1.02, K.M.trim);
    else K.wall(railAt - 0.12, sz0, railAt + 0.12, sz1, ry - 0.3, ry + 1.02, K.M.trim);
  }
  return { sx0, sz0, sx1, sz1, ax, cx, cz };
}

/* ------------------------------------------------------- facade walls */

/**
 * One storey of wall on one side, with door/window openings.
 * openings: [{ at, w, sill, head }] in metres along the side from its min.
 */
function facadeSide(K, x0, z0, x1, z1, side, y0, y1, openings, mat) {
  const segs = [];
  const EPS = 0.001;
  openings = openings.filter((o) => o.w > 0.2).sort((a, b) => a.at - b.at);
  const L = side === 'N' || side === 'S' ? x1 - x0 : z1 - z0;
  let pos = 0;
  for (const o of openings) {
    const a = Math.max(0, o.at - o.w / 2), b = Math.min(L, o.at + o.w / 2);
    if (a > pos + EPS) segs.push([pos, a, 'solid', 0]);
    const sill = o.sill ?? 1.05, head = o.head ?? 2.35;
    const hgt = y1 - y0;
    if (sill > 0.25 && sill < hgt - 0.2) segs.push([a, b, 'sill', sill]);
    if (head < hgt - 0.2) segs.push([a, b, 'head', head]);
    pos = b;
  }
  if (pos < L - EPS) segs.push([pos, L, 'solid', 0]);

  const put = (a, b, kind, extra) => {
    const len = b - a;
    if (len < 0.08) return;
    let yy0 = y0, yy1 = y1;
    if (kind === 'sill') yy1 = y0 + extra;
    if (kind === 'head') yy0 = y0 + extra;
    if (side === 'N') K.wall(x0 + a, z0, x0 + b, z0 + T, yy0, yy1, mat);
    else if (side === 'S') K.wall(x0 + a, z1 - T, x0 + b, z1, yy0, yy1, mat);
    else if (side === 'W') K.wall(x0, z0 + a, x0 + T, z0 + b, yy0, yy1, mat);
    else K.wall(x1 - T, z0 + a, x1, z0 + b, yy0, yy1, mat);
  };
  for (const [a, b, kind, extra] of segs) put(a, b, kind, extra);
  if (K.dressOpening) {
    for (const o of openings) K.dressOpening(side, x0, z0, x1, z1, y0, y1, o, K.dressOpts || {});
  }
}

/** evenly spaced window openings for a side of length L */
function windowGrid(L, n, w = 1.5) {
  const out = [];
  if (n <= 0) return out;
  const gap = L / n;
  for (let i = 0; i < n; i++) out.push({ at: gap * (i + 0.5), w });
  return out;
}

/* -------------------------------------------------------- builders */

/**
 * Multi-storey enterable tower: ground door, per-storey windows, interior
 * slabs around a stair shaft, roof with parapet, optional balconies and
 * partitions.
 */
function buildTower(K, spec) {
  const { x, z, w, d } = spec;
  const floors = spec.floors ?? 2;
  const fh = spec.fh ?? 3.2;
  const door = spec.door ?? 'S';
  const stairSide = spec.stairSide ?? 'E';
  const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
  const ix0 = x0 + T, ix1 = x1 - T, iz0 = z0 + T, iz1 = z1 - T;
  const roofY = floors * fh;

  K.slab(x0, z0, x1, z1, 0.12, K.M.floor, { th: 0.12 });

  const H = buildShaft(K, ix0, iz0, ix1, iz1, floors, fh, stairSide);

  // interior slabs + roof deck (hole = strip rect)
  for (let k = 1; k <= floors; k++) {
    const y = k * fh;
    const pieces = H.ax === 'z'
      ? [[ix0, iz0, H.sx0, iz1], [H.sx0, iz0, ix1, H.sz0], [H.sx0, H.sz1, ix1, iz1]]
      : [[ix0, iz0, ix1, H.sz0], [ix0, H.sz0, H.sx0, iz1], [H.sx1, H.sz0, ix1, iz1]];
    for (const [a, b, c, dd] of pieces) {
      if (c - a > 0.2 && dd - b > 0.2) {
        K.slab(a, b, c, dd, y, k === floors ? K.M.roof : K.M.floor,
          { th: k === floors ? 0.3 : 0.24 });
      }
    }
  }

  // facades per storey
  for (let s = 0; s < floors; s++) {
    const y0 = s * fh, y1 = (s + 1) * fh;
    for (const sd of ['N', 'S', 'E', 'W']) {
      const L = sd === 'N' || sd === 'S' ? w - 2 * T : d - 2 * T;
      const ops = [];
      if (s === 0 && sd === door) {
        ops.push({ at: L / 2, w: 2.0, sill: 0, head: 2.2 });
      } else {
        const bal = (spec.balconies || []).find((b) => b.floor === s + 1 && b.side === sd);
        if (bal) ops.push({ at: L / 2, w: 1.5, sill: 0, head: 2.3 });
        for (const wn of windowGrid(L, Math.max(1, Math.round(L / 3.6)))) {
          if (bal && Math.abs(wn.at - L / 2) < L / 4) continue;
          ops.push(wn);
        }
      }
      facadeSide(K, x0, z0, x1, z1, sd, y0, y1, ops, K.M.wall);
    }
  }

  // interior partition on upper floors (one divider + doorway)
  for (let s = 1; s < floors; s++) {
    const y0 = s * fh;
    if (H.ax === 'z') {
      const mid = (iz0 + iz1) / 2;
      const leftW = (H.sx0 - T) - ix0;
      if (leftW > 1.6) {
        K.wall(ix0, mid - T / 2, ix0 + leftW / 2 - 0.75, mid + T / 2, y0, y0 + fh, K.M.wallIn);
        K.wall(ix0 + leftW / 2 + 0.75, mid - T / 2, H.sx0 - T, mid + T / 2, y0, y0 + fh, K.M.wallIn);
        K.wall(ix0 + leftW / 2 - 0.75, mid - T / 2, ix0 + leftW / 2 + 0.75, mid + T / 2, y0 + 2.15, y0 + fh, K.M.wallIn);
      }
    } else {
      const mid = (ix0 + ix1) / 2;
      const leftD = (H.sz0 - T) - iz0;
      if (leftD > 1.6) {
        K.wall(mid - T / 2, iz0, mid + T / 2, iz0 + leftD / 2 - 0.75, y0, y0 + fh, K.M.wallIn);
        K.wall(mid - T / 2, iz0 + leftD / 2 + 0.75, mid + T / 2, H.sz0 - T, y0, y0 + fh, K.M.wallIn);
        K.wall(mid - T / 2, iz0 + leftD / 2 - 0.75, mid + T / 2, iz0 + leftD / 2 + 0.75, y0 + 2.15, y0 + fh, K.M.wallIn);
      }
    }
  }

  // balconies: deck + rails outside the facade (door gap handled above)
  for (const b of spec.balconies || []) {
    const y = b.floor * fh;
    const bw = b.w ?? 3.6, dep = 1.55;
    const mid = b.side === 'N' || b.side === 'S' ? x : z;
    if (b.side === 'S') {
      K.slab(mid - bw / 2, z1, mid + bw / 2, z1 + dep, y, K.M.floor, { th: 0.2 });
      K.rail(mid - bw / 2, z1 + dep - 0.06, mid + bw / 2, z1 + dep, y);
      K.rail(mid - bw / 2, z1 + 0.05, mid - bw / 2 + 0.06, z1 + dep, y);
      K.rail(mid + bw / 2 - 0.06, z1 + 0.05, mid + bw / 2, z1 + dep, y);
    } else if (b.side === 'N') {
      K.slab(mid - bw / 2, z0 - dep, mid + bw / 2, z0, y, K.M.floor, { th: 0.2 });
      K.rail(mid - bw / 2, z0 - dep, mid + bw / 2, z0 - dep + 0.06, y);
      K.rail(mid - bw / 2, z0 - dep, mid - bw / 2 + 0.06, z0 - 0.05, y);
      K.rail(mid + bw / 2 - 0.06, z0 - dep, mid + bw / 2, z0 - 0.05, y);
    } else if (b.side === 'E') {
      K.slab(x1, mid - bw / 2, x1 + dep, mid + bw / 2, y, K.M.floor, { th: 0.2 });
      K.rail(x1 + dep - 0.06, mid - bw / 2, x1 + dep, mid + bw / 2, y);
      K.rail(x1 + 0.05, mid - bw / 2, x1 + dep, mid - bw / 2 + 0.06, y);
      K.rail(x1 + 0.05, mid + bw / 2 - 0.06, x1 + dep, mid + bw / 2, y);
    } else {
      K.slab(x0 - dep, mid - bw / 2, x0, mid + bw / 2, y, K.M.floor, { th: 0.2 });
      K.rail(x0 - dep, mid - bw / 2, x0 - dep + 0.06, mid + bw / 2, y);
      K.rail(x0 - dep, mid - bw / 2, x0 - 0.05, mid - bw / 2 + 0.06, y);
      K.rail(x0 - dep, mid + bw / 2 - 0.06, x0 - 0.05, mid + bw / 2, y);
    }
  }

  // roof parapet (y-gated at roof level)
  const par = 0.85;
  K.wall(x0, z0, x1, z0 + 0.22, roofY, roofY + par, K.M.wall);
  K.wall(x0, z1 - 0.22, x1, z1, roofY, roofY + par, K.M.wall);
  K.wall(x0, z0, x0 + 0.22, z1, roofY, roofY + par, K.M.wall);
  K.wall(x1 - 0.22, z0, x1, z1, roofY, roofY + par, K.M.wall);
  // canopy over the stair exit
  K.mesh(new THREE.BoxGeometry(H.ax === 'z' ? 2.8 : 2.4, 0.12, H.ax === 'z' ? 2.4 : 2.8),
    K.M.roof, H.cx, roofY + 2.4, H.cz);
  if (K.detailOn) {
    roofPack(K.scene, K.shootables, x0, z0, x1, z1, roofY, {
      seed: (spec.seed ?? (x * 31 + z)) | 0, parH: 0.85, capMat: K.M.trim,
      ac: 1, vents: 2, duct: false, skylight: false, antenna: true, hatch: false
    });
    if (spec.sign) {
      const [sx, sz, sy] = sideSignPos(door, x0, x1, z0, z1);
      signPanel(K.scene, K.shootables, spec.sign, spec.signSub || '', Math.min(4.6, w * 0.5), 0.8, sx, sy, sz,
        door === 'S' ? Math.PI : door === 'N' ? 0 : door === 'E' ? Math.PI / 2 : -Math.PI / 2, { shoot: false });
    }
  }
}

/** sign position just off a facade side (outside the wall plane) */
function sideSignPos(side, x0, x1, z0, z1) {
  if (side === 'S') return [(x0 + x1) / 2, z1 + 0.1, 2.55];
  if (side === 'N') return [(x0 + x1) / 2, z0 - 0.1, 2.55];
  if (side === 'E') return [x1 + 0.1, (z0 + z1) / 2, 2.55];
  return [x0 - 0.1, (z0 + z1) / 2, 2.55];
}

/**
 * One-storey hall with roof access via an external stair (barracks,
 * shops). doors: [{ side, at, w }]; partitions: [x0,z0,x1,z1,h?]
 */
function buildHall(K, spec) {
  const { x, z, w, d } = spec;
  const fh = spec.fh ?? 3.3;
  const doors = spec.doors || [{ side: 'S' }];
  const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
  K.slab(x0, z0, x1, z1, 0.12, K.M.floor, { th: 0.12 });

  for (const sd of ['N', 'S', 'E', 'W']) {
    const L = sd === 'N' || sd === 'S' ? w - 2 * T : d - 2 * T;
    const ops = [];
    const dr = doors.find((o) => o.side === sd);
    if (dr) ops.push({ at: dr.at ?? L / 2, w: dr.w ?? 2.0, sill: 0, head: 2.25 });
    if (spec.win !== false) {
      for (const wn of windowGrid(L, Math.max(1, Math.round(L / 3.8)), 1.3)) {
        if (dr && Math.abs(wn.at - (dr.at ?? L / 2)) < 1.7) continue;
        ops.push(wn);
      }
    }
    facadeSide(K, x0, z0, x1, z1, sd, 0, fh, ops, K.M.wall);
  }

  // roof deck + parapet with a gap where the external stair LANDS
  K.slab(x0, z0, x1, z1, fh, K.M.roof, { th: 0.26 });
  const gapSide = spec.stairSide ?? 'E';
  const at = spec.stairAt ?? 1.4;
  const runE = Math.max(5.6, fh / 0.52);
  const startE = Math.max(0.4, Math.min(at, d - runE - 0.3));
  const gLen = 2.0;
  // gap centered on the stair arrival point (top of the flight)
  const gapMid = Math.min(Math.max(startE + runE, gLen / 2 + 0.2), d - gLen / 2 - 0.2);
  const par = 0.8;
  const seg = (sd, a0, a1) => {
    if (a1 - a0 < 0.1) return;
    if (sd === 'N') K.wall(x0 + a0, z0, x0 + a1, z0 + 0.22, fh, fh + par, K.M.wall);
    else if (sd === 'S') K.wall(x0 + a0, z1 - 0.22, x0 + a1, z1, fh, fh + par, K.M.wall);
    else if (sd === 'W') K.wall(x0, z0 + a0, x0 + 0.22, z0 + a1, fh, fh + par, K.M.wall);
    else K.wall(x1 - 0.22, z0 + a0, x1, z0 + a1, fh, fh + par, K.M.wall);
  };
  seg('N', 0, w);
  seg('S', 0, w);
  seg(gapSide === 'E' ? 'W' : 'E', 0, d);
  if (gapSide === 'E') { seg('E', 0, gapMid - gLen / 2); seg('E', gapMid + gLen / 2, d); }
  else { seg('W', 0, gapMid - gLen / 2); seg('W', gapMid + gLen / 2, d); }
  buildExtStair(K, x0, z0, x1, z1, fh, gapSide, startE, spec.stairW ?? 1.4);

  for (const p of spec.partitions || []) {
    K.wall(p[0], p[1], p[2], p[3], 0, p[4] ?? 2.6, K.M.wallIn);
  }
  if (K.detailOn) {
    roofPack(K.scene, K.shootables, x0, z0, x1, z1, fh, {
      seed: ((spec.x * 17 + spec.z) | 0) % 999, parH: 0.8, capMat: K.M.trim,
      ac: 1, vents: 2, duct: false, skylight: false, antenna: false, hatch: false
    });
  }
}

/** external stair hugging the E/W wall up to the roof gap */
function buildExtStair(K, x0, z0, x1, z1, fh, side, at, sw = 1.4) {
  const run = Math.max(5.6, fh / 0.52);
  // keep the top inside the side length, sliding the start down if needed
  const start = Math.max(0.4, Math.min(at, z1 - z0 - run - 0.3));
  const rx0 = side === 'E' ? x1 - 0.25 : x0 - 0.12 - sw;
  const rx1 = side === 'E' ? x1 + 0.12 + sw : x0 + 0.25;   // overlap the roof edge
  const rz0 = z0 + start;
  const rz1 = z0 + start + run;
  addRamp(rx0, rz0, rx1, rz1, 0, fh, 'z');
  addStairLink(rx0, rz0, rx1, rz1,
    [side === 'E' ? x1 + sw / 2 : x0 - sw / 2, rz0 - 0.7],   // entry at the LOW end
    [side === 'E' ? x1 + sw / 2 : x0 - sw / 2, rz1 + 0.6], 0, fh);
  const n = Math.max(10, Math.round(fh / RISE));
  const stepRun = (rz1 - rz0) / n, stepRise = fh / n;
  const geos = [];
  for (let i = 0; i < n; i++) {
    const g = new THREE.BoxGeometry(rx1 - rx0, stepRise * (i + 1), stepRun + 0.03);
    g.translate((rx0 + rx1) / 2, (stepRise * (i + 1)) / 2, rz0 + (i + 0.5) * stepRun);
    geos.push(g);
  }
  K.steps(geos);
  K.rail(side === 'E' ? rx1 - 0.06 : rx0 + 0.06, rz0, side === 'E' ? rx1 : rx0, rz1, 0, { h: fh + 1.0 });
  for (let i = 1; i < 4; i++) {
    const yy = fh * (i / 4);
    K.mesh(new THREE.BoxGeometry(0.14, yy, 0.14), K.M.metal,
      side === 'E' ? rx1 - 0.2 : rx0 + 0.2, yy / 2, rz0 + (rz1 - rz0) * (i / 4), { shoot: false });
  }
}

/**
 * Big shed with a mezzanine gallery (hangar / warehouse): tall walls,
 * wide door openings, deck along the back with one straight flight.
 */
function buildHangar(K, spec) {
  const { x, z, w, d } = spec;
  const fh = spec.fh ?? 6.8;
  const mezY = spec.mezY ?? 3.4;
  const mezDepth = spec.mezDepth ?? 4.2;
  const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
  const iz0t = z0 + T, ix0t = x0 + T, ix1t = x1 - T;
  K.slab(x0, z0, x1, z1, 0.12, K.M.floor, { th: 0.12 });

  for (const sd of ['N', 'S', 'E', 'W']) {
    const L = sd === 'N' || sd === 'S' ? w - 2 * T : d - 2 * T;
    const ops = [];
    if (sd === 'S') ops.push({ at: L / 2, w: Math.min(6.5, L * 0.52), sill: 0, head: 4.6 });
    else if (sd === 'N') ops.push({ at: L / 2, w: Math.min(4.4, L * 0.4), sill: 0, head: 4.0 });
    else {
      ops.push({ at: L * 0.2, w: 2.2, sill: 0, head: 2.6 });
      ops.push({ at: L * 0.8, w: 2.2, sill: 0, head: 2.6 });
    }
    facadeSide(K, x0, z0, x1, z1, sd, 0, fh, ops, K.M.wall);
  }
  K.slab(x0, z0, x1, z1, fh, K.M.roof, { th: 0.3 });

  // mezzanine deck along the north side
  const deckZ1 = iz0t + mezDepth;
  K.slab(ix0t, iz0t, ix1t, deckZ1, mezY, K.M.floor, { th: 0.24 });
  const stairX = ix1t - 2.4;
  K.rail(ix0t, deckZ1 - 0.07, stairX - 1.0, deckZ1, mezY);
  K.rail(stairX + 1.0, deckZ1 - 0.07, ix1t, deckZ1, mezY);
  K.rail(ix0t, iz0t + 0.04, ix0t + 0.1, deckZ1, mezY);

  // flight from the hall floor up to the deck edge (low end south).
  // Ramp y: LOW (hall floor) at the max side, deck height at the min side.
  const run = Math.max(5.8, mezY / 0.52);
  const frz0 = deckZ1 - 0.3;
  const frz1 = frz0 + run;
  addRamp(stairX - 0.75, frz0, stairX + 0.75, frz1, mezY, 0.12, 'z');
  addStairLink(stairX - 0.75, frz0, stairX + 0.75, frz1,
    [stairX, frz1 + 0.8], [stairX, frz0 - 0.8], 0.12, mezY);
  const n = Math.max(12, Math.round(mezY / RISE));
  const stepRun = run / n, stepRise = (mezY - 0.12) / n;
  const geos = [];
  for (let i = 0; i < n; i++) {
    const zz = frz1 - (i + 0.5) * stepRun;
    const g = new THREE.BoxGeometry(1.5, stepRise * (i + 1), stepRun + 0.03);
    g.translate(stairX, 0.12 + (stepRise * (i + 1)) / 2, zz);
    geos.push(g);
  }
  K.steps(geos);
  K.rail(stairX - 0.79, frz0, stairX - 0.73, frz1, 0, { h: mezY + 1.0 });
  K.rail(stairX + 0.73, frz0, stairX + 0.79, frz1, 0, { h: mezY + 1.0 });
  for (let i = 0; i < 4; i++) {
    const cxx = ix0t + (ix1t - ix0t) * (0.12 + i * 0.25);
    K.mesh(new THREE.BoxGeometry(0.3, mezY, 0.3), K.M.metal, cxx, mezY / 2, deckZ1 - 0.4);
  }
  if (K.detailOn) {
    // facade rhythm: concrete pilasters between the bays
    pilasters(K.scene, K.shootables, 'S', [x0, z1 - T, x1, z1], 0.4, fh - 0.25,
      Math.max(4, Math.round(w / 5.4)), { mats: MATS, seed: (x * 13) % 31, w: 0.48, d: 0.22 });
    pilasters(K.scene, K.shootables, 'N', [x0, z0, x1, z0 + T], 0.4, fh - 0.25,
      Math.max(4, Math.round(w / 5.4)), { mats: MATS, seed: (x * 13) % 31, w: 0.44, d: 0.18 });
    // roof plant + edge trim (parH matches the slab)
    roofPack(K.scene, K.shootables, x0, z0, x1, z1, fh, {
      seed: ((x * 29 + z) | 0) % 991, parH: 0.3, capMat: K.M.trim,
      ac: 2, vents: 4, duct: true, skylight: w > 20, antenna: false, hatch: true
    });
    // gutter + corner downpipes
    const MET = MATS;
    K.mesh(new THREE.BoxGeometry(w + 0.5, 0.18, 0.22), MET.galv(), x, fh + 0.28, z1 + 0.24);
    K.mesh(new THREE.BoxGeometry(w + 0.5, 0.18, 0.22), MET.galv(), x, fh + 0.28, z0 - 0.24);
    for (const s of [-1, 1]) {
      K.mesh(new THREE.CylinderGeometry(0.07, 0.07, fh - 0.3, 6), MET.galv(), x + s * (w / 2 + 0.2), (fh - 0.3) / 2 + 0.1, z1 + 0.24);
    }
    // landmark signage over the main entrance
    if (spec.sign) {
      signPanel(K.scene, K.shootables, spec.sign, spec.signSub || 'PORT AUTHORITY', Math.min(7.5, w * 0.55), 1.0,
        x, fh - 0.55, z1 + 0.14, Math.PI, { bg: '#2e3a44', color: '#e8e4d2', subColor: '#c9a227', size: 62, shoot: false });
    }
    // band trim under the roofline
    trimBand(K.scene, K.shootables, [x0, z0, x1, z1], fh - 0.35, 0.16, 0.07, K.M.trim, { shadow: false, shoot: false });
  }
}

/**
 * Low enterable bunker with a thick roof and an external stair
 * (military armory / command post).
 */
function buildBunker(K, spec) {
  const { x, z, w, d } = spec;
  const fh = spec.fh ?? 2.8;
  const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
  K.slab(x0, z0, x1, z1, 0.14, K.M.floor, { th: 0.14 });
  for (const sd of ['N', 'S', 'E', 'W']) {
    const L = sd === 'N' || sd === 'S' ? w - 2 * T : d - 2 * T;
    const ops = [];
    if (sd === 'S' || sd === 'N') ops.push({ at: L / 2, w: 1.9, sill: 0, head: 2.15 });
    else ops.push({ at: L * 0.3, w: 1.0, sill: 0.85, head: 1.95 });
    facadeSide(K, x0, z0, x1, z1, sd, 0, fh, ops, K.M.wall);
  }
  K.slab(x0, z0, x1, z1, fh, K.M.roof, { th: 0.4 });
  const par = 0.55;
  const gapSide = spec.stairSide ?? 'W';
  const atB = spec.stairAt ?? 1.0;
  const runB = Math.max(5.6, fh / 0.52);
  const startB = Math.max(0.4, Math.min(atB, d - runB - 0.3));
  const gLenB = 1.8;
  const gapMidB = Math.min(Math.max(startB + runB, gLenB / 2 + 0.2), d - gLenB / 2 - 0.2);
  const seg = (sd, a0, a1) => {
    if (a1 - a0 < 0.1) return;
    if (sd === 'N') K.wall(x0 + a0, z0, x0 + a1, z0 + 0.2, fh, fh + par, K.M.wall);
    else if (sd === 'S') K.wall(x0 + a0, z1 - 0.2, x0 + a1, z1, fh, fh + par, K.M.wall);
    else if (sd === 'W') K.wall(x0, z0 + a0, x0 + 0.2, z0 + a1, fh, fh + par, K.M.wall);
    else K.wall(x1 - 0.2, z0 + a0, x1, z0 + a1, fh, fh + par, K.M.wall);
  };
  seg('N', 0, w);
  seg('S', 0, w);
  seg(gapSide === 'E' ? 'W' : 'E', 0, d);
  if (gapSide === 'E') { seg('E', 0, gapMidB - gLenB / 2); seg('E', gapMidB + gLenB / 2, d); }
  else { seg('W', 0, gapMidB - gLenB / 2); seg('W', gapMidB + gLenB / 2, d); }
  buildExtStair(K, x0, z0, x1, z1, fh, gapSide, startB, 1.3);
  if (K.detailOn) {
    doorFrame(K.scene, K.shootables, 'S', x, 1.08, z1, 1.9, 2.15, { mats: MATS, open: false, frameMat: MATS.darkFrame() });
    // vent stacks on the roof
    const MET = MATS;
    for (const [vx, vz] of [[x + w * 0.22, z - d * 0.2], [x - w * 0.25, z + d * 0.15]]) {
      K.mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.55, 8), MET.galv(), vx, fh + 0.55 + 0.27, vz);
      K.mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 8), MET.plant(0x9aa0a4), vx, fh + 0.85, vz);
    }
  }
}

/**
 * Watchtower: 4 legs, sniper deck at `h`, steep straight stair to the
 * deck, cabin + roof. Fully climbable by player and zombies.
 */
function buildWatchtower(K, spec) {
  const { x, z } = spec;
  const h = spec.h ?? 5.4;
  const sz = spec.size ?? 3.2;
  const dir = spec.stairDir ?? 'S';
  for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const leg = K.mesh(new THREE.BoxGeometry(0.22, h, 0.22), K.M.metal,
      x + lx * (sz / 2 - 0.3), h / 2, z + lz * (sz / 2 - 0.3));
    leg.rotation.z = lx * 0.05;
    leg.rotation.x = lz * 0.05;
  }
  K.slab(x - sz / 2, z - sz / 2, x + sz / 2, z + sz / 2, h, K.M.floor, { th: 0.16 });
  const r0 = sz / 2 - 0.04;
  const gz = dir === 'S' ? z + r0 : dir === 'N' ? z - r0 : null;
  const gx = dir === 'E' ? x + r0 : dir === 'W' ? x - r0 : null;
  if (gz !== null) {
    K.rail(x - r0, gz - 0.05, x - 1.0, gz, h);
    K.rail(x + 1.0, gz - 0.05, x + r0, gz, h);
    K.rail(x - r0, z - r0 - 0.02, x + r0, z - r0 + 0.04, h);
    K.rail(x - r0, z - r0, x - r0 + 0.06, z + r0, h);
    K.rail(x + r0 - 0.06, z - r0, x + r0, z + r0, h);
  } else {
    K.rail(gx - 0.05, z - r0, gx, z - 1.0, h);
    K.rail(gx - 0.05, z + 1.0, gx, z + r0, h);
    K.rail(x - r0 - 0.02, z - r0, x - r0 + 0.04, z + r0, h);
    K.rail(x - r0, z - r0, x + r0, z - r0 + 0.06, h);
    K.rail(x - r0, z + r0 - 0.06, x + r0, z + r0, h);
  }
  K.mesh(new THREE.BoxGeometry(sz - 0.9, 1.5, sz - 0.9), K.M.metal, x, h + 0.85, z);
  K.mesh(new THREE.BoxGeometry(sz + 0.2, 0.12, sz + 0.2), K.M.roof, x, h + 1.75, z, { rz: 0.04 });
  if (K.detailOn) {
    const MET = MATS;
    // X-braces between the splayed legs (two faces)
    for (const [lx, lz] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) {
      const br = K.mesh(new THREE.BoxGeometry(0.07, h * 0.72, 0.07), MET.galv(),
        x + lx * (sz / 4 - 0.1), h * 0.36, z + lz * (sz / 4 - 0.1), { shoot: false });
      br.rotation.z = lx * 0.24;
      br.rotation.x = -lz * 0.24;
    }
    // cabin glazing band + open firing slit
    for (const [gx, gz, gy, gw] of [
      [x, z + (sz - 0.9) / 2, h + 1.05, sz - 1.0],
      [x, z - (sz - 0.9) / 2, h + 1.05, sz - 1.0],
      [x + (sz - 0.9) / 2, z, h + 1.05, sz - 1.0],
      [x - (sz - 0.9) / 2, z, h + 1.05, sz - 1.0]
    ]) {
      const alongZ = Math.abs(gx - x) > 0.01;
      K.mesh(new THREE.BoxGeometry(alongZ ? 0.05 : gw, 0.42, alongZ ? gw : 0.05), MET.glass(), gx, gy, gz, { shadow: false, shoot: false });
    }
    // antenna + guy wires on the roof
    K.mesh(new THREE.CylinderGeometry(0.03, 0.04, 1.7, 6), MET.galv(), x + sz * 0.2, h + 2.6, z + sz * 0.2, { shadow: false, shoot: false });
  }

  // steep stair from ground to deck on side `dir`
  const run = Math.max(7.2, h / 0.62);
  let rx0, rz0, rx1, rz1;
  if (dir === 'S') { rx0 = x - 0.75; rx1 = x + 0.75; rz0 = z + sz / 2; rz1 = z + sz / 2 + run; }
  else if (dir === 'N') { rx0 = x - 0.75; rx1 = x + 0.75; rz0 = z - sz / 2 - run; rz1 = z - sz / 2; }
  else if (dir === 'E') { rx0 = x + sz / 2; rx1 = x + sz / 2 + run; rz0 = z - 0.75; rz1 = z + 0.75; }
  else { rx0 = x - sz / 2 - run; rx1 = x - sz / 2; rz0 = z - 0.75; rz1 = z + 0.75; }
  const ax = dir === 'S' || dir === 'N' ? 'z' : 'x';
  const ascendPos = dir === 'S' || dir === 'E';   // low end at min side?
  addRamp(rx0, rz0, rx1, rz1, ascendPos ? 0 : h, ascendPos ? h : 0, ax);
  // AI link: entry at the LOW end (ground), exit at the deck edge
  const entryPt = ax === 'z'
    ? [x, ascendPos ? rz1 + 0.8 : rz0 - 0.8]
    : [ascendPos ? rx1 + 0.8 : rx0 - 0.8, z];
  const exitPt = ax === 'z'
    ? [x, ascendPos ? rz0 - 0.8 : rz1 + 0.8]
    : [ascendPos ? rx0 - 0.8 : rx1 + 0.8, z];
  addStairLink(rx0, rz0, rx1, rz1, entryPt, exitPt, 0, h);

  const n = Math.max(14, Math.round(h / RISE));
  const runLen = ax === 'z' ? Math.abs(rz1 - rz0) : Math.abs(rx1 - rx0);
  const stepRun = runLen / n, stepRise = h / n;
  const geos = [];
  for (let i = 0; i < n; i++) {
    const t = i + 0.5;
    const px = ax === 'z' ? x
      : (ascendPos ? rx0 + t * stepRun : rx1 - t * stepRun);
    const pz = ax === 'z'
      ? (ascendPos ? rz0 + t * stepRun : rz1 - t * stepRun)
      : z;
    const g = new THREE.BoxGeometry(
      ax === 'z' ? 1.5 : stepRun + 0.03, stepRise * (i + 1), ax === 'z' ? (stepRun + 0.03) : 1.5);
    g.translate(px, (stepRise * (i + 1)) / 2, pz);
    geos.push(g);
  }
  K.steps(geos);
  if (ax === 'z') {
    K.rail(rx0 - 0.05, Math.min(rz0, rz1), rx0 + 0.01, Math.max(rz0, rz1), 0, { h: h + 1.0 });
    K.rail(rx1 - 0.01, Math.min(rz0, rz1), rx1 + 0.05, Math.max(rz0, rz1), 0, { h: h + 1.0 });
  } else {
    K.rail(Math.min(rx0, rx1), rz0 - 0.05, Math.max(rx0, rx1), rz0 + 0.01, 0, { h: h + 1.0 });
    K.rail(Math.min(rx0, rx1), rz1 - 0.01, Math.max(rx0, rx1), rz1 + 0.05, 0, { h: h + 1.0 });
  }
}

/**
 * Elevated catwalk: axis-aligned polyline of decks at height y with
 * rails, columns and optional end flights. points: [[x,z], ...]
 * stairs: [{ end: 0|1, dir: 'N'|'S'|'E'|'W' }]
 */
function buildCatwalk(K, spec) {
  const y = spec.y ?? 4.2;
  const w = spec.w ?? 1.3;
  const pts = spec.points;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const x0 = Math.min(ax, bx) - (ax === bx ? w / 2 : 0);
    const x1 = Math.max(ax, bx) + (ax === bx ? w / 2 : 0);
    const z0 = Math.min(az, bz) - (az === bz ? w / 2 : 0);
    const z1 = Math.max(az, bz) + (az === bz ? w / 2 : 0);
    K.slab(x0, z0, x1, z1, y, K.M.metal, { th: 0.16 });
    if (ax === bx) {
      K.rail(x0, z0, x1, z0 + 0.06, y);
      K.rail(x0, z1 - 0.06, x1, z1, y);
    } else {
      K.rail(x0, z0, x0 + 0.06, z1, y);
      K.rail(x1 - 0.06, z0, x1, z1, y);
    }
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(len / 5));
    for (let c = 0; c <= n; c++) {
      const t = c / n;
      K.mesh(new THREE.BoxGeometry(0.22, y, 0.22), K.M.metal,
        ax + (bx - ax) * t, y / 2, az + (bz - az) * t, { shoot: false });
    }
  }
  for (const st of spec.stairs || []) {
    const [px, pz] = st.end === 0 ? pts[0] : pts[pts.length - 1];
    const run = Math.max(6.0, y / 0.55);
    let rx0, rz0, rx1, rz1;
    if (st.dir === 'S') { rx0 = px - 0.7; rx1 = px + 0.7; rz0 = pz + 0.4; rz1 = pz + 0.4 + run; }
    else if (st.dir === 'N') { rx0 = px - 0.7; rx1 = px + 0.7; rz0 = pz - 0.4 - run; rz1 = pz - 0.4; }
    else if (st.dir === 'E') { rx0 = px + 0.4; rx1 = px + 0.4 + run; rz0 = pz - 0.7; rz1 = pz + 0.7; }
    else { rx0 = px - 0.4 - run; rx1 = px - 0.4; rz0 = pz - 0.7; rz1 = pz + 0.7; }
    const ax = st.dir === 'N' || st.dir === 'S' ? 'z' : 'x';
    const ascendPos = st.dir === 'S' || st.dir === 'E';   // low end at min side
    addRamp(rx0, rz0, rx1, rz1, ascendPos ? 0 : y, ascendPos ? y : 0, ax);
    const entryPt = ax === 'z'
      ? [px, ascendPos ? rz1 + 0.8 : rz0 - 0.8]
      : [ascendPos ? rx1 + 0.8 : rx0 - 0.8, pz];
    const exitPt = ax === 'z'
      ? [px, ascendPos ? rz0 - 0.8 : rz1 + 0.8]
      : [ascendPos ? rx0 - 0.8 : rx1 + 0.8, pz];
    addStairLink(rx0, rz0, rx1, rz1, entryPt, exitPt, 0, y);
    const n = Math.max(12, Math.round(y / RISE));
    const runLen = ax === 'z' ? Math.abs(rz1 - rz0) : Math.abs(rx1 - rx0);
    const stepRun = runLen / n, stepRise = y / n;
    const geos = [];
    for (let i = 0; i < n; i++) {
      const t = i + 0.5;
      const sx = ax === 'z' ? px : (ascendPos ? rx0 + t * stepRun : rx1 - t * stepRun);
      const szz = ax === 'z' ? (ascendPos ? rz0 + t * stepRun : rz1 - t * stepRun) : pz;
      const g = new THREE.BoxGeometry(
        ax === 'z' ? 1.4 : stepRun + 0.03, stepRise * (i + 1), ax === 'z' ? (stepRun + 0.03) : 1.4);
      g.translate(sx, (stepRise * (i + 1)) / 2, szz);
      geos.push(g);
    }
    K.steps(geos);
    if (ax === 'z') {
      K.rail(rx0 - 0.05, Math.min(rz0, rz1), rx0 + 0.01, Math.max(rz0, rz1), 0, { h: y + 1.0 });
      K.rail(rx1 - 0.01, Math.min(rz0, rz1), rx1 + 0.05, Math.max(rz0, rz1), 0, { h: y + 1.0 });
    } else {
      K.rail(Math.min(rx0, rx1), rz0 - 0.05, Math.max(rx0, rx1), rz0 + 0.01, 0, { h: y + 1.0 });
      K.rail(Math.min(rx0, rx1), rz1 - 0.01, Math.max(rx0, rx1), rz1 + 0.05, 0, { h: y + 1.0 });
    }
  }
}

/* -------------------------------------------------------- dispatch */

const BUILDERS = {
  tower: buildTower,
  hall: buildHall,
  hangar: buildHangar,
  bunker: buildBunker,
  watchtower: buildWatchtower,
  catwalk: buildCatwalk
};

/**
 * Build every structure in CONFIG.structures with the zone's material
 * style. Call once per boot after buildWorld().
 */
export function buildStructures(scene, shootables, obstacles) {
  const specs = CONFIG.structures;
  if (!specs?.length) return;
  resetHeights();
  const M = makeStyle(CONFIG.structureStyle || 'urban');
  const K = makeKit(scene, shootables, obstacles, M);
  for (const s of specs) {
    const fn = BUILDERS[s.kind];
    if (fn) fn(K, s);
  }
}

/** small solid props (crates, racks, tables, machine blocks) */
export function structureProps(scene, shootables, obstacles) {
  const specs = CONFIG.structureProps;
  if (!specs?.length) return;
  const M = makeStyle(CONFIG.structureStyle || 'urban');
  const crateMat = CONFIG.structureDetail ? MATS.wood() : M.trim;
  for (const p of specs) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h, p.d), p.metal ? M.metal : crateMat);
    m.position.set(p.x, p.h / 2, p.z);
    if (p.rotY) m.rotation.y = p.rotY;
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.shootable = true;
    scene.add(m);
    shootables.push(m);
    const swap = Math.abs(Math.sin(p.rotY || 0)) > 0.5;
    const hw = (swap ? p.d : p.w) / 2, hd = (swap ? p.w : p.d) / 2;
    obstacles.push({ rect: [p.x - hw, p.z - hd, p.x + hw, p.z + hd] });
  }
}
