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
    // Explicit de-interleaved copy. The GLB packs position+normal+uv into one
    // interleaved buffer (byteStride 48) and BufferGeometry.clone() re-reads
    // those attributes misaligned — positions come out laced with normals and
    // every container leans. getComponent() honours the stride, so copy that way.
    const src = mesh.geometry;
    const geo = new THREE.BufferGeometry();
    for (const name of Object.keys(src.attributes)) {
      const a = src.attributes[name];
      const arr = new Float32Array(a.count * a.itemSize);
      for (let i = 0; i < a.count; i++) {
        for (let c = 0; c < a.itemSize; c++) arr[i * a.itemSize + c] = a.getComponent(i, c);
      }
      geo.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
    }
    if (src.index) geo.setIndex(Array.from(src.index.array));
    // NOTE: deliberately NOT applying mesh.matrixWorld — the source glTF is a
    // Sketchfab diorama whose parent nodes rotate two of the four crates
    // (~7° tilt and one fully canted). Baking those transforms leaned every
    // instance in the yard. The local mesh is already a clean axis-aligned
    // crate (2.43 x 6.02 x 2.59), so normalise straight from local space.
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

/**
 * METAL STAIRS up to a container top (2.59 m). The ramp itself is registered
 * by world/index.js via heights.addRamp + addStairLink so the player AND the
 * horde can climb; this builder just dresses solid steel steps + rails.
 * s: { x, z, w, len, rotY, rise } — ascent along local +Z, rotY 0/±PI/2/PI.
 */
export function buildContainerStairs(scene, shootables, s) {
  const mat = new THREE.MeshStandardMaterial({ color: 0x4a443c, roughness: 0.85, metalness: 0.45 });
  const g = new THREE.Group();
  const steps = 8;
  const stepD = s.len / steps;
  for (let i = 0; i < steps; i++) {
    const h = ((i + 1) / steps) * s.rise;
    const box = new THREE.Mesh(new THREE.BoxGeometry(s.w, h, stepD), mat);
    box.position.set(0, h / 2, -s.len / 2 + stepD * (i + 0.5));   // low edge at local -Z
    box.castShadow = true;
    box.receiveShadow = true;
    box.userData.shootable = true;
    g.add(box);
  }
  // side rails: thin posts + a slanted top bar
  const railMat = new THREE.MeshStandardMaterial({ color: 0x35312b, roughness: 0.8, metalness: 0.5 });
  for (const side of [-1, 1]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, Math.hypot(s.len, s.rise)), railMat);
    bar.position.set(side * s.w / 2, s.rise / 2 + 0.95, 0);
    bar.rotation.x = Math.atan2(s.rise, s.len);
    bar.castShadow = true;
    g.add(bar);
    for (const t of [0.12, 0.88]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.0, 0.06), railMat);
      post.position.set(side * s.w / 2, 0.5, -s.len / 2 + s.len * t);
      post.castShadow = true;
      g.add(post);
    }
  }
  g.position.set(s.x, 0, s.z);
  g.rotation.y = s.rotY || 0;
  g.traverse((o) => { if (o.isMesh) shootables.push(o); });
  scene.add(g);
  return g;
}

/**
 * BATTLEFIELD power container — the yard's landmark: a dark steel server
 * container with twin cooling fans on both long faces, an open end spilling
 * warm light over racks of glowing hardware, and a painted stencil. Sits on
 * the pinwheel's north mouth so every north approach ends at its glow.
 * spec: { position, rotY } — same footprint as a plain container.
 */
export function buildPowerContainer(scene, shootables, spec) {
  const [x, , z] = spec.position;
  const rotY = spec.rotY || 0;
  const g = new THREE.Group();

  const steel = new THREE.MeshStandardMaterial({ color: 0x33393f, roughness: 0.55, metalness: 0.6 });
  const darkSteel = new THREE.MeshStandardMaterial({ color: 0x22262a, roughness: 0.7, metalness: 0.5 });
  const W = 2.44, H = 2.59, L = 6.1, T = 0.08;

  // hollow shell: floor + roof + two side walls + closed +Z end,
  // leaving the -Z end as an open doorway (lintel + jambs)
  const shell = (w, h, d, mat, px, py, pz) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(px, py, pz);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.shootable = true;
    g.add(m);
    return m;
  };
  shell(W, T, L, steel, 0, T / 2, 0);                                   // floor
  shell(W, T, L, steel, 0, H - T / 2, 0);                               // roof
  shell(T, H - 2 * T, L, steel, -(W / 2 - T / 2), H / 2, 0);            // west wall
  shell(T, H - 2 * T, L, steel, W / 2 - T / 2, H / 2, 0);               // east wall
  shell(W - 2 * T, H - 2 * T, T, steel, 0, H / 2, L / 2 - T / 2);       // closed +Z end
  // open -Z end: lintel over a 1.5 m doorway + two jambs
  shell(W, (H - 2.1) / 2, T, steel, 0, H - (H - 2.1) / 4, -L / 2 + T / 2);
  shell((W - 1.5) / 2, 2.1, T, steel, -(W / 2 - (W - 1.5) / 4), 1.05, -L / 2 + T / 2);
  shell((W - 1.5) / 2, 2.1, T, steel, W / 2 - (W - 1.5) / 4, 1.05, -L / 2 + T / 2);

  // interior: dark room, warm back-glow, three racks with glowing LED strips
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(W - 0.3, H - 0.4),
    new THREE.MeshBasicMaterial({ color: 0xffb45e })
  );
  glow.position.set(0, H / 2, L / 2 - T - 0.25);
  glow.rotation.y = Math.PI;
  g.add(glow);
  const rackMat = new THREE.MeshStandardMaterial({ color: 0x191d21, roughness: 0.6, metalness: 0.4 });
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0x1a1a1a, emissive: 0xff9a3c, emissiveIntensity: 1.6, roughness: 0.4
  });
  // two racks flanking the doorway (silhouettes against the glow) — nothing
  // blocks the centre sightline, so the door reads as solid warm light
  for (const rx of [-0.78, 0.78]) {
    const rack = new THREE.Mesh(new THREE.BoxGeometry(0.5, 2.0, 1.4), rackMat);
    rack.position.set(rx, 1.0, 0.7);
    rack.castShadow = true;
    rack.userData.shootable = true;
    g.add(rack);
    for (let l = 0; l < 4; l++) {
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.05, 0.02), ledMat);
      led.position.set(rx + (rx < 0 ? 0.26 : -0.26), 0.5 + l * 0.42, rack.position.z + 0.71);
      g.add(led);
    }
  }
  const light = new THREE.PointLight(0xffb45e, 2.0, 11, 2);
  light.position.set(0, 1.5, -1.6);
  g.add(light);

  // twin cooling fans on both long faces (static, blades angled)
  const fanMat = new THREE.MeshStandardMaterial({ color: 0x191c1f, roughness: 0.6, metalness: 0.55 });
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x2e3338, roughness: 0.5, metalness: 0.4 });
  for (const side of [-1, 1]) {
    for (const fz of [-1.7, 1.7]) {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.1, 14), fanMat);
      ring.rotation.z = Math.PI / 2;
      ring.position.set(side * (W / 2 + 0.04), H / 2, fz);
      ring.castShadow = true;
      ring.userData.shootable = true;
      g.add(ring);
      for (let b = 0; b < 3; b++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.0, 0.16), bladeMat);
        blade.position.set(side * (W / 2 + 0.08), H / 2, fz);
        blade.rotation.x = (b / 3) * Math.PI;
        blade.rotation.y = side * 0.5;
        blade.castShadow = true;
        blade.userData.shootable = true;
        g.add(blade);
      }
    }
  }

  // stencil: painted on both long faces
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 128;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, 512, 128);
  ctx.fillStyle = '#e8e4da';
  ctx.font = 'bold 64px "Arial Narrow", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('BATTLEFIELD', 256, 66);
  ctx.fillStyle = '#ffb45e';
  ctx.fillRect(66, 84, 380, 10);
  ctx.fillStyle = '#c9c4b8';
  ctx.font = '28px Arial, sans-serif';
  ctx.fillText('PWR-07 · GATEWAY PORT', 256, 118);
  const tex = new THREE.CanvasTexture(cv);
  const stencilMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
  for (const side of [-1, 1]) {
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.9), stencilMat);
    decal.position.set(side * (W / 2 + 0.02), 1.75, 0.1);
    decal.rotation.y = side * Math.PI / 2;
    g.add(decal);
  }

  // rooftop AC units
  shell(0.9, 0.35, 1.3, darkSteel, -0.6, H + 0.18, 1.2);
  shell(0.7, 0.3, 1.0, darkSteel, 0.6, H + 0.15, -1.4);

  g.position.set(x, 0, z);
  g.rotation.y = rotY;
  g.traverse((o) => { if (o.isMesh) shootables.push(o); });
  scene.add(g);
  return g;
}
