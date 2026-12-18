/**
 * ZONES registry (item 7) — every deployable zone in one place.
 * The zone-select screen renders from this list; deploy reads the
 * saved choice (menus state `zone`, persisted on device + account).
 * Item 4 adds the residential district here — the UI picks it up
 * automatically once `ready: true`.
 */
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
  }
];

export const zoneById = (id) => ZONES.find((z) => z.id === id) || ZONES[0];
