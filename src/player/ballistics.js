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
      for (const o of obs) {
        const r = o.rect;
        if (!r || (r[2] - r[0]) * (r[3] - r[1]) < 6) continue;   // tiny footprints are poles, not walls
        const inA = a.x > r[0] && a.x < r[2] && a.z > r[1] && a.z < r[3];
        const inB = b.x > r[0] && b.x < r[2] && b.z > r[1] && b.z < r[3];
        if (inA || inB) continue;
        let t0 = 0, t1 = 1;
        let nx = 0, nz = 0;
        for (const [p, q, lo, hi, axis] of [[dx, a.x, r[0], r[2], 0], [dz, a.z, r[1], r[3], 1]]) {
          if (Math.abs(p) < 1e-9) { if (q < lo || q > hi) { t0 = 2; break; } continue; }
          let ta = (lo - q) / p, tb = (hi - q) / p;
          if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; }
          t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
          if (t0 > t1) break;
          // remember which slab faces we entered through (normal bookkeeping)
          if (ta === t0 && ta > 0) { if (axis === 0) nx = p > 0 ? -1 : 1; else nz = p > 0 ? -1 : 1; }
        }
        if (t0 <= t1 && t0 > 0 && t0 < 1) {
          const hy = a.y + dy * t0;
          if (hy < 2.55 && hy > -0.5) {                 // ray passes under the rect's block height
            const tt = t0 * len;
            if (tt < bestT) { bestT = tt; bestNx = nx; bestNy = 0; bestNz = nz; bestObj = null; }
          }
        }
      }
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

/** distance along the ray to the first solid wall it enters, or Infinity. (dx,dy,dz) must be normalised. */
export function wallDistance(obstacles, ox, oy, oz, dx, dy, dz, len) {
  let best = Infinity;
  for (let i = 0; i < obstacles.length; i++) {
    const o = obstacles[i], r = o.rect;
    if (!r || o.low) continue;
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
