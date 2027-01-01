/**
 * ZONE: IRONCAST — ABANDONED MILITARY BASE (expansion zone 1).
 *
 * Cold-dawn military compound: parade ground, multi-storey HQ with roof
 * access, barracks halls with external stairs to their roofs, an armory
 * bunker, a vehicle hangar with a mezzanine gallery, and climbable sniper
 * watchtowers. Data-driven: same CONFIG schema as the other zones, plus
 * CONFIG.structures → structures.js raises the real, climbable buildings.
 *
 * Budget: statics batched by merge.js, generated textures only, GLBs
 * reused from public/models, 2 point lights max.
 */
import * as THREE from 'three';
import { pbr } from './pbr.js';
import { rustTexture, concreteTexture, scorchTexture } from './textures.js';

export const LAYOUT = {
  // industrial factory shell (Mint CC0) on the west motor-pool apron
  glbBuildings: [
    { file: 'buildings/factory_industrial.glb', x: -58, z: -32, rotY: 0, len: 22.5 },
  ],
  // ------------------------------------------------------------- mood
  // freezing blue dawn — nothing like sector 7's warm dusk or Ashford's
  // sickly green haze
  // base convoy: motor pool + north apron, plus the burnt-out depot wreck
  hmmwvSpots: [
    { pos: [-24, -36], rotY: 1.35, name: 'MOTOR POOL' },
    { pos: [26, -66], rotY: 0.2, name: 'NORTH APRON' },
    { pos: [-40, -62], rotY: 2.6, name: 'DEPOT WRECK', wreck: true }
  ],

  mood: {
    fogColor: 0x5d7186,
    fogDensity: 0.012,
    skyTop: '#141c26',
    skyMid: '#2e3d4c',
    skyHorizon: '#556b7e',
    hemiSky: 0x7b94ac,
    hemiGround: 0x272c36,
    hemiIntensity: 0.95,
    sunColor: 0xe8f0fa,
    sunIntensity: 1.7,
    sunPosition: [42, 40, -58],
    sunTarget: [0, 0, -10],
    exposure: 0.93,
    clearSky: true, cloudTint: 0.85, hazeWhite: 0.0, hazeA: 0.4, towerLit: 0.3,
    ambIntensity: 0.5, facadeFill: 1.0, hemiK: 1.0
  },

  groundTheme: 'military',
  structureStyle: 'military',

  // -------------------------------------------------------------- nav
  nav: {
    bounds: { x0: -74, z0: -98, x1: 74, z1: 40 },
    walk: [
      // main gate artery (NS) + cross service road (EW)
      { x0: -7,    z0: -92,  x1: 7,    z1: 36 },     // Ironcast Ave
      { x0: -62,   z0: -26,  x1: 62,   z1: -12 },    // Service Rd (EW)
      { x0: -62,   z0: 8,    x1: 62,   z1: 20 },     // North Rd (EW)
      // parade ground + compounds (open aprons)
      { x0: -62,   z0: -12,  x1: 62,   z1: 8 },      // parade ground
      { x0: -12,   z0: 20,   x1: 12,   z1: 36 },     // gate checkpoint
      { x0: 8,     z0: -56,  x1: 62,   z1: -26 },    // east training yard
      { x0: -62,   z0: -56,  x1: -8,   z1: -26 },    // motor pool yard
      { x0: -8,    z0: -92,  x1: 62,   z1: -56 },    // north apron
      { x0: -62,   z0: 20,   x1: -12,  z1: 36 },     // west motor lines
      { x0: 12,    z0: 20,   x1: 62,   z1: 36 },     // east motor lines
      { x0: -62,   z0: -92,  x1: -8,   z1: -56 }     // fuel depot yard
    ],
    roads: [
      { x0: -7,  z0: -92, x1: 7,  z1: 36 },
      { x0: -62, z0: -26, x1: 62, z1: -12 },
      { x0: -62, z0: 8,   x1: 62, z1: 20 }
    ]
  },

  // --------------------------------------------------------- districts
  districts: [
    { name: 'GATE CHECKPOINT',  x0: -12,  z0: 20,   x1: 12,   z1: 36 },
    { name: 'PARADE GROUND',    x0: -62,  z0: -12,  x1: 62,   z1: 8 },
    { name: 'HQ COMPOUND',      x0: 8,    z0: -26,  x1: 30,   z1: -12 },
    { name: 'MOTOR POOL',       x0: -62,  z0: -56,  x1: -8,   z1: -26 },
    { name: 'FUEL DEPOT',       x0: -62,  z0: -92,  x1: -8,   z1: -56 },
    { name: 'NORTH APRON',      x0: -8,   z0: -92,  x1: 62,   z1: -56 },
    { name: 'TRAINING YARD',    x0: 8,    z0: -56,  x1: 62,   z1: -26 },
    { name: 'IRONCAST BASE',    x0: -74,  z0: -98,  x1: 74,   z1: 40 }
  ],

  spawn: { position: [0, 26], yaw: 0, pitch: 0 },

  // no procedural brick blocks here — the base is built from structures.js
  buildings: [],
  containers: [],
  watchtowers: [],   // sector-7 wooden towers off; climbable ones below

  // --------------------------------------- climbable structures (the kit)
  structures: [
    // HQ: 2-storey command post, stair shaft, roof access + west balcony
    { kind: 'tower', x: 18, z: -20, w: 14, d: 10, floors: 2, fh: 3.2,
      door: 'S', stairSide: 'E',
      balconies: [{ floor: 1, side: 'W', w: 3.8 }] },
    // barracks A: long hall, windows, external stair to its roof
    { kind: 'hall', x: -30, z: -14, w: 18, d: 9, fh: 3.3,
      doors: [{ side: 'S' }, { side: 'E', at: 6.2, w: 1.8 }],
      stairSide: 'E', stairAt: 1.2,
      partitions: [[-34, -17.6, -33.6, -10.4, 2.6], [-27, -17.6, -26.6, -10.4, 2.6]] },
    // barracks B: twin hall across the parade ground
    { kind: 'hall', x: -30, z: 6, w: 18, d: 9, fh: 3.3,
      doors: [{ side: 'S' }, { side: 'E', at: 6.2, w: 1.8 }],
      stairSide: 'E', stairAt: 1.2,
      partitions: [[-34, 2.4, -33.6, 9.6, 2.6], [-27, 2.4, -26.6, 9.6, 2.6]] },
    // armory bunker: low, thick roof, external steel stair
    { kind: 'bunker', x: 16, z: 10, w: 10, d: 8, fh: 2.8,
      stairSide: 'W', stairAt: 1.0 },
    // vehicle hangar: tall shed + mezzanine gallery + straight flight
    { kind: 'hangar', x: -14, z: -44, w: 22, d: 14, fh: 6.8, mezY: 3.4, mezDepth: 4.2 },
    // sniper watchtowers (fully climbable ramps + decks)
    { kind: 'watchtower', x: 40, z: -40, h: 5.4, size: 3.2, stairDir: 'S' },
    { kind: 'watchtower', x: -52, z: 24, h: 5.4, size: 3.2, stairDir: 'N' }
  ],

  // crates, racks and machine blocks with collision
  structureProps: [
    { x: 14.5, z: -22.5, w: 1.2, h: 1.1, d: 1.2 },   // HQ radio crates
    { x: 21.5, z: -17.4, w: 2.2, h: 0.9, d: 1.0, rotY: 0.2 },
    { x: -34,  z: -12.4, w: 1.4, h: 1.2, d: 1.4 },   // barracks footlockers
    { x: -26,  z: 9.4,   w: 1.4, h: 1.2, d: 1.4 },
    { x: 14,   z: 8.2,   w: 1.8, h: 1.0, d: 1.1, metal: true },  // armory racks
    { x: 18.4, z: 8.0,   w: 1.8, h: 1.0, d: 1.1, metal: true },
    { x: -12,  z: -44,   w: 2.6, h: 1.3, d: 1.4, metal: true },  // hangar workbench
    { x: -20,  z: -42,   w: 1.2, h: 1.1, d: 1.2 },
    // MLRS emplacement: launcher resupply crates + guarding cache
    { x: 24.4, z: -66.5, w: 1.9, h: 1.0, d: 1.1, metal: true },
    { x: 16.2, z: -65.8, w: 1.4, h: 1.1, d: 1.2 },
    { x: 23.6, z: -74.2, w: 1.9, h: 0.9, d: 1.1, metal: true },
    // M07 medic corner: squad kit inside the west barracks
    { x: -27.2, z: -12.2, w: 1.2, h: 1.0, d: 1.1 }
  ],

  // --------------------------------------------------- overgrowth / trees
  // a few dead trees struggling through the cracked aprons
  trees: [
    { file: 'quiver_tree.glb', height: 4.4, position: [-38, 0, -2],  rotY: 0.8 },
    { file: 'quiver_tree.glb', height: 3.9, position: [34, 0, 14],   rotY: 2.0 },
    { file: 'quiver_tree.glb', height: 4.8, position: [8, 0, -52],   rotY: 1.2 },
    { file: 'quiver_tree.glb', height: 4.1, position: [-46, 0, -66], rotY: 0.3 },
    { file: 'quiver_tree.glb', height: 4.5, position: [56, 0, -30],  rotY: 1.7 }
  ],

  // --------------------------------------------------------- props (data)
  props: {
    rustyBarrels: [
      { position: [-4.8, 0, 14],  rotY: 0.5,  upright: true },
      { position: [5.2, 0.3, -18], rotY: 1.2, upright: false },
      { position: [-22, 0, -36],  rotY: 0.9,  upright: true },
      { position: [30, 0, -30],   rotY: 0.2,  upright: true },
      { position: [-44, 0, -70],  rotY: 1.1,  upright: true },
      { position: [44, 0, -22],   rotY: 0.7,  upright: true }
    ],
    plasticBarrel: { position: [10.5, 0, -16.5], rotY: 0.8 },
    barrelCap:     { position: [-16, 0.05, 12],  rotY: 1.4 },
    ammoBoxes: [
      { position: [1.8, 0, 20],   rotY: 0.3,  scale: 1 },
      { position: [-2.4, 0, -22], rotY: 1.2,  scale: 1 },
      { position: [-11, 0, -40],  rotY: 0.8,  scale: 1 },
      { position: [12.6, 0, 7.6], rotY: 1.6,  scale: 1 }
    ],
    // sector-7 storytellers relocated so the base tells its own story
    gloves:  { size: 0.9,  position: [10.6, 0, -14.2], rotY: 1.1 },
    lantern: { size: 0.5,  position: [-6.6, 5.4, -40], rotY: 0.4 },
    bust:    { size: 0.62, position: [24, 0, 16],      rotY: 2.4 },
    rat:     { size: 0.5,  position: [-13.6, 0, -37.2], rotY: 0.7 },
    brickWalls: [
      { position: [-20, 0, 22],  rotY: 0.4 },
      { position: [36, 0, -26],  rotY: 1.2 },
      { position: [-56, 0, -30], rotY: 0.2 }
    ]
  },

  // ----------------------------------------------------- street furniture
  // floodlight poles line the artery; chain-link runs between them
  poles: [
    { position: [6.8, 0, 22],   rotY: -0.04 },
    { position: [6.8, 0, -4],   rotY: 0.03 },
    { position: [6.8, 0, -30],  rotY: -0.05 },
    { position: [-6.8, 0, 10],  rotY: 0.04 },
    { position: [-6.8, 0, -46], rotY: -0.03 },
    { position: [26, 0, -25.4], rotY: 0.02 },
    { position: [-26, 0, -25.4], rotY: -0.04 },
    { position: [-26, 0, 19.4], rotY: 0.03 },
    { position: [26, 0, 19.4],  rotY: -0.02 }
  ],

  sandbagWalls: [
    { position: [-3.2, 0, 8] },      // gate inner checkpoint
    { position: [3.4, 0, -30] },     // HQ sandbag line
    { position: [-12, 0, -36.4] },   // hangar front barricade
    { position: [15.2, 0, -74.6] },  // MLRS emplacement guard line
    { position: [24.8, 0, -74.6] },  // MLRS emplacement guard line (east)
    { position: [-30.4, 0, -9.2] }   // west barracks front (M07 rescue)
  ],

  cableSpans: [
    { a: 0, b: 1, sag: 0.9,  y: 6.4, broken: false },
    { a: 1, b: 2, sag: 1.15, y: 6.4, broken: true },
    { a: 3, b: 4, sag: 1.0,  y: 6.4, broken: false },
    { a: 5, b: 7, sag: 1.3,  y: 6.4, broken: true },
    { a: 6, b: 8, sag: 1.1,  y: 6.4, broken: false },
    { a: 2, b: 5, sag: 1.2,  y: 6.2, broken: false }
  ],

  fallenLog: { position: [-52, 0, -22], rotZ: 0.05, length: 7.4, radius: 0.4 },
  brokenSlabs: [
    { position: [-2.6, 0.02, -6],   rotY: 0.4,  rotZ: 0.10, size: [2.8, 0.18, 2.4] },
    { position: [2.4, 0.02, -24],   rotY: -0.3, rotZ: -0.08, size: [2.2, 0.14, 2.6] },
    { position: [-9, 0.03, -50],    rotY: 0.9,  rotZ: 0.05, size: [3.0, 0.18, 2.6] },
    { position: [22, 0.02, -34],    rotY: 0.2,  rotZ: 0.07, size: [2.4, 0.15, 2.2] },
    { position: [-40, 0.02, 14],    rotY: 1.1,  rotZ: 0.06, size: [2.6, 0.14, 2.4] },
    { position: [12, 0.02, 28],     rotY: 0.6,  rotZ: 0.09, size: [2.2, 0.12, 2.0] }
  ],

  // ------------------------------------------------------------- vehicles
  van:     { position: [-9, 0, -40],     rotY: 0.5,  scale: 1.0 },   // motor pool
  ferrari: { position: [10.8, 0, -12.6], rotY: 0.7,  roll: 0.06, burn: 1.0, ember: 0.9 },  // HQ wreck
  car:     { position: [3.8, 0, 16],     rotY: -2.5, scale: 1.0 },   // gate
  jeeps: [
    { position: [-4.6, 0, 24],    rotY: 0.15, length: 4.7, burn: 0.3,  rust: 0.8,  holes: 6 },  // gate line
    { position: [-4.4, 0, 28.6],  rotY: -0.1, length: 4.7, burn: 0.5,  rust: 0.75, holes: 7 },
    { position: [-20, 0, -32],    rotY: 1.35, length: 4.7, burn: 0.85, rust: 0.6,  holes: 8 },  // motor pool
    { position: [-8.6, 0, -48],   rotY: 0.1,  length: 4.7, burn: 0.4,  rust: 0.8,  holes: 5 },
    { position: [34, 0, -44],     rotY: -0.6, length: 4.7, burn: 0.6,  rust: 0.7,  holes: 6 }   // training yard
  ],

  // ----------------------------------------------------------- pickups
  ammoPickups: {
    amount: 30,
    healAmount: 40,
    respawnDelay: 30,
    points: [
      { x: 2.6,   z: 22,    type: 'medkit', size: 0.5 },
      { x: -3.4,  z: -14,   type: 'medkit', size: 0.5 },
      { x: 15,    z: -13.4, type: 'medkit', size: 0.5 },
      { x: -2.6,  z: -60,   type: 'ammo',   size: 0.45 },
      { x: 44,    z: -34,   type: 'ammo',   size: 0.45 },
      { x: -48,   z: 0,     type: 'ammo',   size: 0.45 }
    ]
  },

  // ------------------------------------------------- zombie outbreak
  zombies: {
    // the base runs bigger hordes than the city zones
    capOverride: [10, 15, 20],
    waveScale: 1.3,
    horde: { every: 4, size: 10 },
    spawnPoints: [
      // gate + artery
      [0, 32], [-4, 12], [4, 2], [0, -18], [-3, -60], [4, -84],
      // parade + compounds
      [-24, 0], [26, 2], [40, -16], [-40, -20], [12, -30], [-12, -14],
      // yards
      [-48, -40], [30, -52], [54, -10], [-58, -78], [20, -88], [-30, 28],
      // motor lines
      [-44, 26], [44, 30], [56, 24], [-56, 30]
    ],
    // interior + elevated tables: rooms, roofs, mezzanine, sniper decks.
    // y = foot height on the registered surface (must match structures.js)
    spawnTables: [
      { point: [15, -21],    weight: 3, trigger: 16, minDist: 2.5, y: 0.12 },  // HQ ground
      { point: [16, -19],    weight: 3, trigger: 14, minDist: 2.5, y: 3.2 },   // HQ floor 2
      { point: [20, -16.5],  weight: 2, trigger: 18, minDist: 2.5, y: 6.4 },   // HQ roof
      { point: [-32, -14],   weight: 2, trigger: 15, minDist: 2.5, y: 0.12 },  // barracks A
      { point: [-30, -14.8], weight: 2, trigger: 18, minDist: 2.5, y: 3.3 },   // barracks A roof
      { point: [-30, 6],     weight: 2, trigger: 15, minDist: 2.5, y: 0.12 },  // barracks B
      { point: [-32, 6.8],   weight: 2, trigger: 18, minDist: 2.5, y: 3.3 },   // barracks B roof
      { point: [16, 10],     weight: 3, trigger: 14, minDist: 2.5, y: 0.14 },  // armory bunker
      { point: [16, 10.4],   weight: 2, trigger: 18, minDist: 2.5, y: 2.8 },   // bunker roof
      { point: [-12, -47],   weight: 3, trigger: 16, minDist: 2.5, y: 0.12 },  // hangar floor
      { point: [-14, -47.4], weight: 2, trigger: 16, minDist: 2.5, y: 3.4 },   // hangar mezzanine
      { point: [40, -40],    weight: 2, trigger: 26, minDist: 2,   y: 5.4 },   // sniper deck east
      { point: [-52, 24],    weight: 2, trigger: 26, minDist: 2,   y: 5.4 },   // sniper deck west
      // ambushes: behind vehicles and sandbag lines
      { point: [-6.5, 22],   weight: 2, trigger: 18, minDist: 6 },
      { point: [-22, -30],   weight: 2, trigger: 18, minDist: 6 },
      { point: [12, -14.6],  weight: 2, trigger: 16, minDist: 6 },
      { point: [5, -32],     weight: 1.5, trigger: 16, minDist: 6 },
      { point: [2, -88],     weight: 1, trigger: 999 }
    ]
  },

  // ------------------------------------------------- checkpoint props
  barricade: { position: [0, 0, 21] },   // gate checkpoint
  rubbleSpots: [
    { x: -12, z: 18,  r: 2.6, count: 24 },
    { x: 14,  z: -28, r: 2.8, count: 28 },
    { x: -24, z: -52, r: 2.6, count: 22 },
    { x: 38,  z: -34, r: 2.4, count: 20 },
    { x: -46, z: -8,  r: 2.6, count: 24 },
    { x: 26,  z: 12,  r: 2.2, count: 16 },
    { x: 8,   z: -86, r: 2.8, count: 24 },
    { x: -56, z: -62, r: 2.6, count: 22 },
    { x: 46,  z: -78, r: 2.4, count: 20 }
  ],
  scatteredBricks: 40,

  // ------------------------------------------------------- skyline
  // low ridgeline of cold blocks + the fuel depot burning in the north
  skyline: {
    roofscape: null,
    brokenTower: null,
    ring: { color: 0x535f6a, count: 40, hMin: 9, hVar: 18, wMin: 10, wVar: 14, seed: 771 },
    plumes: [
      { position: [-52, 10, -84], rate: 1.0 },   // fuel depot fire
      { position: [44, 8, -90],   rate: 0.6 },
      { position: [-14, 8, -70],  rate: 0.5 }
    ]
  }
};

/**
 * Ironcast-only dressing the shared builders don't cover:
 * fuel silos, SAM launcher, radar dish, floodlights, gate frame,
 * oil stains. All static → batched by merge.js.
 */
export function buildExtras(scene, shootables, obstacles = []) {
  const g = new THREE.Group();

  const concMat = pbr(new THREE.MeshStandardMaterial({
    map: concreteTexture('#8a857a', 91), roughness: 0.96
  }), 'wall', 2, 2);
  const metalMat = new THREE.MeshStandardMaterial({
    map: rustTexture('#5d6355', 92), roughness: 0.8, metalness: 0.3
  });
  const darkMetal = new THREE.MeshStandardMaterial({
    map: rustTexture('#3d4238', 93), roughness: 0.85, metalness: 0.4
  });
  const scorchMat = new THREE.MeshStandardMaterial({
    map: scorchTexture(), transparent: true, opacity: 0.65, depthWrite: false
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

  // ---- fuel depot: three silos + bund walls + scorched apron
  const silo = (x, z) => {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 8.5, 14), metalMat);
    c.position.set(x, 4.25, z);
    c.castShadow = true; c.receiveShadow = true;
    c.userData.shootable = true;
    g.add(c); shootables.push(c);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.3, 0.4, 14), darkMetal);
    cap.position.set(x, 8.7, z);
    g.add(cap);
    // ladder cage
    box(0.1, 8, 0.1, x + 3.1, 4, z - 0.3, darkMetal, 0, { shoot: false });
    box(0.1, 8, 0.1, x + 3.35, 4, z - 0.3, darkMetal, 0, { shoot: false });
    obstacles.push({ x, z, r: 3.5 });
  };
  silo(-52, -80); silo(-44, -80); silo(-58, -72);
  box(10, 1.1, 0.4, -48, 0.55, -84.4, concMat, 0);   // bund wall
  box(10, 1.1, 0.4, -48, 0.55, -76.4, concMat, 0);

  // ---- SAM launcher on the east training yard (blocky, burned out)
  box(2.2, 1.0, 4.6, 46, 0.9, -62, darkMetal, 0.3);              // hull
  box(1.2, 0.9, 3.4, 45.4, 1.9, -62.6, darkMetal, 0.5);          // launcher box
  for (let i = 0; i < 2; i++) {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 3.6, 10), metalMat);
    tube.position.set(45.2, 2.2 + i * 0.75, -63.4);
    tube.rotation.set(Math.PI / 2 - 0.5, 0.5, 0);
    tube.castShadow = true;
    tube.userData.shootable = true;
    g.add(tube); shootables.push(tube);
  }
  box(0.5, 2.6, 0.5, 47.2, 1.3, -61.4, metalMat, 0, { shoot: false });
  obstacles.push({ x: 46, z: -62, r: 2.4 });

  // ---- radar dish (west motor pool) — sagging, torn
  box(1.6, 2.2, 1.6, -56, 1.1, 18, concMat, 0.2);                // pedestal
  const dish = new THREE.Mesh(new THREE.SphereGeometry(2.6, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2.6), metalMat);
  dish.position.set(-56, 3.4, 18);
  dish.rotation.x = -0.9;
  dish.castShadow = true;
  dish.userData.shootable = true;
  g.add(dish); shootables.push(dish);
  obstacles.push({ x: -56, z: 18, r: 1.6 });

  // ---- floodlight towers (2, with real point lights — cheap, mobile ok)
  const flood = (x, z) => {
    box(0.34, 9, 0.34, x, 4.5, z, darkMetal, 0);
    box(2.6, 0.2, 0.2, x, 9.1, z, darkMetal, 0, { shoot: false });
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xfff2cf, emissive: 0xffe6a8, emissiveIntensity: 1.4
    });
    const head = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.7, 0.3), headMat);
    head.position.set(x, 8.8, z + 0.2);
    g.add(head);
    const pl = new THREE.PointLight(0xffe2a0, 0.9, 22, 2);
    pl.position.set(x, 8.4, z + 0.6);
    g.add(pl);
    obstacles.push({ x, z, r: 0.5 });
  };
  flood(-6.4, -70); flood(6.4, -70);

  // ---- main gate frame (two pillars + lifted barrier)
  box(1.0, 5.2, 1.0, -7.6, 2.6, 33, concMat);
  box(1.0, 5.2, 1.0, 7.6, 2.6, 33, concMat);
  box(14.2, 0.5, 0.5, 0, 5.0, 33, darkMetal, 0, { shoot: false });
  box(1.4, 0.9, 0.18, -6.2, 3.4, 32.4, metalMat, 0.2);   // IRONCAST plates
  box(1.4, 0.9, 0.18, 6.2, 3.4, 32.4, metalMat, -0.2);

  // ---- tire barriers + scattered debris rows
  const tyre = (x, z) => {
    const t = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.18, 6, 12), darkMetal);
    t.rotation.x = Math.PI / 2;
    t.position.set(x, 0.19, z);
    t.castShadow = true;
    t.userData.shootable = true;
    g.add(t); shootables.push(t);
  };
  for (let i = 0; i < 6; i++) { tyre(-2.2 + i * 0.88, 24.6); }
  for (let i = 0; i < 5; i++) { tyre(12.4 + i * 0.88, -28.4); }

  // ---- scorched ground decals (fuel depot + gate)
  const decal = (x, z, w, h, rotY, op = 0.6) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), scorchMat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = rotY;
    m.position.set(x, 0.014, z);
    m.material.opacity = op;
    g.add(m);
  };
  decal(-48, -78, 14, 10, 0.4, 0.7);
  decal(-44, -80, 8, 6, 1.1, 0.5);
  decal(0, 30, 10, 6, 0.2, 0.4);
  decal(10.8, -12.6, 7, 5, 0.8, 0.5);   // HQ wreck scorch

  // ---- ammo crate stacks near the hangar ramp
  box(1.2, 0.9, 0.9, -9.6, 0.45, -40.2, metalMat, 0.3);
  box(1.2, 0.9, 0.9, -9.6, 1.35, -40.2, metalMat, 0.5);
  obstacles.push({ x: -9.6, z: -40.2, r: 0.9 });

  scene.add(g);
  // flat decals + clutter are static dressing — mark for batching
  g.traverse((o) => { o.userData.dynamic = false; });
  return g;
}

export const KEYS = ['glbBuildings', 'hmmwvSpots', 'mood', 'nav', 'districts', 'spawn', 'buildings', 'trees', 'props',
  'poles', 'cableSpans', 'sandbagWalls', 'fallenLog', 'brokenSlabs', 'van', 'ferrari', 'car',
  'jeeps', 'ammoPickups', 'zombies', 'skyline', 'containers', 'watchtowers',
  'groundTheme', 'structureStyle', 'structures', 'structureProps',
  'barricade', 'rubbleSpots', 'scatteredBricks'];
