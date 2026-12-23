/**
 * Real shipping-container models (shipping_containers.glb, CC-BY — see CREDITS.md).
 * The file holds four painted variants as 12-triangle boxes with 3 texture maps each. Their modelling
 * axes are arbitrary, so each is baked to world space and re-oriented to the game's convention:
 * long axis = Z, height = Y, bottom on y = 0, 6.1 m long (matches the old box + the obstacle footprints).
 */
import * as THREE from 'three';

export const CONTAINER_LENGTH = 6.1;

export function containerVariants(root) {
  if (!root) return null;
  root.updateMatrixWorld(true);
  const out = [];
  root.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    geo.computeBoundingBox();
    const size = geo.boundingBox.getSize(new THREE.Vector3());
    const dims = [size.x, size.y, size.z];
    const iL = dims.indexOf(Math.max(...dims));
    const rest = [0, 1, 2].filter((i) => i !== iL);
    const iH = dims[rest[0]] >= dims[rest[1]] ? rest[0] : rest[1];      // height is the larger short side (8.5 ft vs 8 ft)
    const iW = rest.find((i) => i !== iH);
    const axis = (i) => new THREE.Vector3(i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0);
    // rows pick old axes for new X (width), Y (height), Z (length)
    const e = [axis(iW), axis(iH), axis(iL)];
    const m = new THREE.Matrix4().set(
      e[0].x, e[0].y, e[0].z, 0,
      e[1].x, e[1].y, e[1].z, 0,
      e[2].x, e[2].y, e[2].z, 0,
      0, 0, 0, 1
    );
    if (m.determinant() < 0) m.premultiply(new THREE.Matrix4().makeScale(-1, 1, 1));   // keep faces outward
    geo.applyMatrix4(m);
    geo.computeBoundingBox();
    const b = geo.boundingBox, c = b.getCenter(new THREE.Vector3());
    const s = CONTAINER_LENGTH / (b.max.z - b.min.z);
    geo.translate(-c.x, -b.min.y, -c.z);
    geo.scale(s, s, s);
    geo.computeVertexNormals();
    const g = new THREE.Group();
    const mat = mesh.material;
    mat.side = THREE.DoubleSide;
    g.add(new THREE.Mesh(geo, mat));
    out.push(g);
  });
  return out.length ? out : null;
}
