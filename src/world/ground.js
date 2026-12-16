/**
 * Street: asphalt road, cracked concrete sidewalks with curbs,
 * broken road slabs, scattered bricks + rubble, fallen log.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import {
  asphaltTexture, concreteTexture, woodTexture, rustTexture
} from './textures.js';

function standardMat(map, { rough = 0.94, metal = 0.0, color = 0xffffff } = {}) {
  return new THREE.MeshStandardMaterial({ map, roughness: rough, metalness: metal, color });
}

export function buildGround(scene, shootables) {
  const W = CONFIG.world;

  // ------------------------------------------------------------ asphalt
  const roadTex = asphaltTexture(3, 34);
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(13.4, 120),
    standardMat(roadTex)
  );
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0, -26); // z from +34 to -86
  road.receiveShadow = true;
  scene.add(road);
  shootables.push(road);

  // ------------------------------------------------------------ sidewalks
  const walkTex = concreteTexture('#7b7873', 5);
  walkTex.repeat.set(2, 30);
  for (const side of [-1, 1]) {
    const walk = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 0.14, 120),
      standardMat(walkTex)
    );
    walk.position.set(side * 7.7, 0.07, -26);
    walk.receiveShadow = true;
    walk.castShadow = false;
    scene.add(walk);
    shootables.push(walk);

    // curb (raised edge)
    const curb = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.2, 120),
      standardMat(concreteTexture('#6e6c66', side + 6))
    );
    curb.position.set(side * 6.62, 0.1, -26);
    scene.add(curb);
  }

  // ------------------------------------------------- broken road slabs
  const slabMat = standardMat(concreteTexture('#96938b', 12));
  for (const s of CONFIG.brokenSlabs) {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(...s.size), slabMat);
    slab.position.set(s.position[0], s.size[1] / 2, s.position[2]);
    slab.rotation.set(0, s.rotY, s.rotZ);
    slab.castShadow = true;
    slab.receiveShadow = true;
    scene.add(slab);
    shootables.push(slab);
  }

  // -------------------------------------------------------- fallen log
  const logMat = new THREE.MeshStandardMaterial({
    map: woodTexture('#4a3c2c', 8), roughness: 1.0
  });
  const log = new THREE.Mesh(
    new THREE.CylinderGeometry(
      CONFIG.fallenLog.radius, CONFIG.fallenLog.radius * 0.82,
      CONFIG.fallenLog.length, 10
    ),
    logMat
  );
  log.rotation.set(0, 0, Math.PI / 2); // axis along X
  log.rotation.z = Math.PI / 2 + CONFIG.fallenLog.rotZ;
  log.rotation.x = 0.05;
  log.position.set(...CONFIG.fallenLog.position);
  log.position.y = CONFIG.fallenLog.radius * 0.85;
  log.castShadow = true;
  log.receiveShadow = true;
  scene.add(log);
  shootables.push(log);
  // broken branch stubs
  for (let i = 0; i < 3; i++) {
    const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 0.9, 5), logMat);
    stub.position.set(-2.6 + i * 2.2, CONFIG.fallenLog.radius + 0.3, -0.12);
    stub.rotation.set(0.9 + i * 0.3, i * 2.1, 0.4);
    log.add ? stub.position.add(new THREE.Vector3(0, 0, 0)) : null;
    scene.add(stub);
    stub.position.z += CONFIG.fallenLog.position[2];
    stub.castShadow = true;
  }

  return {};
}
