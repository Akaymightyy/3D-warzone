/**
 * Road albedo: the real Asphalt022 photo as the base surface, with the game's
 * faded dashed centre-line preserved on top (drawn once into a shared canvas,
 * the way the old procedural asphalt canvas carried the paint). Normal +
 * roughness relief comes from the real Asphalt022 maps via pbr.js — this
 * module is colour only.
 *
 * The canvas is cloned per road with its own repeat (tiled()); clones share
 * the canvas Source, so the late-arriving photo refreshes every clone.
 */
import * as THREE from 'three';

let roadTex = null;

function drawLanePaint(ctx, S) {
  let t = 987654321 >>> 0;                       // deterministic paint chips
  const rand = () => { t = (Math.imul(t, 1664525) + 1013904223) >>> 0; return t / 4294967296; };
  const cx = S / 2;
  ctx.fillStyle = 'rgba(205,190,120,0.34)';      // faded yellow centre line
  ctx.fillRect(cx - 14, 0, 28, S);
  for (let n = 0; n < 700; n++) {                // traffic chips back over the paint
    const g = 30 + rand() * 30;
    ctx.fillStyle = `rgba(${g | 0},${(g + 2) | 0},${(g + 5) | 0},${(0.55 + rand() * 0.4).toFixed(2)})`;
    ctx.fillRect(cx - 18 + rand() * 36, rand() * S, 2 + rand() * 7, 2 + rand() * 12);
  }
  ctx.fillStyle = 'rgba(40,42,46,0.9)';          // dash gaps
  for (let y = 80; y < S; y += 256) ctx.fillRect(cx - 14, y, 28, 70);
}

/** shared road albedo (Asphalt022 photo + preserved lane paint) */
export function roadAlbedo() {
  if (roadTex) return roadTex;
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#3a3d41';                     // placeholder until the photo decodes
  ctx.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  const img = new Image();
  img.onload = () => {
    ctx.drawImage(img, 0, 0, S, S);
    drawLanePaint(ctx, S);
    tex.needsUpdate = true;                      // bumps the shared Source -> clones refresh too
  };
  img.src = '/textures/pbr/asphalt022_bc.webp';
  roadTex = tex;
  return tex;
}
