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
import { buildGroundDetail } from './grounddetail.js';
import { buildBuildings } from './buildings.js';
import { buildVegetation } from './vegetation.js';
import { makeBurnMaterial, battleDamage, burnShared } from './burn.js';
import { buildWreckFx } from './wreckfx.js';
import { buildPortFire } from './portfire.js';
import { buildWetGround } from './wetground.js';
import { buildVehicles } from './vehicles.js';
import { buildProps } from './props.js';
import { buildPowerLines } from './powerlines.js';
import { buildSmoke } from './smoke.js';
import { buildNature } from './nature.js';
import { buildEnvVeg } from './envveg.js';
import { buildGlbBuildings } from './glbbuildings.js';
import { buildCompound } from './modkit.js';
import { containerVariants, buildContainerStairs, buildPowerContainer } from './containers.js';
import { buildPortProps, PORT_FILES } from './port-props.js';
const NOPORT = typeof location !== 'undefined' && /[?&]noport\b/.test(location.search);   // debug: compare draw calls without the port props
import { addSurface, addRamp, addStairLink } from './heights.js';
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

/** non-uniform fit: stretch so width (x) and height (y) hit targets, rest on ground */
function fitToWH(obj, width, height, anchorY = 0) {
  const box = new THREE.Box3().setFromObject(obj);
  const dims = new THREE.Vector3();
  box.getSize(dims);
  obj.scale.set(width / dims.x, height / dims.y, width / dims.z);
  const box2 = new THREE.Box3().setFromObject(obj);
  obj.position.y -= box2.min.y - anchorY;
  return obj;
}

export async function buildWorld(ctx, onProgress, loaderIn = null) {
  const { scene, quality } = ctx;
  const shootables = [];
  const obstacles = []; // { x, z, r } circles the player cannot pass

  // ------------------------------------------------------------- static
  const tag = (build) => {          // mark animated layers so they are never batched
    const from = scene.children.length;
    const result = build();
    scene.children.slice(from).forEach((o) => { o.userData.dynamic = true; });
    return result;
  };
  const sky = tag(() => buildSky(scene, quality));
  const lights = buildLighting(scene);
  buildGround(scene, shootables);
  buildGroundDetail(scene);
  buildBuildings(scene, shootables, obstacles);
  buildVegetation(scene, quality);
  buildVehicles(scene, shootables);
  buildProps(scene, shootables, { boxContainers: false });   // containers come from the GLB below (box fallback if it fails)
  buildPowerLines(scene, shootables);
  const smoke = tag(() => buildSmoke(scene, quality));

  // -------------------------------------------------------------- GLBs
  const loader = loaderIn || new GLTFLoader();
  if (!loaderIn) loader.setMeshoptDecoder(MeshoptDecoder);

  const loaded = {};
  const files = [
    'ammo_box.glb', 'barrel_rusty.glb', 'barrel_cap.glb',
    'brick_wall.glb', 'lantern.glb', 'marble_bust.glb',
    'quiver_tree.glb', 'maple.glb', 'rat.glb',
    'jeep.glb', 'danfo.glb', 'ferrari.glb', 'sandbag_wall.glb', 'gloves.glb', 'shipping_containers.glb', 'asphalt_wet.glb'
  ];
  if (CONFIG.glbBuildings?.length) files.push(...CONFIG.glbBuildings.map((b) => b.file));
  if (CONFIG.portProps && !NOPORT) files.push(...PORT_FILES);          // Salvage Yard only: crates, searchlights, C4
  let done = 0;
  // fetched together: much faster to start on a mobile connection
  await Promise.all(files.map(async (f) => {
    loaded[f] = await loadGLB(loader, f);
    onProgress(++done / files.length);
  }));

  if (CONFIG.glbBuildings?.length) buildGlbBuildings(scene, shootables, obstacles, loaded);

  // ModKit compounds: awaited (join the static merge); heights re-registered
  // by zone extras after buildStructures' resetHeights() wipe
  if (CONFIG.modkit?.length) {
    for (const spec of CONFIG.modkit) await buildCompound(scene, shootables, obstacles, spec);
  }

  if (CONFIG.wetGround) buildWetGround(scene, loaded['asphalt_wet.glb'], [...CONFIG.nav.walk, ...CONFIG.nav.roads]);

  // shipping containers: the real painted models (4 variants), same footprint as the old boxes.
  // Every top registers as a walkable surface (heights registry) so stairs,
  // stacks and bridges are real climbable high ground for player AND horde.
  {
    // 4 painted containers first (zones pick them by index), then 4 grime-tinted
    // clones of the same models so mazes can mix fresh paint with weathered rust.
    // The container_pack GLB turned out to be four broken strip segments of one
    // tiny container — normalising them produced leaning flat panels, so it stays
    // out of the pool (file + credits kept, just not loaded).
    const base = containerVariants(loaded['shipping_containers.glb']);
    let variants = base;
    if (base) {
      const rust = new THREE.Color(0x7a6648);
      const rusty = base.map((v) => {
        const o = v.clone(true);
        o.traverse((n) => {
          if (n.isMesh && n.material) {
            n.material = n.material.clone();
            if (n.material.color) n.material.color.multiplyScalar(0.6).lerp(rust, 0.38);
            n.material.roughness = Math.min(1, (n.material.roughness ?? 0.8) + 0.2);
          }
        });
        return o;
      });
      variants = [...base, ...rusty];
    }
    CONFIG.containers.forEach((c, i) => {
      const y = c.y ?? (c.stacked ? 2.59 : 0);
      if (!c.power && variants) {
        const o = variants[(c.variant ?? i) % variants.length].clone(true);
        o.position.set(c.position[0], y, c.position[2]);
        o.rotation.y = c.rotY || 0;
        o.traverse((n) => { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } });
        o.userData.shootable = true;
        scene.add(o);
        shootables.push(o);
      }
      // walkable top: expand 0.15 along the length axis so neighbouring tops
      // at the same height read as one continuous surface (no seam falls).
      // The GLB is baked with its 6.1 m length along Z: rotY 0/PI keep it on
      // Z, ±PI/2 swings it onto X.
      const rot = c.rotY || 0;
      const alongZ = Math.abs(Math.cos(rot)) > Math.abs(Math.sin(rot));
      const top = y + 2.59;
      if (alongZ) addSurface(c.position[0] - 1.22, c.position[2] - 3.2, c.position[0] + 1.22, c.position[2] + 3.2, top);
      else addSurface(c.position[0] - 3.2, c.position[2] - 1.22, c.position[0] + 3.2, c.position[2] + 1.22, top);
    });
    for (const spec of CONFIG.containers) {
      if (spec.power) buildPowerContainer(scene, shootables, spec);
    }
    // metal stairs: ramp geometry for the controller + AI stair links for the horde
    for (const s of CONFIG.containerStairs || []) {
      buildContainerStairs(scene, shootables, s);
      const rot = s.rotY || 0;
      const alongZ = rot === 0 || rot === Math.PI;
      const x0 = s.x - (alongZ ? s.w / 2 : s.len / 2), x1 = s.x + (alongZ ? s.w / 2 : s.len / 2);
      const z0 = s.z - (alongZ ? s.len / 2 : s.w / 2), z1 = s.z + (alongZ ? s.len / 2 : s.w / 2);
      let y0, y1, ax, low, high;
      if (rot === Math.PI / 2) { ax = 'x'; y0 = 0; y1 = s.rise; low = [x0, s.z]; high = [x1, s.z]; }
      else if (rot === -Math.PI / 2) { ax = 'x'; y0 = s.rise; y1 = 0; low = [x1, s.z]; high = [x0, s.z]; }
      else if (rot === Math.PI) { ax = 'z'; y0 = s.rise; y1 = 0; low = [s.x, z1]; high = [s.x, z0]; }
      else { ax = 'z'; y0 = 0; y1 = s.rise; low = [s.x, z0]; high = [s.x, z1]; }
      addRamp(x0, z0, x1, z1, y0, y1, ax);
      addStairLink(x0, z0, x1, z1, low, high, Math.min(y0, y1), Math.max(y0, y1));
    }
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

  // GLB sandbag walls (replaces the procedural stacks)
  if (CONFIG.useGLBSandbags) {
    for (const w of CONFIG.sandbagWalls) {
      const wall = loaded['sandbag_wall.glb'].clone(true);
      wall.rotation.y = w.rotY || 0;
      wall.position.set(w.position[0], 0, w.position[2]);
      // zone layouts only spec a position — a missing width/height used to
      // feed NaN into fitToWH, making the wall's matrixWorld NaN (invisible
      // wall + an all-NaN batch in the static merger). Sensible defaults:
      fitToWH(wall, w.width ?? 3.1, w.height ?? 1.05);
      wall.traverse((n) => {
        if (n.isMesh) {
          n.castShadow = true;
          n.receiveShadow = true;
          n.userData.shootable = true;
          if (n.material) {
            n.material = n.material.clone();
            n.material.metalness = 0;                       // canvas bags, not metal
            n.material.roughness = Math.max(n.material.roughness, 0.9);
            if (n.material.color) n.material.color.multiplyScalar(0.82);
          }
        }
      });
      scene.add(wall);
      shootables.push(wall);
    }
  }

  // abandoned military jeeps — rusted grime pass
  for (const J of CONFIG.jeeps) {
    const jeep = make('jeep.glb', { size: J.length, pos: [J.position[0], 0, J.position[2]], rotY: J.rotY });
    // the model's origin is mid-body: lift it so the tyres sit on the road
    jeep.position.y -= new THREE.Box3().setFromObject(jeep).min.y;
    battleDamage(jeep, { burn: J.burn ?? 0.5, rust: J.rust ?? 0.7, ember: J.ember ?? 0, holes: J.holes ?? 6, height: 2.0, seed: 3 + Math.round(J.position[0]) });
    obstacles.push({ x: J.position[0], z: J.position[2], r: 1.9 });
  }

  // Lagos Danfo bus (replaces the box van). Model front is -X, so +90deg to face +Z.
  {
    const V = CONFIG.van;
    const bus = loaded['danfo.glb'].clone(true);
    fitToSize(bus, 4.8);
    const grp = new THREE.Group();
    bus.rotation.y = Math.PI / 2;
    grp.add(bus);
    const bb = new THREE.Box3().setFromObject(grp);   // re-rest on ground and centre after rotating
    const bc = bb.getCenter(new THREE.Vector3());
    bus.position.set(bus.position.x - bc.x, bus.position.y - bb.min.y, bus.position.z - bc.z);
    grp.position.set(V.position[0], 0, V.position[2]);
    grp.rotation.y = V.rotY;
    bus.traverse((n) => {
      if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; n.userData.shootable = true; }
    });
    scene.add(grp);
    shootables.push(grp);
    battleDamage(grp, { burn: 0.45, rust: 0.9, ember: 0, holes: 7, height: 2.0, seed: 21 });
  }

  // Burnt-out Ferrari wreck: windows blown out, tyres burnt away, charred paint, embers.
  {
    const F = CONFIG.ferrari;
    const tex = new THREE.TextureLoader().load('/textures/noise_drips.jpg');
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    burnShared.uNoise.value = tex;
    const car = loaded['ferrari.glb'].clone(true);
    const burnMats = new Map();
    const hide = [];
    car.traverse((n) => {
      if (!n.isMesh) return;
      if (!n.geometry.attributes.normal) n.geometry = n.geometry.clone(), n.geometry.computeVertexNormals();
      if (n.name === 'glass' || n.name === 'tire') { hide.push(n); return; }
      if (!burnMats.has(n.material)) {
        burnMats.set(n.material, makeBurnMaterial(n.material, { burn: F.burn, rust: 0.7, ember: F.ember, height: 1.3 }));
      }
      n.material = burnMats.get(n.material);
      n.castShadow = true; n.receiveShadow = true; n.userData.shootable = true;
    });
    hide.forEach((n) => n.parent.remove(n));
    fitToSize(car, 4.5);
    const grp = new THREE.Group();
    car.rotation.y = Math.PI;                     // model front is -Z
    grp.add(car);
    const cb = new THREE.Box3().setFromObject(grp);
    const cc = cb.getCenter(new THREE.Vector3());
    car.position.set(car.position.x - cc.x, car.position.y - cb.min.y - 0.06, car.position.z - cc.z); // sits low, no tyres
    grp.position.set(F.position[0], 0, F.position[2]);
    grp.rotation.set(0.0, F.rotY, F.roll);
    scene.add(grp);
    shootables.push(grp);
    obstacles.push({ x: F.position[0], z: F.position[2], r: 2.1 });

    // bullet impacts: ray from outside toward the car, keep the surface hit points
    grp.updateMatrixWorld(true);
    const rc = new THREE.Raycaster();
    const holes = [];
    let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const target = new THREE.Vector3(F.position[0], 0.6, F.position[2]);
    for (let k = 0; k < 60 && holes.length < 8; k++) {
      const a = rnd() * Math.PI * 2;
      const from = new THREE.Vector3(target.x + Math.cos(a) * 5, 0.35 + rnd() * 0.75, target.z + Math.sin(a) * 5);
      rc.set(from, target.clone().setY(from.y).sub(from).normalize());
      const hit = rc.intersectObject(car, true)[0];
      if (hit) holes.push(new THREE.Vector4(hit.point.x, hit.point.y, hit.point.z, 0.05 + rnd() * 0.04));
    }
    burnMats.forEach((m) => holes.forEach((h, i) => m.userData.burn.uHoles.value[i].copy(h)));
  }

  // dropped gloves — storytelling detail on the checkpoint wall
  const G = CONFIG.props.gloves;
  const gloves = make('gloves.glb', { size: G.size, pos: [G.position[0], G.position[1], G.position[2]], rotY: G.rotY });
  gloves.traverse((n) => {
    if (n.isMesh && n.material && n.material.color) {
      n.material = n.material.clone();
      n.material.color.multiplyScalar(0.78); // weather them
    }
  });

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
    obstacles.push({ x: log.position[0] + f * log.length, z: log.position[2], r: log.radius + 0.25, low: true });
  }
  for (const w of CONFIG.sandbagWalls) obstacles.push({ x: w.position[0], z: w.position[2], r: 1.6, low: true });
  const B = CONFIG.barricade.position;
  obstacles.push({ x: B[0] - 1.9, z: B[2], r: 0.85, low: true });
  obstacles.push({ x: B[0] + 1.7, z: B[2] + 0.15, r: 0.85, low: true });
  for (const p of CONFIG.poles) obstacles.push({ x: p.position[0], z: p.position[2], r: 0.24 });

  // buildings + containers: solid rectangle obstacles (AABB of footprint)
  for (const b of CONFIG.buildings) {
    const rot = b.rotY || 0;
    const hl = b.w / 2, hd = b.d / 2;              // w along facade, d depth
    const hw = Math.abs(Math.cos(rot)) * hd + Math.abs(Math.sin(rot)) * hl;
    const hz = Math.abs(Math.sin(rot)) * hd + Math.abs(Math.cos(rot)) * hl;
    obstacles.push({ rect: [b.x - hw, b.z - hz, b.x + hw, b.z + hz] });
  }
  for (const c of CONFIG.containers) {
    if (c.bridge) continue;                        // spans a lane: walk under it, walk on top of it
    // the GLB's 6.1 m length sits on local Z, so the world extent swaps with
    // rotY: rot 0 → long on Z. Matches what the player actually sees.
    const rot = c.rotY || 0;
    const hw = Math.abs(Math.cos(rot)) * 1.25 + Math.abs(Math.sin(rot)) * 3.05 + 0.15;
    const hz = Math.abs(Math.sin(rot)) * 1.25 + Math.abs(Math.cos(rot)) * 3.05 + 0.15;
    // y-ranged: the box only blocks up to its walkable top, so players and
    // horde who climb a stack (stairs/ramps) can actually stand on it
    const cTop = (c.y ?? (c.stacked ? 2.59 : 0)) + 2.59;
    obstacles.push({ rect: [c.position[0] - hw, c.position[2] - hz, c.position[0] + hw, c.position[2] + hz], y0: 0, y1: cTop });
  }
  for (const wt of CONFIG.watchtowers) {
    obstacles.push({ x: wt.position[0], z: wt.position[2], r: 1.5 });
  }
  obstacles.push({ x: -67, z: -46, r: 2.2 });     // chimney
  // ruined brick wall stubs block movement (approximate with 2 circles)
  for (const w of CONFIG.props.brickWalls) {
    const dx = Math.cos(w.rotY || 0) * 0.8, dz = Math.sin(w.rotY || 0) * 0.8;
    obstacles.push({ x: w.position[0] - dx, z: w.position[2] - dz, r: 0.75 });
    obstacles.push({ x: w.position[0] + dx, z: w.position[2] + dz, r: 0.75 });
  }

  // scorch, debris, smoke and embers around the burnt wrecks
  const F2 = CONFIG.ferrari;
  const wreckfx = tag(() => buildWreckFx(scene, quality, [
    { x: F2.position[0], z: F2.position[2], length: 4.5, heavy: true, smoke: true, ember: true, height: 1.0 },
    { x: CONFIG.jeeps[1].position[0], z: CONFIG.jeeps[1].position[2], length: 4.7, heavy: true, smoke: true, ember: true, height: 1.1 },
    { x: CONFIG.jeeps[2].position[0], z: CONFIG.jeeps[2].position[2], length: 4.7 },
    { x: CONFIG.van.position[0], z: CONFIG.van.position[2], length: 4.8 }
  ]));

  // Salvage Yard port dressing (crates, mast searchlights, C4): before nature so plants avoid it
  if (CONFIG.portProps && !NOPORT) buildPortProps({ scene, shootables, obstacles, loaded, spec: CONFIG.portProps });

  // rocks and plants last, so they avoid everything already placed
  await buildNature(ctx, loader, shootables, obstacles);

  // GLB vegetation species (grass tufts, bushes, oak, mediterranean scrub)
  await buildEnvVeg(ctx, loader, shootables, obstacles, loaded);

  const portfire = tag(() => buildPortFire(scene, quality, CONFIG.portFires));
  return { shootables, obstacles, sky, smoke, lights, wreckfx, portfire };
}
