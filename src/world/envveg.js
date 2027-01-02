/**
 * Environment vegetation pass — GLB species (converted from the CC0 FBX pack
 * + Mint/oak/mediterranean models) layered on top of the existing canvas-card
 * vegetation in vegetation.js.
 *
 *  - Grass1-3: InstancedMesh tufts (3 draw calls) along road edges + yards
 *  - Bush1-3: cloned meshes batched by mergeStatic, clustered at building
 *    corners and roadsides
 *  - oak.glb: full-size 9-12 m trees (few per zone, climb-blocked circles)
 *  - medscrub.glb: overgrown mediterranean scrub clumps (vacant lots)
 *
 * Deterministic: local LCG seeded from the zone layout — the shared
 * mulberry(505) stream in vegetation.js is never touched. Placement avoids
 * roads, building footprints, doorways, spawn/vehicle/relay spots and
 * existing obstacle circles.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config.js';

function lcg(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664523) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** bake a loaded GLB scene into one geometry per material (ground-aligned).
 * De-interleaved copy — meshopt packs interleave attributes and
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

function speciesParts(gltfScene) {
  const byMat = new Map();
  gltfScene.updateMatrixWorld(true);
  gltfScene.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    const g = deinterleave(o.geometry);
    g.applyMatrix4(o.matrixWorld);
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    const key = mat.uuid;
    if (!byMat.has(key)) byMat.set(key, { mat, geos: [] });
    byMat.get(key).geos.push(g);
  });
  const out = [];
  for (const { mat, geos } of byMat.values()) {
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos.map((g) => (g.index ? g.toNonIndexed() : g)));
    // ground-align + centre on x/z
    merged.computeBoundingBox();
    const bb = merged.boundingBox;
    merged.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    merged.computeBoundingSphere();
    out.push({ geom: merged, mat });
  }
  return out;
}

/** ground footprint rect of a building (rotated AABB, matches index.js) */
function buildingRect(b) {
  const rot = b.rotY || 0;
  const hl = b.w / 2, hd = b.d / 2;
  const hw = Math.abs(Math.cos(rot)) * hd + Math.abs(Math.sin(rot)) * hl;
  const hz = Math.abs(Math.sin(rot)) * hd + Math.abs(Math.cos(rot)) * hl;
  return [b.x - hw, b.z - hz, b.x + hw, b.z + hz];
}

export async function buildEnvVeg(ctx, loader, shootables, obstacles, loaded) {
  const { scene, quality } = ctx;
  const spec = CONFIG.envveg;
  if (spec === false) return;
  const S = { grass: 360, bush: 16, oak: 0, scrub: 0, ...(spec || {}) };
  // oak.glb + medscrub.glb tested BADLY in probes (dense opaque foliage reads
  // as a solid green cube — no alpha anywhere in those models), so the
  // defaults are 0 and the existing procedural trees stay the canopy.
  const tier = quality?.current ?? 1;
  // scrub clumps are ~18k tris each: full count on HIGH, a third on MEDIUM, none on LOW (phones)
  const scrubN = Math.round(S.scrub * [0, 0.34, 1][Math.max(0, Math.min(2, tier))]);
  const grassMul = [0.45, 0.75, 1.0][Math.max(0, Math.min(2, tier))] ?? 0.75;

  const rand = lcg(9021 + (CONFIG.nav.roads?.length || 0) * 337 + (CONFIG.groundTheme?.length || 0) * 577);
  // QA registry: exact placed positions for visual probes (tiny, read-only)
  const qa = { grass: 0, bushes: [], oaks: [], scrubs: [] };
  const roads = CONFIG.nav.roads || [];
  const isRoadRect = (r) => roads.some((o) => o.x0 === r.x0 && o.x1 === r.x1 && o.z0 === r.z0 && o.z1 === r.z1);
  const bounds = CONFIG.nav?.bounds || { x0: -74, z0: -98, x1: 74, z1: 40 };

  // protected spots: spawn, vehicles, objectives, sandbags, houses, watchtowers
  const blocked = [];
  const block = (p, r) => { if (p) blocked.push([p[0], p[2] !== undefined ? p[2] : p[1], r]); };
  block(CONFIG.spawn?.position, 8);
  block(CONFIG.truck?.position, 5);
  block(CONFIG.van?.position, 3.4);
  block(CONFIG.car?.position, 3.2);
  block(CONFIG.ferrari?.position, 3.2);
  (CONFIG.jeeps || []).forEach((j) => block(j.position, 3));
  (CONFIG.hmmwvSpots || []).forEach((h) => block(h.pos, 6.5));
  (CONFIG.relaySites || []).forEach((s) => block(s.position || [s.x, s.z], 8));
  (CONFIG.watchtowers || []).forEach((w) => block(w.position, 3));
  (CONFIG.sandbagWalls || []).forEach((w) => block(w.position, 2.4));
  (CONFIG.openHouses || []).forEach((h) => block([h.x, h.z], 4.5));
  const near = (x, z) => blocked.some(([bx, bz, br]) => (x - bx) * (x - bx) + (z - bz) * (z - bz) < br * br);
  const insideBuilding = (x, z, m) => CONFIG.buildings.some((b) => {
    const [x0, z0, x1, z1] = buildingRect(b);
    return x > x0 - m && x < x1 + m && z > z0 - m && z < z1 + m;
  });
  const insideObstacle = (x, z, m) => obstacles.some((o) => {
    if (o.rect) return x > o.rect[0] - m && x < o.rect[2] + m && z > o.rect[1] - m && z < o.rect[3] + m;
    const r = (o.r || 0) + m;
    return (x - o.x) * (x - o.x) + (z - o.z) * (z - o.z) < r * r;
  });

  /* ----------------------------------------------------------- load GLBs */
  const files = [
    'veg/grass1.glb', 'veg/grass2.glb', 'veg/grass3.glb',
    'veg/bush1.glb', 'veg/bush2.glb', 'veg/bush3.glb',
  ];
  if (S.oak > 0) files.push('nature/oak.glb');
  if (scrubN > 0) files.push('nature/medscrub.glb');
  const glb = {};
  await Promise.all(files.map(async (f) => {
    try { glb[f] = (await loader.loadAsync(`/models/${f}`)).scene; } catch { /* missing file: species skipped */ }
  }));
  if (!glb['veg/grass1.glb']) return;   // pack missing entirely — nothing to add

  /* ------------------------------------------------------- grass tufts */
  const grassSpecies = ['veg/grass1.glb', 'veg/grass2.glb', 'veg/grass3.glb'].map((f) => speciesParts(glb[f]));
  // road-edge candidate positions (sidewalk band + yard side), then yards
  const spots = [];
  for (const r of roads) {
    const ns = (r.x1 - r.x0) < (r.z1 - r.z0);
    const len = ns ? r.z1 - r.z0 : r.x1 - r.x0;
    const halfW = ns ? (r.x1 - r.x0) / 2 : (r.z1 - r.z0) / 2;
    for (const side of [-1, 1]) {
      for (let a = 2; a < len - 2; a += 1.8 + rand() * 2.4) {
        if (rand() < 0.3) continue;
        const off = side * (halfW + 0.5 + rand() * 2.1);
        const x = ns ? (r.x0 + r.x1) / 2 + off + (rand() - 0.5) : r.x0 + a + (rand() - 0.5);
        const z = ns ? r.z0 + a + (rand() - 0.5) : (r.z0 + r.z1) / 2 + off + (rand() - 0.5);
        spots.push([x, z]);
      }
    }
  }
  const yards = (CONFIG.nav.walk || []).filter((r) => !isRoadRect(r) && Math.min(r.x1 - r.x0, r.z1 - r.z0) > 4.2);
  const yardTarget = Math.floor(spots.length * 0.55);
  for (let i = 0; spots.length < yardTarget + 60 && i < 400; i++) {
    const r = yards[Math.floor(rand() * yards.length)];
    if (!r) break;
    const x = r.x0 + rand() * (r.x1 - r.x0);
    const z = r.z0 + rand() * (r.z1 - r.z0);
    if (insideBuilding(x, z, 1.7) || insideObstacle(x, z, 0.6) || near(x, z)) continue;
    spots.push([x, z]);
    if (spots.length >= yardTarget + 60) break;
  }
  const grassCount = Math.floor(spots.length * grassMul);
  const perSpecies = [0.4, 0.35, 0.25];                    // species mix
  let si = 0;
  const tint = new THREE.Color();
  for (let k = 0; k < grassSpecies.length; k++) {
    const parts = grassSpecies[k];
    const n = Math.floor(grassCount * perSpecies[k]);
    if (!n || !parts.length) continue;
    // one InstancedMesh per material part (grass species have 1 part)
    const insts = parts.map((p) => new THREE.InstancedMesh(p.geom, p.mat, n));
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3();
    let placed = 0;
    for (let i = 0; i < n * 3 && placed < n; i++) {
      const [x, z] = spots[(si + i) % spots.length];
      if (insideBuilding(x, z, 1.4) || insideObstacle(x, z, 0.5) || near(x, z)) continue;
      const s = 0.75 + rand() * 0.9;
      q.setFromAxisAngle(up, rand() * Math.PI * 2);
      sc.set(s, s * (0.85 + rand() * 0.4), s);
      m4.compose(new THREE.Vector3(x, 0, z), q, sc);
      insts.forEach((im) => im.setMatrixAt(placed, m4));
      // dry-out tint variation, RNG-free hash so species rows differ
      const h = (Math.imul(x * 131 + z * 197 + placed * 31, 2654435761) >>> 0) / 4294967296;
      tint.setHSL(0.09 + h * 0.06, 0.25 + h * 0.2, 0.42 + h * 0.16);
      insts.forEach((im) => im.setColorAt(placed, tint));
      placed++;
      si++;
    }
    insts.forEach((im) => {
      im.count = placed;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.castShadow = false;
      im.receiveShadow = false;
      scene.add(im);
    });
    qa.grass += placed;
  }

  /* --------------------------------------------------------- bush clumps */
  const bushFiles = ['veg/bush1.glb', 'veg/bush2.glb', 'veg/bush3.glb'];
  const bushParts = bushFiles.map((f) => (glb[f] ? speciesParts(glb[f]) : null)).filter(Boolean);
  const bushTotal = Math.floor(S.bush * grassMul + 4);
  let bushes = 0;
  for (let i = 0; i < bushTotal * 4 && bushes < bushTotal; i++) {
    let x, z;
    if (i % 3 === 0 && CONFIG.buildings.length) {
      // cluster at a building corner (2.5-4.5 m out)
      const b = CONFIG.buildings[Math.floor(rand() * CONFIG.buildings.length)];
      const [x0, z0, x1, z1] = buildingRect(b);
      const cx = rand() < 0.5 ? x0 : x1, cz = rand() < 0.5 ? z0 : z1;
      x = cx + (cx === x0 ? -1 : 1) * (2.2 + rand() * 2.2);
      z = cz + (cz === z0 ? -1 : 1) * (2.2 + rand() * 2.2);
      x = Math.max(bounds.x0 + 2, Math.min(bounds.x1 - 2, x));
      z = Math.max(bounds.z0 + 2, Math.min(bounds.z1 - 2, z));
    } else if (roads.length && i % 3 === 1) {
      const r = roads[Math.floor(rand() * roads.length)];
      const ns = (r.x1 - r.x0) < (r.z1 - r.z0);
      const halfW = ns ? (r.x1 - r.x0) / 2 : (r.z1 - r.z0) / 2;
      const side = rand() < 0.5 ? -1 : 1;
      const off = side * (halfW + 3 + rand() * 2.5);
      x = ns ? (r.x0 + r.x1) / 2 + off : r.x0 + rand() * (r.x1 - r.x0);
      z = ns ? r.z0 + rand() * (r.z1 - r.z0) : (r.z0 + r.z1) / 2 + off;
    } else {
      const r = yards[Math.floor(rand() * yards.length)];
      if (!r) continue;
      x = r.x0 + rand() * (r.x1 - r.x0);
      z = r.z0 + rand() * (r.z1 - r.z0);
    }
    if (insideBuilding(x, z, 2.2) || insideObstacle(x, z, 0.8) || near(x, z)) continue;
    if (x < bounds.x0 + 2 || x > bounds.x1 - 2 || z < bounds.z0 + 2 || z > bounds.z1 - 2) continue;
    const parts = bushParts[bushes % bushParts.length];
    const s = 0.8 + rand() * 0.55;
    const grp = new THREE.Group();
    for (const p of parts) {
      const mesh = new THREE.Mesh(p.geom, p.mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.shootable = true;
      grp.add(mesh);
    }
    grp.scale.setScalar(s);
    grp.rotation.y = rand() * Math.PI * 2;
    grp.position.set(x, 0, z);
    scene.add(grp);
    shootables.push(grp);
    if (parts.some((p) => p.geom.boundingSphere && p.geom.boundingSphere.radius * s > 0.85)) {
      obstacles.push({ x, z, r: 0.45 });
    }
    bushes++;
    qa.bushes.push([+x.toFixed(1), +z.toFixed(1)]);
  }

  /* --------------------------------------------------------- oak trees */
  if (glb['nature/oak.glb'] && S.oak > 0) {
    const parts = speciesParts(glb['nature/oak.glb']);
    const oaks = [];
    for (let i = 0; i < S.oak * 14 && oaks.length < S.oak; i++) {
      const r = yards[Math.floor(rand() * yards.length)] || { x0: bounds.x0 + 6, z0: bounds.z0 + 6, x1: bounds.x1 - 6, z1: bounds.z1 - 6 };
      const x = r.x0 + rand() * (r.x1 - r.x0);
      const z = r.z0 + rand() * (r.z1 - r.z0);
      if (insideBuilding(x, z, 7) || insideObstacle(x, z, 2.5) || near(x, z)) continue;
      if (x < bounds.x0 + 4 || x > bounds.x1 - 4 || z < bounds.z0 + 4 || z > bounds.z1 - 4) continue;
      if (oaks.some(([ox, oz]) => (x - ox) * (x - ox) + (z - oz) * (z - oz) < 144)) continue;
      oaks.push([x, z]);
    }
    for (const [x, z] of oaks) {
      const grp = new THREE.Group();
      for (const p of parts) {
        const mesh = new THREE.Mesh(p.geom, p.mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData.shootable = true;
        grp.add(mesh);
      }
      const h = 9 + rand() * 3;
      const bb = new THREE.Box3().setFromObject(grp);
      const dims = bb.getSize(new THREE.Vector3());
      grp.scale.setScalar(h / dims.y);
      grp.rotation.y = rand() * Math.PI * 2;
      grp.position.set(x, 0, z);
      scene.add(grp);
      shootables.push(grp);
      obstacles.push({ x, z, r: 0.55 });
      qa.oaks.push([+x.toFixed(1), +z.toFixed(1), +(h).toFixed(1)]);
    }
  }

  /* --------------------------------------------------- mediterranean scrub */
  if (glb['nature/medscrub.glb'] && scrubN > 0) {
    const parts = speciesParts(glb['nature/medscrub.glb']);
    const clumps = [];
    for (let i = 0; i < scrubN * 14 && clumps.length < scrubN; i++) {
      const r = yards[Math.floor(rand() * yards.length)] || { x0: bounds.x0 + 6, z0: bounds.z0 + 6, x1: bounds.x1 - 6, z1: bounds.z1 - 6 };
      const x = r.x0 + rand() * (r.x1 - r.x0);
      const z = r.z0 + rand() * (r.z1 - r.z0);
      if (insideBuilding(x, z, 5) || insideObstacle(x, z, 2) || near(x, z)) continue;
      if (x < bounds.x0 + 3 || x > bounds.x1 - 3 || z < bounds.z0 + 3 || z > bounds.z1 - 3) continue;
      if (clumps.some(([cx, cz]) => (x - cx) * (x - cx) + (z - cz) * (z - cz) < 64)) continue;
      clumps.push([x, z]);
    }
    for (const [x, z] of clumps) {
      const grp = new THREE.Group();
      for (const p of parts) {
        const mesh = new THREE.Mesh(p.geom, p.mat);
        mesh.castShadow = false;   // 18k-tri clumps stay out of the shadow pass
        mesh.receiveShadow = true;
        mesh.userData.shootable = true;
        grp.add(mesh);
      }
      const bb = new THREE.Box3().setFromObject(grp);
      const dims = bb.getSize(new THREE.Vector3());
      const s = (3.4 + rand() * 1.6) / Math.max(dims.x, dims.z);
      grp.scale.setScalar(s);
      grp.rotation.y = rand() * Math.PI * 2;
      grp.position.set(x, 0, z);
      scene.add(grp);
      shootables.push(grp);
      obstacles.push({ x, z, r: 1.3 });
      qa.scrubs.push([+x.toFixed(1), +z.toFixed(1)]);
    }
  }

  if (typeof window !== 'undefined') window.__ENVVEG__ = qa;
}
