/**
 * ZONE: ASHFORD — ABANDONED RESIDENTIAL DISTRICT (item 4).
 *
 * Data-driven: same CONFIG schema as sector 7, applied by applyZone()
 * before buildWorld() runs, so the existing builders (ground, buildings,
 * props, vehicles, powerlines, vegetation) assemble the district with
 * zero changes to the original zone.
 *
 * Budget: statics are batched by merge.js, one shadow light, generated
 * canvas textures only, GLBs reused from public/models.
 */
import * as THREE from 'three';

export const LAYOUT = {
  // ------------------------------------------------------------- mood
  // military convoy: drivable HMMWVs (read by hmmwv.js from CONFIG; spots scanned for clear road)
  hmmwvSpots: [
    { pos: [36, 18], rotY: 4.71, name: 'ROAD PATROL' },
    { pos: [-42, -6], rotY: 0, name: 'SUPPLY RUN' }
  ],

  mood: {
    fogColor: 0x6f7a74,           // sickly green-grey haze
    fogDensity: 0.014,            // thicker than sector 7
    skyTop: '#39443e',
    skyMid: '#6b776c',
    skyHorizon: '#9aa392',
    hemiSky: 0x8fa08f,
    clearSky: true, cloudTint: 0.55, hazeWhite: 0.3, hazeA: 0.5, towerLit: 0.06,
    ambIntensity: 0.46, facadeFill: 0.9, hemiK: 1.0
  },

  // -------------------------------------------------------------- nav
  nav: {
    bounds: { x0: -74, z0: -98, x1: 74, z1: 40 },
    walk: [
      // streets
      { x0: -6.7,  z0: -86,  x1: 6.7,   z1: 34 },    // Elm Ave (NS)
      { x0: -66,   z0: 14,   x1: 66,    z1: 27.4 },  // Rowhouse St (EW)
      { x0: -66,   z0: -36.4, x1: 66,   z1: -23 },   // Mill St (EW)
      { x0: -46,   z0: -66,  x1: -32.6, z1: 34 },    // Birch Ave (NS)
      { x0: 32.6,  z0: -66,  x1: 46,    z1: 34 },    // Cedar Ave (NS)
      { x0: 6.7,   z0: -66,  x1: 46,    z1: -52.6 }, // Culvert Rd (EW, danger)
      // alleys between the houses
      { x0: -26,   z0: -24,  x1: -23.4, z1: 12 },    // West alley (NS)
      { x0: 23.4,  z0: -24,  x1: 26,    z1: 12 },    // East alley (NS)
      { x0: -32.6, z0: -2.4, x1: -6.7,  z1: 0.4 },   // alley link (EW)
      { x0: 6.7,   z0: -2.4, x1: 32.6,  z1: 0.4 },   // alley link (EW)
      // yards and greens
      { x0: -70,   z0: -23,  x1: -46,   z1: 34 },    // community garden
      { x0: 46,    z0: -23,  x1: 70,    z1: 34 },    // Ashford green
      { x0: -70,   z0: -88,  x1: -32.6, z1: -36.4 }, // overgrown backyards west
      { x0: -32.6, z0: -88,  x1: -6.7,  z1: -36.4 }, // yard west
      { x0: 6.7,   z0: -88,  x1: 70,    z1: -36.4 }  // yard east
    ],
    roads: [
      { x0: -6.7,  z0: -86,  x1: 6.7,   z1: 34 },
      { x0: -66,   z0: 14,   x1: 66,    z1: 27.4 },
      { x0: -66,   z0: -36.4, x1: 66,   z1: -23 },
      { x0: -46,   z0: -66,  x1: -32.6, z1: 34 },
      { x0: 32.6,  z0: -66,  x1: 46,    z1: 34 },
      { x0: 6.7,   z0: -66,  x1: 46,    z1: -52.6 }
    ]
  },

  // --------------------------------------------------------- districts
  districts: [
    { name: 'COMMUNITY GARDEN', x0: -70, z0: -23,  x1: -46, z1: 34 },
    { name: 'ASHFORD GREEN',    x0: 46,  z0: -23,  x1: 70,  z1: 34 },
    { name: 'OVERGROWN YARDS',  x0: -70, z0: -88,  x1: -32.6, z1: -23 },
    { name: 'CULVERT DANGER',   x0: -46, z0: -88,  x1: 70,  z1: -23 },
    { name: 'ROWHOUSE ALLEY',   x0: -70, z0: -23,  x1: 70,  z1: 34 },
    { name: 'ASHFORD',          x0: -74, z0: -98,  x1: 74,  z1: 40 }
  ],

  spawn: { position: [0, 24], yaw: 0, pitch: 0 },

  // ------------------------------------------------------ houses (4 designs)
  // A: two-storey townhouse · B: bungalow · C: corner house · D: row house
  buildings: [
    // Elm Ave west side (design A + B alternating)
    { x: -16.5, z: 18,   w: 10, d: 8,  h: 6.4, floors: 2, seed: 41, rotY: -Math.PI / 2 },  // A
    { x: -16.5, z: -12,  w: 10, d: 8,  h: 6.4, floors: 2, seed: 43, rotY: -Math.PI / 2 },  // A
    // Elm Ave east side (B + A)
    { x: 16.5,  z: 0,    w: 10, d: 8,  h: 6.4, floors: 2, seed: 45, rotY: Math.PI / 2 },   // A
    { x: 16.5,  z: -16,  w: 9,  d: 7,  h: 3.4, floors: 1, seed: 46, rotY: Math.PI / 2 },   // B
    // Rowhouse St corners (design C: corner houses, two facades)
    { x: -30,   z: 31,   w: 12, d: 9,  h: 6.4, floors: 2, seed: 47, rotY: 0, facadeZ: -1 },  // C
    { x: 30,    z: 31,   w: 12, d: 9,  h: 6.4, floors: 2, seed: 48, rotY: 0, facadeZ: 1 },   // C
    // Mill St row (design D: narrow row houses)
    { x: -24,   z: -30,  w: 12, d: 6.5, h: 6.4, floors: 2, seed: 49, rotY: Math.PI },      // D
    { x: -10,   z: -30,  w: 12, d: 6.5, h: 6.4, floors: 2, seed: 50, rotY: Math.PI },      // D
    { x: 24,    z: -30,  w: 12, d: 6.5, h: 6.4, floors: 2, seed: 51, rotY: Math.PI },      // D
    // Culvert Rd danger end (B, collapsed-looking)
    { x: 38,    z: -46,  w: 9,  d: 7,  h: 3.4, floors: 1, seed: 52, rotY: Math.PI / 2 }    // B
  ],

  // --------------------------------------- enterable houses (item 5)
  // shells built by src/world/houses.js (doors, rooms, furniture, lights).
  // safehouse: the M06 hostage hides inside this one — houses.js wires its
  // real wall/door geometry into CONFIG.rescueHouse for the escort AI.
  openHouses: [
    { x: -16.5, z: 4,  w: 9, d: 7, face: 'S', seedName: '14 ELM' },
    { x: 16.5,  z: 16, w: 9, d: 7, face: 'E', seedName: '7 ELM',
      safehouse: true, hostage: [14.2, 17.6] }
  ],

  // --------------------------------------------------- overgrowth / trees
  trees: [
    { file: 'maple.glb',        height: 5.2, position: [-20, 0, 28],   rotY: 0.4 },
    { file: 'maple.glb',        height: 4.6, position: [20, 0, 26],    rotY: 1.2 },
    { file: 'quiver_tree.glb',  height: 4.4, position: [-52, 0, 26],   rotY: 0.9 },
    { file: 'maple.glb',        height: 5.6, position: [54, 0, 28],    rotY: 2.1 },
    { file: 'maple.glb',        height: 4.2, position: [-36, 0, -44],  rotY: 0.2 },
    { file: 'quiver_tree.glb',  height: 4.0, position: [-2, 0, -44],   rotY: 1.7 },
    { file: 'maple.glb',        height: 5.0, position: [36, 0, -42],   rotY: 0.6 },
    { file: 'maple.glb',        height: 4.8, position: [-58, 0, -70],  rotY: 1.4 },
    { file: 'quiver_tree.glb',  height: 4.6, position: [58, 0, -68],   rotY: 0.3 }
  ],

  // --------------------------------------------------------- props (data)
  props: {
    rustyBarrels: [
      { position: [-4.6, 0, 10],   rotY: 0.5,  upright: true },
      { position: [4.2, 0.32, -8], rotY: 1.2,  upright: false },
      { position: [-30, 0, 8],     rotY: 0.9,  upright: true },
      { position: [34, 0, -34],    rotY: 0.2,  upright: true },
      { position: [8.4, 0, -56],   rotY: 1.1,  upright: true },
      { position: [-38, 0, -60],   rotY: 0.7,  upright: true }
    ],
    plasticBarrel: { position: [-25.5, 0, -6], rotY: 0.8 },
    barrelCap:     { position: [22, 0.05, 6],  rotY: 1.4 },
    ammoBoxes: [
      { position: [-2.2, 0, 18],  rotY: 0.3,  scale: 1 },
      { position: [2.4, 0, -22],  rotY: 1.2,  scale: 1 },
      { position: [36, 0, 20],    rotY: 0.8,  scale: 1 },
      { position: [-52, 0, -56],  rotY: 1.6,  scale: 1 }
    ]
  },

  // ----------------------------------------------------- street furniture
  poles: [
    { position: [5.7, 0, 20],    rotY: -0.06 },
    { position: [5.7, 0, -14],   rotY: 0.04 },
    { position: [5.7, 0, -44],   rotY: -0.05 },
    { position: [-5.7, 0, 6],    rotY: 0.05 },
    { position: [-5.7, 0, -40],  rotY: 0.02 },
    { position: [-33, 0, 20.7],  rotY: 0.03 },
    { position: [38, 0, 20.7],   rotY: -0.04 },
    { position: [-45.3, 0, -20], rotY: 0.06 },
    { position: [45.3, 0, -12],  rotY: -0.02 }
  ],

  sandbagWalls: [
    { position: [-2.6, 0, 2] },     // Elm checkpoint
    { position: [30, 0, -26] },     // Mill barricade
    { position: [10.5, 0, -54] }    // Culvert entrance
  ],

  cableSpans: [
    { a: 0, b: 1, sag: 0.9,  y: 6.2, broken: false },
    { a: 1, b: 2, sag: 1.15, y: 6.2, broken: true },   // snapped over Elm
    { a: 3, b: 4, sag: 1.0,  y: 6.2, broken: false },
    { a: 4, b: 5, sag: 1.4,  y: 6.0, broken: true },   // sags low across Rowhouse
    { a: 6, b: 3, sag: 1.1,  y: 6.2, broken: false },
    { a: 7, b: 8, sag: 1.3,  y: 6.2, broken: true },   // Mill St downed line
    { a: 2, b: 5, sag: 1.0,  y: 6.2, broken: false }
  ],

  fallenLog: { position: [-2.4, 0, -6], rotZ: 0.06, length: 8.2, radius: 0.42 },
  brokenSlabs: [
    { position: [-2.4, 0.02, -4],   rotY: 0.4,  rotZ: 0.10, size: [2.6, 0.16, 2.2] },
    { position: [2.2, 0.02, -18],   rotY: -0.3, rotZ: -0.08, size: [2.2, 0.14, 2.4] },
    { position: [0.6, 0.03, -32],   rotY: 0.9,  rotZ: 0.05, size: [3.0, 0.18, 2.6] },
    { position: [12.5, 0.02, 20],   rotY: 0.2,  rotZ: 0.07, size: [2.4, 0.15, 2.2] },
    { position: [-14.5, 0.02, -36], rotY: 1.1,  rotZ: 0.06, size: [2.6, 0.14, 2.4] }
  ],

  // ------------------------------------------------------------- vehicles
  van:     { position: [-3.1, 0, 12],    rotY: 0.42, scale: 1.0 },
  ferrari: { position: [3.4, 0, -28],    rotY: 0.5,  roll: 0.05, burn: 1.0, ember: 0.9 },
  car:     { position: [3.7, 0, -4],     rotY: -2.75, scale: 1.0 },
  jeeps: [
    { position: [-4.35, 0, -34],  rotY: 0.32, length: 4.7, burn: 0.4,  rust: 0.85, holes: 7 },  // Elm checkpoint
    { position: [-38, 0, 17.5],   rotY: -0.5, length: 4.7, burn: 0.9,  rust: 0.6,  holes: 8 },  // garden gate
    { position: [40, 0, -40],     rotY: 0.9,  length: 4.7, burn: 0.55, rust: 0.7,  holes: 6 }   // culvert
  ],

  // ----------------------------------------------------------- pickups
  ammoPickups: {
    amount: 30,
    healAmount: 40,
    respawnDelay: 30,
    points: [
      { x: 1.2,   z: 20,    type: 'medkit', size: 0.5 },
      { x: -4.2,  z: -12,   type: 'medkit', size: 0.5 },
      { x: 24,    z: -29,   type: 'medkit', size: 0.5 },
      { x: -3.0,  z: -60,   type: 'ammo',   size: 0.45 },
      { x: 42,    z: 8,     type: 'ammo',   size: 0.45 },
      { x: -44,   z: 4,     type: 'ammo',   size: 0.45 }
    ]
  },

  // ------------------------------------------------- zombie spawn points
  envveg: { grass: 420, bush: 22, oak: 0, scrub: 3 },

  // abandoned shells (Mint CC0): school + hospital towers on the west/east yards
  glbBuildings: [
    { file: 'buildings/school_abandoned.glb', x: -58, z: -54, rotY: 0, len: 21 },
    { file: 'buildings/hospital_abandoned.glb', x: 12, z: -48, rotY: 0, len: 21.5 },
  ],
  zombies: {
    spawnPoints: [
      // streets
      [0, -70], [-4, -20], [4, 4], [0, 30],
      [-40, -30], [40, -30], [-40, 20], [40, 20],
      // yards and greens
      [-56, 20], [56, 24], [-60, -60], [60, -56],
      // alleys + behind vehicles
      [-24.7, 0], [24.7, 6], [-10, -44], [30, -48]
    ],
    // item 6: per-room spawn tables — house interiors (dark rooms wake up
    // when you step in), ambush points behind cars and in alleys
    spawnTables: [
      // inside the two enterable houses (14 ELM face S, 7 ELM face E)
      { point: [-17.5, 2.5], weight: 3, trigger: 14, minDist: 2.5 },   // bedroom
      { point: [-15, 6.5],   weight: 2, trigger: 14, minDist: 2.5 },   // kitchen corner
      { point: [-16.5, 5.5], weight: 2, trigger: 12, minDist: 2.5 },   // hallway
      { point: [18.5, 14],   weight: 3, trigger: 14, minDist: 2.5 },   // living room
      { point: [14.5, 18],   weight: 2, trigger: 14, minDist: 2.5 },   // bedroom east
      { point: [16.5, 17],   weight: 2, trigger: 12, minDist: 2.5 },   // hallway east
      // ambushes: behind abandoned vehicles and in dark alleys
      { point: [-5.5, -32],  weight: 2, trigger: 18, minDist: 6 },   // behind jeep 1
      { point: [-39, 19],    weight: 2, trigger: 18, minDist: 6 },   // behind garden jeep
      { point: [41, -42],    weight: 2, trigger: 18, minDist: 6 },   // behind culvert jeep
      { point: [-24.7, 4],   weight: 1.5, trigger: 16, minDist: 6 }, // west alley
      { point: [24.7, -2],   weight: 1.5, trigger: 16, minDist: 6 }, // east alley
      { point: [2, -76],     weight: 1, trigger: 999 }   // deep street
    ]
  }
};

/**
 * Sector 7 layout keys replaced by Ashford's; everything else
 * (weapons, zombie tuning, quality tiers) stays shared.
 */
export const KEYS = ['hmmwvSpots', 'mood', 'nav', 'districts', 'spawn', 'buildings', 'trees', 'props',
  'poles', 'cableSpans', 'openHouses', 'sandbagWalls', 'fallenLog', 'brokenSlabs', 'van', 'ferrari', 'car',
  'jeeps', 'ammoPickups', 'zombies', 'envveg', 'glbBuildings'];

export function applyZone(CONFIG, zoneId) {
  if (zoneId !== 'ashford') return CONFIG;      // original zone untouched
  for (const k of KEYS) {
    if (LAYOUT[k] === undefined) continue;
    // mood + props merge (zone keeps the base's other entries — sun,
    // exposure, brick walls, containers); pure layout keys replace
    CONFIG[k] = (k === 'mood' || k === 'props' || k === 'zombies')
      ? { ...CONFIG[k], ...LAYOUT[k] }   // keep cap/tuning, swap points/tables
      : LAYOUT[k];
  }
  return CONFIG;
}

/**
 * Ashford-only dressing the shared builders don't cover:
 * blood stains, trash piles, fallen fences, overgrowth mats.
 * All static → batched by merge.js with the rest.
 */
export function buildAshfordExtras(scene, shootables, obstacles = []) {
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

  // blood stains (dark red pools + drag marks)
  flat(0x4a120c, 0.85, 0, -30, 2.6, 1.8, 0.4);
  flat(0x4a120c, 0.7, 1.4, -33.5, 1.2, 3.2, 0.1);
  flat(0x3d0e09, 0.8, -38, 16, 2.2, 1.6, 1.1);
  flat(0x4a120c, 0.65, 41, -38, 1.8, 2.8, 0.7);
  flat(0x3d0e09, 0.75, -24.7, -3, 1.6, 1.2, 0.3);
  flat(0x4a120c, 0.6, 24.7, 9, 1.4, 2.4, 1.3);

  // trash piles: small dark clutter boxes + flat litter
  const trashMat = new THREE.MeshStandardMaterial({ color: 0x2a2f2b, roughness: 1 });
  const bagMat = new THREE.MeshStandardMaterial({ color: 0x15181a, roughness: 0.9 });
  const trash = (x, z, n = 3) => {
    for (let i = 0; i < n; i++) {
      const s = 0.3 + (i % 3) * 0.12;
      const box = new THREE.Mesh(new THREE.BoxGeometry(s, s * 0.8, s), i % 2 ? trashMat : bagMat);
      box.position.set(x + (i - 1) * 0.5, s * 0.4, z + (i % 2) * 0.4);
      box.rotation.y = i * 1.1;
      box.castShadow = true;
      box.userData.shootable = true;
      g.add(box);
      shootables.push(box);
    }
    flat(0x23291f, 0.9, x, z, 2.2, 1.8, 0.8, 0.011);
  };
  trash(-14.5, 22.5); trash(14.2, -20); trash(-29, -34); trash(29, 24.5);
  trash(-6, -50, 2); trash(38, -56, 2); trash(-50, -46, 2); trash(52, -30, 2);

  // fallen fences: tilted pale slats across yards
  const fenceMat = new THREE.MeshStandardMaterial({ color: 0x8d8577, roughness: 0.95 });
  const fence = (x, z, len, rotY, tilt = 0.22) => {
    const f = new THREE.Mesh(new THREE.BoxGeometry(len, 0.9, 0.1), fenceMat);
    f.position.set(x, 0.36, z);
    f.rotation.set(0, rotY, tilt);
    f.castShadow = true;
    f.receiveShadow = true;
    f.userData.shootable = true;
    g.add(f);
    shootables.push(f);
    obstacles.push({ x, z, r: 0.5 });
  };
  fence(-22, 30, 5.4, 0.5); fence(22, 33, 5.0, -0.4); fence(-56, -40, 6.0, 1.2);
  fence(58, -44, 5.2, 0.8); fence(-12, -46, 4.6, 0.2); fence(16, -48, 5.0, -0.9);

  // overgrowth mats: dull green patches on yards
  flat(0x2f3d22, 0.55, -56, 8, 12, 9, 0.2, 0.010);
  flat(0x2f3d22, 0.5, 56, 12, 11, 8, 1.1, 0.010);
  flat(0x2a3620, 0.5, -50, -66, 14, 10, 0.5, 0.010);
  flat(0x2a3620, 0.45, 40, -70, 12, 9, 1.4, 0.010);
  flat(0x2f3d22, 0.5, -14, -58, 10, 8, 0.9, 0.010);

  scene.add(g);
  // flat decals + clutter are static dressing — mark for batching
  g.traverse((o) => { o.userData.dynamic = false; });
  return g;
}
