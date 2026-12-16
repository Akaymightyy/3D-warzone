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

  /* ------------------------------------------------------------- VAN */
  const van = new THREE.Group();
  const vanPaint = new THREE.MeshStandardMaterial({
    map: rustTexture('#d6a440', 41), roughness: 0.72, metalness: 0.25
  });
  const vanPaint2 = new THREE.MeshStandardMaterial({
    map: rustTexture('#c99636', 43, false), roughness: 0.8, metalness: 0.2
  });

  // cargo box
  const cargo = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.9, 3.4), vanPaint);
  cargo.position.set(0, 1.25, -0.3);
  van.add(cargo);
  // cab
  const cab = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.3, 1.3), vanPaint2);
  cab.position.set(0, 0.95, 1.95);
  van.add(cab);
  // hood
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.55, 0.9), vanPaint);
  hood.position.set(0, 0.62, 2.95);
  van.add(hood);
  // windshield + cab glass
  const ws = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.75), glassMat);
  ws.position.set(0, 1.28, 2.62);
  ws.rotation.x = -0.22;
  van.add(ws);
  const sideGlassL = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.62), glassMat);
  sideGlassL.position.set(-1.01, 1.25, 1.9);
  sideGlassL.rotation.y = -Math.PI / 2;
  van.add(sideGlassL);
  const sideGlassR = sideGlassL.clone();
  sideGlassR.position.x = 1.01;
  sideGlassR.rotation.y = Math.PI / 2;
  van.add(sideGlassR);
  // bumpers
  const bumperF = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.24, 0.24),
    new THREE.MeshStandardMaterial({ color: 0x3c3c3c, roughness: 0.7, metalness: 0.5 }));
  bumperF.position.set(0, 0.42, 3.45);
  van.add(bumperF);
  const bumperB = bumperF.clone();
  bumperB.position.set(0, 0.42, -2.15);
  van.add(bumperB);
  // sliding door rail
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 1.9), bumperF.material);
  rail.position.set(-1.01, 1.02, -0.4);
  van.add(rail);
  // wheels (front slightly turned, rear flat)
  const wFL = wheel(tireMat); wFL.position.set(-0.95, 0.36, 2.5); wFL.rotation.y = 0.3; van.add(wFL);
  const wFR = wheel(tireMat); wFR.position.set(0.95, 0.36, 2.5); wFR.rotation.y = 0.3; van.add(wFR);
  const wRL = wheel(tireMat); wRL.position.set(-0.95, 0.3, -1.7); wRL.scale.y = 0.72; van.add(wRL);
  const wRR = wheel(tireMat); wRR.position.set(0.95, 0.36, -1.7); van.add(wRR);
  // moss / foliage on the roof
  const mossMat = new THREE.MeshStandardMaterial({ color: 0x44562e, roughness: 1, flatShading: true });
  const mossMat2 = new THREE.MeshStandardMaterial({ color: 0x37482a, roughness: 1, flatShading: true });
  for (let i = 0; i < 7; i++) {
    const patch = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3 + rand() * 0.4, 0), i % 2 ? mossMat : mossMat2);
    patch.position.set((rand() - 0.5) * 1.6, 2.2 + rand() * 0.12, -1.4 + rand() * 2.2);
    patch.scale.y = 0.5;
    van.add(patch);
  }
  // hanging ivy off the rear corners
  const vineMat = new THREE.MeshStandardMaterial({ color: 0x3a5228, roughness: 1 });
  for (const sx of [-0.95, 0.95]) {
    const vine = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 1.1, 5), vineMat);
    vine.position.set(sx, 1.7, -2.0);
    vine.rotation.z = sx * 0.15;
    van.add(vine);
  }
  van.traverse(o => { if (o.isMesh) { o.castShadow = true; o.userData.shootable = true; } });

  van.position.set(...CONFIG.van.position);
  van.rotation.y = CONFIG.van.rotY;
  scene.add(van);
  shootables.push(van);

  // (the sedan is now the jeep GLB, placed from world/index.js)

  // oil stain under the car
  const stain = new THREE.Mesh(
    new THREE.CircleGeometry(1.6, 12),
    new THREE.MeshStandardMaterial({ color: 0x151412, roughness: 1, transparent: true, opacity: 0.65 })
  );
  stain.rotation.x = -Math.PI / 2;
  stain.position.set(CONFIG.car.position[0], 0.012, CONFIG.car.position[2]);
  scene.add(stain);

  return { van };
}
