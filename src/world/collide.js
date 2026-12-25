/**
 * Shared body-vs-world collision for AI walkers (allied soldiers, robots, ...).
 * Pushes pos (x,z) out of building rects + prop circles, same rules the zombies use.
 * Returns true when the body had to be moved.
 */
import { resolveRect } from './nav.js';
import { gateCheck } from './heights.js';

export function collideBody(obstacles, pos, radius = 0.4, footY = 0) {
  let hit = false;
  for (let pass = 0; pass < 2; pass++) {          // 2 passes: corners push into a 2nd wall
    for (const o of obstacles) {
      if (o.rect) {
        if (o.truckOnly || !gateCheck(o, footY)) continue;
        const r = resolveRect(pos.x, pos.z, radius, o.rect);
        if (r) { pos.x = r[0]; pos.z = r[1]; hit = true; }
        continue;
      }
      const dx = pos.x - o.x, dz = pos.z - o.z;
      const d2 = dx * dx + dz * dz, rr = o.r + radius;
      if (d2 < rr * rr && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        pos.x = o.x + (dx / d) * rr; pos.z = o.z + (dz / d) * rr; hit = true;
      }
    }
  }
  return hit;
}

/** is (x, z) buried inside a wall rect (expanded by the body radius)? */
export function insideRect(obstacles, x, z, radius = 0.5) {
  for (const o of obstacles) {
    if (o.rect && !o.truckOnly && resolveRect(x, z, radius, o.rect)) return true;
  }
  return false;
}

/** is the straight segment a→b blocked by a wall rect? (cheap 2D test) */
export function segRectBlocked(obstacles, a, b, pad = 0.55) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  if (len < 0.01) return null;
  const ux = dx / len, uz = dz / len;
  let first = null;
  for (const o of obstacles) {
    if (!o.rect || o.truckOnly) continue;
    if (o.y0 !== undefined && o.y0 > 1.6) continue;   // upper floors don't block walkers
    const [x0, z0, x1, z1] = o.rect;
    const nx0 = x0 - pad, nz0 = z0 - pad, nx1 = x1 + pad, nz1 = z1 + pad;
    // slab clip against the expanded rect
    let t0 = 0, t1 = len;
    for (let axis = 0; axis < 2; axis++) {
      const o_ = axis === 0 ? a.x : a.z, u = axis === 0 ? ux : uz;
      const lo = axis === 0 ? nx0 : nz0, hi = axis === 0 ? nx1 : nz1;
      if (Math.abs(u) < 1e-9) { if (o_ < lo || o_ > hi) { t0 = 1; t1 = 0; break; } continue; }
      let ta = (lo - o_) / u, tb = (hi - o_) / u;
      if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; }
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
      if (t0 > t1) break;
    }
    if (t0 <= t1 && t0 < len && t1 > 0.3) {
      const t = Math.max(t0, 0.3);
      if (!first || t < first.t) first = { t, rect: o.rect };
    }
  }
  return first;
}

/**
 * Waypoint around a wall: if the direct line to `to` runs through a rect,
 * return a via point near the rect's best corner (lowest detour cost
 * dist(from,corner)+dist(corner,to) — stable, no west/east flip-flopping),
 * so walkers flow AROUND buildings instead of grinding into their face.
 * Returns [vx, vz] or null when the direct line is clear.
 */
export function steerAround(obstacles, from, to, radius = 0.55) {
  const hit = segRectBlocked(obstacles, from, to, radius);
  if (!hit) return null;
  const [x0, z0, x1, z1] = hit.rect;
  const off = radius + 0.45;
  const midx = (x0 + x1) / 2, midz = (z0 + z1) / 2;
  const corners = [[x0, z0], [x1, z0], [x0, z1], [x1, z1]];
  let best = null, bc = Infinity;
  for (const [kx, kz] of corners) {
    const cost = Math.hypot(kx - from.x, kz - from.z) + Math.hypot(kx - to.x, kz - to.z);
    if (cost < bc) { bc = cost; best = [kx, kz]; }
  }
  let vx = best[0] + Math.sign(best[0] - midx || (from.x < midx ? -1 : 1)) * off;
  let vz = best[1] + Math.sign(best[1] - midz || (from.z < midz ? -1 : 1)) * off;
  // inside the pad of an adjacent segment: push the via fully clear of the
  // whole wall line the corner belongs to
  if (insideRect(obstacles, vx, vz, radius)) {
    const r = resolveRect(vx, vz, radius + 0.1, hit.rect);
    if (r) { vx = r[0]; vz = r[1]; }
  }
  return [vx, vz];
}
