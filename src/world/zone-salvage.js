/**
 * ZONE: SALVAGE YARD — CONTAINER COMPOUND.
 * Ashford's enterable houses and alleys, re-lit as an amber late afternoon, with two
 * shipping-container compounds (lanes, stacked bridges, dead ends) for close-quarters
 * fighting between the houses. Nature props from nature.js dress the edges as in every zone.
 * Data only: same CONFIG schema, applied before buildWorld() like the other zones.
 */
import * as ashford from './zone-ashford.js';

const box = (x, z, rotY = 0, color = 0xcf7a52, stacked = false) => ({ position: [x, 0, z], rotY, color, stacked });

export const KEYS = [...ashford.KEYS, 'containers'];

export const LAYOUT = {
  ...ashford.LAYOUT,
  mood: {
    fogColor: 0x8a7d68,
    fogDensity: 0.013,
    skyTop: '#4b5560',
    skyMid: '#8c8579',
    skyHorizon: '#c9a77a',
    hemiSky: 0xa89a80
  },
  containers: [
    // ---- east compound: two lanes 3.5 m wide, stacked bridge in the middle, dead ends capped
    box(21, -56, 0, 0xd9694a), box(21, -62.4, 0, 0x5ea0c4), box(21, -59.2, 0, 0xd8b64a, true),
    box(27, -56, 0, 0x9a7ac4), box(27, -62.4, 0, 0xd9694a),
    box(24, -69, Math.PI / 2, 0x5fae7a),                      // south end capped, north end open
    box(36, -60, 0.05, 0xd0a050), box(40.5, -66, Math.PI / 2, 0x5ea0c4),
    // ---- west compound: an L-shaped yard with a roofed container to climb onto
    box(-51, -56, 0, 0xc9503f), box(-51, -62.4, 0, 0x9a7ac4), box(-45, -56, 0, 0x5fae7a),
    box(-45, -62.4, 0, 0xd9694a), box(-48, -68.6, Math.PI / 2, 0xd8b64a),
    box(-45, -59.2, 0, 0x5ea0c4, true), box(-58, -50, 0.1, 0xcf7a52),
    // ---- two cover containers on the crossing between the houses
    box(-30, -30, 0.08, 0xd0a050), box(30, -30, -0.06, 0x5ea0c4)
  ]
};
