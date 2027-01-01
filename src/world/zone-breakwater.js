/**
 * ZONE: BREAKWATER — MEDITERRANEAN COASTAL PORT (v1).
 *
 * A large military-occupied commercial harbour on a bright Mediterranean
 * coast: a concrete main quay with mooring bollards and two blue gantry
 * cranes, the container feeder SEA GUARDIAN berthed along the east edge
 * with deck cargo and her own funnel smoke, a big painted container yard
 * with climbable stacks, walk-under bridges and metal stairs, a warehouse
 * district with enterable PORT-01 and a stevedore store (real mezzanines
 * and roof access), a waterfront road with palms and a Mediterranean town
 * row, a south checkpoint with sandbag nests, bunkers and guard towers,
 * and a helipad with a parked AH-64. The map's namesake breakwater arm of
 * concrete cubes runs into the sea to the south-east with a small
 * lighthouse at its elbow.
 *
 * Districts: SOUTH GATE & CHECKPOINT (spawn), WATERFRONT ROAD, WAREHOUSE
 * DISTRICT, CONTAINER YARD, MAIN QUAY, NORTH MOLE. Long quay/parking
 * sightlines for snipers, warehouse interiors for mid-range fights, the
 * stack maze for CQB, elevated positions on crane-supported container
 * tops, watchtowers, mezzanines and the yard wall tops.
 *
 * Data only: same CONFIG schema as the other zones, applied before
 * buildWorld(). Container tops register as walkable surfaces in
 * world/index.js; containerStairs feed player + horde AI; the structures
 * kit raises the climbable buildings. buildBreakwaterExtras() adds the
 * sea, the ship, the cranes, the quay furniture and the dressing.
 */

import * as THREE from 'three';
import { restoreCompoundHeights } from './modkit.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { containerVariants } from './containers.js';
import { addSurface, addRamp, addStairLink } from './heights.js';
import { CONFIG } from '../config.js';
import { pbr } from './pbr.js';
import { MATS, detail, merged, truss, roofPack, signPanel, ladder as akLadder } from './archkit.js';

/* ---------------------------------------------------- container helpers */
const C = (x, z, rotY = 0, variant = 0, extra = {}) => ({ position: [x, 0, z], rotY, variant, ...extra });
const STACK = (x, z, rotY, v) => C(x, z, rotY, v, { stacked: true });
const CAP = (x, z, rotY, v) => C(x, z, rotY, v, { y: 5.18 });          // 3rd tier
const BRIDGE = (x, z, rotY, v) => C(x, z, rotY, v, { bridge: true, y: 2.59 });

function seedRand(s) {
  let t = s >>> 0;
  return () => {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** fill x-segments with rows of containers (lane gaps stay open) */
function segRow(z, segs, seed, stacky = true) {
  const out = [];
  const rnd = seedRand(seed);
  segs.forEach(([a, b]) => {
    const n = Math.max(1, Math.round((b - a) / 6.15));
    const step = (b - a) / n;
    for (let i = 0; i < n; i++) {
      const x = a + step * (i + 0.5);
      const r = rnd();
      const v = r < 0.42 ? (rnd() * 4) | 0 : 4 + ((rnd() * 4) | 0);
      if (stacky && r < 0.17) out.push(STACK(x, z, Math.PI / 2, v));
      else if (stacky && r < 0.215) { out.push(STACK(x, z, Math.PI / 2, v)); out.push(CAP(x, z, Math.PI / 2, (v + 3) % 8)); }
      else out.push(C(x, z, Math.PI / 2, v));
    }
  });
  return out;
}

// cross-lane x positions: -24, 0, 24 (3.4 m gaps)
const GAP3 = [[-36, -25.7], [-22.3, -1.7], [1.7, 22.3], [25.7, 36]];
const GAP2 = [[-36, -25.7], [-22.3, 22.3], [25.7, 36]];

/* ------------------------------------------------------------ LAYOUT */
// objective sites (relay plant / defend / disarm; read by player/relay.js and the painted markers below).
// Both sit on fully clear 7 m discs: A = warehouse forecourt on the west apron, B = the north-east
// container-yard cross lane. ~90 m and ~120 m from the checkpoint spawn.
export const RELAY_SITES = [
  { id: 'A', x: -62, z: -26, r: 7 },
  { id: 'B', x: 30,  z: -76, r: 7 }
];

export const LAYOUT = {
  glbBuildings: [{ file: 'buildings/factory_industrial.glb', x: -48, z: -50, rotY: 0, len: 22 }],
  modkit: [{ x: -48, z: 18, rotY: 0, w: 24, d: 20, damaged: true, seed: 7781 }],
  relaySites: RELAY_SITES,
  ivyScale: 0.15,   // working port / plant, not an overgrown ruin
  envveg: { grass: 360, bush: 16, oak: 0, scrub: 0 },   // GLB grass + bush scatter on the lots

  // bright Mediterranean noon: warm high sun, azure haze, far sea glitter
  mood: {
    fogColor: 0xcfe0ea,
    fogDensity: 0.0034,
    skyTop: '#3a76b5',
    skyMid: '#7fb2d8',
    skyHorizon: '#dce8ea',
    hemiSky: 0xbfd6e8,
    hemiGround: 0x6f6757,
    hemiIntensity: 1.18,
    sunColor: 0xfff0d6,
    sunIntensity: 1.6,
    sunPosition: [-45, 78, 24],
    sunTarget: [0, 0, -40],
    // realism pass: real sky, less flat fill so the sun can model the buildings
    clearSky: true,
    hemiK: 1.05,
    ambIntensity: 0.5,
    facadeFill: 0.9,
    exposure: 1.06
  },

  groundTheme: 'industrial',

  // town rooftops ring the west/north, funnel + warehouse smoke
  skyline: {
    roofscape: null,
    brokenTower: null,
    ring: { worldUV: true, color: 0x9d917c, count: 38, hMin: 11, hVar: 20, wMin: 12, wVar: 16, seed: 91 },
    plumes: [
      { position: [74.5, 22, -4], rate: 0.5 },      // SEA GUARDIAN funnel
      { position: [-88, 5, -96], rate: 0.65 },      // customs depot fire
      { position: [30, 7, -110], rate: 0.5 }
    ]
  },

  nav: {
    bounds: { x0: -108, z0: -122, x1: 58.5, z1: 46 },
    walk: [
      { x0: -78, z0: -118, x1: -52, z1: 44 },   // waterfront road
      { x0: -78, z0: 26, x1: 24, z1: 44 },      // south connector + checkpoint plaza
      { x0: -46, z0: -104, x1: 44, z1: 14 },    // container yard
      { x0: -46, z0: -120, x1: 44, z1: -104 },  // north apron / mole road
      { x0: 44, z0: -104, x1: 58.5, z1: 14 },    // main quay apron
      { x0: -108, z0: -104, x1: -46, z1: 14 },  // warehouse district aprons
      { x0: -108, z0: -120, x1: -78, z1: 14 },  // town edge service lane
      { x0: 24, z0: 14, x1: 58.5, z1: 26 }       // quay south link
    ],
    // vehicle ring: road -> south connector -> quay haul -> north mole
    roads: [
      { x0: -78, z0: -118, x1: -52, z1: 44 },
      { x0: -78, z0: 26, x1: 52, z1: 40 },
      { x0: 44, z0: -106, x1: 52, z1: 40 },
      { x0: -46, z0: -120, x1: 44, z1: -106 }
    ]
  },

  districts: [
    { name: 'SOUTH GATE',        x0: -46, z0: 14,  x1: 24,  z1: 46 },
    { name: 'CHECKPOINT PLAZA',  x0: -24, z0: 26,  x1: 24,  z1: 44 },
    { name: 'WATERFRONT ROAD',   x0: -78, z0: -118, x1: -52, z1: 44 },
    { name: 'WAREHOUSE DISTRICT', x0: -108, z0: -104, x1: -46, z1: 14 },
    { name: 'CONTAINER YARD',    x0: -46, z0: -104, x1: 44,  z1: 14 },
    { name: 'MAIN QUAY',         x0: 44,  z0: -106, x1: 60,  z1: 26 },
    { name: 'NORTH MOLE',        x0: -46, z0: -120, x1: 44,  z1: -104 },
    { name: 'TOWN EDGE',         x0: -108, z0: -120, x1: -78, z1: 14 },
    { name: 'BREAKWATER PORT',   x0: -108, z0: -122, x1: 60,  z1: 46 }
  ],

  spawn: { position: [0, 40], yaw: 0, pitch: 0 },

  // Mediterranean town row along the town edge + south row past the plaza
  // (arch pass: constructed plaster facades, shuttered windows, hip roofs)
  buildings: [
    { x: -101, z: -96, w: 9, d: 8, h: 7.4, floors: 2, seed: 111, rotY: 0, arch: true, style: 'med' },
    { x: -101, z: -80, w: 9, d: 8, h: 10.2, floors: 3, seed: 112, rotY: 0, arch: true, style: 'med' },
    { x: -101, z: -64, w: 9, d: 8, h: 7.8, floors: 2, seed: 113, rotY: 0, arch: true, style: 'med' },
    { x: -101, z: -48, w: 9, d: 8, h: 9.6, floors: 3, seed: 114, rotY: 0, arch: true, style: 'med' },
    { x: -101, z: -32, w: 9, d: 8, h: 7.2, floors: 2, seed: 115, rotY: 0, arch: true, style: 'med' },
    { x: -101, z: -16, w: 9, d: 8, h: 8.4, floors: 2, seed: 116, rotY: 0, arch: true, style: 'med' },
    { x: -101, z: 0,   w: 9, d: 8, h: 9.8, floors: 3, seed: 117, rotY: 0, arch: true, style: 'med' },
    { x: -16, z: 44, w: 10, d: 8, h: 10.0, floors: 3, seed: 118, rotY: Math.PI / 2, arch: true, style: 'med' },
    { x: 34, z: 44, w: 9, d: 8, h: 7.6, floors: 2, seed: 119, rotY: Math.PI / 2, arch: true, style: 'med' }
  ],

  // climbable structures kit (structures.js): warehouses with mezzanines,
  // customs hall, port control tower, coastal bunkers, quay watchtowers,
  // and a catwalk linking PORT-01's roof into the yard
  structureStyle: 'industrial',
  structureDetail: true,
  structures: [
    // PORT-01: the landmark blue-gated main warehouse, enterable, mezzanine
    { kind: 'hangar', x: -70, z: -64, w: 26, d: 15, fh: 7.0, mezY: 3.5, mezDepth: 4.2,
      sign: 'PORT-01', signSub: 'MAIN WAREHOUSE' },
    // stevedore store, second big enterable hall
    { kind: 'hangar', x: -92, z: -14, w: 22, d: 13, fh: 6.4, mezY: 3.2, mezDepth: 4.0,
      sign: 'STEVEDORE STORE', signSub: 'BERTH 2 SUPPLY' },
    // customs depot hall (burning) — partitions inside
    { kind: 'hall', x: -88, z: -96, w: 18, d: 9, fh: 3.4,
      doors: [{ side: 'S' }, { side: 'E', at: 6.2, w: 1.8 }],
      stairSide: 'E', stairAt: 1.2,
      partitions: [[-92, -99.4, -91.6, -92.8, 2.6], [-85, -99.4, -84.6, -92.8, 2.6]] },
    // port control: 2-storey command post over the checkpoint
    { kind: 'tower', x: -34, z: 36, w: 12, d: 9, floors: 2, fh: 3.2,
      door: 'S', stairSide: 'E', balconies: [{ floor: 1, side: 'W', w: 3.8 }] },
    // coastal defence bunkers
    { kind: 'bunker', x: 18, z: 42, w: 10, d: 8, fh: 2.8, stairSide: 'W', stairAt: 1.0 },
    { kind: 'bunker', x: -4, z: -114, w: 9, d: 7, fh: 2.8, stairSide: 'E', stairAt: 0.8 },
    // guard towers: quay tower (over-water sightlines) + checkpoint tower
    { kind: 'watchtower', x: 54, z: -64, h: 5.4, size: 3.2, stairDir: 'N' },
    { kind: 'watchtower', x: -58, z: 22, h: 5.4, size: 3.2, stairDir: 'E' },
    // catwalk from PORT-01's roof line into the yard side
    { kind: 'catwalk', y: 4.6, points: [[-70, -56.5], [-70, -70.5], [-59, -70.5]],
      stairs: [{ end: 0, dir: 'S' }] }
  ],
  structureProps: [
    { x: -74.5, z: -66, w: 2.4, h: 1.15, d: 1.15, rotY: 0.1 },   // PORT-01 palletised cargo
    { x: -66, z: -59, w: 1.4, h: 1.2, d: 1.4 },
    { x: -61, z: -68.5, w: 2.2, h: 0.95, d: 1.1, rotY: -0.2 },
    { x: -96, z: -18, w: 2.4, h: 1.1, d: 1.15, rotY: 0.3 },      // stevedore store racks
    { x: -88, z: -10.5, w: 1.4, h: 1.2, d: 1.4 },
    { x: -84.5, z: -17.5, w: 2.0, h: 0.9, d: 1.0, rotY: 0.15 },
    { x: -31, z: 34.6, w: 1.5, h: 1.1, d: 1.2 },                 // port control radio crates
    { x: -37.5, z: 34.4, w: 1.3, h: 0.95, d: 1.3, rotY: 0.4 },
    { x: 15.5, z: 40.4, w: 1.4, h: 1.0, d: 1.3 },                // bunker stores
    { x: -2.2, z: -115.6, w: 1.4, h: 1.05, d: 1.3, rotY: 0.2 }
  ],

  // enterable port offices (houses kit): gatehouse on the plaza, stevedore
  // office by the loading bays, mole office on the north apron
  openHouses: [
    { x: 26, z: 36, w: 9, d: 7, face: 'W', seedName: 'GATEHOUSE', style: 'med' },
    { x: -50, z: 8, w: 9, d: 7, face: 'E', seedName: 'STEVEDORE OFFICE', style: 'med' },
    { x: -20, z: -116, w: 9, d: 7, face: 'S', seedName: 'MOLE OFFICE', style: 'med' }
  ],

  trees: [
    { file: 'quiver_tree.glb', height: 4.6, position: [-97, 0, 14], rotY: 0.5 },
    { file: 'maple.glb', height: 5.0, position: [-99, 0, -24], rotY: 1.1 },
    { file: 'maple.glb', height: 4.6, position: [-98, 0, -72], rotY: 2.0 },
    { file: 'quiver_tree.glb', height: 4.4, position: [-96, 0, -108], rotY: 0.8 },
    { file: 'maple.glb', height: 4.8, position: [26, 0, 43], rotY: 1.6 },
    { file: 'quiver_tree.glb', height: 4.2, position: [-40, 0, -119], rotY: 1.3 },
    { file: 'maple.glb', height: 4.6, position: [18, 0, -119], rotY: 2.4 }
  ],

  props: {
    rustyBarrels: [
      { position: [-8, 0, 36], rotY: 0.5, upright: true },
      { position: [46, 0, -12], rotY: 1.2, upright: true },
      { position: [-56, 0, -74], rotY: 0.9, upright: true },
      { position: [52, 0, -84], rotY: 0.2, upright: false },
      { position: [-92, 0, -4], rotY: 1.1, upright: true },
      { position: [10, 0, -110], rotY: 0.7, upright: true },
      { position: [-64, 0, 30], rotY: 2.1, upright: true },
      { position: [30, 0, -90], rotY: 1.5, upright: true }
    ],
    plasticBarrel: { position: [-88, 0, -22], rotY: 0.8 },
    barrelCap: { position: [47.5, 0.05, -36], rotY: 1.4 },
    ammoBoxes: [
      { position: [0, 0, -49.1], rotY: 0.3, scale: 1 },
      { position: [-34, 0, 34], rotY: 1.2, scale: 1 },
      { position: [-68, 0, -70], rotY: 0.8, scale: 1 },
      { position: [50, 0, -50], rotY: 1.6, scale: 1 }
    ],
    brickWalls: [
      { position: [-96, 0, 32], rotY: 0.4 },
      { position: [-13.5, 0, -107], rotY: 1.2 }
    ],
    lantern: { position: [-69.3, 2.72, 24], rotY: 2.4 },
    bust: { position: [10, 0, 34], rotY: 0.7 },
    rat: { position: [-60.5, 0.05, -50], rotY: 2.2, length: 0.22 },
    gloves: { position: [-4.6, 1.01, 31.6], rotY: 2.35, size: 0.26 }
  },

  // streetlights: waterfront road run + quay + plaza
  poles: [
    { position: [-70, 0, 24], rotY: 0.03 },
    { position: [-70, 0, -6], rotY: -0.03 },
    { position: [-70, 0, -36], rotY: 0.05 },
    { position: [-70, 0, -66], rotY: -0.04 },
    { position: [-70, 0, -96], rotY: 0.02 },
    { position: [55.5, 0, 8], rotY: -0.05 },
    { position: [55.5, 0, -36], rotY: 0.04 },
    { position: [55.5, 0, -78], rotY: -0.03 },
    { position: [18, 0, 34], rotY: 0.06 }
  ],
  cableSpans: [
    { a: 0, b: 1, sag: 1.0, y: 7.5, broken: false },
    { a: 1, b: 2, sag: 1.0, y: 7.5, broken: false },
    { a: 2, b: 3, sag: 1.1, y: 7.5, broken: true },
    { a: 3, b: 4, sag: 1.0, y: 7.5, broken: false },
    { a: 5, b: 6, sag: 1.0, y: 7.5, broken: false },
    { a: 6, b: 7, sag: 1.2, y: 7.5, broken: true }
  ],

  sandbagWalls: [
    { position: [-3.6, 0, 31] },    // checkpoint gate slit
    { position: [3.6, 0, 31] },
    { position: [-16, 0, 36], rotY: 0.9 },
    { position: [50.5, 0, -4], rotY: Math.PI / 2 },  // quay gun nest
    { position: [0, 0, -100.5] },   // north yard gate
    { position: [-54, 0, -46], rotY: 0.5 }           // loading bay nest
  ],

  brokenSlabs: [
    { position: [-60, 0.02, 18], rotY: 0.4, rotZ: 0.1, size: [2.6, 0.16, 2.2] },
    { position: [16, 0.02, -78], rotY: -0.3, rotZ: -0.08, size: [2.2, 0.14, 2.4] },
    { position: [-82, 0.03, -60], rotY: 0.9, rotZ: 0.05, size: [3.0, 0.18, 2.6] }
  ],

  fallenLog: { position: [-104, 0, 22], rotZ: 0.05, length: 7.0, radius: 0.38 },

  barricade: { position: [0, 0, 31] },   // checkpoint booth across the plaza mouth
  roadblocks: [
    { pos: [0, 0, -102], rotY: 0.05, blocks: [[-2.1, 0.15], [-0.4, -0.2], [1.2, 0.1], [2.6, -0.1]] },
    { pos: [-24, 0, 34], rotY: 0.12, blocks: [[-1.8, 0.1], [0.2, -0.15], [2.0, 0.12]] }
  ],
  watchtowers: [],   // climbable ones come from the structures kit
  scatteredBricks: 22,

  van: { position: [-62, 0, -8], rotY: 1.35, scale: 1.0 },
  ferrari: { position: [-66, 0, 18], rotY: 0.5, roll: 0.05, burn: 1.0, ember: 0.9 },
  car: { position: [-56, 0, -40], rotY: -2.75, scale: 1.0 },
  jeeps: [
    { position: [-4.5, 0, 36], rotY: 0.32, length: 4.7, burn: 0.4, rust: 0.85, holes: 7 },
    { position: [47, 0, 20], rotY: 0.9, length: 4.7, burn: 0.9, rust: 0.6, holes: 8 },
    { position: [-86, 0, -88], rotY: 1.2, length: 4.7, burn: 0.5, rust: 0.75, holes: 6 }
  ],

  // military convoy: drivable HMMWVs (read by hmmwv.js from CONFIG)
  hmmwvSpots: [
    { pos: [-52, 0, 30], rotY: 1.5, name: 'CHECKPOINT' },
    { pos: [40, 0, -2], rotY: 0.3, name: 'QUAY PATROL' },
    { pos: [-97, 0, -54], rotY: 2.4, name: 'MOTOR POOL' }
  ],

  fires: [
    { pos: [-56, 0.05, -74], size: 0.8 },    // PORT-01 loading bay
    { pos: [12, 0.05, -70], size: 0.9 },     // yard lane
    { pos: [-12, 0.05, -30], size: 0.75 },
    { pos: [2, 0.05, -8], size: 0.7 },
    { pos: [-6, 0.05, 36], size: 0.6 },      // checkpoint brazier
    { pos: [52, 0.05, -90], size: 0.8 },     // quay
    { pos: [-84, 0.05, -94], size: 0.9 },    // customs depot
    { pos: [-20, 0.05, -112], size: 0.65 }   // north mole
  ],

  // container-roof fires (portfire.js): y = stack top (5.18)
  portFires: [
    { x: 38, y: 5.18, z: -98, s: 1.2 },
    { x: -7.2, y: 5.18, z: -49.1, s: 1.0 },
    { x: 43.5, y: 5.18, z: 2.45, s: 1.1 }
  ],
  wetGround: true,

  burntCars: [
    { pos: [30, 0, 38], rotY: 0.7 },
    { pos: [-90, 0, -28], rotY: -0.9 },
    { pos: [24, 0, -116], rotY: 0.4 },
    { pos: [48, 0, -70], rotY: 1.2 }
  ],
  rubbleSpots: [
    { x: -22.6, z: -102.5, r: 2.4, count: 24 },
    { x: 22.6, z: -102.5, r: 2.4, count: 24 },
    { x: 0, z: -68, r: 2.2, count: 20 },
    { x: -88, z: -96, r: 2.6, count: 26 },
    { x: 0, z: -14, r: 2.2, count: 20 },
    { x: -60, z: -72, r: 2.4, count: 22 }
  ],

  ammoPickups: {
    amount: 30,
    healAmount: 40,
    respawnDelay: 30,
    points: [
      { x: 2.6, z: -49.1, type: 'medkit', size: 0.5 },
      { x: -34, z: 34, type: 'medkit', size: 0.5 },
      { x: 54, z: -58, type: 'ammo', size: 0.45 },
      { x: -68, z: -70, type: 'ammo', size: 0.45 },
      { x: -50, z: 8, type: 'mags', size: 0.42 },
      { x: 0, z: -103, type: 'ammo', size: 0.45 },
      { x: 26, z: 36, type: 'mags', size: 0.42 },
      { x: -20, z: -112, type: 'ammo', size: 0.45 }
    ]
  },

  zombies: {
    spawnPoints: [
      // yard gates + cross lanes
      [0, 20], [0, -108], [-24, -50], [24, -50], [-24, -74], [24, -74],
      [-24, -26], [24, -26], [0, -70],
      // quay + aprons
      [52, -70], [52, -10], [-70, -30], [-90, -70], [0, -114], [30, -114],
      // road + checkpoint
      [-64, 10], [-64, -60], [-8, 36]
    ],
    spawnTables: [
      { point: [-20, -89.45], weight: 3, trigger: 14, minDist: 2.5 },  // behind A-band lines
      { point: [20, -61.35], weight: 3, trigger: 14, minDist: 2.5 },
      { point: [-20, -36.85], weight: 2, trigger: 14, minDist: 2.5 },
      { point: [20, -12.35], weight: 2, trigger: 14, minDist: 2.5 },
      { point: [-2.6, -49.1], weight: 2, trigger: 12, minDist: 2 },    // pinwheel slits
      { point: [2.6, -49.1], weight: 2, trigger: 12, minDist: 2 },
      { point: [46, -88], weight: 2, trigger: 16, minDist: 2 },        // quay column ambush
      { point: [-70, -58], weight: 2, trigger: 16, minDist: 2 },       // PORT-01 doorway
      { point: [0, 36], weight: 1.5, trigger: 999 }                    // deep checkpoint
    ]
  },

  /* ============================== THE CONTAINER YARD =================
     Six band lines in three double-bands (3.86 m slits between lines),
     cross-lane gaps at x = -24 / 0 / 24, walk-under bridges over the
     slits and row gaps, metal stairs onto five rows plus the quay
     column. Variant 0-3 painted, 4-7 rusted. */
  containers: [
    // ---- band A (north): full three-gap lines
    ...segRow(-92.6, GAP3, 41),
    ...segRow(-86.3, GAP3, 42),
    // ---- band B: centre closed (pinwheel rules the middle)
    ...segRow(-64.5, GAP2, 43),
    ...segRow(-58.2, GAP2, 44),
    // ---- band C
    ...segRow(-40.0, GAP3, 45),
    ...segRow(-33.7, GAP3, 46),
    // ---- band D (south)
    ...segRow(-15.5, GAP3, 47),
    ...segRow(-9.2, [[-36, -25.7], [25.7, 36]], 48, false),

    // ---- quay column (rotY 0: length on Z) sealing yard from the quay,
    //      gate at z -44..-36, walkable top via the stair at (40, -30)
    C(43.5, -98.35, 0, 4), STACK(43.5, -92.05, 0, 5), CAP(43.5, -92.05, 0, 1),
    C(43.5, -85.75, 0, 2), STACK(43.5, -79.45, 0, 6), C(43.5, -73.15, 0, 0),
    STACK(43.5, -66.85, 0, 3), C(43.5, -60.55, 0, 7), C(43.5, -54.25, 0, 4),
    C(43.5, -35.35, 0, 5), STACK(43.5, -29.05, 0, 0), C(43.5, -22.75, 0, 6),
    C(43.5, -16.45, 0, 2), STACK(43.5, -10.15, 0, 7), CAP(43.5, -10.15, 0, 2),
    C(43.5, -3.85, 0, 1), STACK(43.5, 2.45, 0, 3), C(43.5, 8.75, 0, 5),

    // ---- pinwheel centre (z ≈ -49): glowing BATTLEFIELD container's
    //      door faces the pad from the north mouth
    C(0, -52.3, Math.PI, 0, { power: true }),
    STACK(7.2, -49.1, Math.PI / 2, 1),
    C(0, -45.9, 0, 2),
    STACK(-7.2, -49.1, -Math.PI / 2, 3),

    // ---- walk-under bridges: over the band slits + across row gaps
    BRIDGE(-12, -89.45, 0, 6),
    BRIDGE(12, -61.35, 0, 7),
    BRIDGE(-12, -36.85, 0, 4),
    BRIDGE(12, -12.35, 0, 5),
    BRIDGE(-24, -86.3, Math.PI / 2, 3),
    BRIDGE(0, -40.0, Math.PI / 2, 2),
    BRIDGE(24, -15.5, Math.PI / 2, 0),

    // ---- back-of-yard clusters (stacks here anchor the roof fires)
    STACK(-3.85, 6, Math.PI / 2, 5), C(-10, 6, Math.PI / 2, 4), C(10, 6, Math.PI / 2, 6),
    STACK(38, -91.7, 0, 7), C(38, -98, 0, 3),
    C(-40, -30, 0, 7), STACK(-40, -23.7, 0, 4), C(-40, -17.4, 0, 5),
    STACK(32, -52, Math.PI / 2, 6), C(26, -52, Math.PI / 2, 7),
    STACK(-36, 10, Math.PI / 2, 6), STACK(36, 10, Math.PI / 2, 7)   // south gateposts
  ],

  containerStairs: [
    { x: -30, z: -82.9, w: 1.8, len: 4.4, rotY: Math.PI, rise: 2.59 },   // A2 west
    { x: 30, z: -82.9, w: 1.8, len: 4.4, rotY: Math.PI, rise: 2.59 },    // A2 east
    { x: -30, z: -61.1, w: 1.8, len: 4.4, rotY: Math.PI, rise: 2.59 },   // B1 west
    { x: 12, z: -36.6, w: 1.8, len: 4.4, rotY: Math.PI, rise: 2.59 },    // C1 centre-east
    { x: -6, z: -12.1, w: 1.8, len: 4.4, rotY: Math.PI, rise: 2.59 },    // D1 centre
    { x: 40.0, z: -73.15, w: 1.8, len: 4.4, rotY: Math.PI / 2, rise: 2.59 } // quay column (plain top)
  ],

  // wooden cargo crates, mast searchlights, planted C4 (port-props.js)
  portProps: {
    aim: [0, 0, -40],
    crates: [
      { x: -62, z: -70, rotY: 0.1, layers: 2 },
      { x: -58, z: -58, rotY: 0.6, layers: 1 },
      { x: -78, z: -52, rotY: -0.3, layers: 2 },
      { x: -84, z: -20, rotY: 1.4, layers: 1 },
      { x: -56, z: -14, rotY: 0.2, layers: 2 },
      { x: 46, z: -100, rotY: 0.5, layers: 1 },
      { x: 20, z: -114, rotY: -0.4, layers: 2 },
      { x: -30, z: -112, rotY: 1.1, layers: 1 },
      { x: 8, z: 12, rotY: 0.3, layers: 1 },
      { x: 52, z: -44, rotY: 0.4, layers: 2 },
      { x: -30, z: -8, rotY: 0.8, layers: 1 },
      { x: 40, z: -16, rotY: -0.2, layers: 2 }
    ],
    c4: [
      { onStack: 0, rotY: 0.4 }, { onStack: 2, rotY: -0.7 }, { onStack: 5, rotY: 1.1 }
    ],
    masts: [
      { x: -52, z: 40 }, { x: 56, z: 24 },
      { x: -96, z: -50 }, { x: 30, z: -108 }
    ]
  },

  // burning container stacks: flames + embers + smoke (port-fx.js)
  portFx: {
    wind: [0.9, 0.35],
    fires: [
      { x: -3.85, y: 5.25, z: 6, size: 1.6 },
      { x: 7.2, y: 5.25, z: -49.1, size: 1.9 },
      { x: 38, y: 5.25, z: -91.7, size: 1.7 }
    ]
  }
};

/** every CONFIG key this zone replaces (applyZone merges mood/props/zombies) */
export const KEYS = ['glbBuildings', 'modkit', 'relaySites', 'ivyScale', 'mood', 'groundTheme', 'skyline', 'nav', 'districts', 'spawn', 'buildings', 'trees',
  'props', 'poles', 'cableSpans', 'openHouses', 'sandbagWalls', 'brokenSlabs', 'fallenLog',
  'barricade', 'roadblocks', 'watchtowers', 'van', 'ferrari', 'car', 'jeeps', 'fires', 'portFires', 'wetGround',
  'burntCars', 'rubbleSpots', 'scatteredBricks', 'ammoPickups', 'zombies', 'containers',
  'containerStairs', 'portProps', 'portFx', 'structures', 'structureProps', 'structureStyle', 'structureDetail', 'hmmwvSpots', 'envveg'];

/* ================================================================ extras
   Everything the shared builders don't cover: the sea, quay wall and
   mooring furniture, the SEA GUARDIAN, the two gantry cranes, the
   helipad with a parked AH-64, the breakwater arm + lighthouse, palms,
   perimeter fencing, the port gate arch and the paint/dressing pass. */

const SUN_DIR = new THREE.Vector3(-45, 78, 24).normalize();

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const std = (opt) => new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.9, metalness: 0.05 }, opt));

/** tag a mesh shootable + shadowed and register it */
function solid(m, shootables) {
  m.castShadow = true;
  m.receiveShadow = true;
  m.userData.shootable = true;
  shootables.push(m);
  return m;
}

/* ------------------------------------------------------------------ sea */
function buildSea(scene) {
  // Mediterranean water: standard material with a procedurally rippled
  // normal map (scrolling) — reliable on every GPU tier, sun glint comes
  // from the directional light's specular on the low roughness.
  const nrm = canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = '#7f7fff';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) {
      const x = Math.random() * w, y = Math.random() * h;
      const r = 6 + Math.random() * 26;
      const g = c.createLinearGradient(x - r, y - r, x + r, y + r);
      const hue = 120 + Math.random() * 20;   // mostly-up normals with ripple variation
      g.addColorStop(0, `hsl(${hue},60%,55%)`);
      g.addColorStop(0.5, 'hsl(120,55%,52%)');
      g.addColorStop(1, `hsl(${hue + 10},65%,58%)`);
      c.fillStyle = g;
      c.beginPath();
      c.ellipse(x, y, r, r * (0.3 + Math.random() * 0.4), Math.random() * Math.PI, 0, Math.PI * 2);
      c.fill();
    }
  });
  nrm.wrapS = nrm.wrapT = THREE.RepeatWrapping;
  nrm.repeat.set(26, 52);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x16608a,
    roughness: 0.26,
    metalness: 0.08,
    normalMap: nrm,
    normalScale: new THREE.Vector2(0.55, 0.55)
  });
  const geo = new THREE.PlaneGeometry(320, 600, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const sea = new THREE.Mesh(geo, mat);
  sea.position.set(210, -0.42, -40);   // spans x 50..370, z -340..260
  sea.userData.dynamic = true;
  sea.onBeforeRender = () => {
    const t = performance.now() / 1000;
    nrm.offset.set(Math.sin(t * 0.11) * 0.14 + t * 0.014, t * 0.021);
  };
  scene.add(sea);
  return sea;
}

/* ------------------------------------------------------ quay + mooring */
function buildQuay(scene, shootables, obstacles) {
  const g = new THREE.Group();
  const M = MATS;
  const conc = pbr(std({ color: 0xa8a294, roughness: 0.94 }), 'wall', 2, 2);
  const concDark = pbr(std({ color: 0x8f8a7d, roughness: 0.95 }), 'wall', 2, 2);
  const rubber = std({ color: 0x1d1d1f, roughness: 0.9 });
  const steelM = M.galv();

  // quay wall along the water edge (x 58.9..62.1), face east
  const wall = solid(new THREE.Mesh(new THREE.BoxGeometry(3.2, 4.4, 152), conc), shootables);
  wall.position.set(60.5, -2.12, -45);
  g.add(wall);
  // coping stones (light-catching edge) + weep holes
  for (const cx2 of [59.15, 61.85]) {
    const cope = solid(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.28, 152), concDark), shootables);
    cope.position.set(cx2, 0.02, -45);
    g.add(cope);
  }
  // fenders (dark rubber) every 12 m + mooring bollards + ladders
  for (let z = -108; z <= 22; z += 12) {
    const f = solid(new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.15, 2.6), rubber), shootables);
    f.position.set(59.0, -1.05, z + 6);
    g.add(f);
    // fender panel bolts
    for (const bz of [-0.8, 0.8]) {
      detail(scene, shootables, new THREE.CylinderGeometry(0.06, 0.06, 0.1, 6), steelM, 59.28, -0.9, z + 6 + bz, { shadow: false, shoot: false });
    }
    const b = solid(new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.85, 10), concDark), shootables);
    b.position.set(58.55, 0.42, z);
    g.add(b);
    // bollard horn + base ring
    detail(scene, shootables, new THREE.CylinderGeometry(0.14, 0.2, 0.62, 8), M.blackIron(), 58.55, 0.62, z, { shadow: false });
    detail(scene, shootables, new THREE.CylinderGeometry(0.45, 0.45, 0.12, 10), concDark, 58.55, 0.06, z, { shadow: false, shoot: false });
    obstacles.push({ x: 58.55, z, r: 0.42 });
    if (z % 24 === 0) {
      const lad = solid(new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.6, 0.7), std({ color: 0x5d6355, metalness: 0.5, roughness: 0.6 })), shootables);
      lad.position.set(59.0, -1.5, z + 3);
      g.add(lad);
      // ladder rungs
      for (let i = 0; i < 10; i++) {
        detail(scene, shootables, new THREE.BoxGeometry(0.5, 0.05, 0.05), steelM, 59.05, -2.9 + i * 0.36, z + 3, { shadow: false, shoot: false });
      }
    }
    // mooring cleats between the bollards
    if (z % 24 === 12) {
      detail(scene, shootables, new THREE.BoxGeometry(0.28, 0.12, 0.14), M.blackIron(), 58.6, 0.1, z + 6, { shadow: false, shoot: false });
    }
  }
  // quay edge hazard stripes + crane rail beams
  const stripeMat = new THREE.MeshBasicMaterial({ color: 0xc9a227 });
  const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 150), stripeMat);
  stripe.rotation.x = -Math.PI / 2;
  stripe.position.set(58.1, 0.013, -42);
  g.add(stripe);
  const railMat = std({ color: 0x4d4a44, roughness: 0.7, metalness: 0.4 });
  for (const rx of [50.5, 57.5]) {
    const rail = solid(new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.22, 150), railMat), shootables);
    rail.position.set(rx, 0.08, -42);
    g.add(rail);
    // rail trough (dark strip under each rail)
    const trough = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 150),
      new THREE.MeshBasicMaterial({ color: 0x35322d, transparent: true, opacity: 0.55, depthWrite: false }));
    trough.rotation.x = -Math.PI / 2;
    trough.position.set(rx, 0.011, -42);
    g.add(trough);
  }
  // solid barrier along the wall line: players never wade into the basin
  obstacles.push({ rect: [58.55, -121, 61.5, 24] });
  scene.add(g);
  return g;
}

/* --------------------------------------------------- SEA GUARDIAN ship */
function buildShip(scene, shootables, obstacles) {
  const g = new THREE.Group();
  const M = MATS;
  const hullPaint = std({ color: 0x35485e, roughness: 0.62, metalness: 0.28 });
  const oxide = std({ color: 0x7a3b2e, roughness: 0.7, metalness: 0.2 });
  const white = std({ color: 0xe8e6df, roughness: 0.6 });
  const deckMat = std({ color: 0x6d685c, roughness: 0.92 });
  const glassM = M.glass();
  const steelM = M.galv();
  const redM = M.oxide();

  // hull: plan-shape extrusion — bow at -Z (north)
  const s2 = new THREE.Shape();
  s2.moveTo(-7.8, -44); s2.lineTo(-8.5, -28); s2.lineTo(-8.5, 22);
  s2.quadraticCurveTo(-8.5, 34, -4.2, 41);
  s2.quadraticCurveTo(-1.6, 44.6, 0, 46);
  s2.quadraticCurveTo(1.6, 44.6, 4.2, 41);
  s2.quadraticCurveTo(8.5, 34, 8.5, 22);
  s2.lineTo(8.5, -28); s2.lineTo(7.8, -44); s2.lineTo(-7.8, -44);
  const hullGeo = new THREE.ExtrudeGeometry(s2, { depth: 9.6, bevelEnabled: false });
  hullGeo.rotateX(-Math.PI / 2);
  const hull = solid(new THREE.Mesh(hullGeo, hullPaint), shootables);
  hull.position.y = -3.4;
  g.add(hull);
  // red-oxide waterline band + boot-topping strip
  const band = solid(new THREE.Mesh(new THREE.BoxGeometry(17.1, 1.5, 92.2), oxide), shootables);
  band.position.set(0, -2.55, 1);
  g.add(band);
  // deck plate
  const deck = solid(new THREE.Mesh(new THREE.BoxGeometry(16.6, 0.24, 88), deckMat), shootables);
  deck.position.set(0, 6.3, 0);
  g.add(deck);

  // hull portholes + loading marks (visual rows on both sides)
  const portGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.12, 10);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 11; i++) {
      const pz = -41 + i * 7.0;
      detail(g, shootables, portGeo, glassM, side * 8.52, 3.4, pz, { rz: Math.PI / 2, shadow: false });
      if (i % 2 === 0) detail(g, shootables, portGeo, glassM, side * 8.52, 4.8, pz + 3.2, { rz: Math.PI / 2, shadow: false });
    }
    // deck-line weld seams running the length of the hull
    for (const sy of [2.6, 4.2, 5.7]) {
      detail(g, shootables, new THREE.BoxGeometry(0.05, 0.07, 86), white, side * 8.54, sy, -6, { shadow: false, shoot: false });
    }
    // rust streak decals running down from the seams
    for (const sz of [-38, -26, -10, 6, 18]) {
      const rk = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 2.6 + (sz % 3)),
        new THREE.MeshBasicMaterial({ color: 0x5e3a28, transparent: true, opacity: 0.42, depthWrite: false }));
      rk.position.set(side * 8.55, 3.1, sz);
      rk.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      scene.add(rk);
    }
    // draft marks near the bow
    for (let i = 0; i < 5; i++) {
      detail(g, shootables, new THREE.BoxGeometry(0.06, 0.14, 0.9), white,
        side * 8.53, -1.4 + i * 0.5, -38, { shadow: false, shoot: false });
    }
  }

  // hatches with coaming ribs + tarpaulin covers
  for (const hz of [-30, -12, 6, 24]) {
    const h = solid(new THREE.Mesh(new THREE.BoxGeometry(11, 0.3, 14), std({ color: 0x4c473f, roughness: 0.95 })), shootables);
    h.position.set(0, 6.55, hz);
    g.add(h);
    // raised coaming
    const coam = solid(new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.5, 14.4), std({ color: 0x3a362f, roughness: 0.9 })), shootables);
    coam.position.set(0, 6.35, hz);
    g.add(coam);
    // cleat lugs around the coaming
    for (let i = 0; i < 6; i++) {
      detail(g, shootables, new THREE.BoxGeometry(0.18, 0.18, 0.3), M.blackIron(),
        (i % 2 ? 1 : -1) * 5.5, 6.75, hz - 5 + (i >> 1) * 5, { shadow: false, shoot: false });
    }
  }

  // ============ SUPERSTRUCTURE: layered bridge castle aft (z 30..42) ============
  // tier 1: main deckhouse with portholes + doors
  const t1 = solid(new THREE.Mesh(new THREE.BoxGeometry(13, 3.4, 12), white), shootables);
  t1.position.set(0, 8.2, 36);
  g.add(t1);
  // tier 2: officers deck (inset)
  const t2 = solid(new THREE.Mesh(new THREE.BoxGeometry(11.2, 3.2, 10.4), white), shootables);
  t2.position.set(0, 11.5, 36.4);
  g.add(t2);
  // tier 3: bridge deck with wings extending past the hull sides
  const t3 = solid(new THREE.Mesh(new THREE.BoxGeometry(15.6, 2.9, 9.2), white), shootables);
  t3.position.set(0, 14.5, 36.6);
  g.add(t3);
  // bridge wings: outboard platforms with railing
  for (const side of [-1, 1]) {
    const wing = solid(new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.22, 7.4), white), shootables);
    wing.position.set(side * 7.2, 13.2, 36.6);
    g.add(wing);
    const wingRail = detail(g, shootables, new THREE.BoxGeometry(0.05, 0.9, 7.4), M.blackIron(), side * 8.85, 13.85, 36.6, { shadow: false });
    // bridge wing support brackets
    for (const dz of [-2.8, 0, 2.8]) {
      detail(g, shootables, new THREE.BoxGeometry(0.16, 1.6, 0.16), steelM, side * 7.9, 12.4, 36.6 + dz, { rz: side * 0.5, shadow: false });
    }
  }
  // navigation window band around the bridge (dark glass strips)
  for (const [wx, wz, ww, alongZ] of [
    [0, 32.1, 14.6, false], [0, 41.1, 14.6, false],
    [-7.75, 36.6, 8.6, true], [7.75, 36.6, 8.6, true]
  ]) {
    const along = alongZ;
    const win = solid(new THREE.Mesh(new THREE.BoxGeometry(along ? 0.14 : ww, 1.25, along ? ww : 0.14), glassM), shootables);
    win.position.set(wx, 15.35, wz);
    g.add(win);
    // window frame Mulliers
    const nMull = Math.round(ww / 1.6);
    for (let i = 1; i < nMull; i++) {
      const t = -ww / 2 + (ww * i) / nMull;
      detail(g, shootables, new THREE.BoxGeometry(along ? 0.2 : 0.1, 1.3, along ? 0.1 : 0.2), M.whiteFrame(),
        wx + (along ? 0 : t), 15.35, wz + (along ? t : 0), { shadow: false, shoot: false });
    }
  }
  // tier deck railings (bridge + officers decks)
  for (const [ry, rw, rd, rz] of [[13.2, 15.5, 9.1, 36.6], [10.0, 11.1, 10.3, 36.4]]) {
    for (const [bx, bz, along2] of [[0, rz - rd / 2, false], [0, rz + rd / 2, false], [-rw / 2, rz, true], [rw / 2, rz, true]]) {
      detail(g, shootables, new THREE.BoxGeometry(along2 ? rw : 0.05, 0.06, along2 ? 0.05 : rd), M.blackIron(),
        bx, ry + 0.9, bz, { shadow: false, shoot: false });
      detail(g, shootables, new THREE.BoxGeometry(along2 ? rw : 0.04, 0.04, along2 ? 0.04 : rd), M.blackIron(),
        bx, ry + 0.5, bz, { shadow: false, shoot: false });
    }
  }
  // deckhouse entrance doors + funnel
  for (const side of [-1, 1]) {
    detail(g, shootables, new THREE.BoxGeometry(0.12, 1.9, 0.9), M.pmetal(0x4e585f, 8), side * 6.55, 9.3, 33.2, { shadow: false });
  }
  const funnel = solid(new THREE.Mesh(new THREE.BoxGeometry(4.6, 5.5, 6.5), std({ color: 0xb98850, roughness: 0.7 })), shootables);
  funnel.position.set(0, 16.1, 41.2);
  g.add(funnel);
  const cap = solid(new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.8, 6.7), std({ color: 0x14161a, roughness: 0.8 })), shootables);
  cap.position.set(0, 19.1, 41.2);
  g.add(cap);
  // funnel stays (thin rods to the deckhouse)
  for (const side of [-1, 1]) {
    const stay = detail(g, shootables, new THREE.CylinderGeometry(0.03, 0.03, 4.4, 4), steelM, side * 2.6, 19.6, 38.6, { rz: side * 0.55, shadow: false, shoot: false });
  }
  // radar mast on the bridge top with yardarms
  const mastTop = detail(g, shootables, new THREE.CylinderGeometry(0.09, 0.14, 3.2, 6), steelM, 0, 18.4, 35.2, { shadow: false });
  detail(g, shootables, new THREE.BoxGeometry(2.4, 0.06, 0.06), steelM, 0, 19.6, 35.2, { shadow: false, shoot: false });
  detail(g, shootables, new THREE.BoxGeometry(1.4, 0.5, 0.1), M.blackIron(), 0, 19.0, 35.2, { shadow: false, shoot: false }); // radar array

  // ============ DECK CRANES fore + mid with LATTICE JIBS ============
  const craneMat = std({ color: 0xc9962e, roughness: 0.6, metalness: 0.35 });
  for (const cz of [-24, -4]) {
    // pedestal + slewing unit
    const post = solid(new THREE.Mesh(new THREE.BoxGeometry(3.4, 6.5, 3.4), craneMat), shootables);
    post.position.set(0, 9.6, cz);
    g.add(post);
    const slew = solid(new THREE.Mesh(new THREE.CylinderGeometry(1.9, 2.2, 0.9, 12), craneMat), shootables);
    slew.position.set(0, 13.1, cz);
    g.add(slew);
    // lattice jib (angled up over the bow)
    truss(scene, shootables, 0, 14.4, cz, 0, 19.6, cz - 13.5, craneMat, { w: 1.0, ww: 0.5, panel: 1.5 });
    // operator cab on the pedestal flank
    const cab = solid(new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.6, 1.7), craneMat), shootables);
    cab.position.set(2.1, 13.6, cz + 0.6);
    g.add(cab);
    detail(g, shootables, new THREE.BoxGeometry(0.06, 0.8, 1.3), glassM, 2.85, 13.7, cz + 0.6, { shadow: false, shoot: false });
    // hook block hanging from the jib head
    detail(g, shootables, new THREE.BoxGeometry(0.3, 0.5, 0.24), M.blackIron(), 0, 15.2, cz - 10.5, { shadow: false });
  }

  // hawse pipes + anchor plates on the bow cheeks
  for (const side of [-1, 1]) {
    detail(g, shootables, new THREE.CylinderGeometry(0.34, 0.34, 0.7, 10), M.blackIron(), side * 5.4, 6.2, -41.5, { rz: Math.PI / 2, shadow: false });
  }
  // bow mast + windlass + anchor + bulwark hint
  const mast = solid(new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 7, 8), craneMat), shootables);
  mast.position.set(0, 16.5, -38);
  g.add(mast);
  detail(g, shootables, new THREE.BoxGeometry(0.1, 0.1, 3.4), steelM, 0, 19.4, -38, { shadow: false, shoot: false });   // yardarm
  detail(g, shootables, new THREE.BoxGeometry(1.8, 0.5, 0.8), M.blackIron(), 0, 6.9, -41.5, { shadow: false });          // windlass
  detail(g, shootables, new THREE.CylinderGeometry(0.24, 0.34, 0.5, 8), M.blackIron(), -1.6, 6.9, -41.2, { rx: 0, shadow: false, shoot: false }); // anchor
  // deck bollards + fairleads along both rails
  for (const side of [-1, 1]) {
    for (const bz of [-36, -16, 4, 20, 28]) {
      detail(g, shootables, new THREE.CylinderGeometry(0.14, 0.18, 0.5, 8), M.blackIron(), side * 7.9, 6.9, bz, { shadow: false });
      detail(g, shootables, new THREE.BoxGeometry(0.3, 0.16, 0.5), M.blackIron(), side * 8.15, 6.75, bz, { shadow: false, shoot: false });
    }
    // life-raft canisters aft
    for (const rz of [30, 32.6]) {
      detail(g, shootables, new THREE.CylinderGeometry(0.32, 0.32, 1.0, 8), M.plant(0xc9c1b4), side * 6.6, 7.1, rz, { rz: Math.PI / 2, shadow: false });
    }
  }
  // deck edge bulwarks forward (open bow work area)
  for (const side of [-1, 1]) {
    const bul = solid(new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.0, 26), hullPaint), shootables);
    bul.position.set(side * 8.1, 6.9, -26);
    g.add(bul);
  }

  // name boards on bow + quarters
  const nameTex = canvasTex(512, 128, (c, w, h) => {
    c.fillStyle = 'rgba(0,0,0,0)'; c.fillRect(0, 0, w, h);
    c.font = 'bold 78px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = '#e8e6df';
    c.fillText('SEA GUARDIAN', w / 2, h / 2 + 4);
  });
  for (const side of [-1, 1]) {
    const nb = new THREE.Mesh(new THREE.PlaneGeometry(9.5, 2.3),
      new THREE.MeshBasicMaterial({ map: nameTex, transparent: true, depthWrite: false }));
    nb.position.set(side * 8.56, 3.4, 26);
    nb.rotation.y = side * Math.PI / 2;
    g.add(nb);
  }
  // IMO-style funnel emblem
  const embTex = canvasTex(128, 128, (c) => {
    c.fillStyle = 'rgba(0,0,0,0)'; c.fillRect(0, 0, 128, 128);
    c.fillStyle = '#e8e6df'; c.font = 'bold 86px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('SG', 64, 68);
  });
  for (const side of [-1, 1]) {
    const emb = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4),
      new THREE.MeshBasicMaterial({ map: embTex, transparent: true, depthWrite: false }));
    emb.position.set(side * 2.32, 16.4, 41.2);
    emb.rotation.y = side * Math.PI / 2;
    g.add(emb);
  }
  // mooring ropes to the quay bollards
  const ropeMat = new THREE.LineBasicMaterial({ color: 0x4a4034 });
  for (const [sz, bz] of [[22, 22], [8, 10], [-24, -26], [-38, -38]]) {
    const pts = [new THREE.Vector3(8.2, 6.7, sz), new THREE.Vector3(72.5, 5.6, sz * 0.86),
      new THREE.Vector3(59.4, 0.62, bz)];
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ropeMat);
    g.add(line);
  }
  // accommodation gangway down to the quay side
  const gang = solid(new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.1, 9.5), M.galv()), shootables);
  gang.position.set(9.4, 6.4, 31);
  gang.rotation.y = -0.5;
  g.add(gang);
  g.position.set(74.5, 0, -40);
  scene.add(g);
  obstacles.push({ rect: [64, -92, 86, 8] });   // hull footprint (in the basin)
  return g;
}

/** async: deck cargo — real container models scaled for the feeder */
function loadShipCargo(shipGroup, shootables) {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.load('/models/shipping_containers.glb', (gltf) => {
    const variants = containerVariants(gltf.scene);
    if (!variants) return;
    const rnd = seedRand(1234);
    const bays = [-34, -22, 16, 28, -3];
    for (const bz of bays) {
      const rows = rnd() < 0.5 ? 2 : 3;
      for (let tier = 0; tier < rows; tier++) {
        for (const bx of [-4.4, 0, 4.4]) {
          if (tier === 2 && bx === 0 && rnd() < 0.6) continue;
          const v = variants[(rnd() * 8) | 0].clone(true);
          v.scale.setScalar(0.62);
          v.position.set(bx, 6.45 + tier * 1.62, bz + (rnd() - 0.5) * 0.6);
          v.rotation.y = (rnd() - 0.5) * 0.05;
          v.traverse((n) => { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } });
          v.userData.shootable = true;
          shipGroup.add(v);
          shootables.push(v);
        }
      }
    }
  }, undefined, () => {});
}

/* ----------------------------------------------------- gantry cranes */
function buildCranes(scene, shootables, obstacles) {
  const g = new THREE.Group();
  const M = MATS;
  const blue = M.pmetal(0x2c5d8e, 4);
  const dark = M.pmetal(0x27405c, 5);
  const yellow = M.yellow();
  const steelM = M.galv();
  const glassM = M.glass();

  for (const cz of [-20, -58]) {
    const crane = new THREE.Group();
    // legs + bogies on the rails (x 50.5 / 57.5)
    for (const lx of [50.5, 57.5]) {
      for (const lz of [-9, 9]) {
        const leg = solid(new THREE.Mesh(new THREE.BoxGeometry(1.1, 21, 1.1), blue), shootables);
        leg.position.set(lx, 10.5, cz + lz);
        leg.rotation.x = lz * 0.006;
        crane.add(leg);
        const bogie = solid(new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.5, 3.4), dark), shootables);
        bogie.position.set(lx, 0.75, cz + lz);
        crane.add(bogie);
        // bogie wheel packs + bogie frame detail
        for (const wz of [-1.1, 1.1]) {
          const wheel = detail(scene, shootables, new THREE.CylinderGeometry(0.55, 0.55, 0.24, 12), dark, lx, 0.55, cz + lz + wz, { rz: Math.PI / 2, shadow: false });
        }
        obstacles.push({ x: lx, z: cz + lz, r: 1.15 });
      }
      // portal beam
      const pb = solid(new THREE.Mesh(new THREE.BoxGeometry(8.4, 1.5, 1.6), blue), shootables);
      pb.position.set((50.5 + 57.5) / 2, 20.6, cz + (lx === 50.5 ? -9 : 9));
      crane.add(pb);
      // X-braces between the two legs of each portal (lattice look)
      for (const s of [-1, 1]) {
        const br = detail(scene, shootables, new THREE.BoxGeometry(0.12, 12.4, 0.12), steelM,
          lx, 8.0, cz + s * 9, { shadow: false, shoot: false });
        br.rotation.z = s * 0.24;
        const br2 = detail(scene, shootables, new THREE.BoxGeometry(0.12, 12.4, 0.12), steelM,
          lx, 8.0, cz + s * 9, { shadow: false, shoot: false });
        br2.rotation.z = -s * 0.24;
      }
      // access ladder on the land-side leg + rest platform at the top
      if (lx === 50.5) {
        akLadder(scene, shootables, lx + 0.72, 0.4, 19.6, cz - 9, 90, { mat: steelM, w: 0.5 });
        const plat = detail(scene, shootables, new THREE.BoxGeometry(1.6, 0.1, 2.4), steelM, lx + 0.4, 19.9, cz - 9, { shadow: false });
      }
    }
    // sill beams along z on both leg pairs
    for (const lx of [50.5, 57.5]) {
      const sill = solid(new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.6, 20), blue), shootables);
      sill.position.set(lx, 20.2, cz);
      crane.add(sill);
    }
    // main girder: LATTICE truss cantilevering over the ship (x 44..100)
    truss(scene, shootables, 43.5, 23.7, cz, 100.5, 25.7, cz, blue, { w: 2.3, ww: 1.15, panel: 2.2 });
    // machinery room floor on the truss + room itself
    const floorPlate = solid(new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.2, 5.4), steelM), shootables);
    floorPlate.position.set(56.2, 21.6, cz + 5.4);
    crane.add(floorPlate);
    const house = solid(new THREE.Mesh(new THREE.BoxGeometry(5.4, 3.6, 4.6), yellow), shootables);
    house.position.set(56.2, 23.5, cz + 5.4);
    crane.add(house);
    // louvre vents + seam ribs on the machinery house
    for (const s of [-1, 1]) {
      detail(scene, shootables, new THREE.BoxGeometry(1.3, 0.8, 0.08), dark, 56.2, 23.5, cz + 5.4 + s * 2.34, { shadow: false, shoot: false });
    }
    // A-frame twin legs + cross bracing + tie cables
    for (const s of [-1, 1]) {
      const aframe = solid(new THREE.Mesh(new THREE.BoxGeometry(1.3, 9, 1.3), dark), shootables);
      aframe.position.set(54 + s * 1.4, 27.5, cz);
      aframe.rotation.z = s * 0.075;
      crane.add(aframe);
    }
    const across = solid(new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.5, 0.7), dark), shootables);
    across.position.set(54, 31.2, cz);
    crane.add(across);
    const ropeMat = new THREE.LineBasicMaterial({ color: 0x333333 });
    const tie = new THREE.Line(new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(54, 31.6, cz), new THREE.Vector3(88, 25.4, cz)]), ropeMat);
    crane.add(tie);
    const tie2 = new THREE.Line(new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(54, 31.6, cz), new THREE.Vector3(50, 24.9, cz)]), ropeMat);
    crane.add(tie2);
    // machinery house + operator cab
    const cab = solid(new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.1, 2.6), dark), shootables);
    cab.position.set(58.8, 17.6, cz + 3);
    crane.add(cab);
    // cab glazing front + access ladder up the leg to the cab platform
    detail(scene, shootables, new THREE.BoxGeometry(0.08, 1.0, 2.0), glassM, 59.85, 17.9, cz + 3, { shadow: false, shoot: false });
    akLadder(scene, shootables, 58.8 + 1.15, 0.4, 16.4, cz + 3.2, 90, { mat: steelM, w: 0.5 });
    // festoon cable loop along the girder
    for (let fx = 47; fx < 97; fx += 5) {
      detail(scene, shootables, new THREE.BoxGeometry(0.08, 0.5, 0.08), M.cable(), fx, 22.9, cz + 0.75, { shadow: false, shoot: false });
    }
    // trolley + spreader ropes + hanging container (spreaders arrive async)
    const trolley = solid(new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.3, 2.6), yellow), shootables);
    trolley.position.set(79, 23.2, cz);
    crane.add(trolley);
    // trolley sheave heads
    for (const dx of [-0.7, 0.7]) {
      detail(scene, shootables, new THREE.CylinderGeometry(0.22, 0.22, 0.16, 10), dark, 79 + dx, 22.6, cz, { shadow: false, shoot: false });
      const rope = new THREE.Line(new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(79 + dx, 22.5, cz), new THREE.Vector3(79 + dx, 7.4, cz)]), ropeMat);
      crane.add(rope);
    }
    // boom floodlights + hazard bands at the leg bases
    for (const fz of [-13.5, 13.5]) {
      detail(scene, shootables, new THREE.BoxGeometry(0.3, 0.2, 0.24), yellow, 54, 21.4, cz + fz, { shadow: false, shoot: false });
    }
    crane.position.set(0, 0, 0);
    g.add(crane);
  }
  scene.add(g);
  // hanging containers land async so they use the real models
  return g;
}

/** async: hanging containers under the crane spreaders */
function loadHangingContainers(scene, shootables) {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.load('/models/shipping_containers.glb', (gltf) => {
    const variants = containerVariants(gltf.scene);
    if (!variants) return;
    for (const [hx, hz, v] of [[79, -20, 0], [79, -58, 5]]) {
      const c = variants[v].clone(true);
      c.position.set(hx, 5.4, hz);
      c.rotation.y = Math.PI / 2 + 0.04;
      c.traverse((n) => { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } });
      c.userData.shootable = true;
      scene.add(c);
      shootables.push(c);
    }
  }, undefined, () => {});
}

/* ------------------------------------------------------------- helipad */
function buildHelipad(scene, shootables, obstacles) {
  const g = new THREE.Group();
  const tex = canvasTex(512, 512, (c, w) => {
    c.fillStyle = '#3d3d40'; c.fillRect(0, 0, w, w);
    c.strokeStyle = '#c9a227'; c.lineWidth = 22;
    c.beginPath(); c.arc(w / 2, w / 2, w * 0.42, 0, Math.PI * 2); c.stroke();
    c.fillStyle = '#e8e4d2';
    c.font = 'bold 190px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('H', w / 2, w / 2 + 12);
  });
  const pad = new THREE.Mesh(new THREE.CircleGeometry(8.5, 36),
    std({ map: tex, roughness: 0.94 }));
  pad.rotation.x = -Math.PI / 2;
  pad.position.set(51, 0.02, -96);
  pad.receiveShadow = true;
  g.add(pad);
  // perimeter lights + windsock
  const lampMat = std({ color: 0xd9a13b, emissive: 0xd9a13b, emissiveIntensity: 0.55 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.5, 8), lampMat);
    lamp.position.set(51 + Math.cos(a) * 8.5, 0.25, -96 + Math.sin(a) * 8.5);
    g.add(lamp);
  }
  const sockPole = solid(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 5.5, 8),
    std({ color: 0x9a948a, metalness: 0.4, roughness: 0.6 })), shootables);
  sockPole.position.set(58, 2.75, -104);
  g.add(sockPole);
  const sock = solid(new THREE.Mesh(new THREE.ConeGeometry(0.42, 2.0, 10),
    std({ color: 0xd06a2e, roughness: 0.8 })), shootables);
  sock.position.set(58.7, 4.9, -104);
  sock.rotation.z = Math.PI / 2 - 0.12;
  g.add(sock);
  scene.add(g);

  // parked AH-64D (static display, rotors at rest) — async, dark olive
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.load('/models/vehicles/apache_ah64d.glb', (gltf) => {
    const heli = gltf.scene;
    const box = new THREE.Box3().setFromObject(heli);
    const dims = box.getSize(new THREE.Vector3());
    const sc = 13.4 / Math.max(dims.x, dims.z);
    heli.scale.setScalar(sc);
    heli.traverse((n) => {
      if (n.isMesh) {
        n.castShadow = true;
        n.receiveShadow = true;
        n.userData.shootable = true;
        if (n.material && n.material.color) {
          n.material = n.material.clone();
          n.material.color.lerp(new THREE.Color(0x4a5140), 0.72);
          n.material.roughness = Math.min(1, (n.material.roughness ?? 0.7) + 0.15);
        }
      }
    });
    const wrap = new THREE.Group();
    wrap.add(heli);
    const bb = new THREE.Box3().setFromObject(wrap);
    heli.position.y -= bb.min.y;
    wrap.position.set(51, 0.03, -96);
    wrap.rotation.y = 0.5;
    scene.add(wrap);
    shootables.push(wrap);
    obstacles.push({ x: 51, z: -96, r: 3.6 });
  }, undefined, () => {});
  return g;
}

/* --------------------------------------------- breakwater + lighthouse */
function buildBreakwaterArm(scene, shootables) {
  const g = new THREE.Group();
  const conc = std({ color: 0xb0aa9c, roughness: 0.95 });
  const P0 = new THREE.Vector2(64, 26), P1 = new THREE.Vector2(102, 50), P2 = new THREE.Vector2(152, 96);
  const rnd = seedRand(77);
  for (let i = 0; i <= 30; i++) {
    const t = i / 30;
    const a = P0.clone().lerp(P1, t), b = P1.clone().lerp(P2, t);
    const p = a.lerp(b, t);
    const sz = 3.0 + rnd() * 2.4;
    const cube = solid(new THREE.Mesh(new THREE.BoxGeometry(sz, sz * 0.72, sz), conc), shootables);
    cube.position.set(p.x + (rnd() - 0.5) * 2.4, 0.2 + rnd() * 0.5, p.y + (rnd() - 0.5) * 2.4);
    cube.rotation.set((rnd() - 0.5) * 0.3, rnd() * Math.PI, (rnd() - 0.5) * 0.3);
    g.add(cube);
    if (i % 4 === 2) {   // foam patch on the harbour side
      const foam = new THREE.Mesh(new THREE.CircleGeometry(1.6 + rnd(), 10),
        new THREE.MeshBasicMaterial({ color: 0xeef3f2, transparent: true, opacity: 0.4, depthWrite: false }));
      foam.rotation.x = -Math.PI / 2;
      foam.position.set(p.x - 2.6 - rnd() * 2, -0.18, p.y);
      g.add(foam);
    }
  }
  // lighthouse at the elbow
  const lx = new THREE.Group();
  const tower = solid(new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2.0, 12, 14), std({ color: 0xece7db, roughness: 0.8 })), shootables);
  tower.position.y = 6;
  lx.add(tower);
  const bandM = solid(new THREE.Mesh(new THREE.CylinderGeometry(1.62, 1.68, 2.4, 14), std({ color: 0xb44337, roughness: 0.8 })), shootables);
  bandM.position.y = 7.4;
  lx.add(bandM);
  const gallery = solid(new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 0.3, 14), std({ color: 0x5d6355, metalness: 0.4, roughness: 0.6 })), shootables);
  gallery.position.y = 12.2;
  lx.add(gallery);
  const lampRoom = solid(new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 1.7, 12), std({ color: 0x2b3a44, metalness: 0.3, roughness: 0.4 })), shootables);
  lampRoom.position.y = 13.2;
  lx.add(lampRoom);
  const cap = solid(new THREE.Mesh(new THREE.ConeGeometry(1.7, 1.1, 12), std({ color: 0xb44337, roughness: 0.7 })), shootables);
  cap.position.y = 14.6;
  lx.add(cap);
  lx.position.set(148, 0, 92);
  g.add(lx);
  scene.add(g);
  return g;
}

/* --------------------------------------------------------------- palms */
function palmFrondTexture() {
  return canvasTex(128, 64, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.strokeStyle = '#3f7d3c'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(0, h / 2); c.lineTo(w - 4, h / 2); c.stroke();
    for (let i = 0; i < 12; i++) {
      const x = 8 + i * 10;
      const len = 16 + Math.sin(i * 1.1) * 6;
      const droop = i * 1.4;
      c.strokeStyle = i % 2 ? '#4f8f4a' : '#3a7438';
      c.lineWidth = 2.4;
      c.beginPath(); c.moveTo(x, h / 2); c.quadraticCurveTo(x + 6, h / 2 - len / 2, x + 12, h / 2 - len + droop); c.stroke();
      c.beginPath(); c.moveTo(x, h / 2); c.quadraticCurveTo(x + 6, h / 2 + len / 2, x + 12, h / 2 + len - droop); c.stroke();
    }
  });
}

function buildPalms(scene, shootables, obstacles) {
  const g = new THREE.Group();
  const frondTex = palmFrondTexture();
  const trunkMat = std({ color: 0x8a6f52, roughness: 0.95 });
  const spots = [
    [-52, 30], [-52, 6], [-52, -18], [-52, -42], [-52, -66], [-52, -90],
    [-74, 18], [-74, -12], [-74, -42], [-74, -72],
    [48, 22], [44, 12], [22, 43], [-26, 42]
  ];
  const frondGeo = new THREE.PlaneGeometry(3.4, 1.7);
  for (const [px, pz] of spots) {
    const palm = new THREE.Group();
    const rnd = seedRand((px * 7 + pz * 13) | 0);
    const h = 5.2 + rnd() * 2.2;
    const segs = 6;
    let y = 0, lean = 0.05 + rnd() * 0.06, dir = rnd() * Math.PI * 2;
    for (let i = 0; i < segs; i++) {
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.19 - i * 0.012, 0.23 - i * 0.012, h / segs, 7), trunkMat);
      const t = (i + 0.5) / segs;
      seg.position.set(Math.cos(dir) * lean * t * t * 40, y + h / segs / 2, Math.sin(dir) * lean * t * t * 40);
      seg.castShadow = true;
      palm.add(seg);
      y += h / segs;
    }
    const crown = new THREE.Vector3(Math.cos(dir) * lean * 40, h, Math.sin(dir) * lean * 40);
    const frondMat = new THREE.MeshStandardMaterial({
      map: frondTex, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9
    });
    for (let i = 0; i < 9; i++) {
      const f = new THREE.Mesh(frondGeo, frondMat);
      f.position.copy(crown).add(new THREE.Vector3(0, -0.1 - (i % 3) * 0.22, 0));
      f.rotation.y = (i / 9) * Math.PI * 2 + rnd() * 0.4;
      f.rotation.z = -0.5 - (i % 3) * 0.18;
      f.castShadow = true;
      palm.add(f);
    }
    palm.position.set(px, 0, pz);
    g.add(palm);
    obstacles.push({ x: px, z: pz, r: 0.42 });
  }
  scene.add(g);
  return g;
}

/* ------------------------------------------------- perimeter + gate arch */
function fenceMeshTexture() {
  return canvasTex(64, 64, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.strokeStyle = 'rgba(150,148,140,0.9)'; c.lineWidth = 2.2;
    for (let i = -h; i < w + h; i += 16) {
      c.beginPath(); c.moveTo(i, 0); c.lineTo(i + h, h); c.stroke();
      c.beginPath(); c.moveTo(i, h); c.lineTo(i + h, 0); c.stroke();
    }
  });
}

function buildFences(scene, shootables, obstacles) {
  const g = new THREE.Group();
  const tex = fenceMeshTexture();
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  const postMat = std({ color: 0x5d6355, metalness: 0.4, roughness: 0.7 });
  // [x0, z0, x1, z1] runs; gaps left for gates/parking paths
  const runs = [
    [-80.5, -118, -80.5, -44],   // town side of the road (gate gap -44..-36)
    [-80.5, -36, -80.5, 8],      // to parking path
    [-80.5, 20, -80.5, 44],
    [-30, 45.5, -6, 45.5], [6, 45.5, 24, 45.5],   // south bound (road gap)
    [-46, -121.5, -10, -121.5], [2, -121.5, 44, -121.5]  // north bound
  ];
  for (const [x0, z0, x1, z1] of runs) {
    const dx = x1 - x0, dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const n = Math.round(len / 3);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 2.4, 6), postMat);
      post.position.set(x0 + dx * t, 1.2, z0 + dz * t);
      post.castShadow = true;
      g.add(post);
    }
    const mat = new THREE.MeshStandardMaterial({
      map: tex.clone(), transparent: true, alphaTest: 0.35,
      side: THREE.DoubleSide, roughness: 0.8, metalness: 0.3
    });
    mat.map.repeat.set(len / 1.6, 1.4);
    mat.map.needsUpdate = true;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(len, 2.1), mat);
    mesh.position.set((x0 + x1) / 2, 1.35, (z0 + z1) / 2);
    mesh.rotation.y = Math.atan2(dx, dz) + Math.PI / 2;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.shootable = true;
    g.add(mesh);
    shootables.push(mesh);
    obstacles.push({ rect: [Math.min(x0, x1) - 0.15, Math.min(z0, z1) - 0.15, Math.max(x0, x1) + 0.15, Math.max(z0, z1) + 0.15] });
  }
  scene.add(g);
  return g;
}

function buildGateArch(scene, shootables, obstacles) {
  const g = new THREE.Group();
  const conc = std({ color: 0xb0aa9c, roughness: 0.92 });
  const signTex = canvasTex(1024, 256, (c, w, h) => {
    c.fillStyle = '#1e3a52'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#e8e4d2';
    c.font = 'bold 108px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('BREAKWATER', w / 2, h / 2 - 34);
    c.font = 'bold 56px Arial';
    c.fillStyle = '#c9a227';
    c.fillText('PORT AUTHORITY · GATE 1', w / 2, h / 2 + 52);
  });
  for (const px of [-71, -59]) {
    const pillar = solid(new THREE.Mesh(new THREE.BoxGeometry(1.4, 8.2, 1.4), conc), shootables);
    pillar.position.set(px, 4.1, 40);
    g.add(pillar);
    obstacles.push({ x: px, z: 40, r: 0.95 });
  }
  const beam = solid(new THREE.Mesh(new THREE.BoxGeometry(14.5, 2.6, 1.1), conc), shootables);
  beam.position.set(-65, 8.6, 40);
  g.add(beam);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(12.5, 2.1),
    new THREE.MeshBasicMaterial({ map: signTex }));
  sign.position.set(-65, 8.6, 39.4);
  g.add(sign);
  const sign2 = sign.clone();
  sign2.rotation.y = Math.PI;
  sign2.position.z = 40.6;
  g.add(sign2);
  scene.add(g);
  return g;
}

/* -------------------------------------------------------- yard dressing */
function buildDressing(scene) {
  const g = new THREE.Group();
  const flat = (color, opacity, x, z, w, d, rotY = 0, y = 0.012) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = rotY;
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  // road centre dashes + parking bays
  for (let z = -110; z <= 40; z += 8) flat(0xd8d3c6, 0.5, -65, z, 0.22, 3.6);
  for (let i = 0; i < 7; i++) {
    flat(0xd8d3c6, 0.4, -58.4, 18 - i * 3.4, 5.2, 0.16, Math.PI / 2);
    flat(0xd8d3c6, 0.4, -68.6, 18 - i * 3.4, 5.2, 0.16, Math.PI / 2);
  }
  // quay apron markings: hatch keep-clear + lane paint in the yard
  flat(0xc9a227, 0.4, 52, -48, 12, 0.3);
  flat(0xc9a227, 0.4, 52, -84, 12, 0.3);
  flat(0xc9a227, 0.5, -20, -30.1, 40, 0.28);
  flat(0xc9a227, 0.5, 20, -78.1, 36, 0.28);
  // oil stains
  flat(0x1c1a17, 0.75, -58, 14, 2.6, 1.8, 0.4);
  flat(0x1c1a17, 0.7, 47, -60, 2.2, 1.6, 1.1);
  flat(0x1c1a17, 0.72, -66, -52, 2.0, 1.4, 0.7);
  flat(0x232019, 0.65, -90, -60, 1.8, 2.4, 0.2);
  // brand stencils on the container rows facing the lanes
  const stencil = (t, s, x, y, z, r) => {
    const tex = canvasTex(512, 128, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      c.font = 'bold 72px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillStyle = '#ddd8cc';
      c.fillText(t, w / 2, h / 2 - 16);
      c.font = 'bold 34px Arial'; c.fillStyle = '#cfc9bd';
      c.fillText(s, w / 2, h / 2 + 34);
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.15),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    m.position.set(x, y, z);
    m.rotation.y = r;
    g.add(m);
  };
  stencil('NORDVIK', 'ARCTIC FREIGHT LINE', -24, 1.7, -91.34, 0);
  stencil('HALVOR', 'COLD STORE LOGISTICS', 18, 1.7, -91.34, 0);
  stencil('MED-LINE', 'ALEXANDRIA · BEIRUT', -24, 1.7, -85.06, Math.PI);
  stencil('TARN & ROE', 'PORT AUTHORITY · GATE 1', 24, 1.7, -65.74, Math.PI);
  stencil('SEA GUARDIAN LINE', 'FEEDER SERVICE', -24, 1.7, -41.24, 0);
  stencil('NORDVIK', 'ARCTIC FREIGHT LINE', 24, 1.7, -16.74, Math.PI);
  scene.add(g);
  return g;
}

/* ------------------------------------------------------- extras entry */

/**
 * Re-register the container tops + stair ramps AFTER buildStructures()
 * wiped the heights registry (resetHeights). world/index.js registered
 * these during buildWorld(); structures.js then reset the registry, so
 * extras restores them — run order in main.js is containers (buildWorld)
 * → structures (reset + structure surfaces) → extras (this restore).
 */
function restoreContainerHeights() {
  for (const c of CONFIG.containers) {
    const y = c.y ?? (c.stacked ? 2.59 : 0);
    const rot = c.rotY || 0;
    const alongZ = Math.abs(Math.cos(rot)) > Math.abs(Math.sin(rot));
    const top = y + 2.59;
    if (alongZ) addSurface(c.position[0] - 1.22, c.position[2] - 3.2, c.position[0] + 1.22, c.position[2] + 3.2, top);
    else addSurface(c.position[0] - 3.2, c.position[2] - 1.22, c.position[0] + 3.2, c.position[2] + 1.22, top);
  }
  for (const s of CONFIG.containerStairs || []) {
    const rot = s.rotY || 0;
    const alongZ = rot === 0 || rot === Math.PI;
    const x0 = s.x - (alongZ ? s.w / 2 : s.len / 2), x1 = s.x + (alongZ ? s.w / 2 : s.len / 2);
    const z0 = s.z - (alongZ ? s.len / 2 : s.w / 2), z1 = s.z + (alongZ ? s.len / 2 : s.w / 2);
    let y0, y1, low, high;
    if (rot === Math.PI / 2) { y0 = 0; y1 = s.rise; low = [x0, s.z]; high = [x1, s.z]; }
    else if (rot === -Math.PI / 2) { y0 = s.rise; y1 = 0; low = [x1, s.z]; high = [x0, s.z]; }
    else if (rot === Math.PI) { y0 = s.rise; y1 = 0; low = [s.x, z1]; high = [s.x, z0]; }
    else { y0 = 0; y1 = s.rise; low = [s.x, z0]; high = [s.x, z1]; }
    addRamp(x0, z0, x1, z1, y0, y1, alongZ ? 'z' : 'x');
    addStairLink(x0, z0, x1, z1, low, high, Math.min(y0, y1), Math.max(y0, y1));
  }
}

/** painted A / B objective squares + a soft beam so the sites read from across the yard */
function buildRelayMarkers(scene) {
  const tex = (letter) => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    g.lineWidth = 12; g.strokeStyle = 'rgba(255,200,40,0.9)'; g.strokeRect(10, 10, 236, 236);
    g.setLineDash([26, 18]); g.lineWidth = 5; g.strokeStyle = 'rgba(255,255,255,0.55)'; g.strokeRect(34, 34, 188, 188);
    g.setLineDash([]);
    g.fillStyle = 'rgba(255,200,40,0.9)'; g.font = 'bold 150px sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(letter, 128, 136);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const grp = new THREE.Group();
  for (const s of RELAY_SITES) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(13, 13),
      new THREE.MeshBasicMaterial({ map: tex(s.id), transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(s.x, 0.045, s.z);
    grp.add(m);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 11, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffc828, transparent: true, opacity: 0.38, depthWrite: false,
        blending: THREE.AdditiveBlending, fog: false }));
    beam.position.set(s.x, 5.5, s.z);
    grp.add(beam);
  }
  scene.add(grp);
}

export function buildBreakwaterExtras(scene, shootables, obstacles = []) {
  restoreContainerHeights();
  restoreCompoundHeights();
  if (/[?&]bwnan\b/.test(location.search)) {   // debug: report NaN transforms/attributes before batching
    scene.updateMatrixWorld(true);
    let warned = 0;
    scene.traverse((o) => {
      if (warned > 24) return;
      const matNaN = o.matrixWorld && Array.from(o.matrixWorld.elements).some(Number.isNaN);
      let attrNaN = false;
      if (o.isMesh && o.geometry?.attributes?.position) {
        const a = o.geometry.attributes.position;
        for (let i = 0; i < Math.min(a.count * a.itemSize, 64); i++) {
          if (Number.isNaN(a.array[i])) { attrNaN = true; break; }
        }
      }
      if (matNaN || attrNaN) {
        warned++;
        console.warn('[bwNaN]', o.type, o.geometry?.type || '', 'matNaN=' + matNaN, 'attrNaN=' + attrNaN,
          'pos=' + (o.position ? o.position.toArray().map((v) => +v.toFixed(2)).join(',') : '?'),
          'parent=' + (o.parent?.type || '?'), o.name || '');
      }
    });
    console.warn('[bwNaN] scan done, warned=' + warned);
  }
  buildSea(scene);
  buildQuay(scene, shootables, obstacles);
  const ship = buildShip(scene, shootables, obstacles);
  loadShipCargo(ship, shootables);
  buildCranes(scene, shootables, obstacles);
  loadHangingContainers(scene, shootables);
  buildHelipad(scene, shootables, obstacles);
  buildBreakwaterArm(scene, shootables);
  buildPalms(scene, shootables, obstacles);
  buildFences(scene, shootables, obstacles);
  buildGateArch(scene, shootables, obstacles);
  buildDressing(scene);
  buildRelayMarkers(scene);
  return null;
}
