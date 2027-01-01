// Stage E planner: grid-scan each zone for vacant spots big enough for a
// GLB building footprint, avoiding every gameplay-protected area.
// Run: node scripts/pick_glb_spots.mjs
import { CONFIG } from '../src/config.js';
import { LAYOUT as ashfordL, KEYS as ashfordK } from '../src/world/zone-ashford.js';
import { LAYOUT as ironcastL, KEYS as ironcastK } from '../src/world/zone-ironcast.js';
import { LAYOUT as foundryL, KEYS as foundryK } from '../src/world/zone-foundry.js';
import { LAYOUT as salvageL, KEYS as salvageK } from '../src/world/zone-salvage.js';
import { LAYOUT as calderaL, KEYS as calderaK } from '../src/world/zone-caldera.js';
import { LAYOUT as graniteL, KEYS as graniteK } from '../src/world/zone-granite.js';
import { LAYOUT as breakwaterL, KEYS as breakwaterK } from '../src/world/zone-breakwater.js';
import { applyZone } from '../src/world/zones.js';

const ZONES = { ashford: [ashfordL, ashfordK], ironcast: [ironcastL, ironcastK], foundry: [foundryL, foundryK], salvage: [salvageL, salvageK], caldera: [calderaL, calderaK], granite: [graniteL, graniteK], breakwater: [breakwaterL, breakwaterK], 'sector-7': [{}, []] };
const CLEAR = { road: 4, building: 5, spawn: 10, relay: 10, hmmwv: 8, truck: 8, zspawn: 6, container: 4, sandbag: 4, watchtower: 4, house: 9, barricade: 4, van: 5, car: 5, ferrari: 5, jeep: 5, poles: 2 };

function effectiveLayout(zoneId, KEYS) {
  const cfg = JSON.parse(JSON.stringify(CONFIG));
  cfg.zombies = { spawnPoints: [], spawnTables: [] };
  const rt = { keys: KEYS, layout: ZONES[zoneId][0] };
  for (const k of rt.keys) {
    if (rt.layout[k] === undefined) continue;
    if (k === 'mood' || k === 'props' || k === 'zombies') Object.assign(cfg[k] ||= {}, JSON.parse(JSON.stringify(rt.layout[k])));
    else cfg[k] = JSON.parse(JSON.stringify(rt.layout[k]));
  }
  return cfg;
}

function rectDist(x, z, r) {
  const dx = Math.max(r[0] - x, 0, x - r[2]);
  const dz = Math.max(r[1] - z, 0, z - r[3]);
  return Math.hypot(dx, dz);
}

for (const [zoneId, [L, KEYS]] of Object.entries(ZONES)) {
  const cfg = effectiveLayout(zoneId, KEYS);
  const b = cfg.nav.bounds;
  const roads = cfg.nav.roads || [];
  const walk = cfg.nav.walk || [];
  const blocked = [];
  const block = (x, z, r) => blocked.push([x, z, r]);
  block(cfg.spawn.position[0], cfg.spawn.position[1], CLEAR.spawn);
  block(cfg.truck?.position?.[0], cfg.truck?.position?.[2], CLEAR.truck);
  block(cfg.van?.position?.[0], cfg.van?.position?.[2], CLEAR.van);
  block(cfg.car?.position?.[0], cfg.car?.position?.[2], CLEAR.car);
  block(cfg.ferrari?.position?.[0], cfg.ferrari?.position?.[2], CLEAR.ferrari);
  (cfg.jeeps || []).forEach((j) => block(j.position[0], j.position[2], CLEAR.jeep));
  (cfg.hmmwvSpots || []).forEach((h) => block(h.pos[0], h.pos[1], CLEAR.hmmwv));
  (cfg.relaySites || []).forEach((s) => block(s.position ? s.position[0] : s.x, s.position ? s.position[2] : s.z, CLEAR.relay));
  (cfg.zombies?.spawnPoints || []).forEach((p) => block(p[0], p[1] ?? p[2], CLEAR.zspawn));
  (cfg.sandbagWalls || []).forEach((w) => block(w.position[0], w.position[2], CLEAR.sandbag));
  (cfg.watchtowers || []).forEach((w) => block(w.position[0], w.position[2], CLEAR.watchtower));
  (cfg.openHouses || []).forEach((h) => block(h.x, h.z, CLEAR.house));
  (cfg.poles || []).forEach((p) => block(p.position[0], p.position[2], CLEAR.poles));
  (cfg.containers || []).forEach((c) => block(c.position[0], c.position[2], CLEAR.container));
  if (cfg.barricade?.position) block(cfg.barricade.position[0], cfg.barricade.position[2], CLEAR.barricade);

  const brects = (cfg.buildings || []).map((bd) => {
    const rot = bd.rotY || 0;
    const hl = bd.w / 2, hd = bd.d / 2;
    const hw = Math.abs(Math.cos(rot)) * hd + Math.abs(Math.sin(rot)) * hl + CLEAR.building;
    const hz = Math.abs(Math.sin(rot)) * hd + Math.abs(Math.cos(rot)) * hl + CLEAR.building;
    return [bd.x - hw, bd.z - hz, bd.x + hw, bd.z + hz];
  });

  // structures (climbable kit buildings) block too — footprint rects if spec'd
  const srects = (cfg.structures || []).filter((s) => s.x !== undefined).map((s) => {
    const w = (s.w || 8) / 2 + CLEAR.building, d = (s.d || w) / 2 + CLEAR.building;
    return [s.x - w, s.z - d, s.x + w, s.z + d];
  });

  const ok = (x, z) => {
    if (x < b.x0 + 16 || x > b.x1 - 16 || z < b.z0 + 14 || z > b.z1 - 14) return false;
    for (const r of roads) if (rectDist(x, z, [r.x0, r.z0, r.x1, r.z1]) < CLEAR.road) return false;
    // narrow walk rects are lanes/alleys — never build inside them; big yard
    // rects are fine (solid cover inside a yard reads natural, AI steers)
    for (const r of walk) if (Math.min(r.x1 - r.x0, r.z1 - r.z0) < 7 && rectDist(x, z, [r.x0, r.z0, r.x1, r.z1]) < 3) return false;
    for (const r of brects) if (rectDist(x, z, r) < 0) return false;
    for (const r of srects) if (rectDist(x, z, r) < 0) return false;
    for (const [bx, bz, br] of blocked) if ((x - bx) ** 2 + (z - bz) ** 2 < br * br) return false;
    return true;
  };

  // scan + cluster
  const cands = [];
  for (let x = b.x0 + 16; x <= b.x1 - 16; x += 2) {
    for (let z = b.z0 + 14; z <= b.z1 - 14; z += 2) {
      if (!ok(x, z)) continue;
      if (cands.some(([cx, cz]) => (x - cx) ** 2 + (z - cz) ** 2 < 625)) continue;  // 25m dedup
      cands.push([+x.toFixed(0), +z.toFixed(0)]);
    }
  }
  console.log(zoneId.toUpperCase(), JSON.stringify(cands.slice(0, 20)));
}
