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

export function buildProps(scene, shootables) {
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
      stack.rotation.y = w.rotY;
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

  // scattered loose bricks
  const looseBrickGeos = [];
  for (let i = 0; i < CONFIG.scatteredBricks; i++) {
    const g = new THREE.BoxGeometry(0.22, 0.09, 0.11);
    const a = rand() * Math.PI * 2;
    const rr = rand() * 5.4;
    const x = Math.cos(a) * rr, z = -40 + rand() * 66;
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

  return { concMat, woodMat, metalMat };
}
