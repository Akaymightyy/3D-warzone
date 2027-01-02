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
  } else if (kind === 'trim') {
    mat.normalMap = sized('trim_n', rx, ry);
    mat.normalScale = new THREE.Vector2(strength, strength);
    const orm = sized('trim_orm', rx, ry);
    mat.roughnessMap = orm; mat.aoMap = orm; mat.aoMapIntensity = 0.5;
  } else if (kind === 'damage') {
    mat.normalMap = sized('damage_n', rx, ry);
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

/** real photo-PBR set (ambientCG scans converted to webp in /textures/pbr):
 *  'asphalt022' | 'gravel025' | 'concrete047a'. NormalGL + Roughness maps only —
 *  the caller keeps its own albedo (e.g. the road lane-paint composite). */
export function pbrNormalRough(mat, set, rx = 1, ry = 1, strength = 0.9, rough = 0.95) {
  mat.normalMap = sized(set + '_n', rx, ry);
  mat.normalScale = new THREE.Vector2(strength, strength);
  mat.roughnessMap = sized(set + '_r', rx, ry);
  mat.roughness = rough;
  mat.needsUpdate = true;
  return mat;
}

/** full set: albedo + NormalGL + Roughness with per-surface tiling rx/ry (repeats).
 *  Clones share one decoded image / GPU upload per map (same as pbr() above). */
export function pbrReal(mat, set, rx = 1, ry = 1, strength = 0.9, rough = 0.95) {
  mat.map = sized(set + '_bc', rx, ry, true);
  mat.color.setHex(0xffffff);
  return pbrNormalRough(mat, set, rx, ry, strength, rough);
}

/** give a BoxGeometry world-sized UVs so a texture keeps the same brick/tile size on
 *  every wall (one repeat per `tile` metres). `skip` = face indices to leave 0..1
 *  (order +x,-x,+y,-y,+z,-z), e.g. a painted facade. */
export function worldUV(geo, tile = 2.5, skip = []) {
  const { width: w, height: h, depth: d } = geo.parameters;
  const size = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  const uv = geo.attributes.uv;
  for (let f = 0; f < 6; f++) {
    if (skip.includes(f)) continue;
    for (let i = f * 4; i < f * 4 + 4; i++) uv.setXY(i, uv.getX(i) * size[f][0] / tile, uv.getY(i) * size[f][1] / tile);
  }
  return geo;
}

const plasters = {};
/** painted-concrete wall: photo concrete tinted to a paint colour (one material per colour) */
export function paintedConcrete(tint) {
  if (!plasters[tint]) {
    const m = pbrReal(new THREE.MeshStandardMaterial(), 'concrete012', 1, 1);
    m.color.set(tint).multiplyScalar(1.7);   // the scan is mid-grey: lift it back to the paint's brightness
    m.userData.uvTile = 2.6;
    plasters[tint] = m;
  }
  return plasters[tint];
}

/**
 * Derive a tangent-space normal map from an albedo canvas (Sobel on luminance).
 * Gives procedural textures real lighting relief (corrugation ribs, seams,
 * chips) with zero extra draw calls — the normal rides the material.
 */
export function normalFromAlbedo(canvas, strength = 1.2) {
  const w = canvas.width, h = canvas.height;
  const src = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  const og = out.getContext('2d');
  const img = og.createImageData(w, h);
  const L = (x, y) => {
    const i = (((y + h) % h) * w + ((x + w) % w)) * 4;
    return (src[i] * 0.299 + src[i + 1] * 0.587 + src[i + 2] * 0.114) / 255;
  };
  const k = strength * 2.5;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (L(x + 1, y - 1) + 2 * L(x + 1, y) + L(x + 1, y + 1))
               - (L(x - 1, y - 1) + 2 * L(x - 1, y) + L(x - 1, y + 1));
      const dy = (L(x - 1, y + 1) + 2 * L(x, y + 1) + L(x + 1, y + 1))
               - (L(x - 1, y - 1) + 2 * L(x, y - 1) + L(x + 1, y - 1));
      let nx = -dx * k, ny = -dy * k, nz = 1;
      const il = 1 / Math.hypot(nx, ny, nz);
      nx *= il; ny *= il; nz *= il;
      const o = (y * w + x) * 4;
      img.data[o] = Math.round((nx * 0.5 + 0.5) * 255);
      img.data[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      img.data[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      img.data[o + 3] = 255;
    }
  }
  og.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(out);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
