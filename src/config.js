/**
 * OVERGROWN WARZONE — central configuration
 * ------------------------------------------
 * Every placement, scale and mood value lives here so you can re-arrange
 * the level or integrate it into your own FPS game without touching
 * the module code.
 *
 * MAP LAYOUT (v2 — connected districts):
 *   x -70..70, z -90..34.  Roads (nav.roads) form a street grid:
 *   Main Ave (NS) + North/South EW cross streets + West/East Avenues,
 *   the Quarry road into the danger zone, and narrow alleys.
 *   Districts: CITY CORE (centre), MILITARY ZONE (NW), RESIDENTIAL (NE),
 *   INDUSTRIAL DOCKS (SW), DANGER ZONE (S).
 *   nav.walk lists every walkable rectangle (roads + alleys + open yards);
 *   player / zombie / truck movement is clamped against these.
 */

export const CONFIG = {
  // ---------------------------------------------------------------- mood
  mood: {
    fogColor: 0x99a1a8,
    fogDensity: 0.0105,
    skyTop: '#46515e',
    skyMid: '#87919d',
    skyHorizon: '#c2c8cd',
    hemiSky: 0xaab6c2,
    hemiGround: 0x4d463a,
    hemiIntensity: 1.22,
    sunColor: 0xffe9c4,
    sunIntensity: 1.7,
    sunPosition: [10, 42, -78],
    sunTarget: [0, 0, -14],
    exposure: 1.12
  },

  // ------------------------------------------------------------ play area
  world: {
    eyeHeight: 1.7,
    walkSpeed: 5.4,
    sprintSpeed: 8.8,
    crouchSpeedMult: 0.45,   // crouch move speed = walkSpeed * this
    crouchDrop: 0.62         // eye-height drop while crouched (slide drops 0.95)
  },

  // ----------------------------------------------------------- navigation
  // Walkable rectangles { x0, z0, x1, z1 } — union defines where the
  // player and zombies can stand (roads + alleys + open yards).
  nav: {
    // everything you can see at ground level can be walked (and driven);
    // only solid objects block, via their obstacle shapes
    bounds: { x0: -74, z0: -98, x1: 74, z1: 40 },
    // surfaces only (used to paint roads, alleys and yards)
    walk: [
      // roads
      { x0: -6.7,  z0: -86,  x1: 6.7,   z1: 34 },    // Main Ave (NS)
      { x0: -66,   z0: 12,   x1: 66,    z1: 25.4 },  // North Crossing (EW)
      { x0: -66,   z0: -38.4, x1: 66,   z1: -25 },   // Southway (EW)
      { x0: -46,   z0: -66,  x1: -32.6, z1: 34 },    // West Ave (NS)
      { x0: 32.6,  z0: -66,  x1: 46,    z1: 34 },    // East Ave (NS)
      { x0: 6.7,   z0: -66,  x1: 46,    z1: -52.6 }, // Quarry Rd (EW, danger)
      // alleys (on foot only)
      { x0: -22,   z0: -25,  x1: -18.8, z1: 12 },    // West city alley (NS)
      { x0: 18.8,  z0: -25,  x1: 22,    z1: 12 },    // East city alley (NS)
      { x0: -32.6, z0: -3.2, x1: -6.7,  z1: 0 },     // West alley link (EW)
      { x0: 6.7,   z0: -3.2, x1: 32.6,  z1: 0 },     // East alley link (EW)
      // open yards
      { x0: -70,   z0: -25,  x1: -46,   z1: 34 },    // military compound yard
      { x0: 46,    z0: -25,  x1: 70,    z1: 34 },    // residential yards
      { x0: -70,   z0: -90,  x1: -32.6, z1: -38.4 }, // industrial yard
      { x0: -32.6, z0: -90,  x1: -6.7,  z1: -38.4 }, // danger yard west
      { x0: 6.7,   z0: -90,  x1: 70,    z1: -38.4 }  // danger yard east
    ],
    // Vehicle-only network (no alleys): truck is clamped to these.
    roads: [
      { x0: -6.7,  z0: -86,  x1: 6.7,   z1: 34 },
      { x0: -66,   z0: 12,   x1: 66,    z1: 25.4 },
      { x0: -66,   z0: -38.4, x1: 66,   z1: -25 },
      { x0: -46,   z0: -66,  x1: -32.6, z1: 34 },
      { x0: 32.6,  z0: -66,  x1: 46,    z1: 34 },
      { x0: 6.7,   z0: -66,  x1: 46,    z1: -52.6 }
    ]
  },

  // ----------------------------------------------------------- districts
  // First matching rectangle wins — used for the HUD location label.
  districts: [
    { name: 'MILITARY ZONE',    x0: -70,   z0: -25,  x1: -46,   z1: 34 },
    { name: 'INDUSTRIAL DOCKS', x0: -70,   z0: -90,  x1: -32.6, z1: -25 },
    { name: 'RESIDENTIAL',      x0: 46,    z0: -25,  x1: 70,    z1: 34 },
    { name: 'DANGER ZONE',      x0: -46,   z0: -90,  x1: 70,    z1: -25 },
    { name: 'CITY CORE',        x0: -70,   z0: -90,  x1: 70,    z1: 34 }
  ],

  // --------------------------------------------------------------- spawn
  spawn: { position: [0, 26], yaw: 0, pitch: 0 }, // yaw 0 = looking down -Z

  // ------------------------------------------------------------- vehicles
  van:    { position: [-3.1, 0, 6.0],  rotY: 0.42, scale: 1.0 },
  ferrari: { position: [3.4, 0, -20.5], rotY: 0.5, roll: 0.03, burn: 1.0, ember: 0.9 },
  car:    { position: [3.7, 0, -3.0],  rotY: -2.75, scale: 1.0 },

  // abandoned military jeeps (GLB hero props)
  jeeps: [
    { position: [-4.35, 0, -30.5], rotY: 0.32, length: 4.7, burn: 0.35, rust: 0.85, holes: 7 },   // city checkpoint
    { position: [-55.0, 0, 9.5],   rotY: -0.5, length: 4.7, burn: 0.95, rust: 0.6, ember: 0.7, holes: 8 },  // military yard
    { position: [-63.0, 0, -14.0], rotY: 0.9,  length: 4.7, burn: 0.6, rust: 0.7, holes: 6 }   // military south
  ],

  // -------------------------------------------------------- street pieces
  fallenLog: { position: [-1.4, 0, -12.0], rotZ: 0.06, length: 8.6, radius: 0.42 },
  brokenSlabs: [
    { position: [-2.2, 0.02, -6.5],  rotY: 0.4, rotZ: 0.10, size: [2.6, 0.16, 2.2] },
    { position: [1.8, 0.02, -16.0],  rotY: -0.3, rotZ: -0.08, size: [2.2, 0.14, 2.4] },
    { position: [0.6, 0.03, -26.5],  rotY: 0.9, rotZ: 0.05, size: [3.0, 0.18, 2.6] },
    { position: [-3.4, 0.02, 16.0],  rotY: 0.2, rotZ: -0.06, size: [2.0, 0.12, 1.8] },
    { position: [2.9, 0.02, 8.0],    rotY: -0.7, rotZ: 0.09, size: [1.8, 0.12, 1.6] },
    { position: [-1.0, 0.03, -38.0], rotY: 0.55, rotZ: 0.12, size: [2.8, 0.16, 2.2] },
    // district network
    { position: [-39.3, 0.02, -22],  rotY: 0.3, rotZ: 0.06, size: [2.4, 0.15, 2.2] },
    { position: [41.0, 0.02, -16],   rotY: -0.5, rotZ: -0.07, size: [2.2, 0.14, 2.0] },
    { position: [-26.0, 0.02, 18.6], rotY: 0.15, rotZ: 0.08, size: [2.8, 0.16, 2.4] },
    { position: [30.0, 0.02, -31.5], rotY: -0.2, rotZ: 0.05, size: [2.4, 0.14, 2.2] },
    { position: [30.0, 0.02, -58.0], rotY: 1.5, rotZ: 0.10, size: [3.0, 0.18, 2.6] },
    { position: [2.0, 0.02, -62.0],  rotY: 0.8, rotZ: 0.06, size: [2.6, 0.16, 2.4] },
    { position: [-2.0, 0.02, -76.0], rotY: 0.4, rotZ: 0.12, size: [2.8, 0.16, 2.4] }
  ],

  // ---------------------------------------------------------- sandbags
  // GLB sandbag walls (width/height override the procedural rows)
  useGLBSandbags: true,
  sandbagWalls: [
    { position: [4.25, 0, -7.0],   rotY: 0.05, rows: 3, length: 3.4, width: 2.7, height: 1.02 },  // checkpoint right
    { position: [-4.55, 0, 13.0],  rotY: -0.1, rows: 2, length: 2.6, width: 2.1, height: 0.8 },   // small stack left
    { position: [-48.0, 0, 14.0],  rotY: 1.5708, rows: 3, length: 3.4, width: 2.7, height: 1.02 },// military gate
    { position: [-60.0, 0, -2.0],  rotY: 0.3,  rows: 2, length: 2.6, width: 2.1, height: 0.8 },   // yard stack
    { position: [-56.0, 0, -44.0], rotY: 0.0,  rows: 3, length: 3.4, width: 2.7, height: 1.02 },  // industrial dock
    { position: [-6.0, 0, -46.0],  rotY: 0.2,  rows: 2, length: 2.6, width: 2.1, height: 0.8 }    // danger entry
  ],

  // --------------------------------------------------------- barricade
  barricade: { position: [0, 0, -20.0] },

  // ------------------------------------------------------------- rubble
  rubbleSpots: [
    { x: -5.0, z: 8.5,   r: 2.6, count: 26 },
    { x: 2.6,  z: -15.6, r: 3.0, count: 30 },
    { x: -3.6, z: -25.0, r: 2.4, count: 22 },
    { x: 4.6,  z: 12.0,  r: 2.2, count: 18 },
    { x: -4.9, z: -4.0,  r: 2.4, count: 22 },
    { x: 1.6,  z: 22.0,  r: 2.0, count: 16 },
    { x: 5.2,  z: -33.0, r: 2.6, count: 24 },
    { x: -2.3, z: -40.0, r: 3.0, count: 26 },
    // districts
    { x: -8,   z: -50,   r: 3.0, count: 30 },
    { x: 12,   z: -64,   r: 2.6, count: 26 },
    { x: 24,   z: -44,   r: 2.2, count: 22 },
    { x: -25,  z: -72,   r: 3.0, count: 30 },
    { x: -52,  z: -58,   r: 2.4, count: 24 },
    { x: -62,  z: -70,   r: 2.8, count: 28 },
    { x: -56,  z: -6,    r: 2.2, count: 22 },
    { x: 56,   z: 4,     r: 1.8, count: 18 },
    { x: 20,   z: 18.6,  r: 2.2, count: 20 },
    { x: 39.3, z: 28,    r: 2.0, count: 18 }
  ],
  scatteredBricks: 64,

  // ------------------------------------------------------------ grass
  grassTufts: 900,
  // grass grows along sidewalk edges + cracks + rubble (yard hotspots)
  grassSpots: [
    [-6.2, 28], [-5.9, 20], [-6.3, 4], [-5.8, -8], [-6.1, -18], [-6.0, -30], [-5.6, -44],
    [6.2, 24], [6.0, 12], [6.3, -2], [5.9, -12], [6.2, -22], [6.0, -34], [5.7, -46],
    [-2.2, -6.5], [1.8, -15.8], [0.5, -26.4], [-3.5, 16.2], [2.8, 8.2], [-1.2, -38],
    [-4.6, 0], [4.4, 4], [-3.0, 27], [3.6, 18], [0.2, -44], [-4.2, -34], [4.9, -26],
    // district yards
    [-60, 20], [-50, -10], [-64, -30], [-52, -52], [-66, -78], [-38, -60],
    [52, 16], [64, -6], [56, -28], [66, -48], [24, -48], [-18, -56], [8, -76], [46, -30]
  ],
  bushes: [
    [-6.1, 24.5], [-6.3, 8], [-5.9, -12], [-6.2, -28], [-6.0, -42],
    [6.1, 18], [6.3, -6], [6.0, -20], [6.2, -38], [-5.7, 30], [5.8, 28], [4.9, -30],
    // districts
    [47.6, 24], [47.6, 2], [47.6, -18], [60.5, 10], [68, -22], [48, -34],
    [-47.6, 26], [-47.6, -12], [-64, 8], [-36, -44], [-66, -44], [34, -46], [-30, -52]
  ],

  // -------------------------------------------------------------- trees
  trees: [
    { file: 'maple.glb',       position: [-7.0, 0, -34.0], height: 8.0,  rotY: 1.2 },
    { file: 'quiver_tree.glb', position: [6.8, 0, -28.0],  height: 5.5,  rotY: -0.8 },
    { file: 'maple.glb',       position: [-7.6, 0, 18.0],  height: 7.0,  rotY: 2.6 },
    { file: 'quiver_tree.glb', position: [7.2, 0, 2.0],    height: 4.5,  rotY: 0.4 },
    // district network
    { file: 'maple.glb',       position: [47.5, 0, 20.0],  height: 7.0,  rotY: 0.7 },
    { file: 'quiver_tree.glb', position: [62.0, 0, 2.0],   height: 5.0,  rotY: -1.1 },
    { file: 'maple.glb',       position: [68.0, 0, -16.0], height: 7.5,  rotY: 2.1 },
    { file: 'quiver_tree.glb', position: [50.0, 0, -20.0], height: 4.5,  rotY: 0.3 },
    { file: 'maple.glb',       position: [-68.0, 0, 26.0], height: 8.0,  rotY: 1.7 },
    { file: 'maple.glb',       position: [31.2, 0, -12.0], height: 6.5,  rotY: 0.9 },
    { file: 'quiver_tree.glb', position: [-31.2, 0, -12.0], height: 4.8, rotY: -0.5 },
    { file: 'quiver_tree.glb', position: [14.0, 0, -44.0], height: 5.2,  rotY: 1.9 },  // dead, danger
    { file: 'quiver_tree.glb', position: [-8.0, 0, -73.0], height: 5.8,  rotY: 2.4 }   // dead, danger
  ],

  // -------------------------------------------------------- power poles
  // each pole gets a crossarm; cables span between consecutive entries
  poles: [
    { position: [5.7, 0, 0.0],    rotY: -0.06 },
    { position: [5.7, 0, -18.0],  rotY: 0.04 },
    { position: [5.7, 0, -36.0],  rotY: -0.03 },
    { position: [-5.7, 0, -8.0],  rotY: 0.05 },
    // West Ave
    { position: [-47.3, 0, 18.0], rotY: 0.02 },
    { position: [-47.3, 0, -6.0], rotY: -0.04 },
    { position: [-47.3, 0, -30.0], rotY: 0.05 },
    // East Ave
    { position: [47.3, 0, 18.0],  rotY: -0.03 },
    { position: [47.3, 0, -6.0],  rotY: 0.04 },
    { position: [47.3, 0, -30.0], rotY: -0.05 },
    // North Crossing
    { position: [-14.0, 0, 26.8], rotY: 1.5708 },
    { position: [14.0, 0, 26.8],  rotY: 1.5708 }
  ],
  // cable spans: pairs of pole indices, [sag, heightOffset, isBroken]
  cableSpans: [
    { a: 0, b: 1, sag: 0.9,  y: 6.2, broken: false },
    { a: 1, b: 2, sag: 1.1,  y: 6.2, broken: false },
    { a: 3, b: 1, sag: 1.35, y: 6.0, broken: true },  // sags low across the street
    { a: 4, b: 5, sag: 1.0,  y: 6.2, broken: false },
    { a: 5, b: 6, sag: 1.2,  y: 6.2, broken: true },
    { a: 7, b: 8, sag: 1.0,  y: 6.2, broken: false },
    { a: 8, b: 9, sag: 1.1,  y: 6.2, broken: false },
    { a: 10, b: 11, sag: 1.15, y: 6.2, broken: false }
  ],

  // --------------------------------------------------------------- props
  props: {
    rustyBarrels: [
      { position: [-4.4, 0, 2.0],    rotY: 0.5,  upright: true },
      { position: [-3.5, 0.32, 3.4], rotY: 1.2,  upright: false },
      { position: [-49.0, 0, 10.0],  rotY: 0.9,  upright: true },   // military yard
      { position: [-50.5, 0.32, 11.2], rotY: 1.6, upright: false },
      { position: [-64.0, 0, -52.0], rotY: 0.2,  upright: true },   // industrial
      { position: [-35.0, 0, -66.0], rotY: 1.1,  upright: true },   // industrial yard
      { position: [10.0, 0, -70.0],  rotY: 0.7,  upright: true },   // danger
      { position: [11.4, 0.32, -71.0], rotY: 2.0, upright: false },
      { position: [44.0, 0, -28.5],  rotY: 0.4,  upright: true }    // east ave quarantine
    ],
    plasticBarrel: { position: [4.55, 0, -10.6], rotY: -0.3 },
    barrelCap:     { position: [4.15, 0.02, -9.6], rotY: 0.8 },
    ammoBoxes: [
      { position: [4.25, 1.03, -6.4],   rotY: 0.35, scale: 1.0 },  // on checkpoint wall
      { position: [-0.75, 0.92, -19.6], rotY: -0.5, scale: 1.0 },  // on barricade block
      { position: [-47.8, 1.03, 14.2],  rotY: 0.9,  scale: 1.0 },  // on military gate sandbags
      { position: [-57.5, 0, 4.0],      rotY: 1.2,  scale: 1.0 },  // barracks step
      { position: [-60.5, 0, -3.4],     rotY: 0.4,  scale: 1.0 },  // yard stack
      { position: [12.0, 0, -60.0],     rotY: 2.0,  scale: 1.0 }   // quarry wreck
    ],
    lantern: { position: [5.35, 2.72, 0.55], rotY: 2.4 },        // hanging from pole arm
    bust:    { position: [-5.9, 0, -16.0], rotY: 0.7 },          // on concrete pedestal
    brickWalls: [
      { position: [-5.75, 0, 9.5],   rotY: 0.12 },   // city
      { position: [-6.05, 0, -24.5], rotY: -0.18 },  // city
      { position: [47.8, 0, -2.0],   rotY: 0.1 },    // residential fence
      { position: [60.0, 0, 10.5],   rotY: 0.05 },   // residential fence
      { position: [66.0, 0, -20.0],  rotY: 1.5708 }, // residential fence
      { position: [-49.5, 0, -58.0], rotY: 0.2 },    // industrial
      { position: [-10.5, 0, -56.0], rotY: 0.15 }    // danger
    ],
    rat: { position: [-2.6, 0.05, 7.6], rotY: 2.2, length: 0.22 }, // little easter egg
    gloves: { position: [3.5, 1.01, -6.5], rotY: 2.35, size: 0.26 } // dropped on the checkpoint wall
  },

  // ------------------------------------------------------ watchtowers
  // military lookout posts (built procedurally in props.js)
  watchtowers: [
    { position: [-50.5, 0, 18.0], rotY: 0.4 },
    { position: [-66.0, 0, -22.0], rotY: -0.8 }
  ],

  // --------------------------------------------------- cargo containers
  // industrial dock shipping containers (procedural rusty boxes)
  containers: [
    { position: [-52.0, 0, -62.0], rotY: 0.12, color: 0x8a4a3a },
    { position: [-52.0, 0, -55.6], rotY: -0.08, color: 0x3e5a6a },
    { position: [-52.0, 2.6, -58.8], rotY: 0.06, color: 0x6a6a3a, stacked: true },
    { position: [-62.0, 0, -74.0], rotY: 1.5708, color: 0x5a4a6a },
    { position: [-62.0, 0, -79.5], rotY: 1.5708, color: 0x6a5a3a },
    { position: [-44.5, 0, -78.0], rotY: 0.3, color: 0x3a5a4a },
    { position: [-56.0, 0, -36.0], rotY: 0.02, color: 0x6a3a3a }
  ],

  // ------------------------------------------------------------ buildings
  // v2 schema: { x, z, w, d, h, floors, rotY, seed }
  //   rotY 0        → facade faces +X (east)
  //   rotY Math.PI  → facade faces -X (west)
  //   rotY ±PI/2    → facade faces ∓Z (north/south)
  //   w = facade width, d = depth away from the facade line
  //   facadeZ: -1 | 1 → also put a facade texture on that ±Z wall
  buildings: [
    // ---- city core around Main Ave
    { x: -12.1, z: 29.5,  w: 9,    d: 10, h: 13.5, floors: 4, seed: 11, rotY: 0, facadeZ: -1 },
    { x: -13.5, z: 6.0,   w: 12,   d: 12, h: 16.5, floors: 5, seed: 22, rotY: 0, brokenRoof: true },
    { x: -11.5, z: -14.1, w: 21.8, d: 9,  h: 13.0, floors: 4, seed: 33, rotY: 0 },
    { x: -27.6, z: 6.0,   w: 12,   d: 10, h: 14.0, floors: 4, seed: 44, rotY: Math.PI, brokenRoof: true },
    { x: -27.1, z: -14.1, w: 21.8, d: 10, h: 12.0, floors: 4, seed: 45, rotY: Math.PI },
    { x: 12.5,  z: 6.0,   w: 12,   d: 11, h: 17.5, floors: 5, seed: 55, rotY: Math.PI, brokenRoof: true },
    { x: 11.5,  z: -14.1, w: 21.8, d: 9,  h: 13.5, floors: 4, seed: 66, rotY: Math.PI },
    { x: 12.0,  z: 29.5,  w: 9,    d: 10, h: 14.5, floors: 4, seed: 77, rotY: Math.PI, facadeZ: -1 },
    { x: 37.6,  z: 6.0,   w: 12,   d: 10, h: 15.0, floors: 5, seed: 78, rotY: 0 },
    { x: 37.1,  z: -14.1, w: 21.8, d: 9,  h: 12.5, floors: 4, seed: 79, rotY: 0 },
    // ---- shops row along the North Crossing (city north strip)
    { x: -26.8, z: 28.9,  w: 11.6, d: 7,  h: 9.0,  floors: 3, seed: 46, rotY: Math.PI / 2 },
    { x: -13.5, z: 28.9,  w: 13.6, d: 7,  h: 12.0, floors: 4, seed: 47, rotY: Math.PI / 2, brokenRoof: true },
    { x: 19.6,  z: 28.9,  w: 25.9, d: 7,  h: 8.0,  floors: 2, seed: 48, rotY: Math.PI / 2 },
    // ---- military zone (NW compound)
    { x: -57.0, z: 2.0,   w: 14,   d: 8,  h: 5.5,  floors: 1, seed: 91, rotY: 0 },
    { x: -57.0, z: -18.0, w: 14,   d: 8,  h: 5.5,  floors: 1, seed: 92, rotY: 0, brokenRoof: true },
    { x: -64.5, z: 29.5,  w: 9,    d: 7,  h: 7.0,  floors: 2, seed: 93, rotY: Math.PI / 2 },
    // ---- residential (NE)
    { x: 50.5,  z: 6.0,   w: 10,   d: 9,  h: 6.0,  floors: 2, seed: 81, rotY: Math.PI },
    { x: 50.5,  z: -14.1, w: 20,   d: 9,  h: 5.5,  floors: 1, seed: 82, rotY: Math.PI },
    { x: 52.0,  z: 28.9,  w: 10,   d: 7,  h: 6.0,  floors: 2, seed: 61, rotY: Math.PI / 2 },
    { x: 64.0,  z: 28.9,  w: 9,    d: 7,  h: 5.5,  floors: 1, seed: 62, rotY: Math.PI / 2 },
    { x: 63.7,  z: 6.0,   w: 10,   d: 8.6, h: 5.5,  floors: 1, seed: 83, rotY: 0 },
    { x: 63.7,  z: -14.0, w: 16,   d: 8.6, h: 6.0,  floors: 2, seed: 84, rotY: 0, brokenRoof: true },
    // ---- industrial docks (SW warehouses, facade toward West Ave)
    { x: -57.0, z: -46.0, w: 12,   d: 18, h: 10.0, floors: 1, seed: 95, rotY: 0 },
    { x: -57.0, z: -64.0, w: 14,   d: 18, h: 12.0, floors: 2, seed: 96, rotY: 0 },
    { x: -57.0, z: -80.0, w: 16,   d: 16, h: 9.0,  floors: 1, seed: 97, rotY: 0, brokenRoof: true },
    // ---- danger zone ruins (S)
    { x: -11.5, z: -46.0, w: 20,   d: 8,  h: 6.0,  floors: 2, seed: 101, rotY: 0, brokenRoof: true },
    { x: 11.5,  z: -46.0, w: 18,   d: 8,  h: 5.5,  floors: 2, seed: 102, rotY: Math.PI, brokenRoof: true },
    { x: -11.5, z: -70.0, w: 16,   d: 9,  h: 7.0,  floors: 2, seed: 103, rotY: 0, brokenRoof: true },
    { x: 37.0,  z: -46.0, w: 16,   d: 8,  h: 6.0,  floors: 2, seed: 104, rotY: 0, brokenRoof: true },
    { x: 11.5,  z: -72.0, w: 14,   d: 8,  h: 5.0,  floors: 1, seed: 105, rotY: Math.PI, brokenRoof: true },
    { x: 57.0,  z: -40.0, w: 16,   d: 8,  h: 5.5,  floors: 1, seed: 106, rotY: Math.PI, brokenRoof: true },
    { x: 57.0,  z: -64.0, w: 14,   d: 9,  h: 6.5,  floors: 2, seed: 107, rotY: Math.PI, brokenRoof: true },
    { x: 19.6,  z: -76.0, w: 20,   d: 10, h: 5.0,  floors: 1, seed: 108, rotY: 0, brokenRoof: true }
  ],
  facadeFaceX: 7.0, // legacy: X where main-street facades sit (converted rows)

  // --------------------------------------------- M01 rescue safehouse
  // Enterable two-room house on the residential yard (south of the North
  // Cross street). Walls are obstacle rects [x0,z0,x1,z1]; the door gaps
  // between them are the ONLY way in — the AI routes through the door
  // waypoints, everything else slides along the walls.
  rescueHouse: {
    x: 30, z: -24, w: 10, d: 8, wallH: 3.3, seed: 301,
    doorFront: [27, -28],      // front door gap centre (south wall)
    doorRoom:  [29, -22.2],    // interior partition door (gap z -23.2..-21.8)
    hostage:   [32.5, -23.2],  // where the survivor hides
    // AI route nodes: partition door -> front room -> outside the front
    // door -> the two building corners, so the escort can walk around
    doors: [
      [29, -22.2],
      [27, -26.5],
      [27, -29.5],
      [23.6, -29.9],
      [36.3, -29.9]
    ],
    walls: [
      [25, -28.15, 26.2, -27.85],   // south, left of the front door
      [27.8, -28.15, 35, -27.85],   // south, right of the front door
      [25, -20.15, 35, -19.85],     // north
      [24.85, -28, 25.15, -20],     // west
      [34.85, -28, 35.15, -20],     // east
      [28.85, -28, 29.15, -23.2],   // partition, south of the room door
      [28.85, -21.8, 29.15, -20]    // partition, north of the room door
    ]
  },

  // ------------------------------------------------------------- skyline
  skyline: {
    brokenTower: { position: [-17, 0, -80], size: [14, 36, 12], lean: 0.10 },
    plumes: [
      { position: [-17, 34, -80], rate: 1.0 },   // from broken tower top
      { position: [24, 26, -108], rate: 0.8 },
      { position: [-67, 26, -46], rate: 0.7 },   // industrial chimney
      { position: [57, 14, -64],  rate: 0.55 }   // danger zone fire-glow column
    ]
  },

  /* ---------------------------------------------- zombie outbreak */
  zombies: {
    cap: [6, 9, 13],              // active zombies per quality tier
    spawnInterval: 7.0,            // seconds between spawns
    hp: 62,
    damage: [3, 7],                // per-hit range
    detectRange: 22,
    hearingRange: 45,
    attackRange: 1.9,
    attackCd: 1.6,
    chaseMin: 2.0,
    chaseMax: 3.0,
    spawnPoints: [
      // city core + main ave
      [-4, -30], [4, -30], [0, -48], [-3.2, -42], [5.9, 8], [-5.8, 22],
      [4.8, 18], [-4.9, -8], [2.5, 30], [-2.8, 14],
      // cross streets
      [-20, 18.7], [20, 19], [40, 19], [-40, 19],
      [-20, -31.7], [20, -31.7], [40, -31.7], [-40, -31.7],
      // avenues
      [-39.3, 5], [-39.3, -30], [39.3, -8], [39.3, -30],
      // alleys
      [-20.4, -15], [20.4, -15],
      // yards
      [-56, 12], [56, 2], [-40, -50], [30, -70], [-20, -60], [0, -70], [0, -82]
    ]
  },

  /* ---------------------------------------------- arsenal
     price = store cost in Warzone Credits (0 = standard issue, everyone owns it).
     Weapon + upgrade purchases live in the ARMOURY store pane. */
  weapons: [
    {
      file: 'rifle.glb', name: '7.62 BOLT-ACTION', price: 0,
      auto: false, bolt: true, cooldown: 1.15, magSize: 5, reserve: 45, reserveMax: 90,
      reloadTime: 2.1, damage: 140, adsFov: 50, scope: true, scopeFov: 14,
      hipPosition: [0.26, -0.24, -0.5], adsPosition: [0.0, -0.128, -0.34],
      hipRotation: [0.02, -0.10, 0.02],
      recoilZ: 0.09, recoilX: 0.035, kickPitch: 0.028, kickYaw: 0.014,
      // Phase 1 handling: adsSpeed = ADS blend rate (exp/s), swayMul/inertiaMul = weight
      // feel, drawTime = lower->shoulder switch time, bloom* = sustained-fire hipfire
      // spread growth (per shot / cap / decay per second), fovPunch = heavy-weapon
      // FOV kick (deg), casing = ejection kind ('brass' | 'hull' | 'none') + port in gun space.
      adsSpeed: 10, swayMul: 1.15, inertiaMul: 1.1, drawTime: 0.62,
      bloomPerShot: 0, bloomMax: 0, bloomRecover: 0,
      fovPunch: 0.4, casing: 'brass', casingPort: [0.028, 0.045, 0.12],
      flashSize: 0.3, sound: 'gunshot', fitLength: 1.05
    },
    {
      file: 'gun_akm.glb', name: 'AKM 7.62', price: 800,
      auto: true, bolt: false, cooldown: 0.105, magSize: 30, reserve: 60, reserveMax: 180,
      reloadTime: 2.4, damage: 40, adsFov: 55,
      hipPosition: [0.22, -0.16, -0.5], adsPosition: [0.0, -0.118, -0.32],
      hipRotation: [0.02, -0.09, 0.02],
      recoilZ: 0.045, recoilX: 0.02, kickPitch: 0.011, kickYaw: 0.011,
      // AKM personality: heavier muzzle wander, hipfire blooms hard on sustained auto
      adsSpeed: 13, swayMul: 1.08, inertiaMul: 0.95, drawTime: 0.5,
      bloomPerShot: 0.0045, bloomMax: 0.03, bloomRecover: 0.062,
      fovPunch: 0, casing: 'brass', casingPort: [0.03, 0.035, 0.18],
      flashSize: 0.26, sound: 'rifleAuto', fitLength: 1.0
    },
    {
      file: 'gun_ar15.glb', name: 'AR-15 5.56', price: 1200,
      auto: true, bolt: false, cooldown: 0.092, magSize: 30, reserve: 90, reserveMax: 210,
      reloadTime: 2.2, damage: 34, adsFov: 55, adsZ: -0.8,
      hipPosition: [0.22, -0.16, -0.5], adsPosition: [0.0, -0.115, -0.32],
      hipRotation: [0.02, -0.09, 0.02],
      recoilZ: 0.04, recoilX: 0.018, kickPitch: 0.009, kickYaw: 0.007,
      // AR-15 personality: flat, controllable, tight recovery — reads distinct from the AKM
      adsSpeed: 15, swayMul: 0.92, inertiaMul: 0.8, drawTime: 0.44,
      bloomPerShot: 0.0022, bloomMax: 0.014, bloomRecover: 0.075,
      fovPunch: 0, casing: 'brass', casingPort: [0.03, 0.035, 0.16],
      flashSize: 0.24, sound: 'rifleAuto', fitLength: 1.0
    },
    {
      file: 'gun_rpg.glb', name: 'RPG-7', price: 2500,
      auto: false, bolt: false, cooldown: 2.4, magSize: 1, reserve: 3, reserveMax: 8,
      reloadTime: 3.2, damage: 0, adsFov: 60, projectile: true,
      hipPosition: [0.22, -0.26, -0.42], adsPosition: [0.0, -0.16, -0.3],
      hipRotation: [0.02, -0.08, 0.02],
      recoilZ: 0.12, recoilX: 0.05, kickPitch: 0.04, kickYaw: 0.02,
      // RPG: the heaviest handler — slow to aim, slow to shoulder, no brass
      adsSpeed: 7, swayMul: 1.35, inertiaMul: 1.45, drawTime: 0.85,
      bloomPerShot: 0, bloomMax: 0, bloomRecover: 0,
      fovPunch: 0.4, casing: 'none',
      flashSize: 0.5, sound: 'rpgLaunch', fitLength: 0.8, modelAdjust: [1.3, -0.05, 0.1, 0.3], adsZ: -1.1, adsY: -0.03
    },
    {
      proc: 'pistol', file: 'proc:pistol', name: 'M9 PISTOL', price: 400, oneHand: true,
      auto: false, bolt: false, cooldown: 0.17, magSize: 15, reserve: 60, reserveMax: 150,
      reloadTime: 1.5, damage: 30, adsFov: 62, spread: 0.006,
      hipPosition: [0.12, -0.2, -0.46], adsPosition: [0.0, -0.1, -0.34],
      hipRotation: [0.02, -0.08, 0.02],
      recoilZ: 0.05, recoilX: 0.022, kickPitch: 0.012, kickYaw: 0.008,
      // M9: the snappiest handler in the arsenal
      adsSpeed: 18, swayMul: 0.8, inertiaMul: 0.55, drawTime: 0.3,
      bloomPerShot: 0.003, bloomMax: 0.008, bloomRecover: 0.09,
      fovPunch: 0, casing: 'brass', casingPort: [0.02, 0.062, -0.01],
      flashSize: 0.18, sound: 'pistolShot', fitLength: 0.3, adsZ: -1.0, adsY: -0.07, modelAdjust: [1, 0, 0, 0.3]
    },
    {
      proc: 'smg', file: 'proc:smg', name: 'MP5 SMG', price: 1000,
      auto: true, bolt: false, cooldown: 0.07, magSize: 32, reserve: 96, reserveMax: 224,
      reloadTime: 2.0, damage: 22, adsFov: 56, spread: 0.012,
      hipPosition: [0.22, -0.16, -0.5], adsPosition: [0.0, -0.112, -0.32],
      hipRotation: [0.02, -0.09, 0.02],
      recoilZ: 0.03, recoilX: 0.014, kickPitch: 0.007, kickYaw: 0.006,
      // MP5: light, quick, mild bloom that recovers fast
      adsSpeed: 16, swayMul: 0.88, inertiaMul: 0.7, drawTime: 0.4,
      bloomPerShot: 0.0016, bloomMax: 0.02, bloomRecover: 0.09,
      fovPunch: 0, casing: 'brass', casingPort: [0.035, 0.03, 0.06],
      flashSize: 0.2, sound: 'smgShot', fitLength: 0.72, adsZ: -0.95, adsY: -0.1, modelAdjust: [1, 0, 0, 0.12]
    },
    {
      proc: 'shotgun', file: 'proc:shotgun', name: 'PUMP SHOTGUN', price: 1800,
      auto: false, bolt: false, cooldown: 0.85, magSize: 6, reserve: 24, reserveMax: 54,
      reloadTime: 2.6, damage: 26, pellets: 9, spread: 0.055, adsFov: 58,
      hipPosition: [0.22, -0.16, -0.5], adsPosition: [0.0, -0.112, -0.32],
      hipRotation: [0.02, -0.09, 0.02],
      recoilZ: 0.1, recoilX: 0.04, kickPitch: 0.03, kickYaw: 0.012,
      // Pump shotgun: heavy push, red hulls out of the port
      adsSpeed: 11, swayMul: 1.1, inertiaMul: 1.0, drawTime: 0.55,
      bloomPerShot: 0, bloomMax: 0, bloomRecover: 0,
      fovPunch: 0.4, casing: 'hull', casingPort: [0.028, 0.01, 0.1],
      flashSize: 0.4, sound: 'shotgunShot', fitLength: 1.0, adsZ: -0.8, adsY: -0.1
    },
    {
      file: 'weapon_ef88.glb', name: 'EF88 AUSTEYR 5.56', price: 1500,
      auto: true, bolt: false, cooldown: 0.088, magSize: 30, reserve: 90, reserveMax: 210,
      reloadTime: 2.2, damage: 36, adsFov: 54, adsZ: -0.8,
      hipPosition: [0.22, -0.16, -0.5], adsPosition: [0.0, -0.115, -0.32],
      hipRotation: [0.02, -0.09, 0.02],
      recoilZ: 0.038, recoilX: 0.017, kickPitch: 0.009, kickYaw: 0.007,
      // EF88 personality: bullpup — light, quick to shoulder, flat recovery.
      // bullpup: shorter than the AR-15 (measured from skinned vertices in game)
      adsSpeed: 15, swayMul: 0.9, inertiaMul: 0.8, drawTime: 0.46,
      bloomPerShot: 0.0022, bloomMax: 0.014, bloomRecover: 0.078,
      fovPunch: 0, casing: 'brass', casingPort: [0.03, 0.035, 0.16],
      flashSize: 0.24, sound: 'rifleAuto', fitLength: 0.86
    },
    {
      file: 'weapon_fn_arka.glb', name: 'FN ARKA 5.56', price: 1700,
      auto: true, bolt: false, cooldown: 0.09, magSize: 30, reserve: 90, reserveMax: 210,
      reloadTime: 2.3, damage: 35, adsFov: 54, adsZ: -0.8,
      hipPosition: [0.22, -0.16, -0.5], adsPosition: [0.0, -0.115, -0.32],
      hipRotation: [0.02, -0.09, 0.02],
      recoilZ: 0.04, recoilX: 0.018, kickPitch: 0.009, kickYaw: 0.007,
      adsSpeed: 13, swayMul: 1.0, inertiaMul: 0.95, drawTime: 0.52,
      bloomPerShot: 0.0022, bloomMax: 0.014, bloomRecover: 0.075,
      fovPunch: 0, casing: 'brass', casingPort: [0.03, 0.035, 0.08],
      flashSize: 0.24, sound: 'rifleAuto', fitLength: 1.0
    },
    {
      file: 'weapon_fn_iws.glb', name: 'FN IWS 7.62', price: 2000,
      auto: false, bolt: false, cooldown: 0.18, magSize: 20, reserve: 60, reserveMax: 140,
      reloadTime: 2.4, damage: 55, adsFov: 50, scope: true, scopeFov: 22,
      hipPosition: [0.22, -0.16, -0.5], adsPosition: [0.0, -0.115, -0.32],
      hipRotation: [0.02, -0.09, 0.02],
      recoilZ: 0.06, recoilX: 0.024, kickPitch: 0.018, kickYaw: 0.009, adsSpeed: 11, swayMul: 1.1, inertiaMul: 1.05, drawTime: 0.58,
      bloomPerShot: 0.0022, bloomMax: 0.012, bloomRecover: 0.078,
      fovPunch: 0, casing: 'brass', casingPort: [0.03, 0.035, 0.08],
      flashSize: 0.22, sound: 'rifleAuto', fitLength: 1.08
    },
    {
      file: 'weapon_hera_h6.glb', name: 'HERA H6 MARKSMAN', price: 2200,
      auto: false, bolt: false, cooldown: 0.6, magSize: 10, reserve: 40, reserveMax: 80,
      reloadTime: 2.3, damage: 95, adsFov: 50, scope: true, scopeFov: 16,
      hipPosition: [0.22, -0.16, -0.5], adsPosition: [0.0, -0.115, -0.32],
      hipRotation: [0.02, -0.09, 0.02],
      recoilZ: 0.08, recoilX: 0.03, kickPitch: 0.025, kickYaw: 0.012, adsSpeed: 10, swayMul: 1.15, inertiaMul: 1.1, drawTime: 0.6,
      bloomPerShot: 0.0022, bloomMax: 0.012, bloomRecover: 0.078,
      fovPunch: 0, casing: 'brass', casingPort: [0.03, 0.035, 0.08],
      flashSize: 0.22, sound: 'gunshot', fitLength: 1.08
    },
    {
      file: 'weapon_smg_p77.glb', name: 'P77 CARBINE', price: 1300,
      auto: true, bolt: false, cooldown: 0.08, magSize: 30, reserve: 120, reserveMax: 240,
      reloadTime: 1.9, damage: 24, adsFov: 58, adsZ: -0.9,
      hipPosition: [0.22, -0.16, -0.5], adsPosition: [0.0, -0.115, -0.32],
      hipRotation: [0.02, -0.09, 0.02],
      recoilZ: 0.03, recoilX: 0.016, kickPitch: 0.007, kickYaw: 0.007, adsSpeed: 16, swayMul: 0.9, inertiaMul: 0.75, drawTime: 0.4,
      bloomPerShot: 0.0022, bloomMax: 0.012, bloomRecover: 0.078,
      fovPunch: 0, casing: 'brass', casingPort: [0.03, 0.035, 0.08],
      flashSize: 0.22, sound: 'smgShot', fitLength: 0.76
    },
    {
      file: 'weapon_pistol_aether.glb', name: 'AETHER REVOLVER', price: 1600,
      auto: false, bolt: false, cooldown: 0.45, magSize: 6, reserve: 36, reserveMax: 72,
      reloadTime: 2.1, damage: 75, oneHand: true, adsFov: 60, adsZ: -1.0, adsY: -0.07, modelAdjust: [1, 0, 0, 0.3],
      hipPosition: [0.12, -0.2, -0.46], adsPosition: [0.0, -0.1, -0.34],
      hipRotation: [0.02, -0.08, 0.02],
      recoilZ: 0.08, recoilX: 0.03, kickPitch: 0.03, kickYaw: 0.012, adsSpeed: 15, swayMul: 0.9, inertiaMul: 0.65, drawTime: 0.38,
      bloomPerShot: 0.0022, bloomMax: 0.012, bloomRecover: 0.078,
      fovPunch: 0, casing: 'none', casingPort: [0.03, 0.035, 0.08],
      flashSize: 0.22, sound: 'pistolShot', fitLength: 0.34
    },
    {
      file: 'weapon_grenade_launcher.glb', name: '40MM GL', price: 2200,
      auto: false, bolt: false, cooldown: 1.6, magSize: 1, reserve: 6, reserveMax: 12,
      reloadTime: 2.4, damage: 0, adsFov: 60, projectile: true,
      hipPosition: [0.22, -0.26, -0.42], adsPosition: [0.0, -0.16, -0.3],
      hipRotation: [0.02, -0.08, 0.02],
      recoilZ: 0.1, recoilX: 0.04, kickPitch: 0.035, kickYaw: 0.018,
      adsSpeed: 8, swayMul: 1.25, inertiaMul: 1.35, drawTime: 0.75,
      bloomPerShot: 0, bloomMax: 0, bloomRecover: 0,
      fovPunch: 0.3, casing: 'none',
      flashSize: 0.4, sound: 'rpgLaunch', fitLength: 0.95, modelAdjust: [1.0, 0.0, -0.1, 0.0], adsZ: -0.9, adsY: -0.02
    },
    {
      file: 'weapon_launcher.glb', name: 'AT ROCKET', price: 3000,
      auto: false, bolt: false, cooldown: 2.8, magSize: 1, reserve: 2, reserveMax: 6,
      reloadTime: 3.6, damage: 0, adsFov: 60, projectile: true,
      hipPosition: [0.22, -0.18, -0.42], adsPosition: [0.0, -0.16, -0.3],
      hipRotation: [0.02, -0.08, 0.02],
      recoilZ: 0.13, recoilX: 0.05, kickPitch: 0.045, kickYaw: 0.02,
      adsSpeed: 6.5, swayMul: 1.4, inertiaMul: 1.5, drawTime: 0.9,
      bloomPerShot: 0, bloomMax: 0, bloomRecover: 0,
      fovPunch: 0.45, casing: 'none',
      flashSize: 0.5, sound: 'rpgLaunch', fitLength: 0.85, modelAdjust: [1.0, 0.0, -0.08, 0.0], adsZ: -0.9, adsY: -0.02
    }
  ],

  /* ---------------------------------------------- ammo pickups */
  ammoPickups: {
    amount: 30,
    healAmount: 40,
    respawnDelay: 30,
    points: [
      // medkits
      { x: 1.2,   z: 20.5,  type: 'medkit', size: 0.5 },
      { x: -4.2,  z: -14.0, type: 'medkit', size: 0.5 },
      { x: 18,    z: -31.7, type: 'medkit', size: 0.5 },
      { x: -39.3, z: 4,     type: 'medkit', size: 0.5 },
      { x: 39.3,  z: -14,   type: 'medkit', size: 0.5 },
      { x: -52.0, z: 4,     type: 'medkit', size: 0.5 },
      { x: 4.5,   z: -44,   type: 'medkit', size: 0.5 },
      { x: 0,     z: -66,   type: 'medkit', size: 0.5 },
      // city core
      { x: 3.0,  z: -7.4,  type: 'ammo', size: 0.55 },
      { x: -3.1, z: 13.1,  type: 'mags', size: 0.42 },
      { x: 0.6,  z: -21.6, type: 'ammo', size: 0.5 },
      { x: -0.9, z: 9.2,   type: 'mags', size: 0.42 },
      // cross streets
      { x: -20,  z: 18.7,  type: 'ammo', size: 0.5 },
      { x: 20,   z: 18.7,  type: 'mags', size: 0.42 },
      // west ave
      { x: -39.3, z: 20,   type: 'ammo', size: 0.5 },
      { x: -39.3, z: -14,  type: 'mags', size: 0.42 },
      // east ave + residential
      { x: 39.3, z: 20,    type: 'mags', size: 0.42 },
      { x: 55.0, z: -8,    type: 'ammo', size: 0.5 },
      // military yard
      { x: -52.0, z: 10,   type: 'ammo', size: 0.5 },
      // industrial
      { x: -39.3, z: -46,  type: 'ammo', size: 0.5 },
      // danger zone
      { x: 0,    z: -58,   type: 'ammo', size: 0.55 },
      { x: 26.0, z: -59.3, type: 'mags', size: 0.42 },
      { x: -2.0, z: -74,   type: 'mags', size: 0.42 }
    ]
  },

  /* ---------------------------------------------- truck */
  // military convoy for the original zone (scanned for clear road; other zones set their own)
  envveg: { grass: 360, bush: 16, oak: 0, scrub: 3 },   // GLB grass/bush/scrub scatter (zones without their own inherit this)
  // SECTOR-7 (base config) GLB shell + ModKit compound — other zones define their own (see applyZone)
  glbBuildings: [{ file: 'buildings/warehouse_abandoned.glb', x: 58, z: -83, rotY: 0, len: 20 }],
  // no ModKit compound in Sector-7: a footprint scan found no clear 16x16 spot that keeps off the buildings and mission sites
  modkit: [],

  hmmwvSpots: [
    { pos: [-27, 21], rotY: 1.57, name: 'ROAD PATROL' },
    { pos: [18, -27], rotY: 0, name: 'SUPPLY RUN' }
  ],

  truck: {
    // parked 7.6 m NE of the deploy point: the old spot (1.6, 27) put the
    // canvas body directly over the spawn, so every bullet hit the player's
    // own truck ~1 m out and enemies read as invincible until you stepped away
    position: [5.2, 0, 31.5], rotY: 2.79, length: 5.1,   // angled, facing down-street
    maxFwd: 13, maxRev: 5, accel: 7.5
  },

  /* ---------------------------------------------- apocalypse dressing */
  wetGround: false,   // overlay real wet asphalt on the nav rectangles (world/wetground.js)
  portFires: [],   // big container-stack fires (zone data; see world/portfire.js)
  fires: [
    { pos: [-2.9, 0.1, 6.4],    size: 0.85 },
    { pos: [3.3, 0.05, -16.3],  size: 0.7 },
    { pos: [-4.7, 0.05, -22.6], size: 0.6 },
    // danger zone + districts
    { pos: [2.8, 0.05, -52.0],  size: 1.0 },
    { pos: [-3.5, 0.05, -66.0], size: 0.8 },
    { pos: [28.0, 0.05, -63.0], size: 0.7 },
    { pos: [-18.0, 0.05, -45.0], size: 0.6 },
    { pos: [47.8, 0.05, -30.0], size: 0.7 },
    { pos: [-56.0, 0.05, -30.0], size: 0.6 }
  ],
  burntCars: [
    { pos: [-4.6, 0, 17.0],  rotY: 0.7 },
    { pos: [4.9, 0, -40.0],  rotY: -0.9 },
    { pos: [55.0, 0, 20.0],  rotY: 1.2 },   // residential
    { pos: [20.0, 0, -68.0], rotY: 0.4 },   // danger yard
    { pos: [-64.0, 0, -40.0], rotY: -0.6 }  // industrial yard
  ],
  // quarantine lines + district gates (gaps left for movement)
  roadblocks: [
    { pos: [0, 0, -45.5],     rotY: 0.06,    blocks: [[-2.1, 0.15], [-0.4, -0.2], [1.2, 0.1], [2.6, -0.1]] },
    { pos: [0, 0, -70.0],     rotY: -0.08,   blocks: [[-2.4, 0.1], [-0.6, -0.15], [1.5, 0.12], [2.9, -0.05]] },
    { pos: [-39.3, 0, -45.5], rotY: 1.5708, blocks: [[-2.1, 0.15], [-0.4, -0.2], [1.2, 0.1], [2.6, -0.1]] },
    { pos: [39.3, 0, -45.5],  rotY: 1.5708,  blocks: [[-2.1, 0.15], [-0.4, -0.2], [1.2, 0.1], [2.6, -0.1]] },
    { pos: [12.0, 0, -59.3],  rotY: 1.5708,  blocks: [[-2.4, 0.1], [-0.6, -0.15], [1.5, 0.12], [2.9, -0.05]] },
    { pos: [-39.3, 0, 28.0],  rotY: 1.5708,  blocks: [[-1.8, 0.1], [0.2, -0.12], [2.2, 0.08]] }  // military gate
  ],

  // ---------------------------------------------------------- weapon
  weapon: {
    file: 'rifle.glb',
    hipPosition: [0.26, -0.24, -0.5],
    hipRotation: [0.02, -0.10, 0.02],
    adsPosition: [0.0, -0.128, -0.34],
    // FP arms (fingerless gloves), mounted inside the gun group so they
    // inherit every pose/sway/recoil/bolt motion.
    armsFile: 'arms.glb',
    armsRotation: [-1.5708, 0, -0.10], // fingers forward, slight natural cant
    armsPosition: [0.02, -0.18, 0.10],
    armsScale: 0.95,
    armsAdsOffset: [0.02, -0.15, 0.03], // drop arms out of the eye line in ADS
    adsFov: 50,
    hipFov: 65,
    magSize: 5,
    reserveAmmo: 45,
    fireCooldown: 1.15,     // bolt-action rhythm
    reloadTime: 2.1,
    damageRange: 120
  },

  // ---------------------------------------------------------- quality
  quality: {
    // tier multipliers: [low, med, high]
    pixelRatioMul: [0.6, 0.8, 1.0],
    pixelRatioCap: 1.6,
    shadowMapSize: [512, 1024, 2048],
    smokeSprites: [10, 16, 22],
    godRays: [false, false, true],
    muzzleLight: [false, true, true],
    casings: [false, true, true],   // pooled FP shell casings (T5): off on the low/phone tier
    vSmoke: [false, true, true],    // FP barrel smoke wisp (T7): off on the low/phone tier
    grassMul: [0.45, 0.75, 1.0],
    ivyMul: [0.5, 0.8, 1.0]
  }
};

/* ---------------------------------------------- armoury upgrades (store)
 * Per-weapon DMG+ / MAG+ levels bought with credits. Applied to the live
 * CONFIG.weapons defs from a stored { [idx]: { dmg, mag } } map — every
 * reader (weapon sim, loadout cards, co-op payloads) sees the same numbers.
 * Levels: DMG +12% each, MAG/reserve +25% each, 3 levels max. */
export const UPGRADE_MAX = 3;
export const UPGRADE_COSTS = [400, 700, 1100];   // credits per level

export function applyWeaponUpgrades(defs, upg = {}) {
  for (let i = 0; i < defs.length; i++) {
    const def = defs[i];
    if (!def._base) {
      def._base = {
        damage: def.damage, magSize: def.magSize,
        reserve: def.reserve, reserveMax: def.reserveMax
      };
    }
    const u = upg[i] || {};
    const m = 1 + 0.25 * (u.mag || 0);
    def.damage = Math.round(def._base.damage * (1 + 0.12 * (u.dmg || 0)));
    def.magSize = Math.round(def._base.magSize * m);
    def.reserve = Math.round(def._base.reserve * m);
    def.reserveMax = Math.round(def._base.reserveMax * m);
  }
}
