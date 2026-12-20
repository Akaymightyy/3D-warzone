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
