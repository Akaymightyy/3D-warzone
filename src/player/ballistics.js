/**
 * BALLISTICS — the single authority for how AI bullets fly.
 *
 * One ray to rule them all: every enemy-soldier shot and every allied-soldier
 * shot is resolved HERE, so the damage decision, the tracer end point and the
 * impact FX can never disagree. A bullet is a real 3D ray:
 *
 *   1. building/container rectangles block it (fast slab prefilter, parity
 *      with game.canReach — height-aware so shooting over a low wall works),
 *   2. the world's solid meshes block it (exact geometry: cars, trucks,
 *      buses, jeeps, containers, sandbag walls, barrels — everything the
 *      world registers as shootable),
 *   3. the target's torso/head capsules catch it only if no blocker sits in
 *      front of them.
 *
 * Cover classes that emerge naturally from the real geometry:
 *   - a car covers the torso but not the head of a standing player (roof
 *     ~1.5 m vs eye 1.7 m) — crouch and you drop fully behind it,
 *   - concrete/containers stop everything,
 *   - thin decorative props (fences, lamps) let rounds pass because their
 *     geometry is what actually blocks, not a fat proxy circle.
 *
 * Perf: cached flattened shootable list (the old path re-traversed every
 * shootable on EVERY raycast), preallocated vectors, one shared Raycaster,
 * analytic capsule math — no per-frame allocations in the hot path.
 */
import * as THREE from 'three';

const MAX_RANGE = 70;          // hard cap on any AI bullet flight

export class Ballistics {
  /** @param game the game facade (obstacles, shootables, playerPos, weapon…) */
  constructor(game) {
    this.game = game;
    this._rc = new THREE.Raycaster();
    this._rc.near = 0.02;
    this._cache = null;              // flattened solid meshes
    this._rect = null;               // reused rectDistance result
    this._out = { kind: 'miss', t: MAX_RANGE, head: false, obj: null,
      end: new THREE.Vector3() };    // reused result
    this._v1 = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._v3 = new THREE.Vector3();
    this._hits = [];                 // reused raycast target buffer
  }

  /** new shootables arrived (bought truck / HMMWV, world rebuilt): drop cache */
  invalidate() { this._cache = null; }

  /** cached flat list of solid meshes (same content weapon._solidTargets had) */
  targets() {
    if (this._cache) return this._cache;
    const out = [];
    const list = this.game.shootables || [];
    for (const s of list) {
      if (s.isMesh) { out.push(s); continue; }
      s.traverse((n) => { if (n.isMesh) out.push(n); });
    }
    return (this._cache = out);
  }

  /**
   * first blocker along segment a→b (world-space Vector3s), or null.
   * Reads result into `this._block` (reused): { t, x, y, z, nx, ny, nz, obj }.
   */
  block(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 0.25) return null;
    let bestT = Infinity, bestNx = 0, bestNy = 1, bestNz = 0, bestObj = null;

    // ---- 1. building/container rects (parity with canReach's wall test) ----
    // Slab-clip the segment against each footprint AABB; height-aware: the
    // ray only bites when its height at the hit sits under ~2.55 m (a low
    // container roof). Full-height walls still block everywhere, and their
    // exact mesh face is used for the impact point below.
    const obs = this.game.obstacles;
    if (obs) {
      const lenInv = 1 / len;
      this._v1.set(dx * lenInv, dy * lenInv, dz * lenInv);   // normalised dir
      const rd = rectDistance(obs, a.x, a.y, a.z, this._v1.x, this._v1.y, this._v1.z, len, this._rect);
      if (rd) { bestT = rd.t; bestNx = rd.nx; bestNy = 0; bestNz = rd.nz; bestObj = null; }
    }

    // ---- 2. exact mesh geometry (cars, containers, sandbags, props...) ----
    this._v1.set(dx / len, dy / len, dz / len);
    this._rc.set(a, this._v1);
    this._rc.far = Math.min(bestT === Infinity ? len : bestT, len) - 0.12;
    let meshHit = null;
    try {
      const hits = this._rc.intersectObjects(this.targets(), false);
      if (hits.length) meshHit = hits[0];
    } catch (e) { /* detached geometry mid-frame: treat as clear */ }
    if (meshHit) {
      bestT = meshHit.distance;
      if (meshHit.face) {
        bestNx = meshHit.face.normal.x; bestNy = meshHit.face.normal.y; bestNz = meshHit.face.normal.z;
        bestObj = meshHit.object;
        // world-space normal
        bestObj.updateWorldMatrix(true, false);
        const n = this._v3.set(bestNx, bestNy, bestNz).transformDirection(bestObj.matrixWorld);
        bestNx = n.x; bestNy = n.y; bestNz = n.z;
      } else { bestNx = 0; bestNy = 1; bestNz = 0; bestObj = meshHit.object; }
    }

    if (bestT === Infinity) return null;
    const blk = this._block || (this._block = { t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, obj: null });
    blk.t = bestT;
    blk.x = a.x + dx / len * bestT; blk.y = a.y + dy / len * bestT; blk.z = a.z + dz / len * bestT;
    blk.nx = bestNx; blk.ny = bestNy; blk.nz = bestNz; blk.obj = bestObj;
    return blk;
  }

  /**
   * resolve one AI bullet.
   *   muzzle   Vector3 — where the round leaves the gun
   *   aim      Vector3 — the point the shooter wants to hit (chest / last-known)
   *   spread   cone jitter (0 = perfect aim); applied to the REAL flight ray
   *   target   capsule holder or null (suppression fire at a position):
   *              { pos: Vector3, footY, scale, eyeRel } where
   *              eyeRel = true → capsules hang under pos.y (the player's eye)
   *   sphereR  optional override { torso, head }
   * Returns the reused `this._out`: kind 'hit' | 'blocked' | 'miss',
   *   t (distance to the event), head (headshot), end (tracer stop point),
   *   obj (the mesh that ate the round when blocked).
   * Blocked rounds also spawn the impact FX on the cover — the caller only
   * draws its tracer to `end`.
   */
  shot(muzzle, aim, spread, target, sphereR = null) {
    const out = this._out;
    const dir = this._v2.copy(aim).sub(muzzle);
    const dist = dir.length() || 0.001;
    dir.divideScalar(dist);
    if (spread > 0) {
      dir.x += (Math.random() - 0.5) * spread;
      dir.y += (Math.random() - 0.5) * spread * 0.6;
      dir.z += (Math.random() - 0.5) * spread;
      dir.normalize();
    }
    const flight = Math.min(dist + 8, MAX_RANGE);

    // ---- blocker along the real flight ray ----
    this._v1.copy(muzzle).addScaledVector(dir, flight);
    const blk = this.block(muzzle, this._v1);
    const blockT = blk ? blk.t : Infinity;

    // ---- target capsules vs the same ray ----
    let hitT = Infinity, head = false;
    if (target) {
      const p = target.pos;
      const sc = target.scale || 1;
      let torsoY, headY, torsoR, headR;
      if (target.eyeRel) {                    // the player: capsules hang under the eye,
        const cr = target.crouch ? 1 : 0;     // so crouching drops the whole hitbox (eye = groundY+1.08 crouched)
        torsoY = p.y - (0.75 - cr * 0.15);    // standing torso ≈ feet+0.95 (matches the weapon's hitboxes)
        headY = p.y - (0.08 + cr * 0.07);
        torsoR = 0.5 - cr * 0.05; headR = 0.26;
      } else {                                // soldiers / zombies: capsules above their foot level
        const fy = target.footY ?? (p.y - 1.0);
        torsoY = fy + 0.95 * sc; headY = fy + 1.58 * sc;
        torsoR = 0.5 * sc; headR = 0.26 * sc;
      }
      if (sphereR || target.torso) {          // per-caller radius overrides
        torsoR = sphereR?.torso ?? target.torso ?? torsoR;
        headR = sphereR?.head ?? target.head ?? headR;
      }
      const ox = muzzle.x - p.x, oz = muzzle.z - p.z;
      // torso sphere
      {
        const oy = muzzle.y - torsoY;
        const b = ox * dir.x + oy * dir.y + oz * dir.z;
        const disc = b * b - (ox * ox + oy * oy + oz * oz - torsoR * torsoR);
        const t = disc < 0 ? -1 : -b - Math.sqrt(disc);
        if (t > 0.35 && t < hitT) { hitT = t; head = false; }
      }
      // head sphere
      {
        const oy = muzzle.y - headY;
        const b = ox * dir.x + oy * dir.y + oz * dir.z;
        const disc = b * b - (ox * ox + oy * oy + oz * oz - headR * headR);
        const t = disc < 0 ? -1 : -b - Math.sqrt(disc);
        if (t > 0.35 && t < hitT) { hitT = t; head = true; }
      }
    }

    // ---- verdict: cover wins ties (t must CLEAR the blocker, not reach it) ----
    if (hitT < blockT && hitT < flight) {
      out.kind = 'hit'; out.t = hitT; out.head = head; out.obj = null;
      out.end.copy(muzzle).addScaledVector(dir, hitT);
    } else if (blk) {
      out.kind = 'blocked'; out.t = blockT; out.head = false; out.obj = blk.obj;
      out.end.copy(muzzle).addScaledVector(dir, blockT);
      this._impact(blk);
    } else {
      out.kind = 'miss'; out.t = flight; out.head = false; out.obj = null;
      out.end.copy(muzzle).addScaledVector(dir, flight);
    }
    return out;
  }

  /** sparks + dust + decal on whatever ate the round (pooled, cheap) */
  _impact(blk) {
    const w = this.game.weapon;
    if (!w?.spawnImpactAt) return;
    try { w.spawnImpactAt(this._v1.set(blk.x, blk.y, blk.z), this._v3.set(blk.nx, blk.ny, blk.nz), blk.obj); }
    catch (e) { /* pooled FX exhausted this frame: skip */ }
  }
}

/* ---------------------------------------------------------------------------
 * Legacy building-block helper (kept from the original ballistics commit):
 * bullets vs. solid buildings — the mesh raycast alone missed ~60 % of the
 * buildings (not all are in the weapon's shootable list), so this tests the
 * ray against the game's obstacle rectangles directly. Low cover (`low`) is
 * shot over, and a ray that passes well above a roof is not blocked, so
 * rooftop fights still work. The Ballistics class above supersedes it for AI
 * fire, but the export stays for any caller that wants the rect-only answer.
 * ------------------------------------------------------------------------- */
export const ROOF_Y = 7.5;

/**
 * distance along a NORMALISED ray (dx,dy,dz) from (ox,oy,oz) to the first
 * obstacle-RECT wall it enters, or null when the ray is clear of every rect.
 *
 * This is the single shared rect-block authority: Ballistics.block() uses it
 * for AI fire and the player weapon/rocket paths use it for THEIR fire, so a
 * bullet can never disagree with itself about where a wall begins.
 *
 * Same rules Ballistics has always enforced:
 *   - footprints under 6 m² are poles/fences, not walls — ignored,
 *   - a ray whose START or END sits inside the footprint is not blocked by it
 *     (you may stand and shoot from within a doorway/roof footprint),
 *   - height-aware: the bite only lands when the ray's height at entry is
 *     between -0.5 m and 2.55 m (container roof) — shooting over low cover,
 *     across container tops and off rooftops still works.
 *
 * Returns a REUSED result (copy t/nx/nz out before the next call) or null:
 *   { t: metres along the ray, nx, nz: axis-aligned entry normal }
 */
export function rectDistance(obstacles, ox, oy, oz, dx, dy, dz, len, out = null) {
  let bestT = Infinity, bestNx = 0, bestNz = 0;
  for (let i = 0; i < obstacles.length; i++) {
    const o = obstacles[i], r = o.rect;
    if (!r || (r[2] - r[0]) * (r[3] - r[1]) < 6) continue;   // tiny footprints are poles, not walls
    const ex = ox + dx * len, ez = oz + dz * len;            // segment end point
    const inA = ox > r[0] && ox < r[2] && oz > r[1] && oz < r[3];
    const inB = ex > r[0] && ex < r[2] && ez > r[1] && ez < r[3];
    if (inA || inB) continue;
    // slab clip in METRES (dir is normalised, so (lo-q)/p is metres along the ray)
    let t0 = 0, t1 = len;
    let nx = 0, nz = 0;
    for (const [p, q, lo, hi, axis] of [[dx, ox, r[0], r[2], 0], [dz, oz, r[1], r[3], 1]]) {
      if (Math.abs(p) < 1e-9) { if (q < lo || q > hi) { t0 = len + 1; break; } continue; }
      let ta = (lo - q) / p, tb = (hi - q) / p;
      if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; }
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
      if (t0 > t1) break;
      // remember which slab faces we entered through (normal bookkeeping)
      if (ta === t0 && ta > 0) { if (axis === 0) nx = p > 0 ? -1 : 1; else nz = p > 0 ? -1 : 1; }
    }
    if (t0 <= t1 && t0 > 0 && t0 < len) {
      const hy = oy + dy * t0;
      if (hy < 2.55 && hy > -0.5) {                 // ray passes under the rect's block height
        if (t0 < bestT) { bestT = t0; bestNx = nx; bestNz = nz; }
      }
    }
  }
  if (bestT === Infinity) return null;
  if (!out) out = { t: 0, nx: 0, nz: 0 };
  out.t = bestT; out.nx = bestNx; out.nz = bestNz;
  return out;
}

/** distance along the ray to the first solid wall it enters, or Infinity. (dx,dy,dz) must be normalised. */
export function wallDistance(obstacles, ox, oy, oz, dx, dy, dz, len) {
  let best = Infinity;
  for (let i = 0; i < obstacles.length; i++) {
    const o = obstacles[i], r = o.rect;
    if (o.low) continue;
    if (!r) {
      // round obstacles: cars, trucks, jeeps, crates, trunks. Big ones stand ~2.2 m, small ones ~1.4 m, so
      // you can hide behind a car and a barrel-high thing covers a crouch but not a standing chest.
      if (o.r === undefined || o.r < 0.45) continue;
      const h = o.r >= 1.2 ? 2.2 : 1.4;
      const cx = o.x - ox, cz = o.z - oz;
      const horiz = dx * dx + dz * dz;
      if (horiz < 1e-9) continue;
      const tc = (cx * dx + cz * dz) / horiz;                 // closest approach along the ray (horizontal units)
      const dist2 = cx * cx + cz * cz - tc * tc * horiz;
      if (dist2 >= o.r * o.r) continue;
      const half = Math.sqrt((o.r * o.r - dist2) / horiz);
      const t0 = tc - half, t1 = tc + half;
      if (t0 <= 0.02 || t0 > len) continue;                   // behind us, past the end, or the shooter is inside it
      const yHit = oy + dy * t0;
      if (yHit > h || yHit < -0.2) continue;                  // over the roof / under it
      if (t0 < best) best = t0;
      continue;
    }
    let t0 = 0, t1 = len;
    if (Math.abs(dx) < 1e-6) { if (ox < r[0] || ox > r[2]) continue; }
    else { let a = (r[0] - ox) / dx, b = (r[2] - ox) / dx; if (a > b) { const c = a; a = b; b = c; } if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) continue; }
    if (Math.abs(dz) < 1e-6) { if (oz < r[1] || oz > r[3]) continue; }
    else { let a = (r[1] - oz) / dz, b = (r[3] - oz) / dz; if (a > b) { const c = a; a = b; b = c; } if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) continue; }
    if (t0 <= 0.02 || t1 <= 0.05) continue;                    // the shooter is inside this rectangle: ignore it
    if (Math.min(oy + dy * t0, oy + dy * t1) > ROOF_Y) continue; // passes over the roof
    if (t0 < best) best = t0;
  }
  return best;
}
