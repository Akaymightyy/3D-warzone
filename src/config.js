/**
 * OVERGROWN WARZONE — central configuration
 * ------------------------------------------
 * Every placement, scale and mood value lives here so you can re-arrange
 * the level or integrate it into your own FPS game without touching
 * the module code.
 */

export const CONFIG = {
  // ---------------------------------------------------------------- mood
  mood: {
    fogColor: 0x9aa3ab,
    fogDensity: 0.0145,
    skyTop: '#4d5866',
    skyMid: '#8f9aa6',
    skyHorizon: '#c9cfd4',
    hemiSky: 0xaab6c2,
    hemiGround: 0x4d463a,
    hemiIntensity: 1.35,
    sunColor: 0xfff1d6,
    sunIntensity: 1.7,
    sunPosition: [10, 42, -78],
    sunTarget: [0, 0, -14],
    exposure: 1.22
  },

  // ------------------------------------------------------------ play area
  world: {
    streetHalfWidth: 6.4,      // player clamp on X
    zNear: 34,                 // player clamp behind spawn
    zFar: -56,                 // player clamp far end of street
    eyeHeight: 1.7,
    walkSpeed: 4.6,
    sprintSpeed: 7.2
  },

  // --------------------------------------------------------------- spawn
  spawn: { position: [0, 26], yaw: 0, pitch: 0 }, // yaw 0 = looking down -Z

  // ------------------------------------------------------------- vehicles
  van:    { position: [-3.1, 0, 6.0],  rotY: 0.42, scale: 1.0 },
  car:    { position: [3.7, 0, -3.0],  rotY: -2.75, scale: 1.0 },

  // -------------------------------------------------------- street pieces
  fallenLog: { position: [-1.4, 0, -12.0], rotZ: 0.06, length: 8.6, radius: 0.42 },
  brokenSlabs: [
    { position: [-2.2, 0.02, -6.5],  rotY: 0.4, rotZ: 0.10, size: [2.6, 0.16, 2.2] },
    { position: [1.8, 0.02, -16.0],  rotY: -0.3, rotZ: -0.08, size: [2.2, 0.14, 2.4] },
    { position: [0.6, 0.03, -26.5],  rotY: 0.9, rotZ: 0.05, size: [3.0, 0.18, 2.6] },
    { position: [-3.4, 0.02, 16.0],  rotY: 0.2, rotZ: -0.06, size: [2.0, 0.12, 1.8] },
    { position: [2.9, 0.02, 8.0],    rotY: -0.7, rotZ: 0.09, size: [1.8, 0.12, 1.6] },
    { position: [-1.0, 0.03, -38.0], rotY: 0.55, rotZ: 0.12, size: [2.8, 0.16, 2.2] }
  ],

  // ---------------------------------------------------------- sandbags
  sandbagWalls: [
    { position: [4.25, 0, -7.0], rotY: 0.05, rows: 3, length: 3.4 },  // checkpoint right
    { position: [-4.55, 0, 13.0], rotY: -0.1, rows: 2, length: 2.6 }  // small stack left
  ],

  // --------------------------------------------------------- barricade
  barricade: { position: [0, 0, -20.0] },

  // ------------------------------------------------------------- rubble
  rubbleSpots: [
    { x: -5.0, z: 8.5,  r: 2.6, count: 26 },
    { x: 2.6,  z: -15.6, r: 3.0, count: 30 },
    { x: -3.6, z: -25.0, r: 2.4, count: 22 },
    { x: 4.6,  z: 12.0,  r: 2.2, count: 18 },
    { x: -4.9, z: -4.0,  r: 2.4, count: 22 },
    { x: 1.6,  z: 22.0,  r: 2.0, count: 16 },
    { x: 5.2,  z: -33.0, r: 2.6, count: 24 },
    { x: -2.3, z: -40.0, r: 3.0, count: 26 }
  ],
  scatteredBricks: 64,

  // ------------------------------------------------------------ grass
  grassTufts: 520,
  // grass grows along sidewalk edges + cracks + rubble
  grassSpots: [
    [-6.2, 28], [-5.9, 20], [-6.3, 4], [-5.8, -8], [-6.1, -18], [-6.0, -30], [-5.6, -44],
    [6.2, 24], [6.0, 12], [6.3, -2], [5.9, -12], [6.2, -22], [6.0, -34], [5.7, -46],
    [-2.2, -6.5], [1.8, -15.8], [0.5, -26.4], [-3.5, 16.2], [2.8, 8.2], [-1.2, -38],
    [-4.6, 0], [4.4, 4], [-3.0, 27], [3.6, 18], [0.2, -44], [-4.2, -34], [4.9, -26]
  ],
  bushes: [
    [-6.1, 24.5], [-6.3, 8], [-5.9, -12], [-6.2, -28], [-6.0, -42],
    [6.1, 18], [6.3, -6], [6.0, -20], [6.2, -38], [-5.7, 30], [5.8, 28], [4.9, -30]
  ],

  // -------------------------------------------------------------- trees
  trees: [
    { file: 'maple.glb',       position: [-7.0, 0, -34.0], height: 8.0,  rotY: 1.2 },
    { file: 'quiver_tree.glb', position: [6.8, 0, -28.0],  height: 5.5,  rotY: -0.8 },
    { file: 'maple.glb',       position: [-7.6, 0, 18.0],  height: 7.0,  rotY: 2.6 },
    { file: 'quiver_tree.glb', position: [7.2, 0, 2.0],    height: 4.5,  rotY: 0.4 }
  ],

  // -------------------------------------------------------- power poles
  // each pole gets a crossarm; cables span between consecutive entries
  poles: [
    { position: [5.7, 0, 0.0],   rotY: -0.06 },
    { position: [5.7, 0, -18.0], rotY: 0.04 },
    { position: [5.7, 0, -36.0], rotY: -0.03 },
    { position: [-5.7, 0, -8.0], rotY: 0.05 }
  ],
  // cable spans: pairs of pole indices, [sag, heightOffset, isBroken]
  cableSpans: [
    { a: 0, b: 1, sag: 0.9,  y: 6.2, broken: false },
    { a: 1, b: 2, sag: 1.1,  y: 6.2, broken: false },
    { a: 3, b: 1, sag: 1.35, y: 6.0, broken: true }  // sags low across the street
  ],

  // --------------------------------------------------------------- props
  props: {
    rustyBarrels: [
      { position: [-4.4, 0, 2.0],  rotY: 0.5,  upright: true },
      { position: [-3.5, 0.32, 3.4], rotY: 1.2, upright: false }
    ],
    plasticBarrel: { position: [4.55, 0, -10.6], rotY: -0.3 },
    barrelCap:     { position: [4.15, 0.02, -9.6], rotY: 0.8 },
    ammoBoxes: [
      { position: [4.25, 0.72, -6.4], rotY: 0.35, scale: 1.0 },  // resting on sandbag wall
      { position: [-0.75, 0.92, -19.6], rotY: -0.5, scale: 1.0 } // on barricade block
    ],
    lantern: { position: [5.35, 2.72, 0.55], rotY: 2.4 },       // hanging from pole arm
    bust:    { position: [-5.9, 0, -16.0], rotY: 0.7 },         // on concrete pedestal
    brickWalls: [
      { position: [-5.75, 0, 9.5],  rotY: 0.12 },
      { position: [-6.05, 0, -24.5], rotY: -0.18 }
    ],
    rat: { position: [-2.6, 0.05, 7.6], rotY: 2.2, length: 0.22 } // little easter egg
  },

  // ------------------------------------------------------------ buildings
  // side: 'left' buildings face +X, 'right' buildings face -X
  buildings: [
    { side: 'left',  z0: 16,  z1: 32,  depth: 10, height: 13.5, floors: 4, seed: 11, setback: 0.0 },
    { side: 'left',  z0: -2,  z1: 16,  depth: 12, height: 16.5, floors: 5, seed: 22, setback: 0.5, brokenRoof: true },
    { side: 'left',  z0: -22, z1: -2,  depth: 9,  height: 13.0, floors: 4, seed: 33, setback: -0.3 },
    { side: 'left',  z0: -40, z1: -22, depth: 14, height: 18.0, floors: 5, seed: 44, setback: 0.8, brokenRoof: true },
    { side: 'right', z0: 14,  z1: 30,  depth: 10, height: 14.5, floors: 4, seed: 55, setback: 0.2 },
    { side: 'right', z0: -4,  z1: 14,  depth: 11, height: 17.5, floors: 5, seed: 66, setback: -0.4, brokenRoof: true },
    { side: 'right', z0: -26, z1: -4,  depth: 9,  height: 13.5, floors: 4, seed: 77, setback: 0.6 },
    { side: 'right', z0: -42, z1: -26, depth: 12, height: 19.0, floors: 5, seed: 88, setback: 0.0 }
  ],
  facadeFaceX: 7.0, // X where building facades sit (sidewalk outer edge)

  // ------------------------------------------------------------- skyline
  skyline: {
    zRange: [-78, -150],
    brokenTower: { position: [-17, 0, -80], size: [14, 36, 12], lean: 0.10 },
    plumes: [
      { position: [-17, 34, -80], rate: 1.0 },   // from broken tower top
      { position: [24, 26, -108], rate: 0.8 }
    ]
  },

  // ------------------------------------------------------------- weapon
  weapon: {
    file: 'rifle.glb',
    viewFov: 58,            // lens used only for gun + hands
    viewScale: 0.8,
    hipPosition: [0.14, -0.16, -0.86],
    hipRotation: [0.015, 0.07, 0.0],
    adsPosition: [0.0, -0.07, -0.62],
    adsFov: 28,             // scope zoom
    hipFov: 75,
    magSize: 5,
    reserveAmmo: 45,
    fireCooldown: 1.15,     // bolt-action rhythm
    reloadTime: 2.9,
    damageRange: 120
  },

  // ---------------------------------------------------------- quality
  quality: {
    // tier multipliers: [low, med, high]
    pixelRatioMul: [0.6, 0.8, 1.0],
    pixelRatioCap: 2.0,
    shadowMapSize: [512, 1024, 2048],
    smokeSprites: [10, 16, 22],
    godRays: [false, false, true],
    muzzleLight: [false, true, true],
    grassMul: [0.45, 0.75, 1.0],
    ivyMul: [0.5, 0.8, 1.0]
  }
};
