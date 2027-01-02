/**
 * ZONE: FOUNDRY 9 — INDUSTRIAL DEATH ZONE (expansion zone 3).
 *
 * Sickly sodium-green night. Two big warehouses with mezzanine galleries,
 * a factory hall with an elevated catwalk ring, storage tanks, conveyor
 * runs and container stacks. The catwalks physically connect the
 * buildings at height — the horde climbs them too.
 */
import * as THREE from 'three';
import { pbr } from './pbr.js';
import { rustTexture, concreteTexture } from './textures.js';

export const LAYOUT = {
  // ------------------------------------------------------------- mood
  // sodium-green industrial night — dense fog, sickly glow
  // military convoy: drivable HMMWVs (read by hmmwv.js from CONFIG; spots scanned for clear road)
  hmmwvSpots: [
    { pos: [-27, 21], rotY: 0, name: 'ROAD PATROL' },
    { pos: [-9, -27], rotY: 1.57, name: 'SUPPLY RUN' }
  ],

  mood: {
    fogColor: 0x39443a,
    fogDensity: 0.019,
    skyTop: '#0c110c',
    skyMid: '#252e20',
    skyHorizon: '#46523a',
    hemiSky: 0x5d6d50,
    hemiGround: 0x181c14,
    hemiIntensity: 0.9,
    sunColor: 0xc9d68a,
    sunIntensity: 0.9,
    sunPosition: [-30, 34, 50],
    sunTarget: [10, 0, -30],
    exposure: 1.22,
    clearSky: true, cloudTint: 0.85, hazeWhite: 0.0, hazeA: 0.4, towerLit: 0.26,
    ambIntensity: 0.66, facadeFill: 1.05, hemiK: 1.0
  },

  groundTheme: 'industrial',
  structureStyle: 'industrial',

  // -------------------------------------------------------------- nav
  nav: {
    bounds: { x0: -74, z0: -98, x1: 74, z1: 40 },
    walk: [
      // broad industrial lanes + yard aprons (rhythm: wide docks, not streets)
      { x0: -9,    z0: -92,  x1: 9,    z1: 36 },     // Foundry Way (NS, wide)
      { x0: -64,   z0: 6,    x1: 64,   z1: 22 },     // Dock Haul Rd (EW)
      { x0: -64,   z0: -44,  x1: 64,   z1: -28 },    // Slag Rd (EW, wide)
      { x0: -64,   z0: -70,  x1: -10,  z1: -44 },    // tank yard west
      { x0: 10,    z0: -70,  x1: 64,   z1: -44 },    // container yard east
      { x0: -64,   z0: -92,  x1: 64,   z1: -70 },    // south rail yard
      { x0: -24,   z0: -28,  x1: 24,   z1: 6 },      // factory apron
      { x0: -64,   z0: -28,  x1: -24,  z1: 6 },      // west works
      { x0: 24,    z0: -28,  x1: 64,   z1: 6 },      // east works
      { x0: -64,   z0: 22,   x1: -10,  z1: 36 },     // dock offices yard
      { x0: 10,    z0: 22,   x1: 64,   z1: 36 }      // dispatch yard
    ],
    roads: [
      { x0: -9,  z0: -92, x1: 9,  z1: 36 },
      { x0: -64, z0: 6,   x1: 64, z1: 22 },
      { x0: -64, z0: -44, x1: 64, z1: -28 }
    ]
  },

  // --------------------------------------------------------- districts
  districts: [
    { name: 'FOUNDRY WAY',      x0: -9,   z0: -44,  x1: 9,    z1: 6 },
    { name: 'FACTORY APRON',    x0: -24,  z0: -28,  x1: 24,   z1: 6 },
    { name: 'TANK YARD WEST',   x0: -64,  z0: -70,  x1: -10,  z1: -44 },
    { name: 'CONTAINER YARD',   x0: 10,   z0: -70,  x1: 64,   z1: -44 },
    { name: 'SOUTH RAIL YARD',  x0: -64,  z0: -92,  x1: 64,   z1: -70 },
    { name: 'SLAG ROAD',        x0: -64,  z0: -44,  x1: 64,   z1: -28 },
    { name: 'DOCK OFFICES',     x0: -64,  z0: 22,   x1: 64,   z1: 36 },
    { name: 'FOUNDRY 9',        x0: -74,  z0: -98,  x1: 74,   z1: 40 }
  ],

  spawn: { position: [0, 26], yaw: 0, pitch: 0 },

  buildings: [],
  containers: [],
  watchtowers: [],

  // --------------------------------------- climbable structures (the kit)
  structures: [
    // Warehouse A: big shed, mezzanine gallery, straight flight
    { kind: 'hangar', x: -34, z: -56, w: 24, d: 15, fh: 7.0, mezY: 3.5, mezDepth: 4.4 },
    // Warehouse B: second shed across the yard
    { kind: 'hangar', x: 34, z: -56, w: 22, d: 14, fh: 6.6, mezY: 3.3, mezDepth: 4.0 },
    // Factory hall: mid-rise processing block + roof + side balcony
    { kind: 'tower', x: 0, z: -18, w: 20, d: 14, floors: 2, fh: 3.8,
      door: 'S', stairSide: 'E',
      balconies: [{ floor: 1, side: 'W', w: 4.4 }] },
    // Foundry office: 2-storey block at the docks
    { kind: 'tower', x: -44, z: 28, w: 13, d: 10, floors: 2, fh: 3.2,
      door: 'S', stairSide: 'E' },
    // Dispatch hall: 1-storey + external stair roof nest
    { kind: 'hall', x: 44, z: 28, w: 16, d: 9, fh: 3.3,
      doors: [{ side: 'S' }, { side: 'W', at: 5.6, w: 1.8 }],
      stairSide: 'W', stairAt: 1.0 },
    // THE CATWALK MAZE: elevated ring connecting factory ↔ warehouses
    { kind: 'catwalk', y: 3.9, w: 1.4,
      points: [[-8, -18], [-8, -28], [-22.6, -28]],
      stairs: [{ end: 0, dir: 'S' }] },
    { kind: 'catwalk', y: 3.9, w: 1.4,
      points: [[8, -18], [8, -28], [21.4, -28]],
      stairs: [{ end: 0, dir: 'S' }] },
    { kind: 'catwalk', y: 3.9, w: 1.4,
      points: [[-22.6, -28], [-22.6, -40], [-46.6, -40]],
      stairs: [{ end: 1, dir: 'S' }] },
    { kind: 'catwalk', y: 3.9, w: 1.4,
      points: [[21.4, -28], [21.4, -40], [45.6, -40]],
      stairs: [{ end: 1, dir: 'S' }] }
  ],

  structureProps: [
    { x: -38, z: -62, w: 2.6, h: 1.2, d: 1.3, metal: true },   // warehouse A bench
    { x: -30, z: -60, w: 1.3, h: 1.2, d: 1.3, metal: true },
    { x: 30,  z: -60, w: 2.4, h: 1.1, d: 1.3, metal: true },   // warehouse B
    { x: 4,   z: -20, w: 2.6, h: 1.4, d: 1.6, metal: true },   // factory machines
    { x: -5,  z: -14, w: 2.2, h: 1.6, d: 1.6, metal: true },
    { x: 6,   z: -12, w: 1.6, h: 1.1, d: 1.4, metal: true },
    { x: -44, z: 26,  w: 1.4, h: 1.0, d: 1.2 },                // office desk
    { x: 44,  z: 26,  w: 2.0, h: 1.0, d: 1.1, rotY: 0.3 }
  ],

  trees: [],   // dead industrial zone: nothing grows here
  envveg: { grass: 340, bush: 16, oak: 0, scrub: 3 },   // overgrown weeds: GLB grass + bush scatter (no canopy)

  // war-torn industrial yard: modern factory shell + damaged ModKit compound
  glbBuildings: [
    { file: 'buildings/factory_modern.glb', x: 14, z: -58, rotY: 0, len: 22.5 },
  ],
  modkit: [{ x: -58, z: -52, rotY: 0, w: 24, d: 20, damaged: true, seed: 4471 }],

  props: {
    rustyBarrels: [
      { position: [-6.8, 0, 10],   rotY: 0.5,  upright: true },
      { position: [6.6, 0.3, -34], rotY: 1.2,  upright: false },
      { position: [-26, 0, -46],   rotY: 0.9,  upright: true },
      { position: [28, 0, -46],    rotY: 0.2,  upright: true },
      { position: [-58, 0, -80],   rotY: 1.1,  upright: true },
      { position: [58, 0, -76],    rotY: 0.7,  upright: true }
    ],
    plasticBarrel: { position: [-10.6, 0, -20], rotY: 0.8 },
    barrelCap:     { position: [12, 0.05, 2],   rotY: 1.4 },
    ammoBoxes: [
      { position: [2.2, 0, 18],   rotY: 0.3,  scale: 1 },
      { position: [-2.8, 0, -50], rotY: 1.2,  scale: 1 },
      { position: [-50, 0, -10],  rotY: 0.8,  scale: 1 },
      { position: [52, 0, 10],    rotY: 1.6,  scale: 1 }
    ],
    gloves:  { size: 0.9,  position: [-8.4, 0, -56.4], rotY: 1.1 },
    lantern: { size: 0.5,  position: [8.2, 5.6, -14],  rotY: 0.4 },
    bust:    { size: 0.62, position: [-52, 0, 30],     rotY: 2.4 },
    rat:     { size: 0.5,  position: [10.4, 0, -72.2], rotY: 0.7 },
    brickWalls: [
      { position: [-16, 0, 30],  rotY: 0.4 },
      { position: [20, 0, 32],   rotY: 1.2 },
      { position: [-60, 0, -50], rotY: 0.2 }
    ]
  },

  poles: [
    { position: [8.4, 0, 16],    rotY: -0.04 },
    { position: [8.4, 0, -20],   rotY: 0.03 },
    { position: [8.4, 0, -56],   rotY: -0.05 },
    { position: [-8.4, 0, -6],   rotY: 0.04 },
    { position: [-8.4, 0, -66],  rotY: -0.03 },
    { position: [-30, 0, 5.4],   rotY: 0.02 },
    { position: [30, 0, 5.4],    rotY: -0.04 },
    { position: [-30, 0, -27.4], rotY: 0.03 },
    { position: [30, 0, -27.4],  rotY: -0.02 },
    { position: [0, 0, -70.4],   rotY: 0.01 }
  ],

  sandbagWalls: [
    { position: [-4.4, 0, 12] },
    { position: [-22, 0, -48] },
    { position: [24, 0, -50] }
  ],

  cableSpans: [
    { a: 0, b: 1, sag: 0.9,  y: 6.6, broken: false },
    { a: 1, b: 2, sag: 1.2,  y: 6.6, broken: true },
    { a: 3, b: 4, sag: 1.1,  y: 6.6, broken: false },
    { a: 5, b: 6, sag: 1.3,  y: 6.4, broken: true },
    { a: 6, b: 7, sag: 1.2,  y: 6.4, broken: false },
    { a: 7, b: 8, sag: 1.4,  y: 6.4, broken: true },
    { a: 2, b: 9, sag: 1.3,  y: 6.6, broken: false }
  ],

  fallenLog: { position: [-18, 0, -80], rotZ: 0.05, length: 7.0, radius: 0.38 },
  brokenSlabs: [
    { position: [-3.2, 0.02, -8],   rotY: 0.4,  rotZ: 0.10, size: [2.8, 0.18, 2.4] },
    { position: [3.4, 0.02, -62],   rotY: -0.3, rotZ: -0.08, size: [2.4, 0.14, 2.6] },
    { position: [-14, 0.03, -74],   rotY: 0.9,  rotZ: 0.05, size: [3.0, 0.18, 2.6] },
    { position: [40, 0.02, -36],    rotY: 0.2,  rotZ: 0.07, size: [2.4, 0.15, 2.2] },
    { position: [-44, 0.02, 14],    rotY: 1.1,  rotZ: 0.06, size: [2.6, 0.14, 2.4] },
    { position: [56, 0.02, 28],     rotY: 0.6,  rotZ: 0.09, size: [2.2, 0.12, 2.0] }
  ],

  van:     { position: [-5.6, 0, -46],   rotY: 0.55, scale: 1.0 },
  ferrari: { position: [5.4, 0, -16],    rotY: 0.5,  roll: 0.05, burn: 1.0, ember: 0.9 },
  car:     { position: [3.8, 0, 10],     rotY: -2.6, scale: 1.0 },
  jeeps: [
    { position: [-4.6, 0, 20],    rotY: 0.2,  length: 4.7, burn: 0.35, rust: 0.85, holes: 6 },
    { position: [-52, 0, -6],     rotY: -0.5, length: 4.7, burn: 0.9,  rust: 0.6,  holes: 8 },
    { position: [52, 0, -50],     rotY: 0.9,  length: 4.7, burn: 0.55, rust: 0.7,  holes: 6 },
    { position: [0, 0, -80],      rotY: 1.5,  length: 4.7, burn: 0.75, rust: 0.7,  holes: 7 }
  ],

  ammoPickups: {
    amount: 30,
    healAmount: 40,
    respawnDelay: 30,
    points: [
      { x: 3.0,   z: 22,    type: 'medkit', size: 0.5 },
      { x: -3.4,  z: -36,   type: 'medkit', size: 0.5 },
      { x: -34,   z: -49.4, type: 'medkit', size: 0.5 },
      { x: 3.0,   z: -76,   type: 'ammo',   size: 0.45 },
      { x: 44,    z: 0,     type: 'ammo',   size: 0.45 },
      { x: -48,   z: -58,   type: 'ammo',   size: 0.45 }
    ]
  },

  zombies: {
    capOverride: [12, 17, 22],
    waveScale: 1.45,
    horde: { every: 3, size: 13 },   // still the death zone, but fair
    spawnPoints: [
      // lanes
      [0, 32], [-4, 4], [4, -12], [-4, -34], [4, -60], [0, -84],
      [-24, 0], [24, 2], [-40, -20], [40, -20], [-56, -20], [56, -20],
      // yards
      [-40, -66], [40, -66], [-58, -84], [58, -84], [-20, -90], [20, -90],
      [-50, 16], [50, 16], [-58, 30], [58, 30]
    ],
    spawnTables: [
      { point: [-34, -58],   weight: 3, trigger: 16, minDist: 2.5, y: 0.12 },  // warehouse A floor
      { point: [-36, -60],   weight: 3, trigger: 14, minDist: 2.5, y: 3.5 },   // warehouse A mezz
      { point: [34, -57],    weight: 3, trigger: 16, minDist: 2.5, y: 0.12 },  // warehouse B floor
      { point: [35, -58],    weight: 3, trigger: 14, minDist: 2.5, y: 3.3 },   // warehouse B mezz
      { point: [2, -18],     weight: 3, trigger: 16, minDist: 2.5, y: 0.12 },  // factory ground
      { point: [2, -17],     weight: 3, trigger: 14, minDist: 2.5, y: 3.8 },   // factory floor 2
      { point: [-3, -16.4],  weight: 2, trigger: 18, minDist: 2.5, y: 7.6 },   // factory roof
      { point: [-44, 28],    weight: 2, trigger: 16, minDist: 2.5, y: 0.12 },  // office ground
      { point: [-44.6, 28],  weight: 2, trigger: 18, minDist: 2.5, y: 6.4 },   // office roof
      { point: [44, 28],     weight: 2, trigger: 15, minDist: 2.5, y: 0.12 },  // dispatch hall
      { point: [44, 28.4],   weight: 2, trigger: 18, minDist: 2.5, y: 3.3 },   // dispatch roof
      { point: [-22.6, -28], weight: 2, trigger: 22, minDist: 2,   y: 3.9 },   // catwalk west
      { point: [21.4, -28],  weight: 2, trigger: 22, minDist: 2,   y: 3.9 },   // catwalk east
      { point: [-33.6, -40], weight: 2, trigger: 22, minDist: 2,   y: 3.9 },   // catwalk span W
      { point: [33.4, -40],  weight: 2, trigger: 22, minDist: 2,   y: 3.9 },   // catwalk span E
      // ambushes
      { point: [-6.4, 14],   weight: 2, trigger: 18, minDist: 6 },
      { point: [6.4, -30],   weight: 2, trigger: 18, minDist: 6 },
      { point: [-20, -52],   weight: 2, trigger: 18, minDist: 6 },
      { point: [22, -54],    weight: 2, trigger: 18, minDist: 6 },
      { point: [0, -92],     weight: 1, trigger: 999 }
    ]
  },

  // ------------------------------------------------- checkpoint props
  barricade: { position: [-4.6, 0, 12.6] },   // Foundry Way checkpoint
  rubbleSpots: [
    { x: -12, z: 18,  r: 2.6, count: 22 },
    { x: 14,  z: -30, r: 2.8, count: 26 },
    { x: -30, z: -62, r: 2.6, count: 24 },
    { x: 36,  z: -34, r: 2.4, count: 20 },
    { x: -44, z: -14, r: 2.6, count: 22 },
    { x: 20,  z: 14,  r: 2.2, count: 16 },
    { x: 6,   z: -88, r: 2.8, count: 24 },
    { x: -52, z: -76, r: 2.6, count: 22 },
    { x: 48,  z: -72, r: 2.4, count: 20 }
  ],
  scatteredBricks: 28,

  skyline: {
    roofscape: null,
    brokenTower: null,
    ring: { color: 0x3d453a, count: 36, hMin: 12, hVar: 20, wMin: 12, wVar: 16, seed: 913 },
    plumes: [
      { position: [-34, 9, -66], rate: 1.0 },    // warehouse vent smoke
      { position: [0, 10, -12],  rate: 0.9 },    // factory stack
      { position: [52, 8, -62],  rate: 0.6 },
      { position: [-58, 6, -88], rate: 0.5 }
    ]
  }
};

/**
 * Foundry-only dressing: storage tanks, conveyor runs, container stacks,
 * sodium floodlights, rail sleepers, oil floods.
 */
import { restoreCompoundHeights } from './modkit.js';

export function buildExtras(scene, shootables, obstacles = []) {
  // the ModKit compound registered walkable surfaces inside buildWorld, but
  // buildStructures' resetHeights() wiped them — re-register (breakwater pattern)
  restoreCompoundHeights();
  const g = new THREE.Group();

  const concMat = pbr(new THREE.MeshStandardMaterial({
    map: concreteTexture('#6d6a62', 97), roughness: 0.96
  }), 'wall', 2, 2);
  const metalMat = new THREE.MeshStandardMaterial({
    map: rustTexture('#845430', 98), roughness: 0.8, metalness: 0.35
  });
  const darkMetal = new THREE.MeshStandardMaterial({
    map: rustTexture('#3f382f', 99), roughness: 0.85, metalness: 0.4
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

  // ---- storage tank farm (west tank yard): 4 big tanks + pipes
  const tank = (x, z, r = 3.6) => {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 7.5, 16), metalMat);
    c.position.set(x, 3.75, z);
    c.castShadow = true; c.receiveShadow = true;
    c.userData.shootable = true;
    g.add(c); shootables.push(c);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.12, r + 0.12, 0.35, 16), darkMetal);
    cap.position.set(x, 7.7, z);
    g.add(cap);
    // surrounding pipe ring stubs
    box(0.5, 1.4, 0.5, x + r + 0.5, 0.7, z, darkMetal, 0, { shoot: false });
    obstacles.push({ x, z, r: r + 0.6 });
  };
  tank(-52, -58); tank(-44, -58); tank(-52, -66); tank(-42, -66, 2.8);
  // pipe run between tanks
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 12, 8), darkMetal);
  pipe.rotation.z = Math.PI / 2;
  pipe.position.set(-47, 0.6, -61.5);
  pipe.castShadow = true;
  g.add(pipe);

  // ---- conveyor runs (east yard): belt frames on legs
  const conveyor = (x, z, len, ry) => {
    box(len, 0.5, 1.4, x, 1.5, z, darkMetal, ry);
    const n = Math.max(2, Math.round(len / 3.4));
    for (let i = 0; i <= n; i++) {
      const t = (i / n - 0.5) * len;
      box(0.24, 1.4, 0.24, x + Math.cos(ry) * t, 0.7, z - Math.sin(ry) * t, darkMetal, 0, { shoot: false });
    }
    obstacles.push({ x, z, r: len * 0.18 + 0.8 });
  };
  conveyor(38, -74, 11, 0.12);
  conveyor(50, -78, 9, -0.2);
  conveyor(24, -80, 10, 0.05);

  // ---- container stacks (container yard east)
  const cont = (x, z, ry, stacked = false) => {
    const m = box(6.1, 2.6, 2.44, x, stacked ? 3.9 : 1.3, z, metalMat, ry);
    if (stacked) {
      const l2 = box(6.1, 2.6, 2.44, x + 0.15, 1.3, z + 0.1, darkMetal, ry + 0.03);
      l2.receiveShadow = true;
    }
    obstacles.push({ x, z, r: 3.4 });
    return m;
  };
  cont(20, -52, 0.08); cont(28, -52, 0.05); cont(28.4, -52.2, 0.02, true);
  cont(44, -56, -0.06); cont(52, -58, 0.1); cont(52.2, -57.8, 0.07, true);

  // ---- rail sleepers across the south rail yard
  for (let i = 0; i < 14; i++) {
    box(2.4, 0.14, 0.5, -60 + i * 9, 0.08, -82 + (i % 2) * 2.2, darkMetal, 0.02 * (i % 3), { shoot: false });
  }
  // rails (two long bars)
  box(120, 0.16, 0.14, 0, 0.1, -81.2, metalMat, 0, { shoot: false });
  box(120, 0.16, 0.14, 0, 0.1, -79.2, metalMat, 0, { shoot: false });

  // ---- sodium floodlights (the zone's signature glow) — 3 lights
  const flood = (x, z) => {
    box(0.36, 8.4, 0.36, x, 4.2, z, darkMetal, 0);
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xd8ffa8, emissive: 0xb8e878, emissiveIntensity: 1.5
    });
    const head = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.6, 0.34), headMat);
    head.position.set(x, 8.1, z + 0.24);
    g.add(head);
    const pl = new THREE.PointLight(0xc8e880, 1.0, 24, 2);
    pl.position.set(x, 7.7, z + 0.7);
    g.add(pl);
    obstacles.push({ x, z, r: 0.5 });
  };
  flood(-9.6, -50); flood(9.6, -50); flood(0, 4);

  // ---- factory chimney landmark (tall, shootable)
  const chim = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.2, 24, 12), concMat);
  chim.position.set(-22, 12, -10);
  chim.castShadow = true;
  chim.userData.shootable = true;
  g.add(chim); shootables.push(chim);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 0.6, 12), darkMetal);
  cap.position.set(-22, 24.3, -10);
  g.add(cap);
  obstacles.push({ x: -22, z: -10, r: 2.4 });

  // ---- oil/flood decals
  const oilMat = new THREE.MeshBasicMaterial({
    color: 0x0e0f0c, transparent: true, opacity: 0.55, depthWrite: false
  });
  const decal = (x, z, w, h, ry) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), oilMat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = ry;
    m.position.set(x, 0.013, z);
    g.add(m);
  };
  decal(-47, -61.5, 12, 6, 0.3);
  decal(0, -12, 10, 7, 0.9);
  decal(38, -74, 9, 5, 0.1);
  decal(-5.6, -46, 7, 5, 1.2);

  scene.add(g);
  g.traverse((o) => { o.userData.dynamic = false; });
  return g;
}

export const KEYS = ['hmmwvSpots', 'mood', 'nav', 'districts', 'spawn', 'buildings', 'trees', 'props',
  'poles', 'cableSpans', 'sandbagWalls', 'fallenLog', 'brokenSlabs', 'van', 'ferrari', 'car',
  'jeeps', 'ammoPickups', 'zombies', 'skyline', 'containers', 'watchtowers',
  'groundTheme', 'structureStyle', 'structures', 'structureProps',
  'barricade', 'rubbleSpots', 'scatteredBricks', 'envveg', 'glbBuildings', 'modkit'];
