/**
 * World assembly: loads all GLB assets (with Meshopt decoding for the
 * Poly Haven models), normalizes their scale, places them per CONFIG,
 * and collects collision obstacles for the player controller.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { CONFIG } from '../config.js';
import { buildSky } from './sky.js';
import { buildLighting } from './lighting.js';
import { buildGround } from './ground.js';
import { buildBuildings } from './buildings.js';
import { buildVegetation } from './vegetation.js';
import { buildVehicles } from './vehicles.js';
import { buildProps } from './props.js';
import { buildPowerLines } from './powerlines.js';
import { buildSmoke } from './smoke.js';

/** load a GLB and resolve with the scene root */
function loadGLB(loader, file, onProgress) {
  return new Promise((resolve, reject) => {
    loader.load(`/models/${file}`, (gltf) => resolve(gltf.scene), onProgress, reject);
  });
}

/** uniformly scale + drop an object so its longest horizontal axis = size */
function fitToSize(obj, size, anchorY = 0) {
  const box = new THREE.Box3().setFromObject(obj);
  const dims = new THREE.Vector3();
  box.getSize(dims);
  const maxDim = Math.max(dims.x, dims.y, dims.z);
  const s = size / maxDim;
  obj.scale.setScalar(s);
  const box2 = new THREE.Box3().setFromObject(obj);
  obj.position.y -= box2.min.y - anchorY; // rest on ground
  return obj;
}

export async function buildWorld(ctx, onProgress) {
  const { scene, quality } = ctx;
  const shootables = [];
  const obstacles = []; // { x, z, r } circles the player cannot pass

  // ------------------------------------------------------------- static
  const sky = buildSky(scene, quality);
  const lights = buildLighting(scene);
  buildGround(scene, shootables);
  buildBuildings(scene, shootables);
  buildVegetation(scene, quality);
  buildVehicles(scene, shootables);
  buildProps(scene, shootables);
  buildPowerLines(scene, shootables);
  const smoke = buildSmoke(scene, quality);

  // -------------------------------------------------------------- GLBs
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  const loaded = {};
  const files = [
    'rifle.glb', 'ammo_box.glb', 'barrel_rusty.glb', 'barrel_cap.glb',
    'brick_wall.glb', 'lantern.glb', 'marble_bust.glb',
    'quiver_tree.glb', 'maple.glb', 'rat.glb', 'jeep.glb', 'danfo.glb', 'sandbags.glb'
  ];
  let done = 0;
  for (const f of files) {
    loaded[f] = await loadGLB(loader, f);
    done++;
    onProgress(done / files.length);
  }

  const make = (file, { size, pos, rotY = 0, tip = false, castShadow = true } = {}) => {
    const o = loaded[file].clone(true);
    fitToSize(o, size);
    if (tip) o.rotation.z = Math.PI / 2;
    o.rotation.y = rotY;
    o.position.set(pos[0], pos[1], pos[2]);
    o.traverse((n) => {
      if (n.isMesh) {
        n.castShadow = castShadow;
        n.receiveShadow = true;
        n.userData.shootable = true;
      }
    });
    scene.add(o);
    shootables.push(o);
    return o;
  };

  // GLB vehicles. fwd = rotation that turns the model's front toward +Z.
  const placeVehicle = (file, { length, fwd, pos, rotY }) => {
    const v = loaded[file].clone(true);
    fitToSize(v, length);
    const grp = new THREE.Group();
    v.rotation.y = fwd;
    grp.add(v);
    const vb = new THREE.Box3().setFromObject(grp);   // re-rest on ground, centre it
    const vc = vb.getCenter(new THREE.Vector3());
    v.position.set(v.position.x - vc.x, v.position.y - vb.min.y, v.position.z - vc.z);
    grp.position.set(pos[0], 0, pos[2]);
    grp.rotation.y = rotY;
    v.traverse((n) => {
      if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; n.userData.shootable = true; }
    });
    scene.add(grp);
    shootables.push(grp);
    return grp;
  };
  placeVehicle('jeep.glb', { length: 4.9, fwd: Math.PI / 2, pos: CONFIG.car.position, rotY: CONFIG.car.rotY });
  placeVehicle('danfo.glb', { length: 4.8, fwd: Math.PI / 2, pos: CONFIG.van.position, rotY: CONFIG.van.rotY });

  // sandbag walls: one instanced mesh for every wall
  {
    const src = loaded['sandbags.glb'];
    src.updateMatrixWorld(true);
    let srcMesh = null;
    src.traverse((n) => { if (n.isMesh && !srcMesh) srcMesh = n; });
    const g = srcMesh.geometry.clone();
    for (const name of Object.keys(g.attributes)) {   // de-quantise so baking is safe
      const a = g.attributes[name];
      if (a.array instanceof Float32Array) continue;
      const f = new Float32Array(a.count * a.itemSize);
      const get = ['getX', 'getY', 'getZ', 'getW'];
      for (let k = 0; k < a.count; k++) for (let c = 0; c < a.itemSize; c++) f[k * a.itemSize + c] = a[get[c]](k);
      g.setAttribute(name, new THREE.BufferAttribute(f, a.itemSize));
    }
    g.applyMatrix4(srcMesh.matrixWorld);
    g.computeBoundingBox();
    const bb = g.boundingBox;
    g.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    const bagW = bb.max.x - bb.min.x;

    const mats = [];
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
    for (const w of CONFIG.sandbagWalls) {
      const s = w.rows >= 3 ? 0.86 : 0.62;
      const n = Math.ceil(w.length / (bagW * s));
      const step = w.length / n;
      const cy = Math.cos(w.rotY), sy = Math.sin(w.rotY);
      for (let k = 0; k < n; k++) {
        const lx = (k - (n - 1) / 2) * step;
        const jit = ((k * 37 + w.rows * 11) % 7 - 3) * 0.012;
        ps.set(w.position[0] + lx * cy, 0, w.position[2] - lx * sy + jit);
        e.set(0, w.rotY + jit * 2 + (k % 2 ? Math.PI : 0), 0);
        q.setFromEuler(e);
        sc.set(s, s, s);
        mats.push(m4.clone().compose(ps, q, sc));
      }
    }
    const inst = new THREE.InstancedMesh(g, srcMesh.material, mats.length);
    mats.forEach((m, k) => inst.setMatrixAt(k, m));
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.userData.shootable = true;
    inst.frustumCulled = false;
    scene.add(inst);
    shootables.push(inst);
  }

  // trees
  for (const t of CONFIG.trees) {
    make(t.file, { size: t.height, pos: t.position, rotY: t.rotY });
    obstacles.push({ x: t.position[0], z: t.position[2], r: 0.5 });
  }

  // rusty barrels
  for (const b of CONFIG.props.rustyBarrels) {
    make('barrel_rusty.glb', { size: 0.92, pos: b.position, rotY: b.rotY, tip: !b.upright });
    obstacles.push({ x: b.position[0], z: b.position[2], r: 0.5 });
  }
  // plastic barrel + cap
  const pb = CONFIG.props.plasticBarrel;
  make('barrel_cap.glb', { size: 0.75, pos: [pb.position[0], pb.position[1], pb.position[2]], rotY: pb.rotY });
  obstacles.push({ x: pb.position[0], z: pb.position[2], r: 0.45 });
  const cap = CONFIG.props.barrelCap;
  make('barrel_cap.glb', { size: 0.3, pos: [cap.position[0], cap.position[1] + 0.05, cap.position[2]], rotY: cap.rotY, castShadow: false });

  // ammo crates
  for (const a of CONFIG.props.ammoBoxes) {
    const box = make('ammo_box.glb', { size: 0.62 * a.scale, pos: a.position, rotY: a.rotY });
    box.traverse((n) => {
      if (n.isMesh && n.material && n.material.color) {
        n.material = n.material.clone();
        n.material.color.multiplyScalar(0.62);
        n.material.roughness = Math.max(n.material.roughness, 0.7);
      }
    });
  }

  // lantern (hanging from the pole crossarm)
  const L = CONFIG.props.lantern;
  make('lantern.glb', { size: 0.5, pos: [L.position[0], L.position[1], L.position[2]], rotY: L.rotY });

  // marble bust on its pedestal
  const BU = CONFIG.props.bust;
  const bust = make('marble_bust.glb', { size: 0.62, pos: [BU.position[0], 0.9, BU.position[2]], rotY: BU.rotY });
  bust.traverse((n) => {
    if (n.isMesh && n.material && n.material.color) {
      n.material = n.material.clone();
      n.material.color.multiplyScalar(0.72);
    }
  });
  obstacles.push({ x: BU.position[0], z: BU.position[2], r: 0.5 });

  // ruined brick wall stubs
  for (const w of CONFIG.props.brickWalls) {
    const wall = make('brick_wall.glb', { size: 3.2, pos: w.position, rotY: w.rotY });
    // tone the model down so it blends with the stormy scene
    wall.traverse((n) => {
      if (n.isMesh && n.material && n.material.color) {
        n.material = n.material.clone();
        n.material.color.multiplyScalar(0.72);
        n.material.roughness = 0.95;
      }
    });
  }

  // street rat — a tiny survivor (static easter egg)
  const R = CONFIG.props.rat;
  make('rat.glb', { size: R.length, pos: [R.position[0], R.position[1] + 0.02, R.position[2]], rotY: R.rotY, castShadow: false });

  // -------------------------------------------------------- obstacles
  const vanP = CONFIG.van.position;
  obstacles.push({ x: vanP[0], z: vanP[2], r: 2.5 });
  const carP = CONFIG.car.position;
  obstacles.push({ x: carP[0], z: carP[2], r: 2.3 });
  // fallen log → three blocking circles
  const log = CONFIG.fallenLog;
  for (const f of [-0.32, 0, 0.32]) {
    obstacles.push({ x: log.position[0] + f * log.length, z: log.position[2], r: log.radius + 0.25 });
  }
  for (const w of CONFIG.sandbagWalls) obstacles.push({ x: w.position[0], z: w.position[2], r: 1.6 });
  const B = CONFIG.barricade.position;
  obstacles.push({ x: B[0] - 1.9, z: B[2], r: 0.85 });
  obstacles.push({ x: B[0] + 1.7, z: B[2] + 0.15, r: 0.85 });
  for (const p of CONFIG.poles) obstacles.push({ x: p.position[0], z: p.position[2], r: 0.24 });

  return { shootables, obstacles, sky, smoke, lights };
}
