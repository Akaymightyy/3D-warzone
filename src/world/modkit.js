/**
 * ModKit compounds — modular buildings composed from the CC0 ModKit v1.2
 * pieces (packed into public/models/modkit/{walls,struct,props}.glb).
 *
 * A compound is a walled yard (24×20 m) with a climbable floor deck at 3 m:
 * straight/damaged/window/doorway walls mixed per side (breach gaps story),
 * an interior floor slab, SM_Stairs ramps with real addRamp + addStairLink
 * registration (player AND horde can go up), railings, a parapet, and ModKit
 * props (crates, barrels, rubble, debris) as cover. Every wall registers a
 * y-ranged obstacle rect; every prop registers circles.
 *
 * Heights contract: buildCompound() runs inside buildWorld (before
 * buildStructures' resetHeights()), so it records its surfaces in a module
 * registry and the zone's extras() call restoreCompoundHeights() to re-add
 * them after the reset (same pattern as the breakwater container tops).
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { CONFIG } from '../config.js';
import { addSurface, addRamp, addStairLink } from './heights.js';

const heightOps = [];   // recorded addSurface/addRamp/addStairLink calls

export function restoreCompoundHeights() {
  for (const op of heightOps) op();
}

/** bake a loaded GLB scene into per-NODE parts (node name → geometry+mat).
 * Explicit de-interleaved copy — meshopt packs interleave attributes and
 * BufferGeometry.clone() re-reads them misaligned (see containers.js:16). */
function deinterleave(src) {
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
  return geo;
}

function pieceParts(scene) {
  const out = new Map();
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!o.isMesh || !o.geometry || !o.name) return;
    const g = deinterleave(o.geometry);
    g.applyMatrix4(o.matrixWorld);
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    g.computeBoundingBox();
    out.set(o.name, { geom: g, mat, bb: g.boundingBox });
  });
  return out;
}

function mergeGeos(geos) {
  // minimal indexed merge (positions/normals/uv, all indexed)
  const pos = [], nor = [], uv = [], idx = [];
  let v = 0;
  for (const g of geos) {
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
    const ix = g.index;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      if (n) nor.push(n.getX(i), n.getY(i), n.getZ(i));
      if (u) uv.push(u.getX(i), u.getY(i));
    }
    if (ix) for (let i = 0; i < ix.count; i++) idx.push(ix.getX(i) + v);
    else for (let i = 0; i < p.count; i += 3) idx.push(v + i, v + i + 1, v + i + 2);
    v += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (nor.length) out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  if (uv.length) out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(idx);
  out.computeBoundingBox();
  return out;
}

let pieceCache = null;
async function loadPieces() {
  if (pieceCache) return pieceCache;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const packs = ['modkit/walls.glb', 'modkit/struct.glb', 'modkit/props.glb'];
  const all = new Map();
  await Promise.all(packs.map(async (p) => {
    try {
      const gltf = await loader.loadAsync(`/models/${p}`);
      // gltf-transform merge keeps one scene per input file — parse ALL of them
      for (const s of (gltf.scenes && gltf.scenes.length ? gltf.scenes : [gltf.scene])) {
        for (const [name, part] of pieceParts(s)) all.set(name, part);
      }
    } catch { /* pack missing: compound pieces skip gracefully */ }
  }));
  pieceCache = all;
  return all;
}

/** clone a named piece, rotated-bbox centred at (x, z), grounded at y.
 * worldBB is measured from the FINAL placed mesh (ground truth, not math). */
function placePiece(scene, shootables, pieces, name, x, y, z, rotY = 0, tint = null) {
  const part = pieces.get(name);
  if (!part) return null;
  const mesh = new THREE.Mesh(part.geom, part.mat.clone());
  if (tint && mesh.material.color) mesh.material.color.multiplyScalar(tint);
  mesh.rotation.y = rotY;
  mesh.updateMatrixWorld(true);
  const pre = new THREE.Box3().setFromObject(mesh);
  const preCenter = pre.getCenter(new THREE.Vector3());
  mesh.position.set(x - preCenter.x, y - pre.min.y, z - preCenter.z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.shootable = true;
  scene.add(mesh);
  shootables.push(mesh);
  mesh.updateMatrixWorld(true);
  const worldBB = new THREE.Box3().setFromObject(mesh);
  const size = worldBB.getSize(new THREE.Vector3());
  if (typeof window !== 'undefined') (window.__MODKIT_QA__ ||= []).push({ piece: name, x: +x.toFixed(1), z: +z.toFixed(1), y: +y.toFixed(1), w: +size.x.toFixed(2), d: +size.z.toFixed(2), h: +size.y.toFixed(2) });
  return { mesh, size, worldBB };
}

/** full-height obstacle rect for a wall piece; y-ranged */
function wallRect(worldBB, y0, y1) {
  obstacles_push({
    rect: [+worldBB.min.x.toFixed(2), +worldBB.min.z.toFixed(2), +worldBB.max.x.toFixed(2), +worldBB.max.z.toFixed(2)],
    y0, y1,
  });
}

let obstacles = null;   // set per build call
function obstacles_push(o) { obstacles.push(o); }

export async function buildCompound(scene, shootables, obstaclesIn, spec) {
  obstacles = obstaclesIn;
  const pieces = await loadPieces();
  if (!pieces.size) return;
  const qa = { spec, placed: [] };

  const rand = mulberry(spec.seed || 12345);
  const { x: cx, z: cz } = spec;
  const W = spec.w || 24, D = spec.d || 20;      // footprint (x, z)
  const damaged = !!spec.damaged;

  // ---- perimeter walls (4 m pieces, y0=0..3): mix straight/damaged/window
  const wallNames = ['SM_Wall_Straight_4m', 'SM_Wall_Damaged_4m', 'SM_Wall_Window_4m'];
  const addWall = (x, z, rotY, forced) => {
    const name = forced || (damaged && rand() < 0.35 ? wallNames[1] : (rand() < 0.22 ? wallNames[2] : wallNames[0]));
    const placed = placePiece(scene, shootables, pieces, name, x, 0, z, rotY);
    if (placed) wallRect(placed.worldBB, 0, 3.05);
  };
  const addGap = (x, z, rotY) => {
    // doorway wall = walkable entrance (no obstacle) + door frame dressing
    placePiece(scene, shootables, pieces, 'SM_Wall_Doorway_4m', x, 0, z, rotY);
  };

  // north + south sides (along x), west + east sides (along z)
  const nx0 = cx - W / 2 + 2, nz0 = cz - D / 2;
  for (let i = 0; i < W / 4; i++) {
    const px = nx0 + i * 4;
    const gate = damaged ? false : (i === Math.floor(W / 8));        // one gate north
    if (gate) addGap(px + 2, nz0 + 0, 0); else addWall(px + 2, nz0, 0);
  }
  for (let i = 0; i < W / 4; i++) {
    const px = nx0 + i * 4;
    const breach = damaged && i === 3;                               // blown gap south
    if (!breach) addWall(px + 2, cz + D / 2, 0);
  }
  for (let i = 0; i < D / 4; i++) {
    const pz = cz - D / 2 + 2 + i * 4;
    addWall(cx - W / 2, pz, Math.PI / 2);
    addWall(cx + W / 2, pz, Math.PI / 2);
  }
  // corner posts
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    addWall(cx + sx * (W / 2 - 2), cz + sz * (D / 2 - 2), sx * sz > 0 ? Math.PI / 2 : 0, 'SM_Wall_Corner_4m');
  }

  // ---- interior ground pad + 3 m deck over the west half (climbable)
  const deckX0 = cx - W / 2 + 2, deckZ0 = cz - D / 2 + 4;
  const floors = [];
  for (let ix = 0; ix < 2; ix++) {
    for (let iz = 0; iz < 3; iz++) {
      const fx = deckX0 + ix * 4, fz = deckZ0 + iz * 4;
      const placed = placePiece(scene, shootables, pieces, 'SM_Floor_4m', fx, 3, fz, 0);
      if (placed) floors.push(placed);
    }
  }
  if (floors.length) {
    const x0 = Math.min(...floors.map((f) => f.worldBB.min.x));
    const z0 = Math.min(...floors.map((f) => f.worldBB.min.z));
    const x1 = Math.max(...floors.map((f) => f.worldBB.max.x));
    const z1 = Math.max(...floors.map((f) => f.worldBB.max.z));
    heightOps.push(() => addSurface(x0, z0, x1, z1, 3.12));
    addSurface(x0, z0, x1, z1, 3.12);
    // railings along the open deck edges (east + south)
    for (let iz = 0; iz < 3; iz++) {
      const rz = deckZ0 + iz * 4;
      const r = placePiece(scene, shootables, pieces, 'SM_Railing_4m', deckX0 + 8, 3, rz, Math.PI / 2);
      if (r) wallRect(r.worldBB, 3, 4.4);
    }
    const rs = placePiece(scene, shootables, pieces, 'SM_Railing_4m', deckX0 + 4, 3, deckZ0 + 10, 0);
    if (rs) wallRect(rs.worldBB, 3, 4.4);
  }

  // ---- stairs up to the deck: butted against the deck's south face,
  // rising from ground (z = deck south edge + 4) to the deck edge (3 m).
  // Piece geometry rises toward its local -z, so rotY=PI points the top at
  // the deck (world -z side).
  const stZ = deckZ0 + 12;                                   // stairs centre: butts the deck edge
  const st = placePiece(scene, shootables, pieces, 'SM_Stairs_4m', deckX0 + 2, 0, stZ, Math.PI);
  if (st) {
    const x0 = st.worldBB.min.x, x1 = st.worldBB.max.x;
    const z0 = st.worldBB.min.z, z1 = st.worldBB.max.z;
    const rise = 3, low = [x0, z1], high = [x0, z0 - 0.5];   // entry south, exit onto deck
    heightOps.push(() => addRamp(x0, z0, x1, z1, 3, 0, 'z'));
    addRamp(x0, z0, x1, z1, 3, 0, 'z');
    heightOps.push(() => addStairLink(x0, z0, x1, z1, low, high, 0, rise));
    addStairLink(x0, z0, x1, z1, low, high, 0, rise);
  }

  // ---- props: crate cover inside, barrels at the gate, rubble at breaches
  const prop = (name, x, z, ry, obstacleR, low = false) => {
    const p = placePiece(scene, shootables, pieces, name, x, 0, z, ry);
    if (p && obstacleR) obstacles_push({ x, z, r: obstacleR, low });
    return p;
  };
  prop('SM_Crate_Large', cx - W / 2 + 5, cz + D / 2 - 5, rand() * 1.5, 0.9);
  prop('SM_Crate_Small', cx - W / 2 + 7.2, cz + D / 2 - 4.6, rand() * 3, 0.7);
  prop('SM_Crate_Stack', cx + W / 2 - 6, cz - D / 2 + 6, rand() * 3, 0.9);
  prop('SM_Barrel', cx + W / 2 - 3.4, cz - D / 2 + 2.6, rand() * 3, 0.45);
  prop('SM_Barrel_Dented', cx + W / 2 - 4.2, cz - D / 2 + 3.4, rand() * 3, 0.45);
  prop('SM_Pallet', cx + 2, cz + 2, rand() * 3, 0);
  prop('SM_Rubble_Pile', damaged ? cx + 2 : cx - 6, cz + D / 2 - 1.2, rand() * 3, 1.3, true);
  prop('SM_Debris_Scatter', damaged ? cx - 8 : cx + 8, cz - D / 2 + 1.6, rand() * 3, 1.1, true);
  prop('SM_Pipe_2m', cx + W / 2 - 2, cz + D / 2 - 2.4, Math.PI / 2, 0.6, true);
  prop('SM_Vent_Wall', cx - W / 2 + 0.3, cz + 2, Math.PI / 2, 0);
  prop('SM_Sign_Wall', cx + W / 2 - 0.3, cz - 4, -Math.PI / 2, 0);

  // support columns under the deck + a beam
  for (const px of [deckX0 + 2, deckX0 + 6]) {
    placePiece(scene, shootables, pieces, 'SM_Support_Column_3m', px, 0, deckZ0 + 6, 0);
    obstacles_push({ x: px, z: deckZ0 + 6, r: 0.45 });
  }

  obstacles = null;
  return { pieces: pieces.size };
}

function mulberry(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
