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
    tag: 'Abandoned homes · item 4',
    desc: 'Enterable houses, dark alleys and overgrown yards. Recon in progress — deploys with the next content drop.',
    img: './img/zone-ashford.svg',
    ready: false
  }
];

export const zoneById = (id) => ZONES.find((z) => z.id === id) || ZONES[0];
