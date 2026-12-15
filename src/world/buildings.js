/**
 * Buildings: procedural brick apartment blocks lining the street.
 * Facade textures (brick + broken windows + moss stains) are generated
 * per-building; silhouettes get cornices, parapets, balconies and some
 * collapsed roofs. Behind them: a foggy skyline with a broken tower.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config.js';
import { facadeTexture, concreteTexture } from './textures.js';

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

export function buildBuildings(scene, shootables) {
  const FX = CONFIG.facadeFaceX;

  for (const b of CONFIG.buildings) {
    const rand = mulberry(b.seed);
    const len = b.z1 - b.z0;
    const zc = (b.z0 + b.z1) / 2;
    const dir = b.side === 'left' ? 1 : -1;          // facing direction on X
    const cx = dir * (FX + b.depth / 2 + b.setback);

    const palette = BRICK_PALETTES[Math.floor(rand() * BRICK_PALETTES.length)];
    const facadeTex = facadeTexture({
      floors: b.floors,
      cols: Math.max(3, Math.round(len / 4.2)),
      seed: b.seed,
      brick: palette
    });
    const sideTex = concreteTexture('#7d7268', b.seed);

    const facadeMat = new THREE.MeshStandardMaterial({ map: facadeTex, roughness: 0.92 });
    const sideMat = new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.96, color: 0xc4bbb0 });

    // material order for BoxGeometry: [+x, -x, +y, -y, +z, +z]
    const mats = b.side === 'left'
      ? [facadeMat, sideMat, sideMat, sideMat, sideMat, sideMat]
      : [sideMat, facadeMat, sideMat, sideMat, sideMat, sideMat];

    const body = new THREE.Mesh(new THREE.BoxGeometry(b.depth, b.height, len), mats);
    body.position.set(cx, b.height / 2, zc);
    body.castShadow = true;
    body.receiveShadow = true;
    body.userData.shootable = true;
    scene.add(body);
    shootables.push(body);

    // ---- cornice + parapet
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x9d9484, roughness: 0.9 });
    const cornice = new THREE.Mesh(
      new THREE.BoxGeometry(b.depth + 0.5, 0.45, len + 0.5),
      trimMat
    );
    cornice.position.set(cx, b.height - 0.25, zc);
    cornice.castShadow = true;
    scene.add(cornice);

    const parapet = new THREE.Mesh(
      new THREE.BoxGeometry(b.depth + 0.35, 0.8, len + 0.35),
      sideMat
    );
    parapet.position.set(cx, b.height + 0.4, zc);
    parapet.castShadow = true;
    scene.add(parapet);

    // ---- balconies on a couple of floors
    const balconyCount = Math.max(1, b.floors - 2);
    for (let i = 0; i < balconyCount; i++) {
      if (rand() < 0.35) continue;
      const fy = (i + 1.15) * (b.height / b.floors);
      const bz = z0z1(b, rand);
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(1.25, 0.16, 2.6),
        trimMat
      );
      slab.position.set(dir * (FX + b.setback + 0.55), fy, bz);
      slab.castShadow = true;
      scene.add(slab);
      // railing
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.85, 2.6),
        new THREE.MeshStandardMaterial({ color: 0x2c2c2e, roughness: 0.8, metalness: 0.4 })
      );
      rail.position.set(dir * (FX + b.setback + 1.12), fy + 0.5, bz);
      rail.castShadow = true;
      scene.add(rail);
      // collapsed railing on some
      if (rand() < 0.4) {
        const drop = rail.clone();
        drop.position.y = 0.09;
        drop.rotation.x = Math.PI / 2 * (0.7 + rand() * 0.3);
        scene.add(drop);
        scene.remove(rail);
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
          cx + (rand() - 0.5) * b.depth * 0.6,
          b.height + 0.9 + rand() * 0.5,
          zc + (rand() - 0.5) * len * 0.7
        );
        slab.rotation.set((rand() - 0.5) * 0.8, rand() * Math.PI, (rand() - 0.5) * 0.8);
        slab.castShadow = true;
        scene.add(slab);
      }
      // broken outer wall stub
      const stub = new THREE.Mesh(
        new THREE.BoxGeometry(0.3, 1.6 + rand(), 3 + rand() * 2),
        sideMat
      );
      stub.position.set(dir * (FX + b.setback + b.depth / 2 - 0.2), b.height + 1.4, zc + (rand() - 0.5) * len * 0.5);
      stub.rotation.z = (rand() - 0.5) * 0.15;
      stub.castShadow = true;
      scene.add(stub);
    }
  }

  // ------------------------------------------------------- roofscape row
  // darker taller blocks behind the street fronts for silhouette variety
  const roofGeos = [];
  const rr = mulberry(999);
  for (let i = 0; i < 10; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const w = 8 + rr() * 8, h = 16 + rr() * 12, d = 10 + rr() * 8;
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(side * (24 + rr() * 10), h / 2, 30 - i * 7 - rr() * 6);
    roofGeos.push(g);
  }
  const roofscape = new THREE.Mesh(
    mergeGeometries(roofGeos),
    new THREE.MeshStandardMaterial({ color: 0x6a6157, roughness: 1 })
  );
  scene.add(roofscape);

  // ------------------------------------------------------------- skyline
  const skGeos = [];
  const sr = mulberry(1234);
  for (let i = 0; i < 34; i++) {
    const x = (sr() - 0.5) * 170;
    if (Math.abs(x) < 9) continue;                 // keep the street corridor open to the sky
    const w = 8 + sr() * 16, h = 22 + sr() * 40, d = 8 + sr() * 14;
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, h / 2, CONFIG.skyline.zRange[0] - sr() * (CONFIG.skyline.zRange[1] - CONFIG.skyline.zRange[0]));
    skGeos.push(g);
  }
  const skyline = new THREE.Mesh(
    mergeGeometries(skGeos),
    new THREE.MeshStandardMaterial({ color: 0x7b8288, roughness: 1 })
  );
  scene.add(skyline);

  // --------------------------------------------------- broken hero tower
  const bt = CONFIG.skyline.brokenTower;
  const tower = new THREE.Mesh(
    new THREE.BoxGeometry(...bt.size),
    new THREE.MeshStandardMaterial({ color: 0x707880, roughness: 1 })
  );
  tower.position.set(bt.position[0], bt.size[1] / 2, bt.position[2]);
  tower.rotation.z = bt.lean;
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

  return {};
}

function z0z1(b, rand) {
  return b.z0 + rand() * (b.z1 - b.z0);
}
