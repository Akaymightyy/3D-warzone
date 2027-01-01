/**
 * ZONES registry — every deployable zone in one place + the runtime
 * hooks each zone contributes (layout keys, extra dressing builders).
 * The zone-select screen renders from this list; deploy reads the
 * saved choice (menus state `zone`, persisted on device + account).
 */
import { CONFIG } from '../config.js';
import * as ashford from './zone-ashford.js';
import * as ironcast from './zone-ironcast.js';
import * as granite from './zone-granite.js';
import * as foundry from './zone-foundry.js';
import * as salvage from './zone-salvage.js';
import * as caldera from './zone-caldera.js';
import * as breakwater from './zone-breakwater.js';

export const ZONES = [
  {
    id: 'sector-7',
    name: 'SECTOR 7 — MARKET STREET',
    short: 'SECTOR 7',
    tag: 'Urban outbreak · original zone',
    desc: 'Collapsed market street, burnt-out vehicles, rooftop sniper nests. Endless waves under permanent dusk.',
    img: './img/zone-sector7.jpg',
    ready: true
  },
  {
    id: 'ashford',
    name: 'ASHFORD — RESIDENTIAL DISTRICT',
    short: 'ASHFORD',
    tag: 'Abandoned homes · enterable interiors',
    desc: 'Enterable houses, dark alleys and overgrown yards. Two operations run here: sweep the garden caches and walk the 7 ELM survivor home.',
    img: './img/zone-ashford.jpg',
    ready: true
  },
  {
    id: 'ironcast',
    name: 'IRONCAST — ABANDONED MILITARY BASE',
    short: 'IRONCAST',
    tag: 'Cold-dawn base · watchtowers · multi-storey HQ',
    desc: 'Destroyed barracks, bunkers and sniper watchtowers under a freezing dawn. Climb the HQ to the roof, hold the sniper decks, survive the horde.',
    img: './img/zone-ironcast.jpg',
    ready: true
  },
  {
    id: 'granite',
    name: 'GRANITE HEIGHTS — DESTROYED URBAN DISTRICT',
    short: 'GRANITE',
    tag: 'Burning dusk · towers · balconies · rooftops',
    desc: 'Dense apartment towers with real staircases, balconies and rooftop access. Fight floor by floor as the horde climbs after you.',
    img: './img/zone-granite.jpg',
    ready: true
  },
  {
    id: 'foundry',
    name: 'FOUNDRY 9 — INDUSTRIAL DEATH ZONE',
    short: 'FOUNDRY 9',
    tag: 'Sodium night · warehouses · catwalk maze',
    desc: 'Sickly sodium-lit factories, warehouses and elevated catwalks. The walkways connect every building — the horde uses them too.',
    img: './img/zone-foundry.jpg',
    ready: true
  },
  {
    id: 'salvage',
    name: 'SALVAGE YARD — CONTAINER PORT',
    short: 'SALVAGE YARD',
    tag: 'Pale port haze · container maze · gantry crane',
    desc: 'A foggy shipping-container port: painted and rusty maze lanes, walk-under bridges, metal stairs onto the stacks and the glowing BATTLEFIELD power container guarding the pinwheel centre — all under the gantry crane and its hanging NORDVIK container. Hazard barriers, wet asphalt and burning drums; the horde funnels through the slits and climbs the stairs after you.',
    img: './img/zone-salvage.jpg',
    ready: true
  },
  {
    id: 'caldera',
    name: 'CALDERA WORKS — TURBINE COMPLEX',
    short: 'CALDERA',
    tag: 'Two-site plant · named callouts · clear daylight',
    desc: 'A walled turbine complex built like a tactical map: Turbine Hall (site A) in the west, Cooling Yard (site B) in the east, a switchyard in the middle and a walk-under bridge lane. Named callouts show on the HUD as you move.',
    img: './img/zone-caldera.jpg',
    ready: true
  },
  {
    id: 'breakwater',
    name: 'BREAKWATER — MEDITERRANEAN PORT',
    short: 'BREAKWATER',
    tag: 'Mediterranean sun · harbour basin · container yard',
    desc: 'A military-occupied coastal port under bright Mediterranean sun: the SEA GUARDIAN berthed under two gantry cranes, a big painted container maze, enterable warehouses with mezzanines, a checkpoint with bunkers and guard towers, palms, a helipad and the breakwater lighthouse out in the basin.',
    img: './img/zone-breakwater.jpg',
    ready: true
  }
];

export const zoneById = (id) => ZONES.find((z) => z.id === id) || ZONES[0];

/* ------------------------------------------------------------ runtimes */
const RUNTIMES = {
  ashford: {
    keys: ashford.KEYS, layout: ashford.LAYOUT,
    extras: (scene, shootables, obstacles) => ashford.buildAshfordExtras(scene, shootables, obstacles),
    houses: true
  },
  salvage: {
    keys: salvage.KEYS, layout: salvage.LAYOUT,
    extras: (scene, shootables, obstacles) => salvage.buildSalvageExtras(scene, shootables, obstacles),
    houses: true
  },
  caldera: {
    keys: caldera.KEYS, layout: caldera.LAYOUT,
    extras: (scene, shootables, obstacles) => {
      caldera.buildCalderaExtras(scene, shootables, obstacles);
      return true;
    }
  },
  breakwater: {
    keys: breakwater.KEYS, layout: breakwater.LAYOUT,
    extras: (scene, shootables, obstacles) => breakwater.buildBreakwaterExtras(scene, shootables, obstacles),
    houses: true
  },
  ironcast: {
    keys: ironcast.KEYS, layout: ironcast.LAYOUT,
    extras: (scene, shootables, obstacles) => {
      ironcast.buildExtras(scene, shootables, obstacles);
      return true;
    }
  },
  granite: {
    keys: granite.KEYS, layout: granite.LAYOUT,
    extras: (scene, shootables, obstacles) => {
      granite.buildExtras(scene, shootables, obstacles);
      return true;
    }
  },
  foundry: {
    keys: foundry.KEYS, layout: foundry.LAYOUT,
    extras: (scene, shootables, obstacles) => {
      foundry.buildExtras(scene, shootables, obstacles);
      return true;
    }
  }
};

/**
 * Apply a zone's layout to CONFIG before the world builds. Mood, props
 * and zombies merge (zone keeps base tuning, swaps points/mood values);
 * every other key replaces outright. Original zones untouched.
 */
export function applyZone(CONFIG, zoneId) {
  const rt = RUNTIMES[zoneId];
  if (!rt) return CONFIG;
  for (const k of rt.keys) {
    if (rt.layout[k] === undefined) continue;
    CONFIG[k] = (k === 'mood' || k === 'props' || k === 'zombies')
      ? { ...CONFIG[k], ...rt.layout[k] }
      : rt.layout[k];
  }
  // GLB shells + ModKit compounds are placed per zone: a zone that does not list its own never
  // inherits SECTOR-7's (base config) placements
  for (const k of ['glbBuildings', 'modkit']) if (!rt.keys.includes(k) || rt.layout[k] === undefined) CONFIG[k] = [];
  return CONFIG;
}

/** runtime hooks for the deployed zone (extras builder, houses flag) */
export function zoneRuntime(zoneId) {
  return RUNTIMES[zoneId] || null;
}

/**
 * DEATHMATCH spawn points for the LOADED zone. Grid-samples the zone's
 * walkable rects (roads, alleys, yards — zones override CONFIG.nav), drops
 * points that fall inside buildings/props (obstacle rects), then greedily
 * keeps the most spread-out subset. Sent to the server with `ready` so
 * respawns use the real layout; the server re-validates and falls back to
 * its own list when fewer than 6 survive.
 */
export function computeDmSpawns(getObstacles, { min = 8, max = 14, stride = 17 } = {}) {
  const walk = (CONFIG.nav && CONFIG.nav.walk) || [];
  const b = (CONFIG.nav && CONFIG.nav.bounds) || { x0: -80, z0: -90, x1: 80, z1: 40 };
  const obs = ((typeof getObstacles === 'function' ? getObstacles() : getObstacles) || [])
    .filter((o) => o && Array.isArray(o.rect));
  const clear = (x, z) => x >= b.x0 + 2 && x <= b.x1 - 2 && z >= b.z0 + 2 && z <= b.z1 - 2
    && !obs.some((o) => x > o.rect[0] - 1.6 && x < o.rect[2] + 1.6 && z > o.rect[1] - 1.6 && z < o.rect[3] + 1.6);
  const cands = [];
  for (const r of walk) {
    const w = r.x1 - r.x0, h = r.z1 - r.z0;
    if (w < 6 || h < 6) continue;
    for (let x = r.x0 + stride / 2; x <= r.x1 - stride / 2; x += stride)
      for (let z = r.z0 + stride / 2; z <= r.z1 - stride / 2; z += stride)
        if (clear(x, z)) cands.push([Math.round(x), Math.round(z)]);
  }
  // greedy spread: repeatedly take the candidate with the largest gap to what is picked
  const picked = [];
  while (picked.length < max && cands.length) {
    let best = null, bd = -1;
    for (const c of cands) {
      const d = picked.length ? Math.min(...picked.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1]))) : Math.hypot(c[0], c[1]);
      if (d > bd) { bd = d; best = c; }
    }
    if (picked.length && bd < 10) break;
    picked.push(best);
    cands.splice(cands.indexOf(best), 1);
  }
  if (picked.length >= min) return picked;
  // fallback: ring around the map spawn, still obstacle-checked where possible
  const s = (CONFIG.spawn && CONFIG.spawn.position) || [0, 0];
  const ring = [];
  for (let i = 0; i < min; i++) {
    const a = (i / min) * Math.PI * 2;
    const x = Math.round(s[0] + Math.cos(a) * 16), z = Math.round(s[1] + Math.sin(a) * 16);
    if (clear(x, z)) ring.push([x, z]);
  }
  for (let i = 0; ring.length < min && i < min; i++) {
    const a = (i / min) * Math.PI * 2;
    ring.push([Math.round(s[0] + Math.cos(a) * 12), Math.round(s[1] + Math.sin(a) * 12)]);
  }
  return ring;
}
