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
    fogColor: 0x8f979f,
    fogDensity: 0.0158,
    skyTop: '#46515e',
    skyMid: '#87919d',
    skyHorizon: '#c2c8cd',
    hemiSky: 0xaab6c2,
    hemiGround: 0x4d463a,
    hemiIntensity: 1.22,
    sunColor: 0xffe9c4,
    sunIntensity: 1.5,
    sunPosition: [10, 42, -78],
    sunTarget: [0, 0, -14],
    exposure: 1.16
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

  // abandoned military jeep (GLB hero prop)
  jeep: { position: [-4.35, 0, -30.5], rotY: 0.32, length: 4.7 },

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
  // GLB sandbag walls (width/height override the procedural rows)
  useGLBSandbags: true,
  sandbagWalls: [
    { position: [4.25, 0, -7.0], rotY: 0.05, rows: 3, length: 3.4, width: 2.7, height: 1.02 },  // checkpoint right
    { position: [-4.55, 0, 13.0], rotY: -0.1, rows: 2, length: 2.6, width: 2.1, height: 0.8 }   // small stack left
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
      { position: [4.25, 1.03, -6.4], rotY: 0.35, scale: 1.0 },  // resting on GLB sandbag wall
      { position: [-0.75, 0.92, -19.6], rotY: -0.5, scale: 1.0 } // on barricade block
    ],
    lantern: { position: [5.35, 2.72, 0.55], rotY: 2.4 },       // hanging from pole arm
    bust:    { position: [-5.9, 0, -16.0], rotY: 0.7 },         // on concrete pedestal
    brickWalls: [
      { position: [-5.75, 0, 9.5],  rotY: 0.12 },
      { position: [-6.05, 0, -24.5], rotY: -0.18 }
    ],
    rat: { position: [-2.6, 0.05, 7.6], rotY: 2.2, length: 0.22 }, // little easter egg
    gloves: { position: [3.5, 1.01, -6.5], rotY: 2.35, size: 0.26 } // dropped on the checkpoint wall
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

  /* ---------------------------------------------- zombie outbreak */
  zombies: {
    cap: [8, 12, 16],              // active zombies per quality tier
    spawnInterval: 5.5,            // seconds between spawns
    hp: 110,
    damage: [7, 14],               // per-hit range
    detectRange: 22,
    hearingRange: 45,
    attackRange: 1.9,
    attackCd: 1.25,
    chaseMin: 2.0,
    chaseMax: 3.4,
    spawnPoints: [
      [-5.6, -27], [5.8, -26], [0, -49], [-3.2, -42],
      [5.9, 8], [-5.8, 22], [4.8, 18], [-4.9, -8],
      [2.5, 30], [-2.8, 14], [6.0, -44], [-5.2, 4]
    ]
  },

  /* ---------------------------------------------- arsenal */
  weapons: [
    {
      file: 'rifle.glb', name: '7.62 BOLT-ACTION',
      auto: false, bolt: true, cooldown: 1.15, magSize: 5, reserve: 45, reserveMax: 90,
      reloadTime: 2.1, damage: 130, adsFov: 50,
      hipPosition: [0.26, -0.24, -0.5], adsPosition: [0.0, -0.128, -0.34],
      hipRotation: [0.02, -0.10, 0.02],
      recoilZ: 0.09, recoilX: 0.035, kickPitch: 0.028, kickYaw: 0.014,
      flashSize: 0.3, sound: 'gunshot', fitLength: 1.05
    },
    {
      file: 'gun_akm.glb', name: 'AKM 7.62',
      auto: true, bolt: false, cooldown: 0.105, magSize: 30, reserve: 60, reserveMax: 180,
      reloadTime: 2.4, damage: 36, adsFov: 55,
      hipPosition: [0.22, -0.16, -0.5], adsPosition: [0.0, -0.118, -0.32],
      hipRotation: [0.02, -0.09, 0.02],
      recoilZ: 0.045, recoilX: 0.02, kickPitch: 0.011, kickYaw: 0.009,
      flashSize: 0.26, sound: 'rifleAuto', fitLength: 1.0
    },
    {
      file: 'gun_ar15.glb', name: 'AR-15 5.56',
      auto: true, bolt: false, cooldown: 0.092, magSize: 30, reserve: 90, reserveMax: 210,
      reloadTime: 2.2, damage: 30, adsFov: 55,
      hipPosition: [0.22, -0.16, -0.5], adsPosition: [0.0, -0.115, -0.32],
      hipRotation: [0.02, -0.09, 0.02],
      recoilZ: 0.04, recoilX: 0.018, kickPitch: 0.009, kickYaw: 0.007,
      flashSize: 0.24, sound: 'rifleAuto', fitLength: 1.0
    },
    {
      file: 'gun_rpg.glb', name: 'RPG-7',
      auto: false, bolt: false, cooldown: 2.4, magSize: 1, reserve: 3, reserveMax: 8,
      reloadTime: 3.2, damage: 0, adsFov: 60, projectile: true,
      hipPosition: [0.22, -0.26, -0.42], adsPosition: [0.0, -0.16, -0.3],
      hipRotation: [0.02, -0.08, 0.02],
      recoilZ: 0.12, recoilX: 0.05, kickPitch: 0.04, kickYaw: 0.02,
      flashSize: 0.5, sound: 'rpgLaunch', fitLength: 0.8
    }
  ],

  /* ---------------------------------------------- ammo pickups */
  ammoPickups: {
    amount: 30,
    respawnDelay: 30,
    points: [
      { x: 3.0,  z: -7.4,  type: 'ammo', size: 0.55 },
      { x: -3.1, z: 13.1,  type: 'mags', size: 0.42 },
      { x: 0.6,  z: -21.6, type: 'ammo', size: 0.5 },
      { x: -5.0, z: -24.0, type: 'mags', size: 0.42 },
      { x: 5.0,  z: -34.0, type: 'ammo', size: 0.5 },
      { x: -0.9, z: 9.2,   type: 'mags', size: 0.42 },
      { x: 3.4,  z: 24.0,  type: 'ammo', size: 0.5 },
      { x: -5.4, z: -38.0, type: 'mags', size: 0.42 }
    ]
  },

  /* ---------------------------------------------- truck */
  truck: {
    position: [1.6, 0, 27.0], rotY: 2.79, length: 5.1,   // angled, facing down-street
    maxFwd: 13, maxRev: 5, accel: 7.5
  },

  /* ---------------------------------------------- apocalypse dressing */
  fires: [
    { pos: [-2.9, 0.1, 6.4],   size: 0.85 },
    { pos: [3.3, 0.05, -16.3], size: 0.7 },
    { pos: [-4.7, 0.05, -22.6], size: 0.6 }
  ],
  burntCars: [
    { pos: [-4.6, 0, 17.0], rotY: 0.7 },
    { pos: [4.9, 0, -40.0], rotY: -0.9 }
  ],
  roadblocks: [
    { pos: [0, 0, -45.5], rotY: 0.06, blocks: [[-2.1, 0.15], [-0.4, -0.2], [1.2, 0.1], [2.6, -0.1]] }
  ],

  // ------------------------------------------------------------- weapon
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
    pixelRatioCap: 2.0,
    shadowMapSize: [512, 1024, 2048],
    smokeSprites: [10, 16, 22],
    godRays: [false, false, true],
    muzzleLight: [false, true, true],
    grassMul: [0.45, 0.75, 1.0],
    ivyMul: [0.5, 0.8, 1.0]
  }
};
