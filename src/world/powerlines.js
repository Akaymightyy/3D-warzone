/**
 * Power grid: leaning wooden utility poles with crossarms and
 * sagging catenary cables — one snapped cable drapes low across
 * the street, like the reference image.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { woodTexture, rustTexture } from './textures.js';

export function buildPowerLines(scene, shootables) {
  const poleMat = new THREE.MeshStandardMaterial({
    map: woodTexture('#4d4034', 26), roughness: 1
  });
  const metalMat = new THREE.MeshStandardMaterial({
    map: rustTexture('#4a4d52', 27), roughness: 0.6, metalness: 0.55
  });
  const cableMat = new THREE.MeshStandardMaterial({
    color: 0x232527, roughness: 0.55, metalness: 0.7
  });

  const poleTopY = 7.0;

  // ------------------------------------------------------------- poles
  CONFIG.poles.forEach((p, idx) => {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, poleTopY, 8), poleMat);
    pole.position.y = poleTopY / 2;
    pole.castShadow = true;
    g.add(pole);

    // crossarm
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.1, 0.12), poleMat);
    arm.position.y = poleTopY - 0.7;
    arm.castShadow = true;
    g.add(arm);
    // insulators
    for (const ix of [-0.72, 0, 0.72]) {
      const ins = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.16, 6), metalMat);
      ins.position.set(ix, poleTopY - 0.56, 0);
      g.add(ins);
    }
    // transformer drum on two poles
    if (idx % 2 === 0) {
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.5, 8), metalMat);
      drum.position.set(0.28, poleTopY - 1.3, 0.1);
      drum.castShadow = true;
      g.add(drum);
    }

    g.position.set(...p.position);
    g.rotation.y = p.rotY || 0;
    g.rotation.z = (idx % 2 ? 1 : -1) * 0.02; // slight lean, years of neglect
    scene.add(g);
    shootables.push(pole);
  });

  // ------------------------------------------------------------ cables
  const spans = [];
  for (const s of CONFIG.cableSpans) {
    const pa = new THREE.Vector3(...CONFIG.poles[s.a].position);
    const pb = new THREE.Vector3(...CONFIG.poles[s.b].position);
    for (const off of [-0.72, 0, 0.72]) {
      const a = new THREE.Vector3(pa.x, s.y, pa.z).add(new THREE.Vector3(off * Math.cos(CONFIG.poles[s.a].rotY), 0, off * Math.sin(CONFIG.poles[s.a].rotY)));
      const b = new THREE.Vector3(pb.x, s.y, pb.z).add(new THREE.Vector3(off * Math.cos(CONFIG.poles[s.b].rotY), 0, off * Math.sin(CONFIG.poles[s.b].rotY)));
      const sag = s.sag + (s.broken ? 1.6 : 0);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      mid.y -= sag;
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 22, 0.018, 4),
        cableMat
      );
      scene.add(tube);
      spans.push(tube);
    }
    // snapped dangling end on broken spans
    if (s.broken) {
      const end = new THREE.Vector3(pb.x, s.y - 2.2, pb.z + 1.2);
      const start = new THREE.Vector3(pa.x, s.y, pa.z);
      const curve2 = new THREE.CubicBezierCurve3(
        start, start.clone().add(new THREE.Vector3(0.6, -1.8, 0.8)),
        new THREE.Vector3(pa.x + 2.2, 0.4, pa.z + 2.4), end
      );
      const dangler = new THREE.Mesh(
        new THREE.TubeGeometry(curve2, 20, 0.018, 4),
        cableMat
      );
      scene.add(dangler);
    }
  }

  return {};
}
