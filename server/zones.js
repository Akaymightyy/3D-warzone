// DEATHMATCH spawn points per zone (server-side fallback list).
//
// The REAL lists come from the clients: whoever loads a zone computes spawn
// points from that zone's actual layout (nav rects + building obstacles) and
// sends them with the `ready` message; the room validates and adopts them.
// This file is the fallback for zones nobody has loaded yet, so an early
// respawn can always find a sane point. Points are [x, z] on roads/yards of
// the base map, spread apart, not inside buildings.
export const DM_SPAWNS = {
  'sector-7': [
    [0, 26], [20, 18.7], [-20, 18.7], [-39.3, 5], [39.3, -8],
    [0, -21.6], [30, -70], [-20.4, -15], [20.4, -15], [-40, -50], [-56, 12], [0, -82]
  ],
  // zone layouts (ashford/ironcast/granite/foundry/salvage) override the base
  // nav — the client-computed list replaces these as soon as any client loads
  // them. Salvage points sit in the container yard's cross lanes + aprons.
  'salvage':    [[0, 27], [0, -30.5], [-20, -47], [20, -47], [-24, -15], [24, -15], [-50, 20], [50, 20], [0, -58], [-50, -70], [50, -70], [0, 16]],
  'ashford':    [[-56, 12], [0, 26], [56, 2], [-39.3, 5], [39.3, -8], [0, -40], [-40, -50], [30, -70]],
  'ironcast':   [[-56, 12], [0, 26], [56, 2], [-39.3, 5], [39.3, -8], [0, -40], [-40, -50], [30, -70]],
  'granite':    [[-56, 12], [0, 26], [56, 2], [-39.3, 5], [39.3, -8], [0, -40], [-40, -50], [30, -70]],
  'foundry':    [[-56, 12], [0, 26], [56, 2], [-39.3, 5], [39.3, -8], [0, -40], [-40, -50], [30, -70]],
  // Caldera (power plant) + Breakwater (port): same as the zone data files' own spawnPoints
  'caldera':    [[-10, -74], [10, -74], [-38, -74], [27, -80], [-22, -60], [22, -60], [0, -44], [-40, -26], [-52, 20], [52, 20], [40, -14], [14, -10], [-20, -12], [0, 16], [-30, 24], [30, 24]],
  'breakwater': [[0, 20], [0, -108], [-24, -50], [24, -50], [-24, -74], [24, -74], [-24, -26], [24, -26], [0, -70], [52, -70], [52, -10], [-70, -30], [-90, -70], [0, -114], [30, -114], [-64, 10], [-64, -60], [-8, 36]]
};

/** generic ring fallback if the zone is unknown */
export function ringSpawns(cx = 0, cz = 0, r = 18, n = 8) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push([Math.round(cx + Math.cos(a) * r), Math.round(cz + Math.sin(a) * r)]);
  }
  return out;
}

/**
 * Validate + tidy a client-sent spawn list. Returns null when unusable.
 * Rules: pairs of finite numbers, clamped to the map bound, deduped on a 1 m
 * grid, at least 4 m apart, at most 24 points, and at least 6 must survive —
 * otherwise the server keeps its own list (a broken list must never shrink
 * the spawn pool to one corner).
 */
export function adoptSpawns(list, bound = 256) {
  if (!Array.isArray(list)) return null;
  const seen = new Set();
  const out = [];
  for (const p of list) {
    if (!Array.isArray(p) || p.length < 2) continue;
    const x = Math.max(-bound + 2, Math.min(bound - 2, +p[0]));
    const z = Math.max(-bound + 2, Math.min(bound - 2, +p[1]));
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    const key = Math.round(x) + ':' + Math.round(z);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push([Math.round(x * 10) / 10, Math.round(z * 10) / 10]);
  }
  const spaced = [];
  for (const p of out) {
    if (spaced.every((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) >= 4)) spaced.push(p);
    if (spaced.length >= 24) break;
  }
  return spaced.length >= 6 ? spaced : null;
}
