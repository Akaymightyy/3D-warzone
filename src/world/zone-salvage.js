/**
 * ZONE: SALVAGE YARD — CONTAINER PORT MAZE (v2, Shipment-style).
 *
 * A full shipping-container terminal: 40 painted containers seal the yard
 * perimeter, a four-container pinwheel guards the centre pad with the glowing
 * BATTLEFIELD power/server container at its mouth, and every quadrant is a
 * staggered maze of rows, 2-high stacks, walk-under bridges and metal stairs
 * to the container tops. Port offices (enterable houses) and warehouses ring
 * the yard; a haul road lets the truck circle it. Amber dusk sun rakes down
 * the lanes; fires and smoke columns burn at the gates.
 *
 * Data only: same CONFIG schema, applied before buildWorld() like the other
 * zones. Container tops are registered as walkable surfaces by world/index.js;
 * containerStairs feed both the player and the horde AI.
 */

import * as THREE from 'three';

const C = (x, z, rotY = 0, variant = 0, extra = {}) => ({ position: [x, 0, z], rotY, variant, ...extra });
const STACK = (x, z, rotY, variant) => C(x, z, rotY, variant, { stacked: true });
const BRIDGE = (x, z, rotY, variant) => C(x, z, rotY, variant, { bridge: true, y: 2.59 });

export const LAYOUT = {
  // ------------------------------------------------------------- mood
  // low amber sun from the west: long shadows rake down every lane
  mood: {
    fogColor: 0x9a8468,
    fogDensity: 0.012,
    skyTop: '#5a6472',
    skyMid: '#a89274',
    skyHorizon: '#e0b080',
    hemiSky: 0xc4a884,
    hemiGround: 0x3a3230,
    hemiIntensity: 0.95,
    sunColor: 0xffc98a,
    sunIntensity: 1.15,
    sunPosition: [-40, 30, 20],
    sunTarget: [0, 0, -30]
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
      { position: [48, 0, -50],    rotY: 0.7, upright: true }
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
    // the box along Z, ±PI/2 runs it along X.
    // north wall (z = -64, length along X)
    C(-30.5, -64, Math.PI / 2, 0), C(-24.35, -64, Math.PI / 2, 1), STACK(-18.2, -64, Math.PI / 2, 2), C(-12.05, -64, Math.PI / 2, 3),
    C(-5.9, -64, Math.PI / 2, 0), C(5.9, -64, Math.PI / 2, 1), C(12.05, -64, Math.PI / 2, 2), STACK(24.35, -64, Math.PI / 2, 3),
    C(18.2, -64, Math.PI / 2, 0), C(30.5, -64, Math.PI / 2, 1),
    // south wall (z = 4, length along X)
    C(-30.5, 4, Math.PI / 2, 1), C(-24.35, 4, Math.PI / 2, 2), C(-18.2, 4, Math.PI / 2, 3), STACK(-12.05, 4, Math.PI / 2, 0),
    C(-5.9, 4, Math.PI / 2, 1), C(5.9, 4, Math.PI / 2, 2), C(12.05, 4, Math.PI / 2, 3), C(18.2, 4, Math.PI / 2, 0),
    STACK(24.35, 4, Math.PI / 2, 1), C(30.5, 4, Math.PI / 2, 2),
    // west wall (x = -36, length along Z)
    C(-36, -60.9, 0, 2), C(-36, -54.6, 0, 3), C(-36, -48.3, 0, 0),
    C(-36, -42, 0, 1), C(-36, -35.7, 0, 2), C(-36, -21.7, 0, 3),
    STACK(-36, -15.4, 0, 0), C(-36, -9.1, 0, 1), C(-36, -2.8, 0, 2),
    C(-36, 3.5, 0, 3),
    // east wall (x = 36, length along Z)
    C(36, -60.9, 0, 0), C(36, -54.6, 0, 1), C(36, -48.3, 0, 2),
    C(36, -42, 0, 3), C(36, -35.7, 0, 0), C(36, -21.7, 0, 1),
    C(36, -15.4, 0, 2), C(36, -9.1, 0, 3), STACK(36, -2.8, 0, 0),
    C(36, 3.5, 0, 1),

    // ---- pinwheel centre: four containers guard the pad, diagonal gaps in,
    //      1.6 m slits north/south — the BATTLEFIELD power container's glowing
    //      door faces the pad from the north mouth
    C(0, -37.6, Math.PI, 0, { power: true }),          // length on Z, door south (into the pad)
    C(6.9, -30.5, Math.PI / 2, 1),                     // length on X, door west (into the pad)
    C(0, -23.4, 0, 2),                                 // length on Z, door north (into the pad)
    C(-6.9, -30.5, -Math.PI / 2, 3),                   // length on X, door east (into the pad)

    // ---- NW quadrant: RowA with a walk-under bridge + stack you can cross it from
    C(-29.5, -46, Math.PI / 2, 1), STACK(-23.2, -46, Math.PI / 2, 2), BRIDGE(-17.6, -46, Math.PI / 2, 3), C(-12, -46, Math.PI / 2, 0),
    C(-26.3, -52.5, Math.PI / 2, 2), C(-20, -52.5, Math.PI / 2, 3), C(-13.7, -52.5, Math.PI / 2, 0),
    C(-7.6, -39.5, 0, 1),                                 // runner off the north gate slit
    C(-20, -59.5, 0, 3),                                  // back-lot runner

    // ---- NE quadrant (mirror, extra stack instead of the bridge)
    C(29.5, -46, Math.PI / 2, 3), STACK(23.2, -46, Math.PI / 2, 0), C(16.9, -46, Math.PI / 2, 1), C(10.6, -46, Math.PI / 2, 2),
    C(26.3, -52.5, Math.PI / 2, 0), STACK(20, -52.5, Math.PI / 2, 1), C(13.7, -52.5, Math.PI / 2, 2),
    C(7.6, -39.5, 0, 3),
    C(20, -59.5, 0, 1),

    // ---- SW quadrant
    C(-29.5, -15, Math.PI / 2, 2), C(-23.2, -15, Math.PI / 2, 3), C(-16.9, -15, Math.PI / 2, 0), C(-10.6, -15, Math.PI / 2, 1),
    C(-26.3, -8.5, Math.PI / 2, 3), STACK(-20, -8.5, Math.PI / 2, 0), C(-13.7, -8.5, Math.PI / 2, 1),
    C(-7.6, -21.5, 0, 2),

    // ---- SE quadrant: second bridge, mirrored
    C(29.5, -15, Math.PI / 2, 0), STACK(23.2, -15, Math.PI / 2, 1), BRIDGE(17.6, -15, Math.PI / 2, 2), C(12, -15, Math.PI / 2, 3),
    C(26.3, -8.5, Math.PI / 2, 1), C(20, -8.5, Math.PI / 2, 2), STACK(13.7, -8.5, Math.PI / 2, 3),
    C(7.6, -21.5, 0, 0)
  ],

  // ---- metal stairs up to the container tops (rise 2.59 m, ~30°, AI-linked)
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
export const KEYS = ['mood', 'groundTheme', 'skyline', 'nav', 'districts', 'spawn', 'buildings', 'trees',
  'props', 'poles', 'cableSpans', 'openHouses', 'sandbagWalls', 'brokenSlabs', 'fallenLog',
  'barricade', 'roadblocks', 'watchtowers', 'van', 'ferrari', 'car', 'jeeps', 'fires',
  'burntCars', 'rubbleSpots', 'scatteredBricks', 'ammoPickups', 'zombies', 'containers',
  'containerStairs'];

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
  return g;
}
