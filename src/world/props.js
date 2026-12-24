/**
 * Military props: sandbag walls, checkpoint barricade, rubble piles,
 * rebar, scattered bricks. Sandbags are merged into single meshes.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config.js';
import { sandbagTexture, concreteTexture, woodTexture, rustTexture } from './textures.js';

function mulberry(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function makeSandbagStack({ rows, length }) {
  const geos = [];
  const rand = mulberry(rows * 100 + length * 10);
  const bagLen = length / Math.ceil(length / 0.85);
  const cols = Math.ceil(length / 0.85);
  for (let r = 0; r < rows; r++) {
    const count = cols - r;
    for (let i = 0; i < count; i++) {
      const g = new THREE.SphereGeometry(0.28, 8, 6);
      g.scale(1.35, 0.55, 0.82);
      const x = (i - (count - 1) / 2) * bagLen + (rand() - 0.5) * 0.06;
      const y = 0.17 + r * 0.27;
      const z = (rand() - 0.5) * 0.1;
      const m = new THREE.Matrix4()
        .makeRotationY((rand() - 0.5) * 0.3)
        .setPosition(x, y, z);
      g.applyMatrix4(m);
      geos.push(g);
    }
  }
  return geos;
}

export function buildProps(scene, shootables, { boxContainers = true } = {}) {
  const rand = mulberry(808);

  // ------------------------------------------------------ sandbag walls
  // (GLB sandbag walls are placed by world/index.js when useGLBSandbags is on;
  //  this procedural path stays as the low-cost fallback.)
  if (!CONFIG.useGLBSandbags) {
    const bagMat = new THREE.MeshStandardMaterial({
      map: sandbagTexture(), roughness: 1
    });
    for (const w of CONFIG.sandbagWalls) {
      const stack = new THREE.Mesh(mergeGeometries(makeSandbagStack(w)), bagMat);
      stack.position.set(w.position[0], 0, w.position[2]);
      stack.rotation.y = w.rotY || 0;
      stack.castShadow = true;
      stack.receiveShadow = true;
      stack.userData.shootable = true;
      scene.add(stack);
      shootables.push(stack);
    }
  }

  // -------------------------------------------------------- barricade
  const B = CONFIG.barricade.position;
  const concMat = new THREE.MeshStandardMaterial({
    map: concreteTexture('#817e77', 15), roughness: 1
  });
  const block1 = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.85, 0.85), concMat);
  block1.position.set(B[0] - 1.9, 0.43, B[2]);
  block1.castShadow = true; block1.receiveShadow = true; block1.userData.shootable = true;
  scene.add(block1); shootables.push(block1);

  const block2 = block1.clone();
  block2.position.set(B[0] + 1.7, 0.43, B[2] + 0.15);
  scene.add(block2); shootables.push(block2);

  // plank barrier between the blocks
  const woodMat = new THREE.MeshStandardMaterial({
    map: woodTexture('#5a4632', 18), roughness: 1
  });
  for (let i = 0; i < 4; i++) {
    const plank = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.22, 0.05), woodMat);
    plank.position.set(B[0], 0.9 + i * 0.42, B[2] - 0.05);
    plank.rotation.z = (rand() - 0.5) * 0.12;
    plank.rotation.y = (rand() - 0.5) * 0.08;
    plank.castShadow = true; plank.userData.shootable = true;
    scene.add(plank); shootables.push(plank);
  }
  // rusty supports
  const metalMat = new THREE.MeshStandardMaterial({
    map: rustTexture('#55565a', 22), roughness: 0.6, metalness: 0.6
  });
  for (const sx of [-1.5, 1.45]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.5, 6), metalMat);
    post.position.set(B[0] + sx, 1.1, B[2] - 0.12);
    post.rotation.z = sx * 0.05;
    post.castShadow = true;
    scene.add(post);
  }

  // ------------------------------------------------- rubble + rebar
  const rubbleMat = new THREE.MeshStandardMaterial({ color: 0x635f58, roughness: 1, flatShading: true });
  const rubbleMat2 = new THREE.MeshStandardMaterial({ color: 0x4e4a44, roughness: 1, flatShading: true });
  const rubbleGeos = [];
  const brickGeos = [];
  for (const spot of CONFIG.rubbleSpots) {
    for (let i = 0; i < spot.count; i++) {
      const s = 0.1 + rand() * (0.4 * spot.r * 0.35);
      const g = new THREE.DodecahedronGeometry(s, 0);
      const a = rand() * Math.PI * 2;
      const rr = rand() * spot.r;
      const m = new THREE.Matrix4()
        .makeRotationFromEuler(new THREE.Euler(rand() * 3, rand() * 3, rand() * 3))
        .setPosition(spot.x + Math.cos(a) * rr, s * 0.5, spot.z + Math.sin(a) * rr);
      g.applyMatrix4(m);
      (rand() < 0.7 ? rubbleGeos : brickGeos).push(g);
    }
  }
  const rubble = new THREE.Mesh(mergeGeometries(rubbleGeos), rubbleMat);
  rubble.castShadow = true; rubble.receiveShadow = true; rubble.userData.shootable = true;
  scene.add(rubble); shootables.push(rubble);
  const bricks = new THREE.Mesh(mergeGeometries(brickGeos),
    new THREE.MeshStandardMaterial({ color: 0x7d5c44, roughness: 1, flatShading: true }));
  bricks.castShadow = true; bricks.userData.shootable = true;
  scene.add(bricks); shootables.push(bricks);

  // scattered loose bricks (across the whole district network)
  const looseBrickGeos = [];
  for (let i = 0; i < CONFIG.scatteredBricks; i++) {
    const g = new THREE.BoxGeometry(0.22, 0.09, 0.11);
    const x = (rand() - 0.5) * 60;
    const z = -70 + rand() * 96;
    const m = new THREE.Matrix4()
      .makeRotationFromEuler(new THREE.Euler(0, rand() * 3, (rand() - 0.5) * 0.2))
      .setPosition(x, 0.045, z);
    g.applyMatrix4(m);
    looseBrickGeos.push(g);
  }
  const looseBricks = new THREE.Mesh(mergeGeometries(looseBrickGeos),
    new THREE.MeshStandardMaterial({ color: 0x77543e, roughness: 1 }));
  looseBricks.userData.shootable = true;
  scene.add(looseBricks); shootables.push(looseBricks);

  // rebar sticking out of the piles
  const rebarGeos = [];
  for (const spot of CONFIG.rubbleSpots.slice(0, 5)) {
    for (let i = 0; i < 3; i++) {
      const g = new THREE.CylinderGeometry(0.02, 0.02, 0.9 + rand() * 1.2, 4);
      const m = new THREE.Matrix4()
        .makeRotationFromEuler(new THREE.Euler((rand() - 0.5) * 1.6, rand() * 3, (rand() - 0.5) * 1.6))
        .setPosition(spot.x + (rand() - 0.5) * spot.r, 0.5, spot.z + (rand() - 0.5) * spot.r);
      g.applyMatrix4(m);
      rebarGeos.push(g);
    }
  }
  const rebar = new THREE.Mesh(mergeGeometries(rebarGeos),
    new THREE.MeshStandardMaterial({ color: 0x5c4632, roughness: 0.7, metalness: 0.6 }));
  rebar.castShadow = true;
  scene.add(rebar);

  // ------------------------------------------------- bust pedestal
  const pedestal = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.9, 0.62), concMat);
  pedestal.position.set(CONFIG.props.bust.position[0], 0.45, CONFIG.props.bust.position[2]);
  pedestal.rotation.y = 0.3;
  pedestal.castShadow = true; pedestal.receiveShadow = true; pedestal.userData.shootable = true;
  scene.add(pedestal); shootables.push(pedestal);

  // ------------------------------------------- military watchtowers
  const towerMat = new THREE.MeshStandardMaterial({
    map: woodTexture('#4d4034', 29), roughness: 1
  });
  for (const wt of CONFIG.watchtowers) {
    const t = new THREE.Group();
    // four splayed legs
    for (const [lx, lz] of [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 5.2, 0.18), towerMat);
      leg.position.set(lx * 0.82, 2.6, lz * 0.82);
      leg.rotation.z = -lx * 0.075;
      leg.rotation.x = lz * 0.075;
      leg.castShadow = true;
      t.add(leg);
    }
    // platform + cabin + roof
    const deck = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.14, 3.0), towerMat);
    deck.position.y = 5.2;
    deck.castShadow = true;
    t.add(deck);
    const cabinMat = new THREE.MeshStandardMaterial({
      map: rustTexture('#5d6355', 31), roughness: 0.9, metalness: 0.2
    });
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.5, 2.4), cabinMat);
    cabin.position.y = 6.1;
    cabin.castShadow = true;
    cabin.userData.shootable = true;
    t.add(cabin);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.1, 2.9), towerMat);
    roof.position.y = 7.0;
    roof.rotation.z = 0.05;
    roof.castShadow = true;
    t.add(roof);
    // ladder
    for (const rx of [-0.18, 0.18]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 5.0, 0.05), towerMat);
      rail.position.set(rx, 2.5, 1.62);
      t.add(rail);
    }
    t.position.set(wt.position[0], 0, wt.position[2]);
    t.rotation.y = wt.rotY || 0;
    scene.add(t);
    shootables.push(t);
  }

  // ------------------------------------ industrial shipping containers
  for (const c of boxContainers ? CONFIG.containers : []) {
    const mat = new THREE.MeshStandardMaterial({
      map: rustTexture('#9a8f84', 35), roughness: 0.85, metalness: 0.25,
      color: c.color
    });
    const box = new THREE.Mesh(new THREE.BoxGeometry(2.44, 2.6, 6.1), mat);
    box.position.set(c.position[0], (c.stacked ? 2.6 : 0) + 1.3, c.position[2]);
    box.rotation.y = c.rotY || 0;
    box.castShadow = true;
    box.receiveShadow = true;
    box.userData.shootable = true;
    scene.add(box);
    shootables.push(box);
  }

  // --------------------------------------- industrial brick chimney
  // sector 7/ashford landmark only — new zones carry their own landmarks
  if (!CONFIG.groundTheme) {
  const chimney = new THREE.Mesh(
    new THREE.CylinderGeometry(1.4, 1.9, 22, 12),
    new THREE.MeshStandardMaterial({ color: 0x5d4a42, roughness: 1 })
  );
  chimney.position.set(-67, 11, -46);
  chimney.castShadow = true;
  chimney.userData.shootable = true;
  scene.add(chimney);
  shootables.push(chimney);
  const chimneyCap = new THREE.Mesh(
    new THREE.CylinderGeometry(1.7, 1.7, 0.5, 12),
    new THREE.MeshStandardMaterial({ color: 0x3d332e, roughness: 1 })
  );
  chimneyCap.position.set(-67, 22.2, -46);
  scene.add(chimneyCap);
  }

  return { concMat, woodMat, metalMat };
}
