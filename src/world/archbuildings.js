/**
 * ARCH BUILDINGS — constructed facades for the polish pass.
 *
 * Replaces the single-textured-box body for buildings that set `arch`.
 * Two identities:
 *   style 'med'        — Mediterranean town row: plaster walls with real
 *                        thickness, recessed shuttered windows, balconies,
 *                        awnings, terracotta hip roofs / roof terraces,
 *                        chimneys, AC units, satellite dishes.
 *   style 'industrial' — plant buildings: board-formed concrete or clad
 *                        bands, ribbon + grid glazing, roller-shutter
 *                        loading doors, pilasters, gutters, roof plant.
 *
 * Gameplay contract: footprint obstacle rect, position and height come
 * from the SAME spec the old path used (registered by world/index.js) —
 * this module only changes what you SEE. No new obstacles, no new
 * walkable surfaces.
 */
import * as THREE from 'three';
import { pbr, paintedConcrete, worldUV } from './pbr.js';
import {
  MATS, detail, wallBox, merged, windowUnit, rollerShutter, doorFrame,
  pilasters, trimBand, roofPack, signPanel, hazardStrip, ladder,
  pipeRun, pipeValve, cableTray
} from './archkit.js';

const T = 0.34;   // wall thickness

function mulberry(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const MED_TINTS = ['#d8cdb0', '#cfc0a0', '#d9c9a8', '#c8b894', '#e0d6bc', '#c4ad8a', '#d2b98c', '#cbb99b', '#d5c3a6'];

export function buildArchBuilding(scene, shootables, b) {
  const rand = mulberry(b.seed || 1);
  // local frame identical to buildings.js: X extent = b.d, Z extent = b.w,
  // facade on local +X, group rotated by b.rotY around its centre.
  const g = new THREE.Group();
  g.position.set(b.x, 0, b.z);
  g.rotation.y = b.rotY || 0;
  scene.add(g);

  const D = b.d, W = b.w, H = b.h;
  const x0 = -D / 2, x1 = D / 2, z0 = -W / 2, z1 = W / 2;
  const style = b.style || 'med';

  if (style === 'med') buildMed(g, scene, shootables, b, rand, { x0, x1, z0, z1, D, W, H });
  else buildIndustrial(g, scene, shootables, b, rand, { x0, x1, z0, z1, D, W, H });
  return g;
}

/* =================================================== MEDITERRANEAN ==== */
function buildMed(g, scene, shootables, b, rand, R) {
  const { x0, x1, z0, z1, D, W, H } = R;
  const tint = MED_TINTS[(b.seed || 1) % MED_TINTS.length];
  const wallM = paintedConcrete(tint);
  const sideM = paintedConcrete(shadeTint(tint, -14));
  const coreM = MATS.darkCore(0xb9b1a2);   // dark furnished room behind the glass
  const trimM = MATS.pconc((b.seed || 1) + 3);
  const floors = Math.max(2, b.floors || 2);
  const fh = H / floors;

  // dark core fills the interior so glass never reveals hollow geometry
  detail(g, shootables, new THREE.BoxGeometry(D - 2 * T - 0.4, H - 0.35, W - 2 * T - 0.4), coreM, 0, (H - 0.35) / 2, 0, { shadow: false, shoot: false });

  // floor slab + plinth skirt
  detail(g, shootables, new THREE.BoxGeometry(D + 0.16, 0.3, W + 0.16), trimM, 0, 0.15, 0);
  detail(g, shootables, new THREE.BoxGeometry(D + 0.1, 0.55, W + 0.1), sideM, 0, 0.42, 0, { shadow: false, shoot: false });

  // ---- four walls (real thickness), facade on +X
  wallSlab(g, shootables, x1 - T, z0, x1, z1, 0.55, H, wallM);          // +X facade
  wallSlab(g, shootables, x0, z0, x0 + T, z1, 0.55, H, sideM);          // -X back
  wallSlab(g, shootables, x0, z0, x1, z0 + T, 0.55, H, sideM);          // -Z side
  wallSlab(g, shootables, x0, z1 - T, x1, z1, 0.55, H, sideM);          // +Z side

  // ---- facade openings: ground door + shopfront, upper shuttered windows
  const M = MATS;
  const nCols = Math.max(2, Math.round(W / 3.1));
  // door on the facade near one side (varies per building)
  const doorAt = z0 + W * (0.24 + rand() * 0.4);
  doorFrame(g, shootables, 'E', x1, 1.15, doorAt, 1.5, 2.3, {
    mats: M, frameMat: M.whiteFrame(), panelMat: M.wood(), swing: 1.7, swingSide: rand() < 0.5 ? -1 : 1
  });
  // shopfront windows flanking the door (tall, iron-look frames)
  for (const s of [-1, 1]) {
    const wz = doorAt + s * 2.1;
    if (wz > z0 + 0.8 && wz < z1 - 0.8) {
      windowUnit(g, shootables, 'E', x1 - T / 2, 1.7, wz, 1.35, 1.7, {
        mats: M, frameMat: M.darkFrame(), sillMat: trimM, seed: b.seed, shutters: false, streak: rand() > 0.35
      });
    }
  }
  // ground-floor door canopy (fabric awning look)
  const awn = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.06, 2.4), M.plant(0x9a4434));
  awn.position.set(x1 + 0.55, 2.72, doorAt);
  awn.rotation.z = 0.16;
  awn.castShadow = true;
  g.add(awn);

  // upper floors: window grid with shutters + occasional balcony
  for (let f = 1; f < floors; f++) {
    const cy = fh * f + fh * 0.52;
    for (let c = 0; c < nCols; c++) {
      const wz = z0 + W * (c + 0.5) / nCols;
      if (Math.abs(wz - doorAt) < 1.1 && f === 1) continue;
      windowUnit(g, shootables, 'E', x1 - T / 2, cy, wz, 1.05, 1.3, {
        mats: M, frameMat: M.whiteFrame(), sillMat: trimM, seed: b.seed,
        shutters: rand() < 0.72, shutterMat: M.wood(), streak: rand() > 0.6,
        curtains: rand() < 0.4
      });
      // wrought-iron Juliet rail under some windows
      if (rand() < 0.4) {
        const rail = new THREE.BoxGeometry(0.06, 0.34, 1.15);
        detail(g, shootables, rail, M.blackIron(), x1 + 0.1, cy - 0.62, wz, { shadow: false });
      }
    }
    // string-course band between floors
    if (f < floors - 0) {
      trimBand(g, shootables, [x0, z0, x1, z1], fh * f - 0.12, 0.14, 0.05, trimM, { shadow: false, shoot: false });
    }
    // balcony on floor 1 for one window bay
    if (f === 1 && rand() < 0.62) {
      const bz = z0 + W * (0.3 + rand() * 0.4);
      const bw = 2.6;
      const slab = new THREE.BoxGeometry(1.15, 0.14, bw);
      detail(g, shootables, slab, trimM, x1 + 0.5, fh * 1 + 0.06, bz);
      // rails
      detail(g, shootables, new THREE.BoxGeometry(0.05, 0.8, bw), M.blackIron(), x1 + 1.03, fh + 0.5, bz, { shadow: false });
      for (const s of [-1, 1]) {
        detail(g, shootables, new THREE.BoxGeometry(1.05, 0.8, 0.05), M.blackIron(), x1 + 0.5, fh + 0.5, bz + s * (bw / 2 - 0.03), { shadow: false });
      }
      // brackets
      for (const s of [-1, 1]) {
        detail(g, shootables, new THREE.BoxGeometry(0.9, 0.08, 0.1), trimM, x1 + 0.42, fh - 0.06, bz + s * (bw / 2 - 0.3), { rz: 0.5, shadow: false, shoot: false });
      }
    }
  }

  // ---- side/rear windows (smaller, few) so no face reads blank
  for (const side of ['W', 'N', 'S']) {
    const L = side === 'W' ? W : D;
    const n = Math.max(1, Math.round(L / 3.4));
    for (let f = 1; f < floors; f++) {
      const cy = fh * f + fh * 0.52;
      for (let i = 0; i < n; i++) {
        if (rand() < 0.35) continue;
        const a = (side === 'W' ? z0 : x0) + L * (i + 0.5) / n;
        const [cx, cz] = side === 'W' ? [x0 + T / 2, a] : side === 'N' ? [a, z0 + T / 2] : [a, z1 - T / 2];
        windowUnit(g, shootables, side, cx, cy, cz, 0.9, 1.1, {
          mats: M, frameMat: M.whiteFrame(), sillMat: trimM, seed: b.seed, shutters: rand() < 0.5, streak: false
        });
      }
    }
  }

  // ---- cornice + roof: hip roof or flat terrace (identity per building)
  const corniceY = H - 0.22;
  trimBand(g, shootables, [x0, z0, x1, z1], corniceY, 0.3, 0.14, trimM);
  const hip = rand() < 0.72 || floors >= 3;
  if (hip) buildHipRoof(g, shootables, rand, { x0, x1, z0, z1, D, W, H, seed: b.seed });
  else {
    // flat roof terrace with parapet + plant
    wallSlab(g, shootables, x0 - 0.14, z0 - 0.14, x1 + 0.14, z1 + 0.14, H, H + 0.85, wallM, true); // parapet ring
    detail(g, shootables, new THREE.BoxGeometry(D + 0.24, 0.1, W + 0.24), trimM, 0, H + 0.9, 0, { shadow: false, shoot: false });
    roofPack(g, shootables, x0, z0, x1, z1, H, {
      seed: (b.seed || 1) * 7 + 3, parH: 0.85, capMat: trimM, skylight: false, antenna: true, hatch: true, ac: 2, vents: 2, duct: false
    });
  }

  // ---- chimney (some buildings)
  if (rand() < 0.55) {
    const cxp = (rand() - 0.5) * D * 0.4, czp = (rand() - 0.5) * W * 0.4;
    const chH = hip ? 1.5 : 1.1;
    detail(g, shootables, new THREE.BoxGeometry(0.62, chH, 0.62), MATS.pconc((b.seed || 1) + 9), cxp, H + (hip ? 0.5 : 0.95) + chH / 2 - 0.4, czp);
    detail(g, shootables, new THREE.BoxGeometry(0.78, 0.16, 0.78), trimM, cxp, H + (hip ? 0.5 : 0.95) + chH - 0.36, czp, { shadow: false });
  }

  // ---- wall-mounted AC unit + drain pipe on the facade
  if (rand() < 0.7) {
    const acz = z0 + W * (0.2 + rand() * 0.6);
    detail(g, shootables, new THREE.BoxGeometry(0.34, 0.56, 0.72), MATS.plant(0xb8bcc0), x1 + 0.18, fh * (1 + (floors > 2 ? 1 : 0)) + 0.3, acz);
    // drain downpipe at a corner
    detail(g, shootables, new THREE.CylinderGeometry(0.05, 0.05, H, 6), M.galv(), x1 + 0.08, H / 2, z1 - 0.25, { shadow: false });
  }
}

/** hip roof: two long slopes + two hip ends + ridge cap (terracotta) */
function buildHipRoof(g, shootables, rand, R) {
  const { D, W, H, seed } = R;
  const M = MATS;
  const tileM = M.tile(0xa3543c, ((seed || 1) % 4) + 1);
  const over = 0.42;
  const rh = 1.15 + rand() * 0.45;
  const ridgeY = H + rh;
  const halfW = W / 2 + over;
  const ang = Math.atan2(rh, halfW);
  const slopeLen = Math.hypot(rh, halfW);
  const ridgeLen = D * (0.52 + rand() * 0.2);
  // main slopes: eave at z=±halfW (y=H) rising to the ridge (z=0, y=ridgeY)
  const geos = [];
  for (const sign of [-1, 1]) {
    const geo = new THREE.BoxGeometry(D + over * 2, 0.12, slopeLen + 0.02);
    geo.rotateX(sign * -ang);
    geo.translate(0, (H + ridgeY) / 2, sign * halfW / 2);
    geos.push(geo);
  }
  merged(g, shootables, geos, tileM);
  // hip ends: slopes from the eave corners up to the ridge ends
  const hipRun = (D / 2 + over) - ridgeLen / 2;
  if (hipRun > 0.45) {
    const angX = Math.atan2(rh, hipRun);
    const hipLen = Math.hypot(rh, hipRun);
    for (const sign of [-1, 1]) {
      const geo = new THREE.BoxGeometry(hipLen, 0.12, W - ridgeLen + 0.34);
      geo.rotateZ(-sign * angX);
      geo.translate(sign * (ridgeLen / 2 + hipRun / 2), (H + ridgeY) / 2, 0);
      detail(g, shootables, geo, tileM, 0, 0, 0, { shoot: false });
    }
  }
  // ridge cap
  const ridge = new THREE.BoxGeometry(ridgeLen + 0.4, 0.14, 0.5);
  detail(g, shootables, ridge, M.tile(0x8f4432, ((seed || 1) % 3) + 1), 0, ridgeY + 0.05, 0, { shadow: false, shoot: false });
  // eaves fascia boards
  for (const s of [-1, 1]) {
    const fascia = new THREE.BoxGeometry(D + over * 2, 0.16, 0.1);
    detail(g, shootables, fascia, M.wood(), 0, H + 0.05, s * (W / 2 + over - 0.05), { shadow: false, shoot: false });
  }
}

/* ==================================================== INDUSTRIAL ====== */
function buildIndustrial(g, scene, shootables, b, rand, R) {
  const { x0, x1, z0, z1, D, W, H } = R;
  const M = MATS;
  const seed = (b.seed || 1);
  const hall = (D * W) > 300;                       // turbine hall = hero building
  const clad = b.clad ?? (hall ? 0x6f7a80 : 0x7d848a);   // cladding tint
  const cladM = b.concrete ? M.pconc(seed) : M.corr2(clad, seed % 5 + 1);
  const wainscotM = M.pmetal(b.concrete ? 0x8d8679 : 0x5d666d, seed % 4 + 2);
  const trimM = M.pconc(seed + 4);
  const coreM = MATS.darkCore(0x6a6f74);   // dark plant interior behind the glass

  // dark core
  detail(g, shootables, new THREE.BoxGeometry(D - 2 * T - 0.3, H - 0.4, W - 2 * T - 0.3), coreM, 0, (H - 0.4) / 2, 0, { shadow: false, shoot: false });

  // floor apron + plinth
  detail(g, shootables, new THREE.BoxGeometry(D + 0.5, 0.22, W + 0.5), trimM, 0, 0.11, 0);
  detail(g, shootables, new THREE.BoxGeometry(D + 0.08, 0.7, W + 0.08), wainscotM, 0, 0.35, 0, { shadow: false, shoot: false });

  // ---- cladding bands: 3 stacked horizontal bands with depth alternation
  const bandY0 = 0.7;
  const bands = 3;
  for (let i = 0; i < bands; i++) {
    const y0 = bandY0 + (i / bands) * (H - bandY0 - 0.5);
    const y1 = bandY0 + ((i + 1) / bands) * (H - bandY0 - 0.5);
    const inset = i % 2 === 1 ? 0.05 : 0;
    const m = i === 0 ? wainscotM : cladM;
    for (const [ax0, az0, ax1, az1] of [
      [x0 - inset, z0 - inset, x1 + inset, z0 + T],
      [x0 - inset, z1 - T, x1 + inset, z1 + inset],
      [x0 - inset, z0, x0 + T, z1],
      [x1 - T, z0, x1 + inset, z1]
    ]) {
      wallSlab(g, shootables, ax0, az0, ax1, az1, y0, y1, m);
    }
    // seam line between bands
    if (i > 0) trimBand(g, shootables, [x0, z0, x1, z1], y0, 0.07, 0.075, M.pmetal(0x4e585e, seed % 3 + 1), { shadow: false, shoot: false });
  }

  // ---- facade (+X): big loading door + ribbon glazing + personnel door
  const facadeX = x1 - T;
  const doorW = Math.min(5.2, W * 0.36);
  const doorZ = W * (0.08 + rand() * 0.2) * (rand() < 0.5 ? 1 : -1);
  // loading bay: cut is fake — build a slightly recessed door panel IN FRONT
  // of the wall (opening illusion), the wall stays solid → zero nav impact
  const headY = Math.min(H - 0.8, 4.8);
  const panelM = M.pmetal(0x59655f, seed % 4 + 3);
  // recessed door surround
  wallSlab(g, shootables, x1 - 0.06, doorZ - doorW / 2 - 0.3, x1 + 0.06, doorZ + doorW / 2 + 0.3, 0.7, headY + 0.4, M.pmetal(0x4e585e, seed % 3 + 1), { shadow: false });
  detail(g, shootables, new THREE.BoxGeometry(0.12, headY - 0.75, doorW), panelM, x1 + 0.02, 0.7 + (headY - 0.7) / 2, doorZ, { shadow: false });
  // rib lines on the door panel
  for (let i = 0; i < 8; i++) {
    detail(g, shootables, new THREE.BoxGeometry(0.16, 0.05, doorW - 0.1), M.pmetal(0x4e585e, seed % 3 + 1), x1 + 0.04, 0.9 + i * (headY - 1.2) / 8, doorZ, { shadow: false, shoot: false });
  }
  rollerShutter(g, shootables, 'E', x1, doorZ, doorW, headY, { mats: M, open: true });
  hazardStrip(g, x1 + 0.31, 0.03, doorZ, doorW + 1.0, 0.5, Math.PI / 2, false);
  // bollards guarding the door jambs
  for (const s of [-1, 1]) {
    detail(g, shootables, new THREE.CylinderGeometry(0.14, 0.16, 1.0, 8), M.yellow(), x1 + 0.75, 0.5, doorZ + s * (doorW / 2 + 0.55));
  }
  // personnel door with canopy
  const pzd = doorZ + (doorZ > 0 ? -1 : 1) * (doorW / 2 + 1.6);
  doorFrame(g, shootables, 'E', x1, 1.1, pzd, 1.3, 2.2, { mats: M, open: true, swing: 1.6 });
  // ribbon glazing under the roofline on the facade
  const ribY = H - 1.5;
  const ribW = W - 1.6;
  const ribN = Math.max(3, Math.round(ribW / 1.7));
  for (let i = 0; i < ribN; i++) {
    const wz = z0 + 0.8 + ribW * (i + 0.5) / ribN;
    windowUnit(g, shootables, 'E', facadeX, ribY, wz, 1.3, 1.25, {
      mats: M, frameMat: M.darkFrame(), sillMat: trimM, seed, streak: rand() > 0.5
    });
  }
  // grid windows mid-face (tall halls get two rows)
  if (hall) {
    const midY = H * 0.42;
    for (let i = 0; i < ribN; i += 2) {
      const wz = z0 + 0.8 + ribW * (i + 0.5) / ribN;
      windowUnit(g, shootables, 'E', facadeX, midY, wz, 1.2, 2.3, {
        mats: M, frameMat: M.darkFrame(), sillMat: trimM, seed, streak: false
      });
    }
  }

  // ---- back/side faces: ribbon + few windows
  for (const side of ['W', 'N', 'S']) {
    const L = side === 'W' ? W : D;
    const n = Math.max(2, Math.round(L / 2.4));
    const yy = H - 1.5;
    for (let i = 0; i < n; i++) {
      if (rand() < 0.2) continue;
      const a = (side === 'W' ? z0 : x0) + L * (i + 0.5) / n;
      const [cx, cz] = side === 'W' ? [x0 + T / 2, a] : side === 'N' ? [a, z0 + T / 2] : [a, z1 - T / 2];
      windowUnit(g, shootables, side, cx, yy, cz, 1.1, 1.15, {
        mats: M, frameMat: M.darkFrame(), sillMat: trimM, seed, streak: false
      });
    }
  }

  // ---- pilasters along all four faces (structural rhythm, no flat span)
  pilasters(g, shootables, 'E', [x1 - T, z0, x1, z1], 0.7, H - 0.3, Math.max(3, Math.round(W / 5.2)), { mats: M, seed: seed + 1, w: 0.46, d: 0.2 });
  pilasters(g, shootables, 'W', [x0, z0, x0 + T, z1], 0.7, H - 0.3, Math.max(2, Math.round(W / 6)), { mats: M, seed: seed + 2, w: 0.44, d: 0.18 });
  pilasters(g, shootables, 'N', [x0, z0, x1, z0 + T], 0.7, H - 0.3, Math.max(2, Math.round(D / 5.5)), { mats: M, seed: seed + 3, w: 0.42, d: 0.18 });
  pilasters(g, shootables, 'S', [x0, z1 - T, x1, z1], 0.7, H - 0.3, Math.max(2, Math.round(D / 5.5)), { mats: M, seed: seed + 4, w: 0.42, d: 0.18 });
  // wall-mounted clutter on the side faces: junction boxes + conduit + lamp
  const cxm = (x0 + x1) / 2;
  for (const side of ['N', 'S']) {
    const bz = side === 'N' ? z0 : z1;
    const outDir = side === 'N' ? -1 : 1;
    if (rand() < 0.85) {
      detail(g, shootables, new THREE.BoxGeometry(0.44, 0.6, 0.22), M.pmetal(0x6d7a72, seed % 5 + 6), cxm - D * 0.18, 1.7, bz + outDir * 0.13, { shadow: false });
      detail(g, shootables, new THREE.CylinderGeometry(0.045, 0.045, H - 2.2, 6), M.galv(), cxm + D * 0.1, (H - 2.2) / 2 + 1.0, bz + outDir * 0.1, { shadow: false, shoot: false });
      // bulkhead lamp over a side door
      detail(g, shootables, new THREE.CylinderGeometry(0.12, 0.16, 0.2, 8), M.blackIron(), cxm + D * 0.28, 2.5, bz + outDir * 0.16, { rx: Math.PI / 2, shadow: false, shoot: false });
    }
  }

  // ---- roof: parapet + plant + gutters + downpipes
  wallSlab(g, shootables, x0 - 0.16, z0 - 0.16, x1 + 0.16, z1 + 0.16, H, H + 0.75, cladM, true);
  detail(g, shootables, new THREE.BoxGeometry(D + 0.28, 0.1, W + 0.28), trimM, 0, H + 0.8, 0, { shadow: false, shoot: false });
  roofPack(g, shootables, x0, z0, x1, z1, H, {
    seed: seed * 11 + 5, parH: 0.75, capMat: trimM, skylight: hall, antenna: !hall, hatch: true,
    ac: hall ? 3 : 1, vents: hall ? 5 : 2, duct: hall
  });
  // gutters + corner downpipes
  for (const s of [-1, 1]) {
    detail(g, shootables, new THREE.BoxGeometry(D + 0.4, 0.16, 0.2), M.galv(), 0, H + 0.62, s * (W / 2 + 0.2), { shadow: false, shoot: false });
    detail(g, shootables, new THREE.CylinderGeometry(0.06, 0.06, H - 0.4, 6), M.galv(), s * (D / 2 + 0.16), (H - 0.4) / 2 + 0.2, s * (W / 2 + 0.2), { shadow: false, shoot: false });
  }
  // roof edge overhang shadow band
  trimBand(g, shootables, [x0, z0, x1, z1], H - 0.16, 0.18, 0.12, M.pmetal(0x4e585e, seed % 3 + 1), { shadow: false, shoot: false });

  // ---- wall pipe run + cable tray on the biggest face (hero detailing)
  if (hall) {
    pipeRun(g, shootables, [
      [x1 + 0.12, 1.6, z0 + 0.8], [x1 + 0.12, 1.6, z1 - 2.4], [x1 + 0.12, 3.4, z1 - 2.4], [x1 + 0.12, 3.4, z1 - 0.8]
    ], 0.16, M.oxide(), { wallDir: [-1, 0], bracketStep: 4.5 });
    pipeRun(g, shootables, [
      [x1 + 0.12, 2.4, z1 - 1.4], [x1 + 0.12, 2.4, z0 + 1.6]
    ], 0.11, M.galv(), { wallDir: [-1, 0], bracketStep: 5 });
    pipeValve(g, shootables, x1 + 0.12, 1.6, z0 + 3.2, 0.16, M.oxide());
    cableTray(g, shootables, [[x1 + 0.2, z0 + 1.2], [x1 + 0.2, z1 - 1.2]], 3.9, { mats: M, w: 0.3 });
  }

  // ---- signage: unit number + hazard plates
  const label = b.label || '';
  if (label) {
    signPanel(g, shootables, label, '', Math.min(6, W * 0.4), 0.9, x1 + 0.16, H - 0.55, z0 + 1.4, Math.PI / 2, {
      bg: '#31383d', color: '#e8e4d2', size: 58, shoot: false
    });
  }
}

/* ------------------------------------------------------------ helpers */

/** wall slab INSIDE the group's local frame */
function wallSlab(g, shootables, x0, z0, x1, z1, y0, y1, mat5, shadow = true) {
  const w = Math.abs(x1 - x0), d = Math.abs(z1 - z0), h = Math.abs(y1 - y0);
  if (w < 0.02 || d < 0.02 || h < 0.02) return null;
  const geo = new THREE.BoxGeometry(w, h, d);
  if (mat5.userData.uvTile) worldUV(geo, mat5.userData.uvTile);
  return detail(g, shootables, geo, mat5,
    (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, { shadow });
}

function shadeTint(hexStr, amt) {
  const n = parseInt(hexStr.slice(1), 16);
  const r = Math.max(0, Math.min(255, ((n >> 16) & 255) + amt));
  const gg = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
  const b2 = Math.max(0, Math.min(255, (n & 255) + amt));
  return `#${((r << 16) | (gg << 8) | b2).toString(16).padStart(6, '0')}`;
}
