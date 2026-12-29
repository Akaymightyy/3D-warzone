/**
 * ZONE: CALDERA WORKS — TURBINE COMPLEX (two-site tactical map).
 *
 * Layout reference: assets-src/reference/breakwater (CALDERA map screen).
 * A compact walled industrial plant with two objective sites and named
 * callouts. North is -Z. Dispatch (spawn) is the south apron.
 *
 *   GATEHOUSE (N)    STEAM LINE (NW)            INTAKE (NE)
 *   TURBINE HALL = SITE A (W)   SWITCHYARD (centre)   COOLING YARD = SITE B (E)
 *   REPAIRS (SW)     BRIDGE (centre, walk-under)       TANK FARM (SE)
 *   SERVICE ROAD     FREIGHT (centre-S)
 *   DISPATCH (S, spawn)
 *
 * Callouts are CONFIG.districts, so the HUD location label (hud.setDistrict)
 * and any future minimap/ping text read them with no extra code.
 *
 * Data + one extras builder (tanks, cooling towers, transformers, steam
 * pipes, A/B site markers). Same CONFIG schema as the other zones. Original
 * art is procedural/greybox: no third-party names, logos or models.
 */
import * as THREE from 'three';

const PI = Math.PI;
const C = (x, z, rotY = 0, variant = 0, extra = {}) => ({ position: [x, 0, z], rotY, variant, ...extra });
const STACK = (x, z, rotY, variant) => C(x, z, rotY, variant, { stacked: true });
const BRIDGE = (x, z, rotY, variant) => C(x, z, rotY, variant, { bridge: true, y: 2.59 });

// perimeter: staggered single / double-high containers sealing the plant
const wall = (fixed, from, step, n, alongX, seed) => {
  const out = [];
  for (let i = 0; i < n; i++) {
    const v = (i * 3 + seed) % 8;
    const a = from + i * step;
    const x = alongX ? a : fixed, z = alongX ? fixed : a;
    const rot = alongX ? PI / 2 : 0;
    out.push(i % 4 === 2 ? STACK(x, z, rot, v) : C(x, z, rot, v));
  }
  return out;
};

export const LAYOUT = {
  // ------------------------------------------------------------- mood
  // clear mountain daylight: low fog, cool sky, hard warm sun
  mood: {
    fogColor: 0xb9c8d6,
    fogDensity: 0.0065,
    skyTop: '#5f8fc4',
    skyMid: '#a9c7e0',
    skyHorizon: '#f1e6cf',
    hemiSky: 0xcfe0f2,
    hemiGround: 0x5a5348,
    hemiIntensity: 1.05,
    sunColor: 0xfff0d4,
    sunIntensity: 1.25,
    sunPosition: [44, 62, -18],
    sunTarget: [0, 0, -34]
  },

  groundTheme: 'industrial',

  // caldera rim: a ring of distant ridges + steam from the cooling towers
  skyline: {
    roofscape: null,
    brokenTower: null,
    ring: { color: 0x56606b, count: 30, hMin: 16, hVar: 26, wMin: 14, wVar: 18, seed: 411 },
    plumes: [
      { position: [38, 26, -82], rate: 1.1 },   // cooling tower 1
      { position: [58, 26, -82], rate: 1.0 },   // cooling tower 2
      { position: [-60, 13, -62], rate: 0.6 }   // turbine hall vent
    ]
  },

  // -------------------------------------------------------------- nav
  nav: {
    bounds: { x0: -70, z0: -89, x1: 70, z1: 33 },
    walk: [
      { x0: -50, z0: -78, x1: 58,  z1: -46 },   // switchyard + both site approaches
      { x0: -70, z0: -46, x1: 70,  z1: -17 },   // mid band: bridge, repairs north, tank farm north
      { x0: -48, z0: -17, x1: 70,  z1: 32 },    // freight, service road, dispatch, tank farm south
      { x0: -70, z0: -17, x1: -62, z1: 32 },    // west strip beside repairs shed
      { x0: -62, z0: 5,   x1: -48, z1: 32 },    // south of repairs shed
      { x0: -50, z0: -89, x1: -12, z1: -78 },   // steam line
      { x0: 12,  z0: -89, x1: 70,  z1: -72 },   // intake
      { x0: -12, z0: -80, x1: 12,  z1: -76 }    // gatehouse forecourt
    ],
    roads: [
      { x0: -30, z0: 8,   x1: 30,  z1: 32 },    // dispatch apron
      { x0: -4,  z0: -36, x1: 4,   z1: 8 }      // service road north to the bridge gap
    ]
  },

  // ---------------------------------------------------------- callouts
  // first match wins, so small/specific rects come before the big ones
  districts: [
    { name: 'GATEHOUSE',    x0: -12, z0: -92, x1: 12,  z1: -76 },
    { name: 'STEAM LINE',   x0: -52, z0: -92, x1: -12, z1: -78 },
    { name: 'INTAKE',       x0: 28,  z0: -92, x1: 72,  z1: -72 },
    { name: 'TURBINE HALL (A)', x0: -72, z0: -78, x1: -26, z1: -44 },
    { name: 'COOLING YARD (B)', x0: 26,  z0: -72, x1: 72,  z1: -40 },
    { name: 'SWITCHYARD',   x0: -26, z0: -78, x1: 26,  z1: -36 },
    { name: 'BRIDGE',       x0: -26, z0: -36, x1: 26,  z1: -22 },
    { name: 'REPAIRS',      x0: -72, z0: -44, x1: -30, z1: 8 },
    { name: 'TANK FARM',    x0: 30,  z0: -40, x1: 72,  z1: 6 },
    { name: 'FREIGHT',      x0: 2,   z0: -22, x1: 30,  z1: 8 },
    { name: 'SERVICE ROAD', x0: -30, z0: -22, x1: 2,   z1: 8 },
    { name: 'DISPATCH',     x0: -30, z0: 8,   x1: 30,  z1: 36 },
    { name: 'CALDERA WORKS', x0: -80, z0: -100, x1: 80, z1: 40 }
  ],

  spawn: { position: [0, 26], yaw: 0, pitch: 0 },

  // ------------------------------------------------------- buildings
  // local frame: facade on +X, rotated by rotY. x extent = d, z extent = w.
  buildings: [
    { x: -60, z: -62, w: 34, d: 16, h: 12,  floors: 2, seed: 301, rotY: 0 },       // turbine hall (facade faces site A)
    { x: 0,   z: -84, w: 20, d: 8,  h: 7,   floors: 2, seed: 302, rotY: -PI / 2 }, // gatehouse (faces south)
    { x: 65,  z: -56, w: 22, d: 8,  h: 8,   floors: 2, seed: 303, rotY: PI },      // pump house (faces site B)
    { x: -56, z: -6,  w: 22, d: 12, h: 6.4, floors: 1, seed: 304, rotY: 0 }        // repair shed
  ],

  openHouses: [],

  trees: [
    { file: 'maple.glb',       height: 4.6, position: [-66, 0, 28],  rotY: 0.4 },
    { file: 'quiver_tree.glb', height: 4.2, position: [66, 0, 28],   rotY: 1.2 },
    { file: 'maple.glb',       height: 4.4, position: [-34, 0, 30],  rotY: 0.9 },
    { file: 'maple.glb',       height: 4.8, position: [34, 0, 30],   rotY: 2.1 }
  ],

  // --------------------------------------------------------- props (data)
  props: {
    rustyBarrels: [
      { position: [-8, 0, -60],    rotY: 0.5, upright: true },
      { position: [9, 0, -62],     rotY: 1.2, upright: true },
      { position: [-20, 0, -46],   rotY: 0.9, upright: true },
      { position: [22, 0, -48],    rotY: 0.2, upright: false },
      { position: [-36, 0, -20],   rotY: 1.1, upright: true },
      { position: [14, 0, -4],     rotY: 0.7, upright: true },
      { position: [-10, 0, 14],    rotY: 2.1, upright: true },
      { position: [48, 0, -36],    rotY: 0.4, upright: true }
    ],
    plasticBarrel: { position: [-24, 0, -66], rotY: 0.8 },
    barrelCap:     { position: [20, 0.05, -64], rotY: 1.4 },
    ammoBoxes: [
      { position: [-38, 0, -66], rotY: 0.3, scale: 1 },
      { position: [42, 0, -50],  rotY: 1.2, scale: 1 },
      { position: [0, 0, -40],   rotY: 0.8, scale: 1 },
      { position: [-4, 0, 12],   rotY: 1.6, scale: 1 }
    ],
    brickWalls: [],
    lantern: { position: [-22, 2.72, 18], rotY: 2.4 },
    bust:    { position: [24, 0, 18], rotY: 0.7 },
    rat:     { position: [6.2, 0.05, -52], rotY: 2.2, length: 0.22 },
    gloves:  { position: [-30.6, 1.01, -36], rotY: 2.35, size: 0.26 }
  },

  // ----------------------------------------------------- street furniture
  poles: [
    { position: [-24, 0, -74], rotY: 0.03 },
    { position: [24, 0, -74],  rotY: -0.03 },
    { position: [-24, 0, 6],   rotY: 0.05 },
    { position: [24, 0, 6],    rotY: -0.05 },
    { position: [-14, 0, 28],  rotY: -0.06 },
    { position: [14, 0, 28],   rotY: 0.04 }
  ],
  cableSpans: [
    { a: 0, b: 1, sag: 1.0,  y: 7.5, broken: false },
    { a: 2, b: 3, sag: 1.0,  y: 7.5, broken: false },
    { a: 4, b: 5, sag: 1.2,  y: 6.2, broken: false }
  ],

  // low cover at the site mouths
  sandbagWalls: [
    { position: [-48, 0, -48] },
    { position: [-26, 0, -66] },
    { position: [34, 0, -42] },
    { position: [56, 0, -66] }
  ],

  fallenLog: { position: [-60, 0, 20], rotZ: 0.05, length: 6.4, radius: 0.38 },
  brokenSlabs: [
    { position: [-6, 0.02, 20],  rotY: 0.4,  rotZ: 0.10, size: [2.6, 0.16, 2.2] },
    { position: [30, 0.02, -24], rotY: -0.3, rotZ: -0.08, size: [2.2, 0.14, 2.4] }
  ],

  barricade: { position: [0, 0, 6] },
  roadblocks: [],
  watchtowers: [],
  scatteredBricks: 10,

  // ------------------------------------------------------------- vehicles
  van:     { position: [-42, 0, -2],  rotY: 0.42, scale: 1.0 },
  ferrari: { position: [60, 0, -12],  rotY: 0.5,  roll: 0.05, burn: 0.4, ember: 0.3 },
  car:     { position: [-22, 0, 22],  rotY: -2.75, scale: 1.0 },
  jeeps: [
    { position: [18, 0, 18],   rotY: 0.32, length: 4.7, burn: 0.1, rust: 0.4, holes: 2 },
    { position: [40, 0, 0],    rotY: 0.9,  length: 4.7, burn: 0.6, rust: 0.6, holes: 5 },   // smoking wreck, tank farm
    { position: [-18, 0, -14], rotY: 0.5,  length: 4.7, burn: 0.3, rust: 0.7, holes: 4 }    // service road
  ],

  fires: [
    { pos: [40, 0.05, 0.5],  size: 0.7 }
  ],
  burntCars: [
    { pos: [-46, 0, -34], rotY: 0.7 }
  ],
  rubbleSpots: [
    { x: -66, z: -40, r: 2.2, count: 14 },
    { x: 66,  z: -36, r: 2.2, count: 14 }
  ],

  // ----------------------------------------------------------- pickups
  ammoPickups: {
    amount: 30,
    healAmount: 40,
    respawnDelay: 30,
    points: [
      { x: 0,   z: -60, type: 'medkit', size: 0.5 },
      { x: 0,   z: 12,  type: 'medkit', size: 0.5 },
      { x: -38, z: -44, type: 'ammo',   size: 0.45 },
      { x: 44,  z: -38, type: 'ammo',   size: 0.45 },
      { x: -16, z: 12,  type: 'mags',   size: 0.42 },
      { x: 16,  z: 12,  type: 'mags',   size: 0.42 },
      { x: 12,  z: -30, type: 'ammo',   size: 0.45 }
    ]
  },

  // ------------------------------------------------- zombie spawn points
  zombies: {
    spawnPoints: [
      [-10, -74], [10, -74], [-38, -74], [27, -80], [-22, -60], [22, -60],
      [0, -44], [-40, -26], [-52, 20], [52, 20], [40, -14], [14, -10],
      [-20, -12], [0, 16], [-30, 24], [30, 24]
    ],
    spawnTables: [
      { point: [-37, -68], weight: 2, trigger: 14, minDist: 2.5 },   // behind site A cover
      { point: [44, -68],  weight: 2, trigger: 14, minDist: 2.5 },   // behind site B cover
      { point: [0, -58],   weight: 2, trigger: 14, minDist: 2.5 },   // switchyard north
      { point: [0, -26],   weight: 2, trigger: 12, minDist: 2 },     // under the bridge gap
      { point: [-2, 14],   weight: 1.5, trigger: 999 }                // deep dispatch
    ]
  },

  // ============================================ CONTAINERS (perimeter + cover)
  containers: [
    // ---- perimeter (inner face ~ +-70 / -89 / 33)
    ...wall(-90.5, -67.5, 6.15, 23, true, 0),     // north wall
    ...wall(34.5, -67.5, 6.15, 23, true, 3),      // south wall
    ...wall(-72, -87.4, 6.15, 20, false, 5),      // west wall
    ...wall(72, -87.4, 6.15, 20, false, 2),       // east wall

    // ---- SITE A cover (turbine hall yard), rim around the marker at (-38,-58)
    STACK(-44, -70, PI / 2, 0), C(-33, -69, 0, 3),
    STACK(-48, -57, 0, 2),
    C(-39, -48, PI / 2, 6), C(-30, -49, 0, 1),
    C(-27, -60, 0, 4), C(-26, -54, PI / 2, 5),

    // ---- SITE B cover (cooling yard), rim around the marker at (44,-56)
    C(38, -68, PI / 2, 2), STACK(51, -68, 0, 5),
    STACK(31, -58, 0, 0), C(31, -48, 0, 3),
    C(44, -45, PI / 2, 6), C(54, -46, 0, 1),
    C(57, -52, 0, 4),

    // ---- BRIDGE: two walk-under bridges either side of a 10 m centre gap
    C(-19.6, -29, PI / 2, 4), BRIDGE(-14, -29, PI / 2, 2), C(-8.4, -29, PI / 2, 5),
    C(8.4, -29, PI / 2, 1), BRIDGE(14, -29, PI / 2, 3), C(19.6, -29, PI / 2, 6),

    // ---- FREIGHT rows
    C(8, -14, PI / 2, 5), STACK(18, -14, PI / 2, 1), C(27, -14, PI / 2, 7),
    C(10, -5, PI / 2, 2), C(22, -5, PI / 2, 4),

    // ---- REPAIRS yard cover
    C(-40, -30, PI / 2, 3), STACK(-44, -20, 0, 5), C(-38, -12, PI / 2, 2),
    C(-66, -30, 0, 6),

    // ---- TANK FARM cover
    C(36, -14, 0, 4), C(66, -18, PI / 2, 1), C(36, 2, PI / 2, 6),

    // ---- SWITCHYARD cover (gate-side)
    C(-16, -76, PI / 2, 7), C(16, -76, PI / 2, 0),

    // ---- DISPATCH gateposts flanking the spawn pad
    STACK(-14, 20, 0, 6), STACK(14, 20, 0, 7)
  ],

  // stairs up onto the single containers beside each bridge (rooftop lanes)
  containerStairs: [
    { x: -19.6, z: -25.6, w: 1.8, len: 4.4, rotY: PI, rise: 2.59 },
    { x: 19.6,  z: -25.6, w: 1.8, len: 4.4, rotY: PI, rise: 2.59 }
  ],

  // wooden crates + mast searchlights (same module the Salvage yard uses)
  portProps: {
    aim: [0, 0, -50],
    crates: [
      { x: -36, z: -42, rotY: 0.1, layers: 2 },
      { x: 42,  z: -42, rotY: 0.6, layers: 1 },
      { x: -4,  z: -46, rotY: -0.3, layers: 2 },
      { x: -50, z: -26, rotY: 1.4, layers: 1 },
      { x: 52,  z: -24, rotY: 0.2, layers: 2 },
      { x: 4,   z: 2,   rotY: 0.5, layers: 1 },
      { x: -20, z: 26,  rotY: -0.4, layers: 2 },
      { x: 24,  z: 26,  rotY: 1.1, layers: 1 }
    ],
    c4: [],
    masts: [
      { x: -30, z: -72 }, { x: 30, z: -72 },
      { x: -30, z: 4 },   { x: 30, z: 4 }
    ]
  }
};

export const KEYS = ['mood', 'groundTheme', 'skyline', 'nav', 'districts', 'spawn', 'buildings', 'trees',
  'props', 'poles', 'cableSpans', 'openHouses', 'sandbagWalls', 'brokenSlabs', 'fallenLog',
  'barricade', 'roadblocks', 'watchtowers', 'van', 'ferrari', 'car', 'jeeps', 'fires',
  'burntCars', 'rubbleSpots', 'scatteredBricks', 'ammoPickups', 'zombies', 'containers',
  'containerStairs', 'portProps'];

/* ------------------------------------------------------------ extras */

const markerTexture = (letter) => {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 256);
  g.lineWidth = 12;
  g.strokeStyle = 'rgba(255,200,40,0.9)';
  g.strokeRect(10, 10, 236, 236);
  g.setLineDash([26, 18]);
  g.lineWidth = 5;
  g.strokeStyle = 'rgba(255,255,255,0.55)';
  g.strokeRect(34, 34, 188, 188);
  g.setLineDash([]);
  g.fillStyle = 'rgba(255,200,40,0.9)';
  g.font = 'bold 150px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(letter, 128, 136);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};

/**
 * Caldera-only dressing: storage tanks, cooling towers, transformers, steam
 * pipe run, lane paint and the glowing A / B objective markers. All static.
 * Solid pieces register obstacles; raised pipes only block at their posts.
 */
export function buildCalderaExtras(scene, shootables, obstacles = []) {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0xa9b2b9, roughness: 0.6, metalness: 0.12 });
  const white = new THREE.MeshStandardMaterial({ color: 0xd8dde0, roughness: 0.7, metalness: 0.2 });
  const concrete = new THREE.MeshStandardMaterial({ color: 0x9b968c, roughness: 0.95 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x4a5057, roughness: 0.85, metalness: 0.1 });
  const ceramic = new THREE.MeshStandardMaterial({ color: 0xc9c1b4, roughness: 0.4 });

  const add = (mesh, shoot = true) => {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (shoot) { mesh.userData.shootable = true; shootables.push(mesh); }
    g.add(mesh);
    return mesh;
  };
  const circle = (x, z, r) => obstacles.push({ x, z, r });
  const rect = (x0, z0, x1, z1) => obstacles.push({ rect: [x0, z0, x1, z1] });

  // ---- storage tanks (tank farm)
  for (const [x, z, r, h, mat] of [[44, -26, 5.5, 9, white], [58, -26, 5.5, 9, steel], [51, -8, 5.0, 8, white]]) {
    add(new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 28), mat)).position.set(x, h / 2, z);
    const cap = add(new THREE.Mesh(new THREE.CylinderGeometry(r * 0.96, r, 0.5, 28), dark));
    cap.position.set(x, h + 0.25, z);
    const band = add(new THREE.Mesh(new THREE.CylinderGeometry(r + 0.06, r + 0.06, 0.35, 28), dark), false);
    band.position.set(x, h * 0.55, z);
    circle(x, z, r + 0.2);
  }

  // ---- cooling towers (intake / site B backdrop): hyperboloid shell
  const profile = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    profile.push(new THREE.Vector2(5.4 + 2.6 * Math.pow(1 - t, 2.2) + 1.5 * Math.pow(t, 3), t * 26));
  }
  const towerGeo = new THREE.LatheGeometry(profile, 32);
  const towerMat = new THREE.MeshStandardMaterial({ color: 0xb9b4aa, roughness: 0.9, side: THREE.DoubleSide });
  for (const [x, z] of [[38, -82], [58, -82]]) {
    add(new THREE.Mesh(towerGeo, towerMat)).position.set(x, 0, z);
    circle(x, z, 7.6);
  }

  // ---- switchyard transformers: two rows with 4 m+ lanes between
  const transformer = (x, z) => {
    const body = add(new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.2, 2.6), steel));
    body.position.set(x, 1.6, z);
    for (let i = -1; i <= 1; i++) {
      const ins = add(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 1.1, 8), ceramic), false);
      ins.position.set(x + i * 0.9, 3.75, z);
    }
    const rad = add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 2.6, 2.2), dark), false);
    rad.position.set(x + 1.85, 1.5, z);
    rect(x - 1.7, z - 1.4, x + 2.2, z + 1.4);
  };
  for (const x of [-14, 0, 14]) { transformer(x, -66); transformer(x, -50); }

  // ---- lattice-ish pylons either side of the switchyard
  for (const x of [-21, 21]) {
    for (const [dx, dz] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]]) {
      const leg = add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 15, 6), steel), false);
      leg.position.set(x + dx * (1 + 0.1), 7.5, -58 + dz);
      leg.rotation.set(dz * 0.045, 0, -dx * 0.045);
    }
    const arm = add(new THREE.Mesh(new THREE.BoxGeometry(9, 0.3, 0.3), steel), false);
    arm.position.set(x, 14.5, -58);
    circle(x, -58, 1.9);
  }

  // ---- steam line: raised pipe run along the north apron (walk-under)
  const pipe = add(new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 38, 14), steel), false);
  pipe.rotation.z = PI / 2;
  pipe.position.set(-31, 4.2, -85);
  for (let x = -48; x <= -14; x += 8.5) {
    const post = add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 4.2, 0.5), dark), false);
    post.position.set(x, 2.1, -85);
    circle(x, -85, 0.5);
  }
  const elbow = add(new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 6, 14), steel), false);
  elbow.position.set(-50, 7.2, -85);

  // ---- turbine hall roof stacks (silhouette from every lane)
  for (const z of [-70, -54]) {
    const st = add(new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 8, 12), concrete), false);
    st.position.set(-62, 16, z);
  }

  // ---- painted A / B objective markers + glowing beacons
  const marker = (letter, x, z) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(13, 13),
      new THREE.MeshBasicMaterial({ map: markerTexture(letter), transparent: true, depthWrite: false })
    );
    m.rotation.x = -PI / 2;
    m.position.set(x, 0.035, z);
    g.add(m);
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.28, 11, 12, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xffc828, transparent: true, opacity: 0.38, depthWrite: false,
        blending: THREE.AdditiveBlending, fog: false
      })
    );
    beam.position.set(x, 5.5, z);
    g.add(beam);
  };
  marker('A', -38, -58);
  marker('B', 44, -56);

  // ---- lane paint: centre lines along the service road + bridge gap
  const flat = (color, opacity, x, z, w, d) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false })
    );
    m.rotation.x = -PI / 2;
    m.position.set(x, 0.013, z);
    g.add(m);
  };
  flat(0xc9a227, 0.55, 0, -14, 0.28, 44);
  flat(0xc9a227, 0.55, 0, 20, 30, 0.28);

  scene.add(g);
  return g;
}
