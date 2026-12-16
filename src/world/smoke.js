/**
 * Smoke columns rising from the broken distant towers.
 * Recycled sprite pool — cheap on mobile GPUs.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { smokeTexture } from './textures.js';

export function buildSmoke(scene, quality) {
  const tex = smokeTexture();
  const maxSprites = CONFIG.quality.smokeSprites[quality.current];
  const plumes = [];

  for (const p of CONFIG.skyline.plumes) {
    const sprites = [];
    const poolSize = Math.max(6, Math.floor(maxSprites / CONFIG.skyline.plumes.length));
    for (let i = 0; i < poolSize; i++) {
      const mat = new THREE.SpriteMaterial({
        map: tex,
        color: 0xaab0b6,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        rotation: Math.random() * Math.PI * 2
      });
      const s = new THREE.Sprite(mat);
      s.position.set(p.position[0], p.position[1], p.position[2]);
      scene.add(s);
      sprites.push({ s, t: i / poolSize, drift: Math.random() * Math.PI * 2 });
    }
    plumes.push({ ...p, sprites, poolSize });
  }

  function update(dt, elapsed) {
    for (const plume of plumes) {
      for (const it of plume.sprites) {
        it.t += dt * 0.10 * plume.rate;
        if (it.t > 1) it.t -= 1;
        const t = it.t;
        const y = plume.position[1] + t * 26;
        const sway = Math.sin(elapsed * 0.4 + it.drift + t * 5) * (1.6 + t * 6.5);
        it.s.position.set(plume.position[0] + sway + t * 4.5, y, plume.position[2] + sway * 0.4);
        const scale = 3.5 + t * 13;
        it.s.scale.set(scale, scale * 0.85, 1);
        it.s.material.opacity = Math.sin(t * Math.PI) * 0.30;
        it.s.material.rotation += dt * 0.12;
      }
    }
  }

  return { update };
}
