/**
 * VERTICAL WORLD REGISTRY — the engine behind real multi-storey combat.
 *
 * Zones register walkable surfaces (interior floors, mezzanines, rooftops,
 * balconies, catwalks) and stair ramps. The player controller and the
 * zombie AI both sample groundAt() every frame, so anything registered
 * here is physically climbable — no fake stairs, no invisible floors.
 *
 * Obstacle rects can carry a y-range ({ rect, y0, y1 }) so a wall only
 * blocks the floor(s) it actually stands on: you can walk under a floor-2
 * walkway and you can walk across a floor-2 slab through the ground-floor
 * wall rects below it. helpers.gateCheck() implements the rule shared by
 * the player and the zombies.
 *
 * Stair links feed the zombie AI: when the player is on another floor the
 * horde routes to the nearest stairwell, walks the ramp (the ramp sample
 * raises their feet automatically) and comes back off it on the player's
 * floor.
 */

const surfaces = [];   // { r:[x0,z0,x1,z1], y }
const ramps = [];      // { r:[x0,z0,x1,z1], y0 (at min side), y1 (at max side), ax }
const links = [];      // stair entries for AI: { r, low:[x,z], high:[x,z], yLow, yHigh }

export function resetHeights() {
  surfaces.length = 0;
  ramps.length = 0;
  links.length = 0;
}

/** flat walkable surface (floor slab / roof / balcony / catwalk deck) */
export function addSurface(x0, z0, x1, z1, y) {
  surfaces.push({ r: [Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)], y });
}

/**
 * stair ramp: y0 is the height at the rect's MIN side along `ax`
 * ('x' or 'z'), y1 the height at the MAX side. Slope is linear —
 * the visual steps are dressed onto exactly this line.
 */
export function addRamp(x0, z0, x1, z1, y0, y1, ax = 'z') {
  ramps.push({ r: [Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)], y0, y1, ax });
}

/** AI stair link (register one per flight): low/high ends in plan space */
export function addStairLink(x0, z0, x1, z1, low, high, yLow, yHigh) {
  links.push({ r: [Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)],
    low, high, yLow, yHigh });
}

const inRect = (r, x, z) => x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3];

/**
 * Highest surface at (x,z) that the foot at `footY` can use:
 * candidates are surfaces/ramps at or below footY + `step` (the climb
 * tolerance). Street level (0) is always the fallback — so you can walk
 * under a floor-2 slab and fall off a roof.
 */
export function groundAt(x, z, footY, step = 0.55) {
  let best = 0;
  const lim = footY + step;
  for (let i = 0; i < surfaces.length; i++) {
    const s = surfaces[i];
    if (s.y > lim || s.y <= best) continue;
    if (inRect(s.r, x, z)) best = s.y;
  }
  for (let i = 0; i < ramps.length; i++) {
    const r = ramps[i];
    if (!inRect(r.r, x, z)) continue;
    const t = r.ax === 'x'
      ? (x - r.r[0]) / (r.r[2] - r.r[0])
      : (z - r.r[1]) / (r.r[3] - r.r[1]);
    const y = r.y0 + (r.y1 - r.y0) * t;
    if (y <= lim && y > best) best = y;
  }
  return best;
}

/** exact surface height for spawning (highest at or below `footY + 2`) */
export function snapY(x, z, footY = 0) {
  let best = 0;
  const lim = footY + 2;
  for (let i = 0; i < surfaces.length; i++) {
    const s = surfaces[i];
    if (s.y > lim || s.y <= best) continue;
    if (inRect(s.r, x, z)) best = s.y;
  }
  for (let i = 0; i < ramps.length; i++) {
    const r = ramps[i];
    if (!inRect(r.r, x, z)) continue;
    const t = r.ax === 'x' ? (x - r.r[0]) / (r.r[2] - r.r[0]) : (z - r.r[1]) / (r.r[3] - r.r[1]);
    const y = r.y0 + (r.y1 - r.y0) * t;
    if (y <= lim && y > best) best = y;
  }
  return best;
}

/**
 * AI: nearest stairwell entry that leads toward `dir` (+1 up / -1 down)
 * from foot height `footY`. HOP-BY-HOP: only flights reachable from the
 * current floor qualify (their low end at ~foot level), so the horde
 * climbs storey by storey instead of targeting a mid-air flight.
 * Returns { entry, far, r, yHigh } or null.
 */
export function nearestStair(x, z, footY, dir) {
  let best = null, bd = Infinity;
  for (let i = 0; i < links.length; i++) {
    const L = links[i];
    const up = dir >= 0;
    const goes = up
      ? (L.yLow <= footY + 1.2 && L.yHigh > footY + 1.2)
      : (L.yHigh >= footY - 1.2 && L.yLow < footY - 1.2);
    if (!goes) continue;
    const e = up ? L.low : L.high;
    const d = (e[0] - x) * (e[0] - x) + (e[1] - z) * (e[1] - z);
    if (d < bd) { bd = d; best = L; }
  }
  if (!best) return null;
  const up = dir >= 0;
  return {
    r: best.r,
    entry: up ? best.low : best.high,
    far: up ? best.high : best.low,
    yHigh: best.yHigh, yLow: best.yLow
  };
}

/** debug/test introspection */
export function heightStats() {
  return { surfaces: surfaces.length, ramps: ramps.length, stairs: links.length };
}

/**
 * Shared y-gate for obstacle rects: a wall with a y-range only blocks a
 * body whose height spans it (feet below the top, head above the bottom).
 * Rects without y-range always apply (ground clutter, street walls).
 */
export function gateCheck(o, footY, bodyH = 1.7) {
  if (o.y0 === undefined) return true;
  // a foot within one step (0.55 m) of the obstacle's top can step up onto
  // the walkable surface that tops it (container stacks, roofs) — the box
  // no longer blocks the approach (gateCheck TRUE = blocking)
  if (footY + 0.55 >= o.y1) return false;
  return footY < o.y1 && footY + bodyH > o.y0;
}

/**
 * Is any walkable slab overhead at (x,z) with its top between yLo and yHi?
 * Stand-up blocker for the crouch system: a floor-2 slab, catwalk or roof
 * deck that clears a crouched head but not a standing one means "crouch is
 * fine, standing up is not". Surfaces at/below yLo are floors you walk on,
 * surfaces above yHi are too high to matter.
 */
export function ceilingAbove(x, z, yLo, yHi) {
  for (let i = 0; i < surfaces.length; i++) {
    const s = surfaces[i];
    if (s.y <= yLo || s.y > yHi) continue;
    if (inRect(s.r, x, z)) return true;
  }
  return false;
}
