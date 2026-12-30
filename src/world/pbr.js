/**
 * Shared PBR detail maps (normal + ORM) so flat procedural walls/roads get real surface relief.
 * Textures load in the background (tiny webp files) and every clone shares one GPU upload.
 */
import * as THREE from 'three';

const loader = new THREE.TextureLoader();
const base = {};
function get(name, srgb = false) {
  if (!base[name]) {
    const t = loader.load(`/textures/pbr/${name}.webp`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    base[name] = t;
  }
  return base[name];
}
function sized(name, rx, ry, srgb) {
  const t = get(name, srgb).clone();       // clones share the one decoded image / GPU upload
  t.repeat.set(Math.max(0.5, rx), Math.max(0.5, ry));
  t.needsUpdate = true;
  return t;
}

/** kind: 'wall' (concrete relief), 'dirt', 'roof' (slate tiles).  rx/ry = tile repeats over the surface. */
export function pbr(mat, kind = 'wall', rx = 2, ry = 2, strength = 0.9) {
  if (kind === 'dirt') {
    mat.normalMap = sized('dirt_n', rx, ry);
    mat.normalScale = new THREE.Vector2(strength, strength);
    const dorm = sized('dirt_orm', rx, ry);
    mat.roughnessMap = dorm; mat.aoMap = dorm; mat.aoMapIntensity = 0.6;
  } else if (kind === 'roof') {
    mat.map = sized('roof_bc', rx, ry, true);
    mat.color.setHex(0xffffff);
    mat.normalMap = sized('concrete_n', rx, ry);
    mat.normalScale = new THREE.Vector2(strength, strength);
  } else {
    mat.normalMap = sized('concrete_n', rx, ry);
    mat.normalScale = new THREE.Vector2(strength, strength);
    const orm = sized('concrete_orm', rx, ry);
    mat.roughnessMap = orm; mat.aoMap = orm; mat.aoMapIntensity = 0.7;
    mat.roughness = 1;
  }
  mat.needsUpdate = true;
  return mat;
}
