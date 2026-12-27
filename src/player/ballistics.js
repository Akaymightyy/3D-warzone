/**
 * Bullets vs. solid buildings. The mesh raycast alone missed about 60 % of the buildings (they are not all in the
 * weapon's shootable list), so enemy rounds went through walls. This tests the ray against the game's obstacle
 * rectangles (buildings, containers, walls). Low cover (`low`) is shot over, and a ray that passes well above a
 * roof (both ends high) is not blocked, so rooftop fights still work.
 */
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
