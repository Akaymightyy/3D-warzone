/**
 * ZONES registry — every deployable zone in one place + the runtime
 * hooks each zone contributes (layout keys, extra dressing builders).
 * The zone-select screen renders from this list; deploy reads the
 * saved choice (menus state `zone`, persisted on device + account).
 */
import * as ashford from './zone-ashford.js';
import * as ironcast from './zone-ironcast.js';
import * as granite from './zone-granite.js';
import * as foundry from './zone-foundry.js';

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
  return CONFIG;
}

/** runtime hooks for the deployed zone (extras builder, houses flag) */
export function zoneRuntime(zoneId) {
  return RUNTIMES[zoneId] || null;
}
