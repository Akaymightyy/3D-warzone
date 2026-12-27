/**
 * Shared arcade vehicle dynamics (truck + HMMWV).
 *  - throttle against the direction of travel BRAKES hard (instead of crawling to a stop)
 *  - steering is a bicycle model: yaw rate = speed * tan(steerAngle) / wheelbase,
 *    so the vehicle turns tightly when slow and stays planted when fast, and
 *    reverse steering inverts by itself
 *  - the hull is 3 circles along the body; driveStep integrates the move in
 *    small substeps and REJECTS any step that would sink the hull deep into
 *    a wall, so the vehicle stops at walls and slides along them (axis
 *    slide) instead of gluing, rubber-banding or tunnelling through
 */
import * as THREE from 'three';

export function driveSpeed(speed, throttle, accel, maxFwd, maxRev, dt) {
  if (throttle === 0) return THREE.MathUtils.lerp(speed, 0, 1 - Math.exp(-1.6 * dt));
  const against = throttle * speed < -0.2;          // pedal opposes motion -> brake
  const a = against ? accel * 2.4 : (throttle > 0 ? accel : accel * 0.8);
  // power fades near top speed so it eases into the limit
  const top = throttle > 0 ? maxFwd : maxRev;
  const fade = against ? 1 : Math.max(0.15, 1 - Math.pow(Math.abs(speed) / top, 3));
  return THREE.MathUtils.clamp(speed + a * fade * throttle * dt, -maxRev, maxFwd);
}

/** returns the new heading */
export function steerHeading(heading, speed, steerSm, maxFwd, dt, wheelbase = 2.7) {
  const k = Math.min(1, Math.abs(speed) / maxFwd);
  const angle = steerSm * 0.62 * (1 - 0.55 * k);
  const rate = THREE.MathUtils.clamp(speed * Math.tan(angle) / wheelbase, -2.3, 2.3);
  return heading - rate * dt;
}

/** body = 3 circles along the hull so the rear + sides cannot clip walls */
export function bodyCircles(x, z, heading, half = 1.6, r = 1.1) {
  const sx = Math.sin(heading), sz = Math.cos(heading);
  return [[x - sx * half, z - sz * half, r], [x, z, r], [x + sx * half, z + sz * half, r]];
}

/** does this obstacle block a GROUND vehicle? (skip upper floors / roof bits;
 *  vehicle collider circles are skipped too — a truck must not push against
 *  its own walker-collision circle, or parked vehicles would jitter forever) */
function blocksVehicle(o) {
  if (o.veh) return false;
  if (o.y0 === undefined) return true;
  return o.y0 < 2.4;                     // ground vehicle is ~2.4 m tall incl. turret
}

/** total penetration depth (m) of the hull against obstacles + map bounds.
 *  Non-mutating. Used to accept/reject drive substeps. */
export function hullDepth(obstacles, x, z, heading, half = 1.6, r = 1.15, bounds = null) {
  let total = 0;
  for (const [px, pz, pr] of bodyCircles(x, z, heading, half, r)) {
    if (bounds) {
      total += Math.max(bounds.x0 + pr - px, 0) + Math.max(px - (bounds.x1 - pr), 0)
             + Math.max(bounds.z0 + pr - pz, 0) + Math.max(pz - (bounds.z1 - pr), 0);
    }
    for (const o of obstacles) {
      if (!blocksVehicle(o)) continue;
      if (o.rect) {
        const [x0, z0, x1, z1] = o.rect;
        const ox = Math.max(x0 - px, 0, px - x1), oz = Math.max(z0 - pz, 0, pz - z1);
        total += ox || oz ? Math.max(0, pr - Math.hypot(ox, oz))
          : pr + Math.min(px - x0, x1 - px, pz - z0, z1 - pz);
      } else {
        const d = o.r + pr - Math.hypot(px - o.x, pz - o.z);
        if (d > 0) total += d;
      }
    }
  }
  return total;
}

/** push a hull out of obstacle rects/circles + map bounds (mutates pos).
 *  Small overlaps only — never use it to unstick a deep straddle. */
export function resolveHull(obstacles, pos, heading, half = 1.6, r = 1.15, bounds = null) {
  let depth = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (const [px, pz, pr] of bodyCircles(pos.x, pos.z, heading, half, r)) {
      if (bounds) {
        if (px < bounds.x0 + pr) { const d = bounds.x0 + pr - px; pos.x += d; depth += d; }
        if (px > bounds.x1 - pr) { const d = px - (bounds.x1 - pr); pos.x -= d; depth += d; }
        if (pz < bounds.z0 + pr) { const d = bounds.z0 + pr - pz; pos.z += d; depth += d; }
        if (pz > bounds.z1 - pr) { const d = pz - (bounds.z1 - pr); pos.z -= d; depth += d; }
      }
      for (const o of obstacles) {
        if (!blocksVehicle(o)) continue;
        if (o.rect) {
          const [x0, z0, x1, z1] = o.rect;
          const cx = Math.max(x0, Math.min(px, x1));
          const cz = Math.max(z0, Math.min(pz, z1));
          let dx = px - cx, dz = pz - cz;
          const d2 = dx * dx + dz * dz;
          if (d2 > pr * pr) continue;
          let d, ux, uz;
          if (d2 > 1e-6) {
            d = Math.sqrt(d2); ux = dx / d; uz = dz / d;
          } else {
            const dl = px - x0, dr = x1 - px, dn = pz - z0, df = z1 - pz;
            const m = Math.min(dl, dr, dn, df);
            d = m + pr;
            ux = m === dl ? -1 : m === dr ? 1 : 0;
            uz = m === dn ? -1 : m === df ? 1 : 0;
          }
          const push = pr - d + 1e-4;
          pos.x += ux * push; pos.z += uz * push;
          depth += push;
          continue;
        }
        const dx = px - o.x, dz = pz - o.z;
        const rr = o.r + pr;
        const d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr || d2 < 1e-9) continue;
        const d = Math.sqrt(d2);
        const push = rr - d;
        pos.x += (dx / d) * push; pos.z += (dz / d) * push;
        depth += push;
      }
    }
  }
  return { depth };
}

const ACCEPT = 0.14;      // max new penetration a drive substep may create (m)
const SUBSTEP = 0.3;      // hull can never skip a thin wall across one substep

/**
 * Integrate one drive step with accept/reject substepping.
 *  - stops at walls (bumper rests on the face, no rubber-band bounce)
 *  - slides along them (axis-separated slide inside each substep)
 *  - claws out of shallow overlaps (turn swings, spawn dressing)
 *
 * @returns {{ hit: boolean, crash: boolean }}
 */
export function driveStep(veh, obstacles, fwd, dt, bounds, audio = null, onCrash = null) {
  // already sunk? claw out gently instead of fighting the throttle
  const here = hullDepth(obstacles, veh.pos.x, veh.pos.z, veh.heading, veh.hullHalf, veh.hullR, bounds);
  if (here > ACCEPT) {
    const bx = veh.pos.x, bz = veh.pos.z;
    resolveHull(obstacles, veh.pos, veh.heading, veh.hullHalf, veh.hullR, bounds);
    const dx = veh.pos.x - bx, dz = veh.pos.z - bz;
    const l = Math.hypot(dx, dz);
    if (l > 0.3) { veh.pos.x = bx + (dx / l) * 0.3; veh.pos.z = bz + (dz / l) * 0.3; }
    veh.speed *= 0.6;
    return { hit: true, crash: false };
  }

  const total = Math.abs(veh.speed) * dt;
  const steps = Math.max(1, Math.min(6, Math.ceil(total / SUBSTEP)));
  const sdt = dt / steps;
  let blocked = false, crash = false;

  for (let i = 0; i < steps; i++) {
    const sx = fwd.x * veh.speed * sdt, sz = fwd.z * veh.speed * sdt;
    if (Math.hypot(sx, sz) < 1e-5) continue;
    const cx = veh.pos.x + sx, cz = veh.pos.z + sz;
    let d = hullDepth(obstacles, cx, cz, veh.heading, veh.hullHalf, veh.hullR, bounds);
    if (d > ACCEPT) {
      blocked = true;
      // try to slide along one axis so wall-running still feels smooth
      const dxOnly = hullDepth(obstacles, veh.pos.x + sx, veh.pos.z, veh.heading, veh.hullHalf, veh.hullR, bounds);
      const dzOnly = hullDepth(obstacles, veh.pos.x, veh.pos.z + sz, veh.heading, veh.hullHalf, veh.hullR, bounds);
      if (dxOnly <= ACCEPT) { veh.pos.x += sx; veh.pos.z += 0; }
      else if (dzOnly <= ACCEPT) { veh.pos.z += sz; veh.pos.x += 0; }
      else break;                                    // head-on: stop here
    } else {
      veh.pos.x = cx; veh.pos.z = cz;
    }
    const res = resolveHull(obstacles, veh.pos, veh.heading, veh.hullHalf, veh.hullR, bounds);
    if (res.depth > ACCEPT) { blocked = true; break; }
  }

  if (blocked && Math.abs(veh.speed) > 5.5) {
    crash = true;
    audio?.crashThud?.();
    onCrash?.(Math.abs(veh.speed));
  }
  if (blocked) {
    veh.speed = Math.abs(veh.speed) > 2.2 ? veh.speed * 0.3 : 0;   // scrub, never invert
  }
  return { hit: blocked, crash };
}
