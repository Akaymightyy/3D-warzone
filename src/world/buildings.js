/**
 * Buildings: procedural brick blocks across the district network.
 * v2 schema (CONFIG.buildings): each entry is placed in its own local
 * frame — facade on local +X, rotated by rotY — so buildings can front
 * any street. Facade textures (brick + broken windows + moss) are
 * generated per building; silhouettes get cornices, parapets, balconies
 * and some collapsed roofs. A foggy skyline rings the whole map.
 */
import * as THREE from 'three';
import { pbr, pbrReal, worldUV } from './pbr.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config.js';
import { facadeTexture, concreteTexture } from './textures.js';
import { buildArchBuilding } from './archbuildings.js';
import { distantFacadeTexture, towerFacadeTexture, TOWER_TILE } from './archkit.js';

function mulberry(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const BRICK_PALETTES = [
  '#a9856a', '#9c7a63', '#b08d72', '#8e7461', '#a68e79', '#997e6c', '#b8997c', '#9d8268'
];


/** BoxGeometry UVs in world metres: walls tile every TOWER_TILE, roofs/floors sample the solid parapet band. */
function worldScaleBoxUV(g, w, h, d, x, z) {
  const uv = g.attributes.uv;
  const ou = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;   // per-tower offset (no RNG draw: keeps the layout identical)
  const dims = [[d, h], [d, h], [null], [null], [w, h], [w, h]];   // +x -x +y -y +z -z
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      if (f === 2 || f === 3) { uv.setXY(k, 0.5, 0.985); continue; }     // roof / underside
      const [fw, fh] = dims[f];
      uv.setXY(k, uv.getX(k) * fw / TOWER_TILE.w + ou, uv.getY(k) * fh / TOWER_TILE.h);
    }
  }
  uv.needsUpdate = true;
}
export function buildBuildings(scene, shootables, obstacles = []) {
  const solid = (x, z, w, d) => obstacles.push({ rect: [x - w / 2, z - d / 2, x + w / 2, z + d / 2] });
  for (const b of CONFIG.buildings) {
    // arch pass: constructed facades for the polished zones (footprint,
    // position and obstacle rect stay exactly the spec's)
    if (b.arch) { buildArchBuilding(scene, shootables, b); continue; }
    const rand = mulberry(b.seed);
    const g = new THREE.Group();
    g.position.set(b.x, 0, b.z);
    g.rotation.y = b.rotY || 0;
    scene.add(g);

    const palette = BRICK_PALETTES[Math.floor(rand() * BRICK_PALETTES.length)];
    const facadeTex = facadeTexture({
      floors: b.floors,
      cols: Math.max(3, Math.round(b.w / 4.2)),
      seed: b.seed,
      brick: palette
    });
    const facadeMat = pbr(new THREE.MeshStandardMaterial({ map: facadeTex, roughness: 0.92 }), 'wall', b.w / 4, b.h / 4);
    // blank walls: photo concrete or stone, picked by the building's seed
    const stone = b.seed % 3 === 0;
    const sideMat = pbrReal(new THREE.MeshStandardMaterial(), stone ? 'stone100' : 'concrete012', 1, 1);
    sideMat.color.setHex(stone ? 0xd8d0c4 : 0xeeeef0);

    // material order for BoxGeometry: [+x, -x, +y, -y, +z, -z]
    // local +x face is the facade; optional facade on ±z for EW frontage
    const mats = [facadeMat, sideMat, sideMat, sideMat, sideMat, sideMat];
    if (b.facadeZ === -1) mats[5] = facadeMat;
    if (b.facadeZ === 1) mats[4] = facadeMat;

    const painted = mats.map((m, i) => (m === facadeMat ? i : -1)).filter((i) => i >= 0);
    const body = new THREE.Mesh(worldUV(new THREE.BoxGeometry(b.d, b.h, b.w), 3.2, painted), mats);
    body.position.y = b.h / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    body.userData.shootable = true;
    g.add(body);
    shootables.push(body);

    // ---- cornice + parapet
    const trimMat = pbr(new THREE.MeshStandardMaterial({ color: 0x9d9484, roughness: 0.9 }), 'wall', 3, 1);
    const cornice = new THREE.Mesh(
      new THREE.BoxGeometry(b.d + 0.5, 0.45, b.w + 0.5),
      trimMat
    );
    cornice.position.y = b.h - 0.25;
    cornice.castShadow = true;
    g.add(cornice);

    const parapet = new THREE.Mesh(
      new THREE.BoxGeometry(b.d + 0.35, 0.8, b.w + 0.35),
      sideMat
    );
    parapet.position.y = b.h + 0.4;
    parapet.castShadow = true;
    g.add(parapet);

    // ---- balconies on a couple of floors (facade line = local +d/2)
    const balconyCount = Math.max(1, b.floors - 2);
    for (let i = 0; i < balconyCount; i++) {
      if (rand() < 0.35) continue;
      const fy = (i + 1.15) * (b.h / b.floors);
      const bz = (rand() - 0.5) * (b.w - 2.6);
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(1.25, 0.16, 2.6),
        trimMat
      );
      slab.position.set(b.d / 2 + 0.55, fy, bz);
      slab.castShadow = true;
      g.add(slab);
      // railing
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.85, 2.6),
        new THREE.MeshStandardMaterial({ color: 0x2c2c2e, roughness: 0.8, metalness: 0.4 })
      );
      rail.position.set(b.d / 2 + 1.12, fy + 0.5, bz);
      rail.castShadow = true;
      g.add(rail);
      // collapsed railing on some
      if (rand() < 0.4) {
        const drop = rail.clone();
        drop.position.y = 0.09;
        drop.rotation.x = Math.PI / 2 * (0.7 + rand() * 0.3);
        g.add(drop);
        g.remove(rail);
      }
    }

    // ---- collapsed roof: jagged concrete slabs
    if (b.brokenRoof) {
      const rubMat = new THREE.MeshStandardMaterial({
        map: concreteTexture('#8a857c', b.seed + 3), roughness: 1
      });
      for (let i = 0; i < 4; i++) {
        const slab = new THREE.Mesh(
          new THREE.BoxGeometry(2.2 + rand() * 2, 0.24, 2.6 + rand() * 2),
          rubMat
        );
        slab.position.set(
          (rand() - 0.5) * b.d * 0.6,
          b.h + 0.9 + rand() * 0.5,
          (rand() - 0.5) * b.w * 0.7
        );
        slab.rotation.set((rand() - 0.5) * 0.8, rand() * Math.PI, (rand() - 0.5) * 0.8);
        slab.castShadow = true;
        g.add(slab);
      }
      // broken outer wall stub
      const stub = new THREE.Mesh(
        new THREE.BoxGeometry(0.3, 1.6 + rand(), 3 + rand() * 2),
        sideMat
      );
      stub.position.set(b.d / 2 - 0.2, b.h + 1.4, (rand() - 0.5) * b.w * 0.5);
      stub.rotation.z = (rand() - 0.5) * 0.15;
      stub.castShadow = true;
      g.add(stub);
    }
  }

  // --------------------------------------------------- ruin roofscape row
  // darker taller blocks rising behind the danger-zone ruins.
  // Zone-parameterized: skyline.roofscape === null skips it, otherwise
  // { spots, color } replaces the sector-7 defaults (untouched zones keep
  // the original row exactly).
  const SK = CONFIG.skyline || {};
  const RS = SK.roofscape;
  if (RS !== null) {
    const roofGeos = [];
    const rr = mulberry(RS?.seed ?? 999);
    const roofSpots = RS?.spots || [
      [-28, -48], [-14, -56], [-24, -68], [-10, -80], [16, -56], [28, -70],
      [-62, -74], [-50, -84], [40, -78], [62, -48]
    ];
    for (let i = 0; i < roofSpots.length; i++) {
      const [x, z] = roofSpots[i];
      const w = (RS?.wMin ?? 8) + rr() * (RS?.wVar ?? 8),
        h = (RS?.hMin ?? 14) + rr() * (RS?.hVar ?? 12),
        d = (RS?.dMin ?? 9) + rr() * (RS?.dVar ?? 8);
      const g = new THREE.BoxGeometry(w, h, d);
      const px = x + (rr() - 0.5) * 4, pz = z + (rr() - 0.5) * 4;
      g.translate(px, h / 2, pz);
      solid(px, pz, w, d);
      roofGeos.push(g);
    }
    const roofscape = new THREE.Mesh(
      mergeGeometries(roofGeos),
      new THREE.MeshStandardMaterial({ color: RS?.color ?? 0x6a6157, roughness: 1 })
    );
    scene.add(roofscape);
  }

  // ------------------------------------------------------------- skyline
  // ring of distant towers around the whole district map — parameterized
  // per zone (count/heights/colour/seed); defaults = sector 7
  const skGeos = [];
  const RG = SK.ring || {};
  const sr = mulberry(RG.seed ?? 1234);
  const ring = [];
  const ringCount = RG.count ?? 46;
  const ringW = RG.width ?? 240, ringOut = RG.out ?? 102, ringSpread = RG.spread ?? 36;
  for (let i = 0; i < ringCount; i++) {
    const side = i % 4;
    if (side === 0) ring.push([(sr() - 0.5) * ringW, -ringOut - sr() * ringSpread]);
    else if (side === 1) ring.push([(sr() - 0.5) * ringW, ringOut - 58 + sr() * ringSpread]);
    else if (side === 2) ring.push([-ringOut + 28 - sr() * ringSpread, -90 + sr() * 128]);
    else ring.push([ringOut - 28 + sr() * ringSpread, -90 + sr() * 128]);
  }
  for (const [x, z] of ring) {
    const w = (RG.wMin ?? 8) + sr() * (RG.wVar ?? 16),
      h = (RG.hMin ?? 22) + sr() * (RG.hVar ?? 40),
      d = (RG.dMin ?? 8) + sr() * (RG.dVar ?? 14);
    const g = new THREE.BoxGeometry(w, h, d);
    if (RG.worldUV !== false) worldScaleBoxUV(g, w, h, d, x, z);
    g.translate(x, h / 2, z);
    skGeos.push(g);
    solid(x, z, w, d);
    // stepped rooftop masses so the skyline never reads as raw slabs:
    // machine-room block + staggered upper volume + occasional mast
    if (sr() < 0.8) {
      const mw = w * (0.32 + sr() * 0.2), mh = 1.6 + sr() * 2.6;
      const mg = new THREE.BoxGeometry(mw, mh, d * (0.3 + sr() * 0.2));
      mg.translate(x + (sr() - 0.5) * w * 0.3, h + mh / 2, z + (sr() - 0.5) * d * 0.3);
      skGeos.push(mg);
    }
    if (sr() < 0.55) {
      const sw = w * 0.7, sh = h * (0.14 + sr() * 0.16);
      const sg = new THREE.BoxGeometry(sw, sh, d * 0.72);
      sg.translate(x + (sr() - 0.5) * 2, h + sh / 2, z + (sr() - 0.5) * 2);
      skGeos.push(sg);
    }
    if (sr() < 0.4) {
      const ah = 3 + sr() * 6;
      const ag = new THREE.CylinderGeometry(0.18, 0.28, ah, 5);
      ag.translate(x + (sr() - 0.5) * w * 0.5, h + ah / 2, z + (sr() - 0.5) * d * 0.5);
      skGeos.push(ag);
    }
  }
  const ringHex = '#' + (RG.color ?? 0x7b8288).toString(16).padStart(6, '0');
  // worldUV zones get a hi-res curtain-wall tile mapped in metres (windows keep a real size on every tower)
  const ringTex = RG.worldUV !== false ? towerFacadeTexture(ringHex, (RG.seed ?? 1234) % 7, { lit: RG.lit ?? CONFIG.mood.towerLit ?? 0.07, sky: CONFIG.mood.skyMid }) : distantFacadeTexture(ringHex, (RG.seed ?? 1234) % 7);
  if (RG.worldUV === false) { ringTex.repeat.set(2, 3); ringTex.needsUpdate = true; }
  const skyline = new THREE.Mesh(
    mergeGeometries(skGeos),
    new THREE.MeshStandardMaterial({ map: ringTex, roughness: 0.95 })
  );
  scene.add(skyline);

  // --------------------------------------------------- broken hero tower
  if (SK.brokenTower) {
    const bt = SK.brokenTower;
    const tower = new THREE.Mesh(
      new THREE.BoxGeometry(...bt.size),
      new THREE.MeshStandardMaterial({ color: 0x707880, roughness: 1 })
    );
    tower.position.set(bt.position[0], bt.size[1] / 2, bt.position[2]);
    tower.rotation.z = bt.lean;
    solid(bt.position[0], bt.position[2], bt.size[0] + 3, bt.size[2]);
    scene.add(tower);

    // snapped-off top slab
    const top = new THREE.Mesh(
      new THREE.BoxGeometry(bt.size[0] * 0.7, 4, bt.size[2] * 0.7),
      new THREE.MeshStandardMaterial({ color: 0x7d858c, roughness: 1 })
    );
    top.position.set(bt.position[0] + 2.4, bt.size[1] + 1.2, bt.position[2] + 1);
    top.rotation.z = bt.lean + 0.16;
    top.rotation.x = 0.1;
    scene.add(top);
  }

  // ------------------------------------------- M01 rescue safehouse
  // Two-room enterable house from CONFIG.rescueHouse (set by the Ashford
  // zone's open houses). Every wall segment is its own shootable mesh +
  // obstacle rect; the door gaps between the rects stay open so the
  // player, zombies and the hostage can walk through them.
  buildRescueHouse(scene, shootables, obstacles);

  return {};
}

function buildRescueHouse(scene, shootables, obstacles) {
  const H = CONFIG.rescueHouse;
  if (!H) return;
  const rand = mulberry(H.seed);

  const wallMat = pbrReal(new THREE.MeshStandardMaterial(), 'stone100', 1, 1);
  const inMat = pbrReal(new THREE.MeshStandardMaterial(), 'concrete012', 1, 1);
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x6f6659, roughness: 0.92 });
  const floorMat = new THREE.MeshStandardMaterial({
    map: concreteTexture('#a89d8e', H.seed + 2), roughness: 0.98, color: 0xb0a698
  });

  const box = (x0, z0, x1, z1, y0, y1, mat) => {
    const geo = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
    const m = new THREE.Mesh(mat === wallMat || mat === inMat ? worldUV(geo, 2.6) : geo, mat);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.shootable = true;
    scene.add(m);
    shootables.push(m);
    return m;
  };

  // ---- walls (obstacle rects are the collision truth, mesh follows)
  for (const [x0, z0, x1, z1] of H.walls) {
    box(x0, z0, x1, z1, 0, H.wallH, wallMat);
    obstacles.push({ rect: [x0, z0, x1, z1] });
  }

  // ---- lintels above the two doors (visual, no collision)
  box(H.doorFront[0] - 0.8, -28.15, H.doorFront[0] + 0.8, -27.85, 2.15, H.wallH, trimMat);
  box(28.85, H.doorRoom[1] - 0.7, 29.15, H.doorRoom[1] + 0.7, 2.15, H.wallH, trimMat);

  // ---- floor slab (interior only)
  box(25, -28, 35, -20, 0, 0.09, floorMat).receiveShadow = true;

  // ---- partial roof over the west room (keeps the hostage room lit)
  box(24.9, -28.1, 29.3, -19.9, H.wallH, H.wallH + 0.22, trimMat);

  // ---- furniture: table, crates, shelf, hanging bulb
  const table = box(33.1, -26.2, 34.3, -25.2, 0.55, 1.1, trimMat);
  table.castShadow = true;
  box(26, -21.6, 26.6, -21, 0, 0.62, inMat);
  box(26.7, -21.5, 27.2, -21, 0, 0.46, inMat);
  box(34.55, -21.9, 34.85, -20.4, 0.9, 1.05, inMat);      // wall shelf
  box(34.55, -21.9, 34.85, -20.4, 1.7, 1.85, inMat);
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.09, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xffd9a0 })
  );
  bulb.position.set(H.x + 0.6, 2.55, H.z + 0.4);
  scene.add(bulb);
  const cord = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.012, 0.62, 4),
    trimMat
  );
  cord.position.set(H.x + 0.6, H.wallH - 0.36, H.z + 0.4);
  scene.add(cord);

  // fallen chair next to the hostage — someone was here
  const chair = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.08, 0.5),
    trimMat
  );
  chair.position.set(H.hostage[0] + 0.9, 0.28, H.hostage[1] + 0.75);
  chair.rotation.set(Math.PI / 2 * 0.86, rand() * 2, 0.14);
  chair.castShadow = true;
  chair.userData.shootable = true;
  scene.add(chair);
  shootables.push(chair);
}
