/**
 * Abandoned vehicles: a rusted yellow delivery van (hero prop from the
 * reference shot) and a junked sedan. Box-based construction with
 * procedural rust paint, dark glass, flat tires, moss on the roof.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { rustTexture, concreteTexture } from './textures.js';

function mulberry(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function wheel(mat) {
  const g = new THREE.Group();
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.26, 14), mat);
  tire.rotation.z = Math.PI / 2;
  g.add(tire);
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.2, 0.2, 0.28, 10),
    new THREE.MeshStandardMaterial({ color: 0x4a4a48, roughness: 0.8, metalness: 0.5 })
  );
  hub.rotation.z = Math.PI / 2;
  g.add(hub);
  g.traverse(o => { o.castShadow = true; });
  return g;
}

export function buildVehicles(scene, shootables) {
  const rand = mulberry(64);
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1a2126, roughness: 0.35, metalness: 0.6
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x191a1b, roughness: 0.95 });

  // (the van is now the Danfo bus GLB, placed from world/index.js)

  /* ------------------------------------------------------------- CAR */
  const car = new THREE.Group();
  const carPaint = new THREE.MeshStandardMaterial({
    map: rustTexture('#6e7d86', 47), roughness: 0.75, metalness: 0.3
  });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.72, 4.3), carPaint);
  body.position.set(0, 0.62, 0);
  car.add(body);
  // cabin (trapezoid-ish via two slanted boxes)
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.62, 2.1), carPaint);
  cabin.position.set(0, 1.2, -0.15);
  car.add(cabin);
  const cGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 0.5), glassMat);
  cGlass.position.set(0, 1.24, 0.92);
  cGlass.rotation.x = -0.42;
  car.add(cGlass);
  const rGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 0.45), glassMat);
  rGlass.position.set(0, 1.22, -1.22);
  rGlass.rotation.x = 0.42;
  car.add(rGlass);
  // hood open + bent
  const carHood = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.1, 1.15), carPaint);
  carHood.position.set(0.06, 1.02, 1.62);
  carHood.rotation.z = 0.12;
  car.add(carHood);
  // broken window glass shards on the ground
  const shardMat = new THREE.MeshStandardMaterial({ color: 0x9fb2bd, roughness: 0.2, metalness: 0.3 });
  for (let i = 0; i < 9; i++) {
    const shard = new THREE.Mesh(new THREE.PlaneGeometry(0.08 + rand() * 0.14, 0.08 + rand() * 0.14), shardMat);
    shard.rotation.x = -Math.PI / 2;
    shard.rotation.z = rand() * Math.PI;
    shard.position.set((rand() - 0.5) * 2.4, 0.015, 1.4 + rand() * 1.6);
    car.add(shard);
  }
  const cw1 = wheel(tireMat); cw1.position.set(-0.9, 0.3, 1.45); cw1.scale.y = 0.7; car.add(cw1);
  const cw2 = wheel(tireMat); cw2.position.set(0.9, 0.34, 1.45); car.add(cw2);
  const cw3 = wheel(tireMat); cw3.position.set(-0.9, 0.34, -1.45); car.add(cw3);
  const cw4 = wheel(tireMat); cw4.position.set(0.9, 0.3, -1.45); cw4.scale.y = 0.7; car.add(cw4);

  car.traverse(o => { if (o.isMesh) { o.castShadow = true; o.userData.shootable = true; } });
  car.position.set(...CONFIG.car.position);
  car.rotation.y = CONFIG.car.rotY;
  scene.add(car);
  shootables.push(car);

  // oil stain under the car
  // soft-edged (a hard black 12-gon read as a hole in the ground wherever the car had been moved away)
  const sc = document.createElement('canvas'); sc.width = sc.height = 128;
  const sx = sc.getContext('2d');
  for (let i = 0; i < 6; i++) {
    const x = 64 + Math.sin(i * 2.1) * 20, y = 64 + Math.cos(i * 1.7) * 18, r = 26 + (i % 3) * 8;
    const g = sx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(16,15,14,0.55)'); g.addColorStop(0.6, 'rgba(16,15,14,0.28)'); g.addColorStop(1, 'rgba(16,15,14,0)');
    sx.fillStyle = g; sx.beginPath(); sx.arc(x, y, r, 0, Math.PI * 2); sx.fill();
  }
  const stainTex = new THREE.CanvasTexture(sc);
  const stain = new THREE.Mesh(
    new THREE.PlaneGeometry(3.6, 3.6),
    new THREE.MeshStandardMaterial({ map: stainTex, roughness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  );
  stain.rotation.x = -Math.PI / 2;
  stain.position.set(CONFIG.car.position[0], 0.012, CONFIG.car.position[2]);
  scene.add(stain);

  return { car };
}
