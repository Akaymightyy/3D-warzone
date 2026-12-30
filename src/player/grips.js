/**
 * PER-WEAPON FIRST-PERSON GRIPS (Phase 1 hands pass).
 *
 * The bolt rifle keeps its hand-tuned poses (animations.js, T1–T8). Every
 * other weapon previously reused those rifle-space positions — the MP5's
 * support hand hovered behind the gun, the shotgun hand sat on the stock,
 * the pistol had no support hand at all.
 *
 * This module builds one pose set per weapon from that gun's REAL contact
 * points:
 *   - proc guns (pistol / MP5 / shotgun): exact part tables from procguns.js
 *     (pistol grip, handguard, pump forend, loading port), transformed into
 *     normalized gun space by weapon.js;
 *   - GLB guns (AKM / AR-15 / RPG-7): underside vertex scans of the
 *     normalized model in the pistol-grip and handguard bands.
 *
 * Poses use the arms.js vocabulary (at / f / p / elbow / curls) in rifle
 * space: X right, Y up, -Z toward the muzzle. Reload timelines keep the
 * shared vocabulary (pouch / above / magRear / slideRack) so weapon.js
 * timelines work unchanged — only the GRIP and the SUPPORT hand are
 * per-weapon.
 */
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** curl profiles: [thumb, index, middle, ring, pinky] × 3 joints.
 *  Index stays partially open on gun grips (trigger finger); wrapped
 *  tight on support hands. */
const C = {
  gripRifle:   [[0.2, 0.3, 0.3], [0.3, 0.42, 0.45], [0.5, 0.8, 0.55], [1.0, 1.25, 0.85], [1.1, 1.3, 0.85]],
  gripSMG:     [[0.25, 0.35, 0.3], [0.32, 0.45, 0.5], [0.55, 0.85, 0.6], [1.05, 1.28, 0.85], [1.15, 1.3, 0.85]],
  gripPistol:  [[0.3, 0.42, 0.35], [0.3, 0.4, 0.45], [0.6, 0.9, 0.6], [1.1, 1.3, 0.85], [1.2, 1.3, 0.85]],
  gripRPG:     [[0.2, 0.32, 0.3], [0.4, 0.6, 0.5], [0.9, 1.15, 0.8], [1.1, 1.3, 0.85], [1.15, 1.3, 0.85]],
  wrapFore:    [[0.12, 0.2, 0.2], [0.65, 0.75, 0.5], [0.72, 0.82, 0.55], [0.78, 0.88, 0.58], [0.82, 0.92, 0.62]],
  wrapTight:   [[0.15, 0.25, 0.25], [0.8, 0.95, 0.6], [0.95, 1.1, 0.7], [1.0, 1.15, 0.75], [1.0, 1.15, 0.75]],
  cupSupport:  [[0.2, 0.32, 0.3], [0.9, 1.1, 0.7], [1.05, 1.2, 0.8], [1.1, 1.25, 0.85], [1.1, 1.25, 0.85]]
};

/** underside vertex scan of a normalized GLB model between z0..z1:
 *  lowest, most-central vertex = the grip/handguard contact point. */
export function scanUnderside(model, z0, z1) {
  let best = null;
  const _pv = new THREE.Vector3();
  model.updateMatrixWorld(true);
  model.traverse((o) => {
    const pa = o.isMesh && o.geometry?.attributes?.position;
    if (!pa) return;
    for (let i = 0; i < pa.count; i += 2) {
      _pv.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld);
      if (_pv.z <= z0 || _pv.z >= z1) continue;
      const score = _pv.y + Math.abs(_pv.x) * 0.6;      // low AND centred
      if (!best || score < best.score) best = { score, x: _pv.x, y: _pv.y, z: _pv.z };
    }
  });
  return best;
}

/** gun-space contact points for one weapon (proc tables or GLB scans) */
export function computeAnchors(def, model, box) {
  if (def.proc) {
    const a = model.userData.anchors || {};
    const to = (p) => {
      const v = model.localToWorld(V(p[0], p[1], p[2]));
      return { x: v.x, y: v.y, z: v.z };
    };
    const out = {};
    for (const k of Object.keys(a)) out[k] = to(a[k]);
    return out;
  }
  const len = box.max.z - box.min.z;
  const gripBand = [box.max.z - 0.36 * len, box.max.z - 0.14 * len];
  const foreBand = [box.min.z + 0.14 * len, box.min.z + 0.36 * len];
  const g = scanUnderside(model, gripBand[0], gripBand[1]);
  const f = scanUnderside(model, foreBand[0], foreBand[1]);
  return {
    grip: g || { x: 0, y: box.min.y, z: box.max.z - 0.25 * len },
    fore: f || { x: 0, y: box.min.y, z: box.min.z + 0.25 * len }
  };
}

/** wrist anchor offsets per support style (how far the hand wraps past the contact) */
const WRAP_Y = 0.034;    // hand sits this far below the contact, fingers reach up around it

/** one per-weapon pose set; weapon.js spreads it over the shared bolt
 *  vocabulary so reload timelines keep working unchanged */
export function buildClassPoses(arms, def, pts) {
  const cls = def.projectile ? 'rpg' : def.oneHand ? 'pistol' : def.pellets ? 'shotgun' : def.proc === 'smg' ? 'smg' : 'rifle';

  // ---- right-hand firing grip
  let grip;
  if (cls === 'pistol') {
    const g = pts.grip;
    grip = arms.right.pose({
      at: [g.x + 0.004, g.y + 0.052, g.z + 0.03],
      anchor: [0.24, -0.31, -0.05],
      f: [-0.18, -0.52, -0.83], p: [-1, 0.02, 0.08], elbow: [0.42, -0.5, 0.78],
      curls: C.gripPistol, thumbIn: 0.45
    });
  } else if (cls === 'rpg') {
    const g = pts.grip;
    grip = arms.right.pose({
      at: [g.x + 0.004, g.y + 0.04, g.z + 0.02],
      anchor: [0.24, -0.31, -0.05],
      f: [-0.15, -0.55, -0.8], p: [-1, 0, 0], elbow: [0.45, -0.48, 0.8],
      curls: C.gripRPG, thumbIn: 0.4
    });
  } else {
    const g = pts.grip;
    grip = arms.right.pose({
      at: [g.x + 0.004, g.y + 0.042, g.z + 0.022],
      anchor: [0.24, -0.31, -0.05],
      f: [-0.14, -0.56, -0.81], p: [-1, 0, 0], elbow: [0.44, -0.46, 0.79],
      curls: cls === 'smg' ? C.gripSMG : C.gripRifle, thumbIn: 0.38
    });
  }

  // ---- left support hand
  let fore = null, foreADS = null, support = 'fore';
  if (cls === 'pistol') {
    // cupped under the grip, fingers wrapping around the front strap
    const g = pts.grip;
    fore = arms.left.pose({
      at: [g.x + 0.02, g.y - 0.028, g.z - 0.012],
      anchor: [0.24, -0.31, -0.055],
      f: [-0.3, -0.5, -0.8], p: [1, 0.12, 0.05], elbow: [-0.5, -0.55, 0.66],
      curls: C.cupSupport, thumbIn: 0.15
    });
    support = 'cup';
  } else if (cls === 'rpg') {
    // left hand grips the tube choke: palm up under the tube, fingers over
    const f2 = pts.fore;
    fore = arms.left.pose({
      at: [f2.x, f2.y - WRAP_Y * 0.7, f2.z],
      anchor: [0.24, -0.31, -0.055],
      f: [0.92, 0.1, -0.38], p: [0.05, 1, 0], elbow: [-0.66, -0.52, 0.6],
      curls: C.wrapFore, thumbIn: 0.12
    });
    support = 'tube';
  } else {
    // foregrip wrap: palm up under the handguard / pump, fingers around it
    const f2 = pts.fore || pts.grip;
    fore = arms.left.pose({
      at: [f2.x, f2.y - WRAP_Y, f2.z],
      anchor: [0.24, -0.31, -0.055],
      f: [0.9, 0.12, -0.42], p: [0.1, 1, 0], elbow: [-0.62, -0.5, 0.62],
      curls: C.wrapFore, thumbIn: 0.1
    });
    // ADS cinch: the support hand slides a touch rearward and tightens as the
    // gun comes up (keeps the hand clear of the sight line at full aim)
    foreADS = arms.left.pose({
      at: [f2.x, f2.y - WRAP_Y * 1.15, f2.z + 0.05],
      anchor: [0.24, -0.31, -0.055],
      f: [0.88, 0.14, -0.45], p: [0.12, 1, 0], elbow: [-0.55, -0.52, 0.66],
      curls: C.wrapTight, thumbIn: 0.14
    });
  }

  // ---- left-hand reload stops: belt/shell pouch + the loading port
  let port = null, down = null;
  if (cls === 'shotgun') {
    port = arms.left.pose({
      at: [pts.port.x - 0.02, pts.port.y - 0.02, pts.port.z],
      anchor: [0.24, -0.31, -0.055],
      f: [0.25, 0.85, -0.5], p: [0.25, 1, 0], elbow: [-0.4, -0.6, 0.6],
      curls: C.wrapTight, thumbIn: 0.1
    });
    down = arms.left.pose({
      at: [0.14, -0.42, 0.52],
      anchor: [0.24, -0.31, -0.055],
      f: [-0.5, 0.2, -0.85], p: [-0.35, 0.9, 0], elbow: [-0.5, -0.6, 0.65],
      curls: C.wrapTight, thumbIn: 0.2
    });
  } else if (cls === 'rpg') {
    port = arms.left.pose({
      at: [pts.fore.x, pts.fore.y - 0.01, pts.fore.z - 0.06],
      anchor: [0.24, -0.31, -0.055],
      f: [0.5, 0.4, -0.75], p: [0.15, 1, 0], elbow: [-0.6, -0.5, 0.6],
      curls: C.wrapTight, thumbIn: 0.12
    });
    down = arms.left.pose({
      at: [0.12, -0.4, 0.55],
      anchor: [0.24, -0.31, -0.055],
      f: [-0.45, 0.25, -0.85], p: [-0.3, 0.9, 0], elbow: [-0.5, -0.6, 0.65],
      curls: C.wrapTight, thumbIn: 0.2
    });
  }

  return { right: { grip }, left: { fore, foreADS, port, down }, support };
}

/* ---------------------------------------------- reload hand timelines */

/**
 * Shotgun shell-by-shell: the RIGHT hand stays welded to the grip while the
 * LEFT hand carries shells from the belt to the loading port — ONE DIP PER
 * SHELL ACTUALLY NEEDED (weapon.js passes magSize - mag), so the animation
 * length always matches the ammunition logic: topping off one shell shows one
 * dip, an empty tube of six shows six faster dips.
 */
export function shotgunLeftTL(t, left, port, down, shells = 2) {
  const n = Math.max(1, Math.min(6, shells | 0));
  const keys = [[0, left], [0.08, left]];
  let t0 = 0.14;
  const seg = 0.74 / n;                     // usable window 0.14 .. 0.88
  for (let i = 0; i < n; i++) {
    keys.push([t0, down], [t0 + seg * 0.4, port], [t0 + seg * 0.82, port]);
    t0 += seg;
  }
  keys.push([0.92, left], [1, left]);
  return _between(keys, t);
}

/** RPG reload: right hand runs the box-mag timeline, left re-seats the tube */
export function rpgLeftTL(t, left, port, down) {
  return _between([
    [0, left], [0.15, left], [0.4, down], [0.58, port], [0.8, port],
    [0.9, left], [1, left]
  ], t);
}

function _between(keys, t) {
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const [t0, a] = keys[i - 1], [t1, b] = keys[i];
      return { a, b, t: THREE.MathUtils.smoothstep(t, t0, t1) };
    }
  }
  const last = keys[keys.length - 1][1];
  return { a: last, b: last, t: 0 };
}
