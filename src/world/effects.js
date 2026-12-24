/**
 * Apocalypse dressing: small fires at the wreckage, two burnt-out car
 * husks, and a far-end roadblock. Sprites + one pooled flicker light
 * (HIGH tier only) keep the GPU cost near zero on mobile.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { smokeTexture as smokePuffTexture } from './textures.js';

function fireTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const rad = g.createRadialGradient(64, 86, 6, 64, 74, 60);
  rad.addColorStop(0, 'rgba(255,240,180,1)');
  rad.addColorStop(0.25, 'rgba(255,180,60,0.95)');
  rad.addColorStop(0.55, 'rgba(230,90,25,0.55)');
  rad.addColorStop(1, 'rgba(120,30,10,0)');
  g.fillStyle = rad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

export function buildEffects(scene, quality) {
  const fireTex = fireTexture();
  const smokeTex = smokePuffTexture();
  const flames = [];
  let lightBudget = quality.current === 2 ? 2 : 0;   // point lights: HIGH tier only

  for (const f of CONFIG.fires) {
    const g = new THREE.Group();
    g.position.set(f.pos[0], f.pos[1], f.pos[2]);

    const n = 2;
    for (let i = 0; i < n; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: fireTex, transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false
      }));
      s.scale.set(f.size, f.size * 1.3, 1);
      s.position.y = f.size * 0.55;
      s.userData.seed = Math.random() * 10;
      s.userData.baseScale = f.size;
      g.add(s);
      flames.push(s);
    }
    // thin smoke wisp
    const sm = new THREE.Sprite(new THREE.SpriteMaterial({
      map: smokeTex, transparent: true, opacity: 0.3, depthWrite: false
    }));
    sm.scale.set(f.size * 2.4, f.size * 3.4, 1);
    sm.position.y = f.size * 2.2;
    sm.userData.seed = Math.random() * 10;
    sm.userData.smoke = true;
    sm.userData.baseScale = f.size * 2.4;
    g.add(sm);
    flames.push(sm);

    if (lightBudget > 0) {
      const l = new THREE.PointLight(0xff8a3c, 3.5, 9, 2);
      l.position.y = f.size;
      g.add(l);
      flames.push({ __light: l });
      lightBudget--;
    }

    scene.add(g);
  }

  // ------- burnt car husks (procedural, cheap)
  const charMat = new THREE.MeshStandardMaterial({ color: 0x1c1a18, roughness: 0.95, metalness: 0.15 });
  const ashMat = new THREE.MeshStandardMaterial({ color: 0x3a352f, roughness: 1, metalness: 0.1 });
  const husks = [];
  for (const h of CONFIG.burntCars) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.72, 4.2), charMat);
    body.position.y = 0.62;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.55, 2.0), ashMat);
    cabin.position.set(0, 1.2, -0.2);
    cabin.rotation.z = 0.03;
    g.add(body, cabin);
    // sagging melted wheels
    for (const [wx, wz] of [[-0.85, 1.45], [0.85, 1.45], [-0.85, -1.45], [0.85, -1.45]]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.22, 10), ashMat);
      w.rotation.z = Math.PI / 2;
      w.position.set(wx, 0.26, wz);
      w.scale.y = 0.6;
      g.add(w);
    }
    g.traverse((n) => {
      if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; n.userData.shootable = true; }
    });
    g.position.set(h.pos[0], 0, h.pos[2]);
    g.rotation.y = h.rotY || 0;
    scene.add(g);
    husks.push({ group: g, pos: [h.pos[0], h.pos[2]], r: 1.9 });
  }

  // ------- far roadblock: concrete blocks + planks, gaps left for movement
  const roadblockObstacles = [];
  for (const rb of CONFIG.roadblocks) {
    const g = new THREE.Group();
    const conc = new THREE.MeshStandardMaterial({ color: 0x6e6a63, roughness: 1 });
    for (const [bx, bz] of rb.blocks) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.0, 1.1), conc);
      b.position.set(bx, 0.5, bz);
      b.rotation.y = (Math.random() - 0.5) * 0.4;
      b.castShadow = true; b.receiveShadow = true;
      b.userData.shootable = true;
      g.add(b);
      roadblockObstacles.push({ x: rb.pos[0] + bx, z: rb.pos[2] + bz, r: 0.95 });
    }
    const plank = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.12, 0.3),
      new THREE.MeshStandardMaterial({ color: 0x4a3b2a, roughness: 1 }));
    plank.position.set(0, 1.06, 0);
    plank.rotation.z = 0.06;
    plank.castShadow = true;
    plank.userData.shootable = true;
    g.add(plank);
    g.position.set(rb.pos[0], 0, rb.pos[2]);
    g.rotation.y = rb.rotY || 0;
    scene.add(g);
  }

  // ------- danger-zone hazard glow (HIGH tier): red flicker at the
  // quarantine line — reads as an emergency beacon in the danger district
  if (lightBudget > 0) {
    const hz = new THREE.PointLight(0xff2a18, 2.2, 18, 2);
    hz.position.set(0, 3.4, -45.5);
    scene.add(hz);
    flames.push({ __light: hz, __red: true });
  }

  /* ------------------------------------------------------- per-frame */
  function update(dt, t) {
    for (const f of flames) {
      if (f.__light) {
        if (f.__red) {
          f.__light.intensity = 1.6 + Math.sin(t * 3.1) * 0.5 + Math.sin(t * 17.3) * 0.35;
          continue;
        }
        f.__light.intensity = 3.2 + Math.sin(t * 13.7) * 0.7 + Math.sin(t * 29.3) * 0.4;
        continue;
      }
      if (f.userData.smoke) {
        const k = (Math.sin(t * 0.9 + f.userData.seed) + 1) * 0.5;
        f.material.opacity = 0.18 + k * 0.14;
        f.position.y = f.userData.baseScale * 2.2 + k * 0.5;
        continue;
      }
      const flick = 0.85 + Math.sin(t * 11 + f.userData.seed) * 0.1
        + Math.sin(t * 27.7 + f.userData.seed * 2) * 0.06;
      f.scale.set(f.userData.baseScale * flick, f.userData.baseScale * 1.3 * flick, 1);
      f.material.opacity = 0.75 + Math.sin(t * 19 + f.userData.seed) * 0.15;
    }
  }

  // extra obstacles from husks + roadblocks
  const obstacles = [
    ...husks.map((h) => ({ x: h.pos[0], z: h.pos[1], r: h.r })),
    ...roadblockObstacles
  ];

  return { update, obstacles };
}
