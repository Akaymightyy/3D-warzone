/**
 * Navigation: walkable-rectangle queries shared by the player controller,
 * zombie AI and the truck. The map is a union of rectangles (roads,
 * alleys, open yards) from CONFIG.nav; obstacle rectangles (buildings,
 * containers) come in through game.obstacles as { rect: [x0,z0,x1,z1] }.
 */
import { CONFIG } from '../config.js';

const walk = CONFIG.nav.walk;
const roads = CONFIG.nav.roads;

/** is (x, z) inside any walkable rectangle? */
export function isWalkable(x, z) {
  for (let i = 0; i < walk.length; i++) {
    const r = walk[i];
    if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return true;
  }
  return false;
}

/** is (x, z) on a vehicle road, shrunk by `margin` (truck radius)? */
export function isRoad(x, z, margin = 1.15) {
  for (let i = 0; i < roads.length; i++) {
    const r = roads[i];
    if (x >= r.x0 + margin && x <= r.x1 - margin &&
        z >= r.z0 + margin && z <= r.z1 - margin) return true;
  }
  return false;
}

/** does a circle at (cx, cz) with radius cr overlap an obstacle rect? */
export function circleRectOverlap(cx, cz, cr, rect) {
  const nx = Math.max(rect[0], Math.min(cx, rect[2]));
  const nz = Math.max(rect[1], Math.min(cz, rect[3]));
  const dx = cx - nx, dz = cz - nz;
  return dx * dx + dz * dz < cr * cr;
}

/** push (x, z) out of an overlapping obstacle rect; returns resolved [x, z] */
export function resolveRect(x, z, pad, rect) {
  const x0 = rect[0] - pad, z0 = rect[1] - pad, x1 = rect[2] + pad, z1 = rect[3] + pad;
  if (x <= x0 || x >= x1 || z <= z0 || z >= z1) return null; // no overlap
  // smallest penetration axis
  const dl = x - x0, dr = x1 - x, dn = z - z0, df = z1 - z;
  const m = Math.min(dl, dr, dn, df);
  if (m === dl) return [x0, z];
  if (m === dr) return [x1, z];
  if (m === dn) return [x, z0];
  return [x, z1];
}

/** district name for a position (first matching CONFIG.districts rect) */
export function districtAt(x, z) {
  const ds = CONFIG.districts;
  for (let i = 0; i < ds.length; i++) {
    const d = ds[i];
    if (x >= d.x0 && x <= d.x1 && z >= d.z0 && z <= d.z1) return d.name;
  }
  return 'CITY CORE';
}
