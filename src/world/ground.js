/**
 * District ground network: asphalt roads + alleys from CONFIG.nav,
 * cracked sidewalks with curbs (auto-split at intersections), corner
 * pads, faded crosswalk stripes, per-district block surfaces, broken
 * road slabs, scattered bricks, rubble and the fallen log.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config.js';
import { districtAt } from './nav.js';
import {
  asphaltTexture, concreteTexture, woodTexture, dirtTexture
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

export function buildGround(scene, shootables) {
  const roads = CONFIG.nav.roads;
  const walk = CONFIG.nav.walk;
  const roadTex = asphaltTexture(1, 1);
  const alleyTex = asphaltTexture(1, 1);
  const walkTex = concreteTexture('#7b7873', 5);
  const curbTex = concreteTexture('#6e6c66', 6);
  const dirtTex = dirtTexture();
  const lotTex = concreteTexture('#84817a', 9);
  const dangerTex = asphaltTexture(1, 1);

  // ------------------------------------------------------- base terrain
  const base = new THREE.Mesh(
    new THREE.PlaneGeometry(190, 170),
    standardMat(tiled(dirtTex, 24, 22))
  );
  base.rotation.x = -Math.PI / 2;
  base.position.set(0, -0.02, -28);
  base.receiveShadow = true;
  scene.add(base);

  // ------------------------------------------- roads / alleys / yards
  for (const r of walk) {
    const road = isRoadRect(r);
    const w = r.x1 - r.x0, l = r.z1 - r.z0;
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const alley = !road && Math.min(w, l) <= 4.2;
    if (!road && !alley) {
      // district yard surface: dirt for military/residential, concrete
      // for city + industrial, scorched asphalt for the danger zone
      const d = districtAt(cx, cz);
      const tex = d === 'DANGER ZONE' ? tiled(dangerTex, w / 5, l / 5)
        : (d === 'INDUSTRIAL DOCKS' || d === 'CITY CORE') ? tiled(lotTex, w / 6, l / 6)
        : tiled(dirtTex, w / 6, l / 6);
      const lot = new THREE.Mesh(new THREE.PlaneGeometry(w, l), standardMat(tex));
      lot.rotation.x = -Math.PI / 2;
      lot.position.set(cx, 0.004, cz);
      lot.receiveShadow = true;
      scene.add(lot);
      continue;
    }
    const tex = tiled(alley ? alleyTex : roadTex, w / 4.5, l / 4.5);
    const roadMesh = new THREE.Mesh(new THREE.PlaneGeometry(w, l), standardMat(tex));
    roadMesh.rotation.x = -Math.PI / 2;
    roadMesh.position.set(cx, 0, cz);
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
          standardMat(tiled(walkTex, 1, len / 5))
        );
        walk.position.set(ns ? longC + off : c, 0.07, ns ? c : longC + off);
        walk.receiveShadow = true;
        scene.add(walk);
        shootables.push(walk);
        // curb on the road-facing edge
        const curb = new THREE.Mesh(
          new THREE.BoxGeometry(ns ? 0.22 : len, 0.2, ns ? len : 0.22),
          standardMat(curbTex)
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
    const corners = new THREE.Mesh(mergeGeometries(cornerGeos), standardMat(walkTex));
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
        color: 0xb9b5a6, roughness: 1, transparent: true, opacity: 0.42,
        polygonOffset: true, polygonOffsetFactor: -1
      })
    );
    scene.add(stripes);
  }

  // ------------------------------------------------- broken road slabs
  const slabMat = standardMat(concreteTexture('#96938b', 12));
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
