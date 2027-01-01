/**
 * ZONE: GRANITE HEIGHTS — DESTROYED URBAN DISTRICT (expansion zone 2).
 *
 * Burning-orange smog dusk. Dense city blocks: three climbable apartment
 * towers (real stair shafts, per-floor windows, balconies, rooftop
 * access), a corner shop row with flat roofs, a mid-rise with a mezzanine
 * and a watch-style stair block. Narrow streets, burnt-out traffic.
 */
import * as THREE from 'three';
import { restoreCompoundHeights } from './modkit.js';
import { pbr } from './pbr.js';
import { rustTexture, concreteTexture } from './textures.js';

export const LAYOUT = {
  glbBuildings: [{ file: 'buildings/school_abandoned.glb', x: 10, z: -48, rotY: 0, len: 21 }],
  modkit: [{ x: -58, z: -58, rotY: 0, w: 24, d: 20, damaged: true, seed: 5512 }],
  // ------------------------------------------------------------- mood
  // burning orange smog — hot dusk, nothing like the other zones
  // military convoy: drivable HMMWVs (read by hmmwv.js from CONFIG; spots scanned for clear road)
  hmmwvSpots: [
    { pos: [-27, 21], rotY: 0, name: 'ROAD PATROL' },
    { pos: [-9, -27], rotY: 0.79, name: 'SUPPLY RUN' }
  ],

  mood: {
    fogColor: 0xa8825c,
    fogDensity: 0.0125,
    skyTop: '#4a3020',
    skyMid: '#8a5a30',
    skyHorizon: '#d89050',
    hemiSky: 0xc4906a,
    hemiGround: 0x4a3a2c,
    hemiIntensity: 1.15,
    sunColor: 0xffb060,
    sunIntensity: 1.7,
    sunPosition: [-56, 22, 30],
    sunTarget: [0, 0, -20],
    exposure: 1.12,
    clearSky: true, cloudTint: 0.45, hazeWhite: 0.35, hazeA: 0.28, towerLit: 0.05,
    ambIntensity: 0.38, facadeFill: 0.7, hemiK: 0.95
  },

  groundTheme: 'urban',
  structureStyle: 'urban',

  // -------------------------------------------------------------- nav
  nav: {
    bounds: { x0: -74, z0: -98, x1: 74, z1: 40 },
    walk: [
      // streets (narrow city grid — different rhythm from sector 7)
      { x0: -5.4,  z0: -92,  x1: 5.4,   z1: 36 },    // Granite Ave (NS, narrow)
      { x0: -60,   z0: 18,   x1: 60,   z1: 27 },    // Heights Blvd (EW)
      { x0: -60,   z0: -34,  x1: 60,   z1: -25 },   // Ember St (EW)
      { x0: -42,   z0: -60,  x1: -33,  z1: 18 },    // Ash Ln (NS)
      { x0: 33,    z0: -60,  x1: 42,   z1: 18 },    // Cinder Ave (NS)
      { x0: 5.4,   z0: -60,  x1: 33,   z1: -52 },   // Ruin Row (EW, dead end)
      // alleys
      { x0: -22,   z0: -24,  x1: -19.4, z1: 16 },   // west alley
      { x0: 19.4,  z0: -24,  x1: 22,   z1: 16 },    // east alley
      { x0: -33,   z0: -6,   x1: -5.4,  z1: -3.4 }, // lane link W
      { x0: 5.4,   z0: -6,   x1: 33,   z1: -3.4 },  // lane link E
      // plazas + parking
      { x0: -60,   z0: -24,  x1: -42,  z1: 18 },    // west plaza
      { x0: 42,    z0: -24,  x1: 60,   z1: 18 },    // east parking
      { x0: -60,   z0: -88,  x1: -33,  z1: -34 },   // south-west block ruins
      { x0: -33,   z0: -88,  x1: -5.4, z1: -34 },   // south block
      { x0: 5.4,   z0: -88,  x1: 60,   z1: -34 }    // south-east ruins
    ],
    roads: [
      { x0: -5.4, z0: -92, x1: 5.4, z1: 36 },
      { x0: -60,  z0: 18,  x1: 60,  z1: 27 },
      { x0: -60,  z0: -34, x1: 60,  z1: -25 },
      { x0: -42,  z0: -60, x1: -33, z1: 18 },
      { x0: 33,   z0: -60, x1: 42,  z1: 18 },
      { x0: 5.4,  z0: -60, x1: 33,  z1: -52 }
    ]
  },

  // --------------------------------------------------------- districts
  districts: [
    { name: 'HEIGHTS BOULEVARD', x0: -60,  z0: 18,   x1: 60,   z1: 27 },
    { name: 'EMBER STREET',      x0: -60,  z0: -34,  x1: 60,   z1: -25 },
    { name: 'GRANITE AVENUE',    x0: -5.4, z0: -34,  x1: 5.4,  z1: 18 },
    { name: 'WEST PLAZA',        x0: -60,  z0: -24,  x1: -42,  z1: 18 },
    { name: 'EAST PARKING',      x0: 42,   z0: -24,  x1: 60,   z1: 18 },
    { name: 'RUIN ROW',          x0: 5.4,  z0: -60,  x1: 33,   z1: -52 },
    { name: 'SOUTH RUINS',       x0: -60,  z0: -88,  x1: 60,   z1: -34 },
    { name: 'GRANITE HEIGHTS',   x0: -74,  z0: -98,  x1: 74,   z1: 40 }
  ],

  spawn: { position: [0, 26], yaw: 0, pitch: 0 },

  buildings: [],      // city rises from structures, not the brick builder
  containers: [],
  watchtowers: [],

  // --------------------------------------- climbable structures (the kit)
  structures: [
    // Apartment tower A: 3 storeys, balconies south, roof access
    { kind: 'tower', x: -16, z: 6, w: 13, d: 10, floors: 3, fh: 3.2,
      door: 'E', stairSide: 'E',
      balconies: [{ floor: 1, side: 'N', w: 3.6 }, { floor: 2, side: 'N', w: 3.6 }] },
    // Apartment tower B: 3 storeys, balcony east, stair shaft west
    { kind: 'tower', x: 16, z: 6, w: 13, d: 10, floors: 3, fh: 3.2,
      door: 'W', stairSide: 'W',
      balconies: [{ floor: 1, side: 'E', w: 3.6 }, { floor: 3, side: 'E', w: 3.6 }] },
    // Corner mid-rise: 2 storeys over a shop row, stair + roof
    { kind: 'tower', x: -30, z: -44, w: 16, d: 12, floors: 2, fh: 3.4,
      door: 'E', stairSide: 'N',
      balconies: [{ floor: 1, side: 'E', w: 4.2 }] },
    // Shop row: long 1-storey retail with flat roof + external stair
    { kind: 'hall', x: 28, z: -44, w: 20, d: 9, fh: 3.4,
      doors: [{ side: 'N', at: 8, w: 2.4 }, { side: 'N', at: -8, w: 2.4 }],
      stairSide: 'W', stairAt: 1.0,
      partitions: [[24, -47.6, 24.4, -40.4, 2.8], [32, -47.6, 32.4, -40.4, 2.8]] },
    // Burnt small tower on Ruin Row: 2 storeys, collapsed-looking
    { kind: 'tower', x: 14, z: -58, w: 11, d: 9, floors: 2, fh: 3.1,
      door: 'N', stairSide: 'W' },
    // Sniper stair block overlooking Ember St: 2 storeys + roof
    { kind: 'tower', x: -42, z: -46, w: 12, d: 10, floors: 2, fh: 3.2,
      door: 'E', stairSide: 'W',
      balconies: [{ floor: 2, side: 'S', w: 3.8 }] }
  ],

  structureProps: [
    { x: -14.5, z: 4.2,  w: 1.6, h: 0.9, d: 1.0 },    // tower A lobby desk
    { x: -18,   z: 7.6,  w: 1.1, h: 1.1, d: 1.1 },
    { x: 17.5,  z: 4.4,  w: 1.4, h: 1.0, d: 1.2 },    // tower B lobby
    { x: -28,   z: -46,  w: 2.4, h: 1.0, d: 1.0, rotY: 0.2 },  // shop counter
    { x: -34,   z: -42,  w: 1.2, h: 1.2, d: 1.2 },
    { x: 26,    z: -44,  w: 1.8, h: 1.0, d: 1.0, rotY: 1.1 },  // shop shelves
    { x: 32,    z: -46,  w: 1.8, h: 1.0, d: 1.0, rotY: 1.1 },
    { x: 12.5,  z: -59,  w: 1.2, h: 1.1, d: 1.2 }     // ruin tower crate
  ],

  trees: [
    { file: 'maple.glb',       height: 5.0, position: [-48, 0, 8],   rotY: 0.6 },
    { file: 'maple.glb',       height: 4.4, position: [48, 0, 12],   rotY: 1.8 },
    { file: 'quiver_tree.glb', height: 4.0, position: [-8, 0, -44],  rotY: 0.9 },
    { file: 'maple.glb',       height: 4.8, position: [-36, 0, -36], rotY: 2.2 },
    { file: 'quiver_tree.glb', height: 4.2, position: [38, 0, -38],  rotY: 0.4 }
  ],

  props: {
    rustyBarrels: [
      { position: [-4.2, 0, 12],   rotY: 0.5,  upright: true },
      { position: [4.6, 0.3, -20], rotY: 1.2,  upright: false },
      { position: [-24, 0, -30],   rotY: 0.9,  upright: true },
      { position: [26, 0, -30],    rotY: 0.2,  upright: true },
      { position: [8, 0, -64],     rotY: 1.1,  upright: true },
      { position: [-36, 0, -70],   rotY: 0.7,  upright: true }
    ],
    plasticBarrel: { position: [-20.8, 0, -4], rotY: 0.8 },
    barrelCap:     { position: [20.6, 0.05, 10], rotY: 1.4 },
    ammoBoxes: [
      { position: [1.6, 0, 20],   rotY: 0.3,  scale: 1 },
      { position: [-2.6, 0, -30], rotY: 1.2,  scale: 1 },
      { position: [-46, 0, -2],   rotY: 0.8,  scale: 1 },
      { position: [46, 0, -6],    rotY: 1.6,  scale: 1 }
    ],
    gloves:  { size: 0.9,  position: [-13.4, 0, 2.4],  rotY: 1.1 },
    lantern: { size: 0.5,  position: [5.2, 5.2, -8],   rotY: 0.4 },
    bust:    { size: 0.62, position: [48, 0, 22],      rotY: 2.4 },
    rat:     { size: 0.5,  position: [-19.8, 0, -2.2], rotY: 0.7 },
    brickWalls: [
      { position: [-10, 0, 22],  rotY: 0.4 },
      { position: [30, 0, 24],   rotY: 1.2 },
      { position: [-52, 0, -40], rotY: 0.2 }
    ]
  },

  poles: [
    { position: [4.4, 0, 20],    rotY: -0.05 },
    { position: [4.4, 0, -8],    rotY: 0.03 },
    { position: [4.4, 0, -36],   rotY: -0.04 },
    { position: [-4.4, 0, 12],   rotY: 0.04 },
    { position: [-4.4, 0, -44],  rotY: -0.03 },
    { position: [-38, 0, 17.4],  rotY: 0.02 },
    { position: [38, 0, 17.4],   rotY: -0.03 },
    { position: [-38, 0, -24.4], rotY: 0.04 },
    { position: [38, 0, -24.4],  rotY: -0.02 }
  ],

  sandbagWalls: [
    { position: [-2.8, 0, 14] },
    { position: [24, 0, -38] },
    { position: [-20, 0, -28] }
  ],

  cableSpans: [
    { a: 0, b: 1, sag: 0.9,  y: 6.2, broken: false },
    { a: 1, b: 2, sag: 1.2,  y: 6.2, broken: true },
    { a: 3, b: 4, sag: 1.0,  y: 6.2, broken: false },
    { a: 5, b: 7, sag: 1.3,  y: 6.0, broken: true },
    { a: 6, b: 8, sag: 1.1,  y: 6.2, broken: false },
    { a: 2, b: 6, sag: 1.2,  y: 6.0, broken: true }
  ],

  fallenLog: { position: [-2.8, 0, -2], rotZ: 0.06, length: 7.8, radius: 0.4 },
  brokenSlabs: [
    { position: [-2.4, 0.02, -10],  rotY: 0.4,  rotZ: 0.10, size: [2.6, 0.16, 2.2] },
    { position: [2.2, 0.02, -40],   rotY: -0.3, rotZ: -0.08, size: [2.2, 0.14, 2.4] },
    { position: [0.6, 0.03, -68],   rotY: 0.9,  rotZ: 0.05, size: [3.0, 0.18, 2.6] },
    { position: [18.5, 0.02, 14],   rotY: 0.2,  rotZ: 0.07, size: [2.4, 0.15, 2.2] },
    { position: [-24.5, 0.02, -56], rotY: 1.1,  rotZ: 0.06, size: [2.6, 0.14, 2.4] },
    { position: [-40, 0.02, 24],    rotY: 0.6,  rotZ: 0.09, size: [2.2, 0.12, 2.0] }
  ],

  van:     { position: [-3.4, 0, 10],    rotY: 0.45, scale: 1.0 },
  ferrari: { position: [3.6, 0, -38],    rotY: 0.5,  roll: 0.05, burn: 1.0, ember: 0.9 },
  car:     { position: [3.8, 0, -6],     rotY: -2.7, scale: 1.0 },
  jeeps: [
    { position: [-4.4, 0, -30],   rotY: 0.3,  length: 4.7, burn: 0.4,  rust: 0.85, holes: 7 },
    { position: [-46, 0, 6],      rotY: -0.5, length: 4.7, burn: 0.9,  rust: 0.6,  holes: 8 },
    { position: [44, 0, -20],     rotY: 0.9,  length: 4.7, burn: 0.55, rust: 0.7,  holes: 6 },
    { position: [20, 0, -55],     rotY: 0.2,  length: 4.7, burn: 0.8,  rust: 0.65, holes: 7 }
  ],

  ammoPickups: {
    amount: 30,
    healAmount: 40,
    respawnDelay: 30,
    points: [
      { x: 2.4,   z: 22,    type: 'medkit', size: 0.5 },
      { x: -3.0,  z: -18,   type: 'medkit', size: 0.5 },
      { x: -30,   z: -38.4, type: 'medkit', size: 0.5 },
      { x: -2.6,  z: -64,   type: 'ammo',   size: 0.45 },
      { x: 46,    z: 4,     type: 'ammo',   size: 0.45 },
      { x: -48,   z: -20,   type: 'ammo',   size: 0.45 }
    ]
  },

  zombies: {
    capOverride: [11, 16, 21],
    waveScale: 1.35,
    horde: { every: 4, size: 12 },
    spawnPoints: [
      // streets
      [0, 32], [-3, 8], [3, -4], [0, -30], [-3, -66], [3, -86],
      [-36, 22], [36, 22], [-20, -30], [20, -30], [-38, -6], [38, -6],
      // alleys + plazas
      [-20.7, 0], [20.7, 6], [-50, 10], [50, 4], [-8, -80], [30, -80],
      [12, -56], [-26, -60]
    ],
    spawnTables: [
      { point: [-15, 6],     weight: 3, trigger: 16, minDist: 2.5, y: 0.12 },  // tower A ground
      { point: [-16, 5],     weight: 3, trigger: 14, minDist: 2.5, y: 3.2 },   // tower A fl2
      { point: [-16, 6],     weight: 2, trigger: 18, minDist: 2.5, y: 6.4 },   // tower A fl3
      { point: [-16, 6.4],   weight: 2, trigger: 18, minDist: 2.5, y: 9.6 },   // tower A roof
      { point: [16, 6],      weight: 3, trigger: 16, minDist: 2.5, y: 0.12 },  // tower B ground
      { point: [17, 7],      weight: 3, trigger: 14, minDist: 2.5, y: 3.2 },   // tower B fl2
      { point: [15, 6.6],    weight: 2, trigger: 18, minDist: 2.5, y: 9.6 },   // tower B roof
      { point: [-30, -44],   weight: 3, trigger: 16, minDist: 2.5, y: 0.12 },  // mid-rise ground
      { point: [-31, -43],   weight: 2, trigger: 16, minDist: 2.5, y: 3.4 },   // mid-rise fl2
      { point: [-30, -43.6], weight: 2, trigger: 18, minDist: 2.5, y: 6.8 },   // mid-rise roof
      { point: [28, -44],    weight: 2, trigger: 15, minDist: 2.5, y: 0.12 },  // shop row
      { point: [26, -44.6],  weight: 2, trigger: 18, minDist: 2.5, y: 3.4 },   // shop roof
      { point: [14, -58],    weight: 3, trigger: 16, minDist: 2.5, y: 0.12 },  // ruin tower
      { point: [14.6, -58],  weight: 2, trigger: 18, minDist: 2.5, y: 6.2 },   // ruin tower roof
      { point: [-42, -46],   weight: 3, trigger: 16, minDist: 2.5, y: 0.12 },  // sniper block
      { point: [-43, -45],   weight: 2, trigger: 18, minDist: 2.5, y: 6.4 },   // sniper roof
      // ambushes
      { point: [-6.2, 18],   weight: 2, trigger: 18, minDist: 6 },
      { point: [6.2, -30],   weight: 2, trigger: 18, minDist: 6 },
      { point: [-20.7, -8],  weight: 1.5, trigger: 16, minDist: 6 },
      { point: [20.7, -2],   weight: 1.5, trigger: 16, minDist: 6 },
      { point: [2, -90],     weight: 1, trigger: 999 }
    ]
  },

  // ------------------------------------------------- checkpoint props
  barricade: { position: [-2.8, 0, 14.6] },   // Granite Ave checkpoint
  rubbleSpots: [
    { x: -10, z: 20,  r: 2.6, count: 24 },
    { x: 12,  z: -26, r: 2.8, count: 28 },
    { x: -26, z: -54, r: 2.6, count: 22 },
    { x: 34,  z: -36, r: 2.4, count: 20 },
    { x: -40, z: -10, r: 2.6, count: 24 },
    { x: 22,  z: 10,  r: 2.2, count: 16 },
    { x: 6,   z: -84, r: 2.8, count: 24 },
    { x: -50, z: -70, r: 2.6, count: 22 },
    { x: 42,  z: -62, r: 2.4, count: 20 }
  ],
  scatteredBricks: 72,

  skyline: {
    roofscape: null,
    brokenTower: null,
    ring: { color: 0x6b503c, count: 50, hMin: 18, hVar: 34, wMin: 8, wVar: 14, seed: 552 },
    plumes: [
      { position: [-30, 10, -60], rate: 1.0 },
      { position: [16, 10, -70],  rate: 0.8 },
      { position: [50, 8, -84],   rate: 0.6 },
      { position: [-52, 8, 30],   rate: 0.4 }
    ]
  }
};

/** Granite-only dressing: burnt traffic lights, sand piles, barricades */
export function buildExtras(scene, shootables, obstacles = []) {
  restoreCompoundHeights();   // buildStructures() wiped the heights registry
  const g = new THREE.Group();

  const concMat = pbr(new THREE.MeshStandardMaterial({
    map: concreteTexture('#93897c', 95), roughness: 0.95
  }), 'wall', 2, 2);
  const metalMat = new THREE.MeshStandardMaterial({
    map: rustTexture('#4a443c', 96), roughness: 0.8, metalness: 0.35
  });

  const box = (w, h, d, x, y, z, mat, ry = 0, opts = {}) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    m.castShadow = opts.shadow !== false;
    m.receiveShadow = true;
    if (opts.shoot !== false) { m.userData.shootable = true; shootables.push(m); }
    g.add(m);
    return m;
  };

  // ---- fallen traffic lights at the Ember crossing
  const tl = (x, z, ry, lean) => {
    const pole = box(0.26, 5.6, 0.26, x, 2.8, z, metalMat, ry);
    pole.rotation.z = lean;
    box(2.6, 0.18, 0.18, x + Math.cos(ry) * 1.2, 5.4, z + Math.sin(ry) * 1.2, metalMat, ry, { shoot: false });
    const head = box(0.44, 1.3, 0.3, x + Math.cos(ry) * 2.3, 4.6, z + Math.sin(ry) * 2.3, metalMat, ry);
    head.rotation.z = lean;
    obstacles.push({ x, z, r: 0.45 });
  };
  tl(-5, 18, 0.4, 0.5);      // snapped, leaning hard
  tl(5, -30, 2.6, 0.12);
  tl(-36, -30, 1.2, 0.2);

  // ---- construction barricades across the lane links
  box(4.6, 0.18, 0.24, -18, 1.0, -4.7, metalMat, 0.06);
  box(0.18, 1.0, 0.24, -19.8, 0.5, -4.7, metalMat, 0);
  box(0.18, 1.0, 0.24, -16.2, 0.5, -4.7, metalMat, 0);
  obstacles.push({ x: -18, z: -4.7, r: 0.6, low: true });
  box(4.6, 0.18, 0.24, 24, 1.0, -4.7, metalMat, -0.05);
  box(0.18, 1.0, 0.24, 22.2, 0.5, -4.7, metalMat, 0);
  box(0.18, 1.0, 0.24, 25.8, 0.5, -4.7, metalMat, 0);
  obstacles.push({ x: 24, z: -4.7, r: 0.6, low: true });

  // ---- rubble heaps at the ruin mouths
  const heap = (x, z, s) => {
    const m = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), concMat);
    m.position.set(x, s * 0.5, z);
    m.rotation.set(0.4, 1.2, 0.2);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.shootable = true;
    g.add(m); shootables.push(m);
    obstacles.push({ x, z, r: s * 0.9 });
  };
  heap(-8, -36, 1.6); heap(-6, -38, 1.1); heap(9, -52, 1.5);
  heap(11, -54, 1.0); heap(-44, -60, 1.7); heap(48, -50, 1.4);

  // ---- bus shelter shell on Heights Blvd
  box(4.4, 0.16, 1.6, 12, 2.5, 22.5, metalMat, 0.08);   // roof
  box(0.16, 2.5, 1.5, 14.2, 1.25, 22.5, metalMat, 0);   // back wall
  box(0.16, 2.5, 0.16, 9.8, 1.25, 22.2, metalMat, 0);
  box(0.16, 2.5, 0.16, 9.8, 1.25, 23.3, metalMat, 0);
  obstacles.push({ x: 14.2, z: 22.5, r: 0.5 });

  // ---- burnt bin rows along Granite Ave
  const bin = (x, z) => {
    box(0.9, 1.15, 0.7, x, 0.57, z, metalMat, x * 0.13);
    obstacles.push({ x, z, r: 0.6 });
  };
  bin(4.6, 6); bin(-4.6, -12); bin(4.6, -46); bin(-4.2, 28);

  scene.add(g);
  g.traverse((o) => { o.userData.dynamic = false; });
  return g;
}

export const KEYS = ['glbBuildings', 'modkit', 'hmmwvSpots', 'mood', 'nav', 'districts', 'spawn', 'buildings', 'trees', 'props',
  'poles', 'cableSpans', 'sandbagWalls', 'fallenLog', 'brokenSlabs', 'van', 'ferrari', 'car',
  'jeeps', 'ammoPickups', 'zombies', 'skyline', 'containers', 'watchtowers',
  'groundTheme', 'structureStyle', 'structures', 'structureProps',
  'barricade', 'rubbleSpots', 'scatteredBricks'];
