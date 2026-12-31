/**
 * Overcast storm sky: gradient cloud dome + optional light shafts.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { skyTexture, rayTexture } from './textures.js';

/** Clear daytime dome from the zone mood colours: gradient + soft cumulus + horizon haze (seamless in X, drifts slowly). */
function clearSkyTexture(m) {
  const W = 1024, H = 512;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, m.skyTop);
  grad.addColorStop(0.38, m.skyMid);
  grad.addColorStop(0.68, m.skyHorizon);
  grad.addColorStop(1, m.skyHorizon);
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  const cloud = new THREE.Color(0xffffff).lerp(new THREE.Color(m.skyHorizon), m.cloudTint ?? 0.0);
  const cc = `${Math.round(cloud.r * 255)},${Math.round(cloud.g * 255)},${Math.round(cloud.b * 255)}`;
  let s = 4242;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  // soft white cloud puffs, flatter and denser toward the horizon; drawn wrapped so the seam is invisible
  const puff = (x, y, r, a) => {
    for (const ox of [-W, 0, W]) {
      const cg = g.createRadialGradient(x + ox, y, 0, x + ox, y, r);
      cg.addColorStop(0, `rgba(${cc},${a})`);
      cg.addColorStop(0.55, `rgba(${cc},${a * 0.45})`);
      cg.addColorStop(1, `rgba(${cc},0)`);
      g.fillStyle = cg;
      g.save(); g.translate(x + ox, y); g.scale(1, 0.42); g.translate(-(x + ox), -y);
      g.beginPath(); g.arc(x + ox, y, r, 0, Math.PI * 2); g.fill();
      g.restore();
    }
  };
  for (let i = 0; i < 16; i++) {                       // cloud banks
    const cx = rnd() * W, cy = 150 + rnd() * 150, n = 6 + (rnd() * 6 | 0);
    for (let k = 0; k < n; k++) puff(cx + (rnd() - 0.5) * 150, cy + (rnd() - 0.5) * 22, 26 + rnd() * 48, 0.20 + rnd() * 0.24);
  }
  for (let i = 0; i < 26; i++) puff(rnd() * W, 60 + rnd() * 90, 34 + rnd() * 70, 0.06 + rnd() * 0.08);   // thin high cirrus
  const hz = g.createLinearGradient(0, H * 0.58, 0, H);  // horizon haze so the far ridge melts into the sky
  const hc = new THREE.Color(m.skyHorizon).lerp(new THREE.Color(0xfff8ec), m.hazeWhite ?? 1.0);
  const hcs = `${Math.round(hc.r * 255)},${Math.round(hc.g * 255)},${Math.round(hc.b * 255)}`;
  hz.addColorStop(0, `rgba(${hcs},0)`);
  hz.addColorStop(1, `rgba(${hcs},${m.hazeA ?? 0.55})`);
  g.fillStyle = hz; g.fillRect(0, H * 0.58, W, H * 0.42);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 2;
  return tex;
}

export function buildSky(scene, quality) {
  const group = new THREE.Group();

  // --- dome
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(380, 24, 14),
    new THREE.MeshBasicMaterial({
      map: CONFIG.mood.clearSky ? clearSkyTexture(CONFIG.mood) : skyTexture(),
      side: THREE.BackSide,
      fog: false,
      depthWrite: false
    })
  );
  dome.rotation.y = -0.4; // bright break in clouds faces down-street
  group.add(dome);

  // --- light shafts (high tier only)
  let shafts = [];
  if (CONFIG.quality.godRays[quality.current]) {
    const rayTex = rayTexture();
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(26 + i * 9, 95),
        new THREE.MeshBasicMaterial({
          map: rayTex,
          transparent: true,
          opacity: 0.16 - i * 0.03,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
          side: THREE.DoubleSide
        })
      );
      m.position.set(-6 + i * 7, 34, -72 + i * 6);
      m.rotation.z = -0.22 - i * 0.09;
      m.rotation.y = 0.12 * i;
      group.add(m);
      shafts.push(m);
    }
  }

  scene.add(group);
  return {
    update(dt) {
      dome.material.map.offset.x += dt * 0.0021; // slow cloud drift
    }
  };
}
