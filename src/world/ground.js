/**
 * District ground network: asphalt roads + alleys from CONFIG.nav,
 * cracked sidewalks with curbs (auto-split at intersections), corner
 * pads, faded crosswalk stripes, per-district block surfaces, broken
 * road slabs, scattered bricks, rubble and the fallen log.
 */
import * as THREE from 'three';
import { pbr, pbrReal, pbrNormalRough } from './pbr.js';
import { roadAlbedo } from './photopbr.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config.js';
import { districtAt } from './nav.js';
import {
  paintTexture, woodTexture, slabTexture
} from './textures.js';

function standardMat(map, { rough = 0.94, metal = 0.0, color = 0xffffff } = {}) {
  return new THREE.MeshStandardMaterial({ map, roughness: rough, metalness: metal, color });
}

/** clone a cached texture with its own repeat (image is shared) */
function tiled(tex, rx, ry) {
  const t = tex.clone();
  t.needsUpdate = true;
  t.repeat.set(rx, ry);
  return t;
}

/** is this walk rect one of the big vehicle roads? (value match) */
function isRoadRect(r) {
  return CONFIG.nav.roads.some((o) =>
    o.x0 === r.x0 && o.x1 === r.x1 && o.z0 === r.z0 && o.z1 === r.z1);
}

/** manhole covers + drain grates (real scans), 2 instanced draw calls */
function roadFurniture(scene, roads) {
  const loader = new THREE.TextureLoader();
  const load = (url, alpha) => {
    const t = loader.load('/' + url);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  const inOther = (r, x, z) => roads.some((o) => o !== r &&
    x > o.x0 - 3 && x < o.x1 + 3 && z > o.z0 - 3 && z < o.z1 + 3);
  const holes = [], grates = [];
  let k = 0;
  for (const r of roads) {
    const ns = (r.x1 - r.x0) < (r.z1 - r.z0);
    const a0 = (ns ? r.z0 : r.x0) + 6, a1 = (ns ? r.z1 : r.x1) - 6;
    const cc = ns ? (r.x0 + r.x1) / 2 : (r.z0 + r.z1) / 2;
    const hw = ns ? (r.x1 - r.x0) / 2 : (r.z1 - r.z0) / 2;
    for (let a = a0 + 3; a < a1; a += 17, k++) {
      const lane = (k % 2 ? 1 : -1) * hw * 0.38;
      const x = ns ? cc + lane : a, z = ns ? a : cc + lane;
      if (!inOther(r, x, z)) holes.push([x, z, (k * 2.3) % 6.28]);
    }
    for (let a = a0 + 9; a < a1; a += 23, k++) {
      const side = k % 2 ? 1 : -1;
      const e = cc + side * (hw - 0.55);
      const x = ns ? e : a, z = ns ? a : e;
      if (!inOther(r, x, z)) grates.push([x, z, ns ? Math.PI / 2 : 0]);
    }
  }
  const make = (list, map, w, d, rough) => {
    if (!list.length) return;
    const geo = new THREE.PlaneGeometry(w, d);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({
      map, roughness: rough, metalness: 0.25, transparent: !!map.userData.alpha,
      alphaTest: map.userData.alpha ? 0.5 : 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    });
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    list.forEach(([x, z, ry], i) => {
      q.setFromAxisAngle(up, ry);
      m.compose(new THREE.Vector3(x, 0.012, z), q, new THREE.Vector3(1, 1, 1));
      im.setMatrixAt(i, m);
    });
    im.receiveShadow = true;
    scene.add(im);
  };
  const mh = load('textures/manhole.png'); mh.userData.alpha = true;
  make(holes, mh, 1.15, 1.15, 0.7);
  make(grates, load('textures/grate.jpg'), 0.95, 0.65, 0.65);
}

export function buildGround(scene, shootables) {
  const roads = CONFIG.nav.roads;
  const walk = CONFIG.nav.walk;
  // zone ground themes: military bases use dirt aprons and no sidewalks;
  // urban/industrial zones pour concrete yards. Undefined = sector 7/ashford.
  const theme = CONFIG.groundTheme;
  // real photo-PBR sets: Asphalt022 roads, Gravel025 dirt, Concrete047A kerbs
  // + sidewalks (ambientCG scans, webp in /textures/pbr, shared GPU uploads).
  const roadTex = roadAlbedo();          // photo asphalt + preserved lane paint
  const dangerTex = roadTex;
  const lotTex = CONFIG.groundSlab ? slabTexture('#7d7a73', 21) : null;

  roadFurniture(scene, roads);

  // ------------------------------------------------------- base terrain
  const base = new THREE.Mesh(
    new THREE.PlaneGeometry(190, 170),
    pbrReal(new THREE.MeshStandardMaterial({ roughness: 0.97 }), 'gravel025', 190 / 3, 170 / 3, 0.75)
  );
  base.rotation.x = -Math.PI / 2;
  base.position.set(0, -0.06, -28);
  base.receiveShadow = true;
  scene.add(base);

  // ------------------------------------------- roads / alleys / yards
  let ri = 0;   // overlapping road/yard rects used to share y=0 -> they z-fought (flickering road)
  for (const r of walk) {
    ri++;
    const road = isRoadRect(r);
    const w = r.x1 - r.x0, l = r.z1 - r.z0;
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const alley = !road && Math.min(w, l) <= 4.2;
    if (!road && !alley) {
      // district yard surface: gravel for military/residential, concrete
      // for city + industrial, worn photo asphalt for the danger zone.
      // Zone themes force their own surface language.
      const d = districtAt(cx, cz);
      let lotMat;
      if (theme === 'military') {
        lotMat = pbrReal(standardMat(), 'gravel025', w / 3.5, l / 3.5, 0.75, 0.97);
      } else if (theme === 'urban' || theme === 'industrial') {
        lotMat = lotTex
          ? pbr(standardMat(tiled(lotTex, w / 6, l / 6)), 'wall', w / 3, l / 3, 0.7)
          : pbrReal(standardMat(), 'concrete047a', w / 6, l / 6, 0.8, 0.92);
      } else if (d === 'DANGER ZONE') {
        lotMat = pbrNormalRough(standardMat(tiled(dangerTex, w / 5, l / 5)), 'asphalt022', w / 5, l / 5, 0.85, 0.92);
      } else if (d === 'INDUSTRIAL DOCKS' || d === 'CITY CORE') {
        lotMat = pbrReal(standardMat(), 'concrete047a', w / 6, l / 6, 0.8, 0.92);
      } else {
        lotMat = pbrReal(standardMat(), 'gravel025', w / 3.5, l / 3.5, 0.75, 0.97);
      }
      const lot = new THREE.Mesh(new THREE.PlaneGeometry(w, l), lotMat);
      lot.rotation.x = -Math.PI / 2;
      lot.position.set(cx, 0.004 + (ri % 40) * 0.00018, cz);
      lot.receiveShadow = true;
      scene.add(lot);
      continue;
    }
    // real Asphalt022 albedo (lane-paint composite) + NormalGL/Roughness maps
    const roadMat = pbrNormalRough(
      standardMat(tiled(roadTex, w / 4.5, l / 4.5)),
      'asphalt022', w / 4.5, l / 4.5, 0.9, 0.92
    );
    const roadMesh = new THREE.Mesh(new THREE.PlaneGeometry(w, l), roadMat);
    roadMesh.rotation.x = -Math.PI / 2;
    roadMesh.position.set(cx, 0.0005 + (ri % 40) * 0.00018, cz);
    roadMesh.receiveShadow = true;
    scene.add(roadMesh);
    shootables.push(roadMesh);
  }

  // --------------------------------- sidewalks + curbs (split at crossings)
  const SW = 2.6; // sidewalk width
  // forbidden spans: where another road crosses this one
  const crossSpans = (r) => roads.filter((o) => o !== r && (
    o.x0 < r.x1 && o.x1 > r.x0 && o.z0 < r.z1 && o.z1 > r.z0));
  const subtract = (a0, a1, spans, pad) => {
    // return [s0, s1] pieces of [a0,a1] minus padded spans
    let pieces = [[a0, a1]];
    for (const s of spans) {
      const lo = s[0] - pad, hi = s[1] + pad;
      const next = [];
      for (const [p0, p1] of pieces) {
        if (hi <= p0 || lo >= p1) { next.push([p0, p1]); continue; }
        if (lo > p0) next.push([p0, lo]);
        if (hi < p1) next.push([hi, p1]);
      }
      pieces = next;
    }
    return pieces;
  };

  for (const r of roads) {
    // military bases + industrial yards: no sidewalks — bare aprons
    if (theme === 'military' || theme === 'industrial') continue;
    const ns = (r.x1 - r.x0) < (r.z1 - r.z0);
    const spans = crossSpans(r).map((o) => ns ? [o.z0, o.z1] : [o.x0, o.x1]);
    const long0 = ns ? r.z0 : r.x0;
    const long1 = ns ? r.z1 : r.x1;
    const longC = ns ? (r.x0 + r.x1) / 2 : (r.z0 + r.z1) / 2;
    const halfW = ns ? (r.x1 - r.x0) / 2 : (r.z1 - r.z0) / 2;

    for (const side of [-1, 1]) {
      const pieces = subtract(long0, long1, spans, SW + 0.2);
      for (const [p0, p1] of pieces) {
        const len = p1 - p0;
        if (len < 1.2) continue;
        const c = (p0 + p1) / 2;
        const off = side * (halfW + SW / 2);
        const walk = new THREE.Mesh(
          new THREE.BoxGeometry(ns ? SW : len, 0.14, ns ? len : SW),
          pbrReal(standardMat(), 'concrete047a', 1, Math.max(1, len / 5), 0.7, 0.88)
        );
        walk.position.set(ns ? longC + off : c, 0.07, ns ? c : longC + off);
        walk.receiveShadow = true;
        scene.add(walk);
        shootables.push(walk);
        // curb on the road-facing edge
        const curb = new THREE.Mesh(
          new THREE.BoxGeometry(ns ? 0.22 : len, 0.2, ns ? len : 0.22),
          pbrReal(standardMat(), 'concrete047a', 1, Math.max(1, len / 3), 0.6, 0.82)
        );
        curb.position.set(
          ns ? longC + side * (halfW + 0.11) : c, 0.1, ns ? c : longC + side * (halfW + 0.11));
        scene.add(curb);
      }
    }
  }

  // ------------------------------------------ intersection corner pads
  const cornerGeos = [];
  for (const r of roads) {
    const nsR = (r.x1 - r.x0) < (r.z1 - r.z0);
    if (!nsR) continue; // generate once per NS×EW pair
    for (const o of roads) {
      const nsO = (o.x1 - o.x0) < (o.z1 - o.z0);
      if (nsO) continue;
      if (!(o.x0 < r.x1 && o.x1 > r.x0 && o.z0 < r.z1 && o.z1 > r.z0)) continue;
      for (const sx of [r.x0 - SW / 2, r.x1 + SW / 2]) {
        for (const sz of [o.z0 - SW / 2, o.z1 + SW / 2]) {
          const g = new THREE.BoxGeometry(SW, 0.14, SW);
          g.translate(sx, 0.07, sz);
          cornerGeos.push(g);
        }
      }
    }
  }
  if (cornerGeos.length) {
    const corners = new THREE.Mesh(mergeGeometries(cornerGeos),
      pbrReal(standardMat(), 'concrete047a', 1, 1, 0.7, 0.88));
    corners.receiveShadow = true;
    scene.add(corners);
    shootables.push(corners);
  }

  // --------------------------------------------- faded crosswalk stripes
  const stripeGeos = [];
  for (const r of roads) {
    const nsR = (r.x1 - r.x0) < (r.z1 - r.z0);
    if (!nsR) continue;
    for (const o of roads) {
      const nsO = (o.x1 - o.x0) < (o.z1 - o.z0);
      if (nsO) continue;
      if (!(o.x0 < r.x1 && o.x1 > r.x0 && o.z0 < r.z1 && o.z1 > r.z0)) continue;
      const rw = r.x1 - r.x0;
      const n = Math.max(4, Math.floor(rw / 1.5));
      for (const zEdge of [o.z0 - 1.1, o.z1 + 1.1]) {
        for (let i = 0; i < n; i++) {
          const x = r.x0 + (i + 0.5) * (rw / n);
          const g = new THREE.BoxGeometry(0.55, 0.021, 1.5);
          g.translate(x, 0.021, zEdge);
          stripeGeos.push(g);
        }
      }
      // stripes across the EW road too
      const ol = o.x1 - o.x0;
      const m = Math.max(4, Math.floor(ol / 1.5));
      for (const xEdge of [r.x0 - 1.1, r.x1 + 1.1]) {
        for (let i = 0; i < m; i++) {
          const z = o.z0 + (i + 0.5) * (ol / m);
          const g = new THREE.BoxGeometry(1.5, 0.021, 0.55);
          g.translate(xEdge, 0.021, z);
          stripeGeos.push(g);
        }
      }
    }
  }
  if (stripeGeos.length) {
    const stripes = new THREE.Mesh(
      mergeGeometries(stripeGeos),
      new THREE.MeshStandardMaterial({
        map: paintTexture(), color: 0xc9c5b4, roughness: 0.9, transparent: true, opacity: 0.8, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -1
      })
    );
    scene.add(stripes);
  }

  // ------------------------------------------------- broken road slabs
  const slabMat = pbrReal(standardMat(), 'concrete047a', 1, 1, 0.75, 0.9);
  for (const s of CONFIG.brokenSlabs) {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(...s.size), slabMat);
    slab.position.set(s.position[0], s.size[1] / 2, s.position[2]);
    slab.rotation.set(0, s.rotY, s.rotZ);
    slab.castShadow = true;
    slab.receiveShadow = true;
    scene.add(slab);
    shootables.push(slab);
  }

  // -------------------------------------------------------- fallen log
  const logMat = new THREE.MeshStandardMaterial({
    map: woodTexture('#4a3c2c', 8), roughness: 1.0
  });
  const log = new THREE.Mesh(
    new THREE.CylinderGeometry(
      CONFIG.fallenLog.radius, CONFIG.fallenLog.radius * 0.82,
      CONFIG.fallenLog.length, 10
    ),
    logMat
  );
  log.rotation.set(0, 0, Math.PI / 2); // axis along X
  log.rotation.z = Math.PI / 2 + CONFIG.fallenLog.rotZ;
  log.rotation.x = 0.05;
  log.position.set(...CONFIG.fallenLog.position);
  log.position.y = CONFIG.fallenLog.radius * 0.85;
  log.castShadow = true;
  log.receiveShadow = true;
  scene.add(log);
  shootables.push(log);
  // broken branch stubs
  for (let i = 0; i < 3; i++) {
    const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 0.9, 5), logMat);
    stub.position.set(-2.6 + i * 2.2, CONFIG.fallenLog.radius + 0.3, -0.12);
    stub.rotation.set(0.9 + i * 0.3, i * 2.1, 0.4);
    scene.add(stub);
    stub.position.z += CONFIG.fallenLog.position[2];
    stub.castShadow = true;
  }

  return {};
}
