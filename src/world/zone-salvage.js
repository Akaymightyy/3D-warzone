/**
 * ZONE: SALVAGE YARD — CONTAINER PORT (v3, foggy Shipment-style port).
 *
 * A full shipping-container terminal under pale port haze: 60+ painted and
 * rusty containers seal the yard and stack 2-3 high, a four-container pinwheel
 * guards the centre pad with the glowing BATTLEFIELD power/server container at
 * its mouth, and every quadrant is a staggered maze of rows, walk-under bridges
 * and metal stairs to the container tops. A giant gantry crane straddles the
 * north apron with a NORDVIK container swinging from its cables — the landmark
 * you navigate by from every lane. Hazard-striped jersey barriers, wet asphalt
 * puddles, drifting dust, paper litter and burning barrels dress the lanes;
 * port offices (enterable houses) and warehouses ring the yard; a haul road
 * lets the truck circle it.
 *
 * Data only: same CONFIG schema, applied before buildWorld() like the other
 * zones. Container tops are registered as walkable surfaces by world/index.js;
 * containerStairs feed both the player and the horde AI.
 */

import * as THREE from 'three';

const C = (x, z, rotY = 0, variant = 0, extra = {}) => ({ position: [x, 0, z], rotY, variant, ...extra });
const STACK = (x, z, rotY, variant) => C(x, z, rotY, variant, { stacked: true });
const CAP = (x, z, rotY, variant) => C(x, z, rotY, variant, { y: 5.18 });   // 3rd tier: sits on a stacked pair
const BRIDGE = (x, z, rotY, variant) => C(x, z, rotY, variant, { bridge: true, y: 2.59 });

export const LAYOUT = {
  // abandoned warehouse shell (Mint CC0) on the west container yard edge
  glbBuildings: [
    { file: 'buildings/warehouse_abandoned.glb', x: -60, z: -48, rotY: 0, len: 20.5 },
  ],
  // ------------------------------------------------------------- mood
  // pale port haze: a high diffused sun swimming in fog, warm horizon
  // glow — the far rows and the gantry crane dissolve into the haze
  // military convoy: drivable HMMWVs (read by hmmwv.js from CONFIG; spots scanned for clear road)
  hmmwvSpots: [
    { pos: [-28, 24], rotY: 0, name: 'ROAD PATROL' },
    { pos: [62, 15], rotY: 0, name: 'SUPPLY RUN' }
  ],

  mood: {
    fogColor: 0xbab2a6,
    fogDensity: 0.017,
    skyTop: '#8f9aa6',
    skyMid: '#c2bfb4',
    skyHorizon: '#ecdcbc',
    hemiSky: 0xd9d4c9,
    hemiGround: 0x453f39,
    hemiIntensity: 1.0,
    sunColor: 0xfff2dd,
    sunIntensity: 0.95,
    sunPosition: [-26, 46, 18],
    sunTarget: [0, 0, -30],
    clearSky: true, cloudTint: 0.55, hazeWhite: 0.3, hazeA: 0.2, towerLit: 0.05,
    ambIntensity: 0.4, facadeFill: 0.75, hemiK: 0.95, exposure: 0.96
  },

  groundTheme: 'industrial',

  // port skyline: no broken tower, distant ring + smoke from the burning
  // power container and the north warehouses
  skyline: {
    roofscape: null,
    brokenTower: null,
    ring: { color: 0x4a4640, count: 34, hMin: 10, hVar: 16, wMin: 10, wVar: 14, seed: 77 },
    plumes: [
      { position: [0, 3.2, -37.6], rate: 1.2 },    // power container smoke
      { position: [-24, 7, -80], rate: 0.8 },      // north warehouse fire
      { position: [24, 7, -80], rate: 0.7 },
      { position: [64, 12, -84], rate: 0.5 }
    ]
  },

  // -------------------------------------------------------------- nav
  nav: {
    bounds: { x0: -78, z0: -92, x1: 78, z1: 42 },
    walk: [
      // perimeter aprons
      { x0: -66, z0: -74, x1: 66, z1: -64 },    // north apron
      { x0: -66, z0: 6,   x1: 66, z1: 34 },     // south apron (spawn, offices, truck)
      { x0: -66, z0: -64, x1: -38, z1: 6 },     // west yard
      { x0: 38,  z0: -64, x1: 66, z1: 6 },      // east yard
      // gate corridors
      { x0: -3,  z0: -64, x1: 3,  z1: -41 },    // north gate slit
      { x0: -3,  z0: -20, x1: 3,  z1: 4 },      // south gate corridor
      { x0: -36, z0: -34, x1: 36, z1: -27 },    // east-west cross lane
      { x0: -66, z0: -34, x1: -36, z1: -27 },   // west gate corridor
      { x0: 36,  z0: -34, x1: 66, z1: -27 },    // east gate corridor
      // centre pad
      { x0: -4,  z0: -35, x1: 4,  z1: -26 },
      // quadrant lanes (between the maze rows)
      { x0: -34, z0: -51, x1: -3, z1: -47.5 },  // NW main lane
      { x0: -34, z0: -56.1, x1: -3, z1: -53.9 },  // NW back slit
      { x0: 3,   z0: -51, x1: 34, z1: -47.5 },  // NE main lane
      { x0: 3,   z0: -56.1, x1: 34, z1: -53.9 },  // NE back slit
      { x0: -34, z0: -16, x1: -3, z1: -10 },    // SW main lane
      { x0: 3,   z0: -16, x1: 34, z1: -10 }     // SE main lane
    ],
    // haul road ring — the truck circles the yard
    roads: [
      { x0: -70, z0: 24,  x1: 70, z1: 34 },
      { x0: -70, z0: -88, x1: 70, z1: -78 },
      { x0: -74, z0: -88, x1: -64, z1: 34 },
      { x0: 64,  z0: -88, x1: 74, z1: 34 }
    ]
  },

  // --------------------------------------------------------- districts
  districts: [
    { name: 'SOUTH APRON',    x0: -66, z0: 6,   x1: 66,  z1: 34 },
    { name: 'NORTH APRON',    x0: -66, z0: -74, x1: 66,  z1: -64 },
    { name: 'WEST YARD',      x0: -66, z0: -64, x1: -38, z1: 6 },
    { name: 'EAST YARD',      x0: 38,  z0: -64, x1: 66,  z1: 6 },
    { name: 'THE PINWHEEL',   x0: -12, z0: -42, x1: 12,  z1: -22 },
    { name: 'NORTH STACKS',   x0: -36, z0: -64, x1: 36,  z1: -42 },
    { name: 'SOUTH LANES',    x0: -36, z0: -22, x1: 36,  z1: 4 },
    { name: 'HAUL ROAD',      x0: -74, z0: -88, x1: 74,  z1: 34 },
    { name: 'SALVAGE YARD',   x0: -78, z0: -92, x1: 78,  z1: 42 }
  ],

  spawn: { position: [0, 26], yaw: 0, pitch: 0 },

  // ------------------------------------------------- warehouses + offices
  buildings: [
    { x: -24, z: -80, w: 16, d: 10, h: 6.4, floors: 1, seed: 61, rotY: 0, facadeZ: -1 },  // north warehouse
    { x: 24,  z: -80, w: 16, d: 10, h: 6.4, floors: 1, seed: 62, rotY: 0, facadeZ: -1 },  // north warehouse
    { x: -52, z: -8,  w: 12, d: 9,  h: 6.4, floors: 2, seed: 63, rotY: Math.PI / 2 },     // west depot
    { x: 52,  z: -8,  w: 12, d: 9,  h: 6.4, floors: 2, seed: 64, rotY: -Math.PI / 2 }     // east depot
  ],

  // enterable port offices on the south apron, doors facing the yard
  openHouses: [
    { x: -14, z: 14, w: 9, d: 7, face: 'N', seedName: 'GATE OFFICE' },
    { x: 14,  z: 14, w: 9, d: 7, face: 'N', seedName: 'WEIGHBRIDGE' }
  ],

  // --------------------------------------------------- overgrowth / trees
  trees: [
    { file: 'maple.glb',       height: 5.0, position: [-58, 0, 26],  rotY: 0.4 },
    { file: 'quiver_tree.glb', height: 4.6, position: [58, 0, 28],   rotY: 1.2 },
    { file: 'maple.glb',       height: 4.8, position: [-60, 0, -78], rotY: 0.9 },
    { file: 'maple.glb',       height: 5.4, position: [60, 0, -74],  rotY: 2.1 },
    { file: 'quiver_tree.glb', height: 4.2, position: [-8, 0, -76],  rotY: 1.7 },
    { file: 'maple.glb',       height: 4.4, position: [8, 0, -74],   rotY: 0.6 }
  ],

  // --------------------------------------------------------- props (data)
  props: {
    rustyBarrels: [
      { position: [-12, 0, -30.5], rotY: 0.5, upright: true },
      { position: [12, 0, -31.5],  rotY: 1.2, upright: true },
      { position: [-31.5, 0, -48], rotY: 0.9, upright: true },
      { position: [31.5, 0, -17],  rotY: 0.2, upright: false },
      { position: [-6, 0, 12],     rotY: 1.1, upright: true },
      { position: [48, 0, -50],    rotY: 0.7, upright: true },
      { position: [-6.5, 0, -45.6], rotY: 2.1, upright: true },   // burning-barrel pairs:
      { position: [24.4, 0, -30.1], rotY: 0.4, upright: true },   // the drum sits right in
      { position: [-24.5, 0, -30.1], rotY: 1.7, upright: true }   // its lane fire
    ],
    plasticBarrel: { position: [-24, 0, -48.5], rotY: 0.8 },
    barrelCap:     { position: [18, 0.05, -34.5], rotY: 1.4 },
    ammoBoxes: [
      { position: [-2, 0, -44.5], rotY: 0.3, scale: 1 },
      { position: [2, 0, -20.5],  rotY: 1.2, scale: 1 },
      { position: [-20, 0, -50.5], rotY: 0.8, scale: 1 },
      { position: [20, 0, -10.5],  rotY: 1.6, scale: 1 }
    ],
    brickWalls: [],
    lantern: { position: [-13.4, 2.72, 10.6], rotY: 2.4 },
    bust:    { position: [14, 0, 10.4], rotY: 0.7 },
    rat:     { position: [6.2, 0.05, -30.5], rotY: 2.2, length: 0.22 },
    gloves:  { position: [-30.6, 1.01, -44.5], rotY: 2.35, size: 0.26 }
  },

  // ----------------------------------------------------- street furniture
  poles: [
    { position: [-33.5, 0, -61.5], rotY: 0.03 },   // yard corners — floodlights
    { position: [33.5, 0, -61.5],  rotY: -0.03 },
    { position: [-33.5, 0, 2.5],   rotY: 0.05 },
    { position: [33.5, 0, 2.5],    rotY: -0.05 },
    { position: [-5.7, 0, 20],     rotY: -0.06 },  // south apron lamps
    { position: [5.7, 0, 20],      rotY: 0.04 }
  ],

  cableSpans: [
    { a: 0, b: 2, sag: 1.0,  y: 7.5, broken: false },   // west side floodlight run
    { a: 1, b: 3, sag: 1.0,  y: 7.5, broken: false },   // east side run
    { a: 4, b: 5, sag: 1.15, y: 6.2, broken: true },    // snapped over the spawn
    { a: 2, b: 3, sag: 1.3,  y: 7.5, broken: true }     // downed line across the yard
  ],

  sandbagWalls: [
    { position: [-3.4, 0, -60.5] },   // north gate
    { position: [3.4, 0, 2.5] },      // south gate
    { position: [-33, 0, -30] },      // west gate
    { position: [33, 0, -30] }        // east gate
  ],

  fallenLog: { position: [-52, 0, -62], rotZ: 0.05, length: 7.4, radius: 0.4 },
  brokenSlabs: [
    { position: [-10, 0.02, 24],  rotY: 0.4,  rotZ: 0.10, size: [2.6, 0.16, 2.2] },
    { position: [12, 0.02, -70],  rotY: -0.3, rotZ: -0.08, size: [2.2, 0.14, 2.4] },
    { position: [-44, 0.03, -12], rotY: 0.9,  rotZ: 0.05, size: [3.0, 0.18, 2.6] }
  ],

  barricade: { position: [0, 0, 9] },   // south gate checkpoint
  roadblocks: [
    { pos: [0, 0, -70], rotY: 0.06, blocks: [[-2.1, 0.15], [-0.4, -0.2], [1.2, 0.1], [2.6, -0.1]] }
  ],
  watchtowers: [],
  scatteredBricks: 24,

  // ------------------------------------------------------------- vehicles
  van:     { position: [-46, 0, 14],  rotY: 0.42, scale: 1.0 },
  ferrari: { position: [-40, 0, -58], rotY: 0.5,  roll: 0.05, burn: 1.0, ember: 0.9 },
  car:     { position: [44, 0, 10],   rotY: -2.75, scale: 1.0 },
  jeeps: [
    { position: [-4.5, 0, 12],  rotY: 0.32, length: 4.7, burn: 0.4, rust: 0.85, holes: 7 },  // south gate
    { position: [44, 0, -44],   rotY: 0.9,  length: 4.7, burn: 0.9, rust: 0.6,  holes: 8 },  // east yard
    { position: [-30, 0, -68],  rotY: 0.5,  length: 4.7, burn: 0.5, rust: 0.75, holes: 6 }   // north apron
  ],

  // ------------------------------------------------- apocalypse dressing
  fires: [
    { pos: [-6, 0.05, -46],    size: 0.8 },    // NW lane
    { pos: [24, 0.05, -30.5],  size: 0.9 },    // east cross lane
    { pos: [-24, 0.05, -30.5], size: 0.75 },   // west cross lane
    { pos: [2, 0.05, -11],     size: 0.7 },    // south lanes
    { pos: [-20, 0.05, 20],    size: 0.6 },    // south apron
    { pos: [48, 0.05, -68],    size: 0.8 },    // north-east approach
    { pos: [-46, 0.05, -44],   size: 0.65 }    // west yard
  ],
  // big fires on container roofs (STACK = 5.18, CAP = 7.77) and in the lanes; each one throws a tall black smoke column
  wetGround: true,
  portFires: [
    { x: -18.2, y: 5.18, z: -64, s: 1.3 },
    { x: 12.05, y: 5.18, z: -64, s: 1.1 },
    { x: -36, y: 5.18, z: -60.9, s: 1.0 },
    { x: 36, y: 7.77, z: -2.8, s: 1.2 },
    { x: -23.2, y: 5.18, z: -46, s: 0.9 },
    { x: 23.2, y: 5.18, z: -46, s: 1.0 },
    { x: -36, y: 7.77, z: -15.4, s: 1.1 },
    { x: 0, y: 3.2, z: -37.6, s: 1.5 }
  ],
  burntCars: [
    { pos: [20, 0, 22],    rotY: 0.7 },
    { pos: [-52, 0, -30],  rotY: -0.9 },
    { pos: [-20, 0, -70],  rotY: 0.4 },
    { pos: [52, 0, -30],   rotY: 1.2 }
  ],
  rubbleSpots: [
    { x: -34.2, z: -61.8, r: 2.4, count: 26 },   // corner slits (seal the 1.2 m gaps visually)
    { x: 34.2,  z: 3.4,   r: 2.4, count: 26 },
    { x: -34.2, z: 3.4,   r: 2.2, count: 22 },
    { x: 34.2,  z: -61.8, r: 2.2, count: 22 },
    { x: 0,     z: -62,   r: 2.6, count: 24 },
    { x: -16,   z: -30.5, r: 2.2, count: 20 }
  ],

  // ----------------------------------------------------------- pickups
  ammoPickups: {
    amount: 30,
    healAmount: 40,
    respawnDelay: 30,
    points: [
      { x: 0,    z: -33.5, type: 'medkit', size: 0.5 },
      { x: 0,    z: 2.5,   type: 'medkit', size: 0.5 },
      { x: -33.5, z: -50,   type: 'ammo',   size: 0.45 },
      { x: 32,   z: -11,   type: 'ammo',   size: 0.45 },
      { x: -14,  z: 12.5,  type: 'mags',   size: 0.42 },
      { x: 14,   z: 12.5,  type: 'mags',   size: 0.42 },
      { x: 0,    z: -56,   type: 'ammo',   size: 0.45 }
    ]
  },

  // ------------------------------------------------- zombie spawn points
  zombies: {
    spawnPoints: [
      // yard gates + cross lanes
      [0, -58], [0, -6], [-14, -30.5], [14, -30.5], [0, -30.5],
      // quadrant lanes
      [-24, -49], [24, -49], [-24, -13], [24, -13], [-31, -55], [31, -55],
      // aprons + approaches
      [-50, 20], [50, 20], [-50, -70], [50, -70], [0, -72], [0, 16]
    ],
    spawnTables: [
      // ambushes in the maze — behind rows, in the pinwheel slits
      { point: [-19, -49.5],  weight: 3, trigger: 14, minDist: 2.5 },   // north face of NW RowA
      { point: [19, -49.5],   weight: 3, trigger: 14, minDist: 2.5 },   // north face of NE RowA
      { point: [-13, -11.5],  weight: 2, trigger: 14, minDist: 2.5 },   // south face of SW RowA
      { point: [13, -11.5],   weight: 2, trigger: 14, minDist: 2.5 },   // south face of SE RowA
      { point: [-2.4, -30.5], weight: 2, trigger: 12, minDist: 2 },     // centre pad, west slit
      { point: [2.4, -30.5],  weight: 2, trigger: 12, minDist: 2 },     // centre pad, east slit
      { point: [-2.8, -38.6], weight: 2, trigger: 16, minDist: 2 },     // power container west slit
      { point: [2.8, -38.6],  weight: 2, trigger: 16, minDist: 2 },     // power container east slit
      { point: [-2, 12.5],    weight: 1.5, trigger: 999 }               // deep south apron
    ]
  },

  // =============================================== THE CONTAINER MAZE ===
  // variant: 0-3 paint (red / blue / green / yellow GLB variants).
  containers: [
    // ---- perimeter walls (gates: N/S x ±2.85, E/W z -32.65..-24.75)
    // NOTE: the container GLB bakes its 6.1 m length on local Z — rotY 0 runs
    // the box along Z, ±PI/2 runs it along X. Staggered 1-2-3 high tiers read
    // like Shipment: painted variants mixed with the rusty pack (4-7).
    // north wall (z = -64, length along X)
    STACK(-30.5, -64, Math.PI / 2, 0), C(-24.35, -64, Math.PI / 2, 5), STACK(-18.2, -64, Math.PI / 2, 2), CAP(-18.2, -64, Math.PI / 2, 5), C(-12.05, -64, Math.PI / 2, 3),
    C(-5.9, -64, Math.PI / 2, 4), C(5.9, -64, Math.PI / 2, 5), STACK(12.05, -64, Math.PI / 2, 2), STACK(24.35, -64, Math.PI / 2, 3), CAP(24.35, -64, Math.PI / 2, 6),
    C(18.2, -64, Math.PI / 2, 6), C(30.5, -64, Math.PI / 2, 1),
    // south wall (z = 4, length along X)
    C(-30.5, 4, Math.PI / 2, 1), C(-24.35, 4, Math.PI / 2, 2), C(-18.2, 4, Math.PI / 2, 7), STACK(-12.05, 4, Math.PI / 2, 0), CAP(-12.05, 4, Math.PI / 2, 4),
    C(-5.9, 4, Math.PI / 2, 1), C(5.9, 4, Math.PI / 2, 5), C(12.05, 4, Math.PI / 2, 4), C(18.2, 4, Math.PI / 2, 6),
    STACK(24.35, 4, Math.PI / 2, 1), STACK(30.5, 4, Math.PI / 2, 2),
    // west wall (x = -36, length along Z)
    STACK(-36, -60.9, 0, 2), C(-36, -54.6, 0, 4), C(-36, -48.3, 0, 0),
    C(-36, -42, 0, 1), C(-36, -35.7, 0, 2), C(-36, -21.7, 0, 7),
    STACK(-36, -15.4, 0, 0), CAP(-36, -15.4, 0, 6), C(-36, -9.1, 0, 5), C(-36, -2.8, 0, 2),
    C(-36, 3.5, 0, 3),
    // east wall (x = 36, length along Z)
    STACK(36, -60.9, 0, 0), C(36, -54.6, 0, 5), C(36, -48.3, 0, 2),
    C(36, -42, 0, 3), C(36, -35.7, 0, 0), C(36, -21.7, 0, 4),
    C(36, -15.4, 0, 2), C(36, -9.1, 0, 6), STACK(36, -2.8, 0, 0), CAP(36, -2.8, 0, 7),
    C(36, 3.5, 0, 1),

    // ---- pinwheel centre: four containers guard the pad, diagonal gaps in,
    //      1.6 m slits north/south — the BATTLEFIELD power container's glowing
    //      door faces the pad from the north mouth
    C(0, -37.6, Math.PI, 0, { power: true }),          // length on Z, door south (into the pad)
    STACK(6.9, -30.5, Math.PI / 2, 1),                 // length on X, sealing the pad's east flank 2-high
    C(0, -23.4, 0, 2),                                 // length on Z, door north (into the pad)
    STACK(-6.9, -30.5, -Math.PI / 2, 3),               // length on X, sealing the pad's west flank 2-high

    // ---- NW quadrant: RowA with a walk-under bridge + stack you can cross it from
    C(-29.5, -46, Math.PI / 2, 1), STACK(-23.2, -46, Math.PI / 2, 2), BRIDGE(-17.6, -46, Math.PI / 2, 3), C(-12, -46, Math.PI / 2, 4),
    C(-26.3, -52.5, Math.PI / 2, 2), C(-20, -52.5, Math.PI / 2, 3), C(-13.7, -52.5, Math.PI / 2, 5),
    BRIDGE(-20, -49.3, Math.PI / 2, 2),                   // second walk-under over the NW main lane
    C(-7.6, -39.5, 0, 1),                                 // runner off the north gate slit
    C(-20, -59.5, 0, 3),                                  // back-lot runner

    // ---- NE quadrant (mirror, extra stack instead of the bridge)
    C(29.5, -46, Math.PI / 2, 3), STACK(23.2, -46, Math.PI / 2, 0), C(16.9, -46, Math.PI / 2, 1), C(10.6, -46, Math.PI / 2, 6),
    C(26.3, -52.5, Math.PI / 2, 0), STACK(20, -52.5, Math.PI / 2, 1), C(13.7, -52.5, Math.PI / 2, 7),
    BRIDGE(20, -49.3, Math.PI / 2, 3),
    C(7.6, -39.5, 0, 3),
    C(20, -59.5, 0, 1),

    // ---- SW quadrant
    C(-29.5, -15, Math.PI / 2, 2), C(-23.2, -15, Math.PI / 2, 3), C(-16.9, -15, Math.PI / 2, 0), C(-10.6, -15, Math.PI / 2, 4),
    C(-26.3, -8.5, Math.PI / 2, 3), STACK(-20, -8.5, Math.PI / 2, 0), C(-13.7, -8.5, Math.PI / 2, 5),
    BRIDGE(-20, -12.2, Math.PI / 2, 1),
    C(-7.6, -21.5, 0, 2),

    // ---- SE quadrant: second bridge, mirrored
    C(29.5, -15, Math.PI / 2, 0), STACK(23.2, -15, Math.PI / 2, 1), BRIDGE(17.6, -15, Math.PI / 2, 2), C(12, -15, Math.PI / 2, 6),
    C(26.3, -8.5, Math.PI / 2, 1), C(20, -8.5, Math.PI / 2, 2), STACK(13.7, -8.5, Math.PI / 2, 7),
    BRIDGE(20, -12.2, Math.PI / 2, 0),
    C(7.6, -21.5, 0, 0),

    // ---- back-of-port density: apron + yard clusters (gaps left for the horde
    //      to steer through; every entry registers its real footprint)
    // north apron row — the spawn slit at x ±3 stays open
    STACK(-18, -70, Math.PI / 2, 4), C(-11.85, -70, Math.PI / 2, 5),
    C(18.2, -70, Math.PI / 2, 6), STACK(24.35, -70, Math.PI / 2, 7), C(30.5, -70, Math.PI / 2, 4),
    // west yard blocks
    C(-52, -50, Math.PI / 2, 5), STACK(-45.85, -50, Math.PI / 2, 6), STACK(-52, -44, 0, 4),
    C(-48, -18, Math.PI / 2, 7), C(-41.85, -18, Math.PI / 2, 4),
    // east yard blocks
    C(52, -50, Math.PI / 2, 7), STACK(45.85, -50, Math.PI / 2, 5), STACK(52, -44, 0, 5),
    C(48, -18, Math.PI / 2, 4), C(41.85, -18, Math.PI / 2, 6),
    // south apron gateposts flanking the spawn pad
    STACK(-34, 16, Math.PI / 2, 6), C(34, 16, Math.PI / 2, 7)
  ],

  // ---- metal stairs up to the container tops (rise 2.59 m, ~30°, AI-linked)
  // wooden cargo crates, mast searchlights and planted C4 (src/world/port-props.js).
  // Spots were read off the obstacle map; anything that lands on a container or
  // prop is skipped at build time, so a layout tweak can never bury one.
  portProps: {
    aim: [0, 0, -32],
    crates: [
      { x: -33, z: -38, rotY: 0.1, layers: 2 },
      { x: -14, z: -35.5, rotY: 0.6, layers: 1 },
      { x: 16, z: -38, rotY: -0.3, layers: 2 },
      { x: 31, z: -23, rotY: 1.4, layers: 1 },
      { x: -31, z: -21, rotY: 0.2, layers: 2 },
      { x: -10, z: -1, rotY: 0.5, layers: 1 },
      { x: 10, z: 0, rotY: -0.4, layers: 2 },
      { x: 24, z: -2, rotY: 1.1, layers: 1 },
      { x: -26, z: -57, rotY: 0.3, layers: 2 },
      { x: -10, z: 8, rotY: 0.8, layers: 1 },
      { x: 22, z: 9, rotY: -0.2, layers: 2 },
      { x: 44, z: -30, rotY: 0.4, layers: 1 }
    ],
    c4: [
      { onStack: 0, rotY: 0.4 }, { onStack: 2, rotY: -0.7 },
      { onStack: 4, rotY: 1.1 }, { onStack: 6, rotY: 0.2 }
    ],
    masts: [
      { x: -44, z: -58 }, { x: 44, z: -56 },
      { x: -42, z: -2 }, { x: 44, z: -2 }
    ]
  },

  // burning container stacks: flames + embers + black smoke columns (src/world/port-fx.js).
  // Each fire sits on the roof of a 3-high stack (top = 7.77 m) — pure dressing, GPU-animated.
  portFx: {
    wind: [0.9, 0.35],
    fires: [
      { x: -18.2, y: 7.85, z: -64, size: 2.0 },
      { x: 24.35, y: 7.85, z: -64, size: 2.3 },
      { x: -12.05, y: 7.85, z: 4, size: 2.0 },
      { x: -36, y: 7.85, z: -15.4, size: 2.2 },
      { x: 36, y: 7.85, z: -2.8, size: 2.0 },
      { x: 12.05, y: 5.25, z: -64, size: 1.8 }
    ]
  },

  containerStairs: [
    { x: -29.5, z: -42.6, w: 1.8, len: 4.4, rotY: Math.PI,  rise: 2.59 },  // NW: up to RowA west
    { x: 29.5,  z: -42.6, w: 1.8, len: 4.4, rotY: Math.PI,  rise: 2.59 },  // NE: up to RowA east
    { x: 6,     z: -15,   w: 1.8, len: 5.6, rotY: Math.PI / 2, rise: 2.59 }, // SE: up to RowA west end
    { x: -31.85, z: -5,   w: 1.8, len: 4.7, rotY: Math.PI / 2, rise: 2.59 } // SW: up to RowB west
  ]
};

/**
 * Sector 7 layout keys replaced by Salvage Yard's; everything else
 * (weapons, zombie tuning, quality tiers) stays shared.
 */
export const KEYS = ['glbBuildings', 'hmmwvSpots', 'mood', 'groundTheme', 'skyline', 'nav', 'districts', 'spawn', 'buildings', 'trees',
  'props', 'poles', 'cableSpans', 'openHouses', 'sandbagWalls', 'brokenSlabs', 'fallenLog',
  'barricade', 'roadblocks', 'watchtowers', 'van', 'ferrari', 'car', 'jeeps', 'fires', 'portFires', 'wetGround',
  'burntCars', 'rubbleSpots', 'scatteredBricks', 'ammoPickups', 'zombies', 'containers',
  'containerStairs', 'portProps', 'portFx'];

/* ------------------------------------------------------------ extras */

/**
 * Salvage-only dressing the shared builders don't cover:
 * painted lane lines, oil stains, pallet stacks and loose cargo clutter.
 * All static → batched by merge.js with the rest.
 */
export function buildSalvageExtras(scene, shootables, obstacles = []) {
  const g = new THREE.Group();

  const flat = (color, opacity, x, z, w, d, rotY = 0, y = 0.012) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false })
    );
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = rotY;
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };

  // yellow lane paint down the cross corridors + gate thresholds (worn)
  const paint = (x, z, w, d, rotY = 0) => flat(0xc9a227, 0.55, x, z, w, d, rotY, 0.013);
  paint(-20, -30.5, 32, 0.28); paint(20, -30.5, 32, 0.28);            // EW lane centre lines
  paint(0, -55, 0.28, 20); paint(0, -12, 0.28, 20);                    // NS gate corridors
  paint(-50, -30.5, 0.28, 14); paint(50, -30.5, 0.28, 14);             // gate approaches
  paint(0, 7.5, 11, 0.28); paint(0, -62.5, 11, 0.28);                  // gate stop bars

  // oil stains under the burned-out vehicles + in the lanes
  flat(0x1c1a17, 0.8, 20, 22, 2.6, 1.8, 0.4);
  flat(0x1c1a17, 0.75, -52, -30, 2.2, 1.6, 1.1);
  flat(0x1c1a17, 0.7, 12, -30.5, 2.0, 1.4, 0.7);
  flat(0x232019, 0.65, -2, -44.5, 1.8, 2.4, 0.2);
  flat(0x1c1a17, 0.7, 0, 12, 2.4, 1.6, 1.3);

  // pallet stacks: cheap vault cover in the wide lanes
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6e5638, roughness: 0.95 });
  const pallet = (x, z, rotY, n = 3) => {
    for (let i = 0; i < n; i++) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.14, 0.8), woodMat);
      p.position.set(x + (i % 2 ? 0.04 : -0.03), 0.07 + i * 0.15, z + (i % 2 ? -0.05 : 0.04));
      p.rotation.y = rotY + (i - 1) * 0.06;
      p.castShadow = true;
      p.receiveShadow = true;
      p.userData.shootable = true;
      g.add(p);
      shootables.push(p);
    }
    obstacles.push({ x, z, r: 0.7, low: true });
  };
  pallet(-15.5, -46.6, 0.15, 3);
  pallet(15.5, -14.2, -0.2, 3);
  pallet(4.6, -50, 0.4, 2);
  pallet(-4.6, -13, -0.35, 2);

  // loose cargo clutter: crushed boxes and strapped bales in the dead ends
  const boxMat = new THREE.MeshStandardMaterial({ color: 0x4a4438, roughness: 1 });
  const baleMat = new THREE.MeshStandardMaterial({ color: 0x5d5142, roughness: 0.9 });
  const clutter = (x, z, n = 3) => {
    for (let i = 0; i < n; i++) {
      const s = 0.35 + (i % 3) * 0.14;
      const b = new THREE.Mesh(new THREE.BoxGeometry(s, s * 0.75, s * 0.9), i % 2 ? boxMat : baleMat);
      b.position.set(x + (i - 1) * 0.55, s * 0.37, z + (i % 2) * 0.45);
      b.rotation.y = i * 1.1;
      b.castShadow = true;
      b.receiveShadow = true;
      b.userData.shootable = true;
      g.add(b);
      shootables.push(b);
    }
  };
  clutter(-32, -56, 3); clutter(32, -52, 3); clutter(-32, -12, 2);
  clutter(32, -18, 2); clutter(-4.8, -59.5, 2); clutter(4.8, -59.5, 2);

  scene.add(g);
  g.traverse((o) => { o.userData.dynamic = false; });

  // port dressing v3: crane landmark, hazard barriers, wet asphalt, litter,
  // brand stencils, lane paint and the dust haze swallowing the far rows
  buildGantryCrane(scene, shootables, obstacles);
  buildHazardBarriers(scene, shootables, obstacles);
  buildPuddles(scene);
  buildPaperLitter(scene);
  buildBrandDecals(scene);
  buildLanePaint(scene);
  buildHazeDust(scene);

  return g;
}

/* ------------------------------------------------- port dressing (v3) */

/** tiny deterministic RNG so every device builds the identical scatter */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** shared stencil canvas: brand name + sub-line, worn white paint */
const stencilCache = new Map();
function stencilTexture(text, sub, color) {
  const key = text + '|' + sub + '|' + color;
  if (stencilCache.has(key)) return stencilCache.get(key);
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 128;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, 512, 128);
  ctx.fillStyle = color;
  ctx.font = 'bold 54px "Arial Narrow", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(text, 256, 62);
  ctx.font = '22px Arial, sans-serif';
  ctx.globalAlpha = 0.85;
  ctx.fillText(sub, 256, 104);
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(cv);
  tex.anisotropy = 4;
  stencilCache.set(key, tex);
  return tex;
}

/**
 * THE GANTRY CRANE — the port's landmark. A rail-mounted container crane
 * straddles the north apron: two lattice portal legs, a 113 m box beam, a
 * trolley and a red NORDVIK container hanging from its spreader cables.
 * Pure geometry (no model) — the fog does the weathering. The legs stand in
 * the dead strip between the apron walk and the haul road, so neither the
 * horde nor the truck ever meets them; the beam clears the truck at 15 m.
 */
function buildGantryCrane(scene, shootables, obstacles) {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0x4a4d50, roughness: 0.78, metalness: 0.35 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.8, metalness: 0.3 });
  const box = (w, h, d, mat, x, y, z, rz = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.z = rz;
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.shootable = true;
    g.add(m);
    return m;
  };

  const Z = -76, TOP = 15.6;
  for (const X of [-56, 56]) {
    // portal leg: two columns + rungs + braces, end truck on top
    for (const dz of [-0.95, 0.95]) box(0.6, TOP, 0.6, steel, X, TOP / 2, Z + dz);
    for (const y of [2.8, 6.6, 10.4, 14.0]) box(0.42, 0.42, 1.9, dark, X, y, Z);
    for (const dz of [-0.95, 0.95]) {
      box(0.16, 8.3, 0.16, dark, X, 6.6, Z + dz, 0.23);
      box(0.16, 8.3, 0.16, dark, X, 11.5, Z + dz, -0.23);
    }
    box(1.9, 0.9, 3.0, dark, X, TOP + 0.45, Z);          // end truck
  }
  // main beam + top chord + trolley
  box(113, 1.35, 1.6, steel, 0, TOP + 0.7, Z);
  box(113, 0.4, 1.05, dark, 0, TOP + 1.55, Z);
  box(2.5, 1.05, 1.9, dark, 0, TOP - 0.15, Z);           // trolley housing
  box(0.9, 0.55, 0.9, dark, 4.6, TOP - 0.12, Z);         // motor drive
  // spreader cables down to the hanging container
  const cableGeo = new THREE.CylinderGeometry(0.03, 0.03, 5.4, 6);
  const hangY = 8.2;
  for (const cx of [-0.85, 0.85]) for (const cz of [-2.5, 2.5]) {
    const c = new THREE.Mesh(cableGeo, dark);
    c.position.set(cx, 12.2, Z + cz);
    g.add(c);
  }
  // hanging NORDVIK container: corrugated red shell painted onto a canvas
  const cv = document.createElement('canvas');
  cv.width = 1024; cv.height = 320;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#8e3126';
  ctx.fillRect(0, 0, 1024, 320);
  for (let x = 8; x < 1024; x += 26) {                   // corrugation ribs
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(x, 0, 9, 320);
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.fillRect(x + 9, 0, 4, 320);
  }
  for (let i = 0; i < 9; i++) {                          // rust streaks from the ribs
    const rx = 40 + (i * 113) % 950;
    const grd = ctx.createLinearGradient(0, 0, 0, 320);
    grd.addColorStop(0, 'rgba(52,30,18,0.55)');
    grd.addColorStop(1, 'rgba(52,30,18,0)');
    ctx.fillStyle = grd;
    ctx.fillRect(rx, 0, 10 + (i % 3) * 8, 200 + (i % 4) * 40);
  }
  ctx.fillStyle = '#e8e4da';
  ctx.font = 'bold 108px "Arial Narrow", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('NORDVIK', 512, 205);
  ctx.font = '34px Arial, sans-serif';
  ctx.globalAlpha = 0.8;
  ctx.fillText('ARCTIC FREIGHT LINE  ·  226 431', 512, 262);
  ctx.globalAlpha = 1;
  const sideTex = new THREE.CanvasTexture(cv);
  sideTex.anisotropy = 4;
  const sideMat = new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.85, metalness: 0.15 });
  const endMat = new THREE.MeshStandardMaterial({ color: 0x7c2b21, roughness: 0.88, metalness: 0.12 });
  const hang = new THREE.Mesh(new THREE.BoxGeometry(2.44, 2.59, 6.1),
    [endMat, endMat, dark, dark, sideMat, sideMat]);      // long faces carry the stencil
  hang.position.set(0, hangY, Z);
  hang.rotation.y = 0.06;
  hang.rotation.z = 0.015;
  hang.castShadow = true;
  hang.receiveShadow = true;
  hang.userData.shootable = true;
  g.add(hang);

  g.traverse((o) => { if (o.isMesh) shootables.push(o); });
  scene.add(g);
  for (const X of [-56, 56]) obstacles.push({ rect: [X - 1.3, Z - 1.3, X + 1.3, Z + 1.3] });
  return g;
}

/**
 * HAZARD JERSEY BARRIERS — low concrete cover with yellow/black chevrons,
 * staggered into the gates, the cross lane and the centre pad like the
 * reference port. low obstacles: the player vaults them, the horde steers
 * around them (same contract as the sandbag walls).
 */
function buildHazardBarriers(scene, shootables, obstacles) {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 96;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#8f8b83';
  ctx.fillRect(0, 0, 256, 96);
  ctx.save();                                            // chevron band
  ctx.beginPath();
  ctx.rect(0, 26, 256, 44);
  ctx.clip();
  ctx.fillStyle = '#d8a515';
  ctx.fillRect(0, 26, 256, 44);
  ctx.fillStyle = '#191713';
  for (let x = -48; x < 300; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 70); ctx.lineTo(x + 24, 26); ctx.lineTo(x + 44, 26); ctx.lineTo(x + 20, 70);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = 'rgba(30,26,20,0.25)';                 // grime along the base
  ctx.fillRect(0, 78, 256, 18);
  const tex = new THREE.CanvasTexture(cv);
  tex.anisotropy = 4;
  const sideMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, metalness: 0.02 });
  const concrete = new THREE.MeshStandardMaterial({ color: 0x9a968e, roughness: 0.95 });
  const spots = [
    [2.9, -59.6, 0.05], [-2.95, -60.9, -0.07],           // north gate slalom
    [-2.9, 1.1, 0.04], [2.95, 2.5, -0.05],               // south gate slalom
    [-17, -28.3, Math.PI / 2 + 0.04], [17, -32.75, Math.PI / 2 - 0.05],
    [-45, -28.5, Math.PI / 2 + 0.03], [45, -32.5, Math.PI / 2 - 0.04],
    [2.2, -27.6, Math.PI / 2], [-2.2, -33.4, Math.PI / 2],   // centre pad edges
    [24, -33.6, Math.PI / 2 + 0.06], [-24, -27.4, Math.PI / 2 - 0.05],
    [-13.5, -47.9, 0.12], [13.5, -12.1, -0.09]           // lane mouths
  ];
  const g = new THREE.Group();
  for (const [x, z, r] of spots) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.82, 0.5),
      [concrete, concrete, concrete, concrete, sideMat, sideMat]);
    m.position.set(x, 0.41, z);
    m.rotation.y = r;
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.shootable = true;
    g.add(m);
    obstacles.push({ x, z, r: 1.05, low: true });
  }
  g.traverse((o) => { if (o.isMesh) shootables.push(o); });
  scene.add(g);
  return g;
}

/**
 * WET ASPHALT — dark glossy patches: rain just passed the port. Opaque
 * near-black discs with a mirror-ish finish so the hazy sun smears across
 * them; they read as puddles without a reflection probe. Barrels and fire
 * drums stand in them like the reference frames.
 */
function buildPuddles(scene) {
  // soft irregular wet patch: dark damp edge fading out, sky-tinted sheen in the middle (no hard black ovals)
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const cx = cv.getContext('2d');
  let sd = 9;
  const rn = () => { sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0; return sd / 4294967296; };
  for (let i = 0; i < 7; i++) {
    const x = 64 + (rn() - 0.5) * 40, y = 64 + (rn() - 0.5) * 40, r = 22 + rn() * 22;
    const gr = cx.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(34,40,46,0.40)'); gr.addColorStop(0.7, 'rgba(34,40,46,0.24)'); gr.addColorStop(1, 'rgba(34,40,46,0)');
    cx.fillStyle = gr; cx.beginPath(); cx.arc(x, y, r, 0, Math.PI * 2); cx.fill();
  }
  const sheen = cx.createLinearGradient(0, 30, 0, 100);
  sheen.addColorStop(0, 'rgba(150,170,185,0.30)'); sheen.addColorStop(1, 'rgba(90,100,110,0.05)');
  cx.globalCompositeOperation = 'source-atop'; cx.fillStyle = sheen; cx.fillRect(0, 0, 128, 128);
  const ptex = new THREE.CanvasTexture(cv); ptex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: ptex, transparent: true, depthWrite: false, roughness: 0.12, metalness: 0.0,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const geo = new THREE.PlaneGeometry(2.4, 2.4);
  const spots = [
    [0, -58, 1.2, 1.9], [5.5, -30.8, 1.1, 1.9], [-14, -49.6, 1.3, 2.2],
    [14, -13.2, 1.2, 2.0], [0, 18, 1.4, 2.2], [-20, -29.6, 0.9, 1.6],
    [24, -31.4, 1.0, 1.7], [-30, 20, 1.1, 1.9], [8, -66.8, 0.8, 1.4],
    [-44, -8, 1.0, 1.7], [44, -8, 1.0, 1.7],
    [-6.5, -45.5, 0.85, 1.5], [17, -46, 0.9, 1.5]
  ];
  const g = new THREE.Group();
  spots.forEach(([x, z, sx, sz], i) => {
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = i * 1.7;
    m.position.set(x, 0.02, z);
    m.scale.set(sx, sz, 1);
    m.receiveShadow = true;
    g.add(m);
  });
  scene.add(g);
  return g;
}

/**
 * PAPER LITTER — the port's dropped waybills and wrapping, drifted into
 * every lane corner. Opaque flat quads in four washed-out tones; batching
 * folds them into a handful of draw calls.
 */
function buildPaperLitter(scene) {
  const rnd = mulberry32(20261224);
  const tones = [0xd9d4c8, 0xc9bfa8, 0xb4aea0, 0x9c968c].map(
    (c) => new THREE.MeshBasicMaterial({ color: c })
  );
  const zones = [
    [-34, -56, -3, -44], [3, -56, 34, -44], [-34, -22, -3, -6], [3, -22, 34, -6],
    [-36, -34, 36, -27], [-66, -74, 66, -64], [-66, 6, 66, 34]
  ];
  const g = new THREE.Group();
  const geo = new THREE.PlaneGeometry(1, 1);
  for (let i = 0; i < 56; i++) {
    const z0 = zones[i % zones.length];
    const x = z0[0] + rnd() * (z0[2] - z0[0]);
    const z = z0[1] + rnd() * (z0[3] - z0[1]);
    const s = 0.1 + rnd() * 0.2;
    const m = new THREE.Mesh(geo, tones[(rnd() * tones.length) | 0]);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = rnd() * Math.PI * 2;
    m.position.set(x, 0.017 + rnd() * 0.006, z);
    m.scale.set(s, s * (0.6 + rnd() * 0.5), 1);
    g.add(m);
  }
  scene.add(g);
  return g;
}

/**
 * BRAND STENCILS — painted owner marks on the container walls facing the
 * lanes (NORDVIK / HALVOR / TARN & ROE — the fictional fleet from the
 * reference look). Transparent quads 4 cm off the corrugation.
 */
function buildBrandDecals(scene) {
  const white = '#ddd8cc';
  const brands = [
    { t: 'HALVOR', s: 'COLD STORE LOGISTICS', c: white },
    { t: 'NORDVIK', s: 'ARCTIC FREIGHT LINE', c: white },
    { t: 'TARN & ROE', s: 'PORT AUTHORITY · GATE 12', c: '#cfc9bd' }
  ];
  // [x, y, z, rotY, brandIndex] — computed off the container list below
  const spots = [
    [-30.5, 1.7, -62.7, 0, 0],             // north wall, facing the yard
    [12.05, 1.7, -62.7, 0, 1],
    [-5.9, 1.7, -62.7, 0, 1],
    [-30.5, 1.7, 2.7, Math.PI, 2],         // south wall, facing the yard
    [18.2, 1.7, 2.7, Math.PI, 0],
    [-34.7, 1.7, -48.3, Math.PI / 2, 1],   // west wall, facing east
    [34.7, 1.7, -48.3, -Math.PI / 2, 0],   // east wall, facing west
    [-18.7, 1.7, -59.5, Math.PI / 2, 0],   // back-lot runner, facing east
    [1.26, 1.7, -23.4, Math.PI / 2, 2]     // pinwheel south block, into the slit
  ];
  const g = new THREE.Group();
  const geo = new THREE.PlaneGeometry(3.6, 0.9);
  for (const [x, y, z, r, b] of spots) {
    const tex = stencilTexture(brands[b].t, brands[b].s, brands[b].c);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      map: tex, transparent: true, depthWrite: false
    }));
    m.position.set(x, y, z);
    m.rotation.y = r;
    g.add(m);
  }
  scene.add(g);
  return g;
}

/**
 * LANE MARKINGS — worn white edge lines down the four main maze lanes,
 * layered over the yellow centre paint the base builder lays. Opaque
 * pre-faded tone so batching folds them in.
 */
function buildLanePaint(scene) {
  const white = new THREE.MeshBasicMaterial({ color: 0xa39e92 });
  const lines = [
    [-18.5, -50.85, 31, 0.14], [-18.5, -47.65, 31, 0.14],
    [18.5, -50.85, 31, 0.14], [18.5, -47.65, 31, 0.14],
    [-18.5, -15.85, 31, 0.14], [-18.5, -10.15, 31, 0.14],
    [18.5, -15.85, 31, 0.14], [18.5, -10.15, 31, 0.14]
  ];
  const g = new THREE.Group();
  for (const [x, z, w, d] of lines) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), white);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.014, z);
    g.add(m);
  }
  scene.add(g);
  return g;
}

/**
 * DUST HAZE — a field of motes suspended through the yard; with fog they
 * read as the haze the sun leans on (the reference's floating dust). One
 * draw call, tagged dynamic so the batcher leaves it alone.
 */
function buildHazeDust(scene) {
  const N = 260;
  const rnd = mulberry32(777);
  const pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = -62 + rnd() * 124;
    pos[i * 3 + 1] = 0.4 + Math.pow(rnd(), 1.6) * 5.6;
    pos[i * 3 + 2] = -72 + rnd() * 102;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({
    color: 0xd8d2c6, size: 0.11, transparent: true, opacity: 0.32,
    depthWrite: false, sizeAttenuation: true
  }));
  pts.userData.dynamic = true;
  scene.add(pts);
  return pts;
}
