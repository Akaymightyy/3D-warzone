/**
 * ENTERABLE HOUSES (item 5) — Ashford residential interiors.
 *
 * Procedural bungalow shells with a hallway, living room, bedroom and
 * kitchen. Walls, furniture and closed doors register 2D obstacle rects
 * (nav.js-style) in game.obstacles; opening a door splices its obstacle
 * out. One cheap point light per house, dark rooms stay dark.
 *
 * Zone data: CONFIG.openHouses (axis-aligned: rotY 0 or ±PI/2).
 * Doors integrate with the E/USE interact chain in main.js.
 */
import * as THREE from 'three';
import { pbrReal, worldUV, paintedConcrete } from './pbr.js';
import { CONFIG } from '../config.js';
import { MATS, windowUnit, detail } from './archkit.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const WOOD = 0x6d5334;
const WALL = 0x8d8577;

export function createHouses(scene, shootables, obstacles, game) {
  const housesSpec = CONFIG.openHouses;
  if (!housesSpec?.length) return null;          // sector 7: none (untouched)

  const wallMat = pbrReal(new THREE.MeshStandardMaterial(), 'stone106', 1, 1);
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x5c5148, roughness: 1 });
  const roofMat = pbrReal(new THREE.MeshStandardMaterial(), 'rooftiles012', 1, 1);
  const woodMat = new THREE.MeshStandardMaterial({ color: WOOD, roughness: 0.9 });
  const clothMat = new THREE.MeshStandardMaterial({ color: 0x4a5568, roughness: 1 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xffdf9e, emissive: 0xffc964, emissiveIntensity: 0.9 });

  const doors = [];
  const doorRects = new Map();                   // door -> obstacle rect entry

  /* box helper: mesh + optional obstacle + shootable */
  const box = (w, h, d, x, y, z, mat, opts = {}) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const m = new THREE.Mesh(mat === wallMat ? worldUV(geo, 2.6) : mat?.userData.uvTile ? worldUV(geo, mat.userData.uvTile) : geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.shootable = !opts.noShoot;
    scene.add(m);
    if (!opts.noShoot) shootables.push(m);
    if (opts.obstacle) {
      // axis-aligned rect from footprint (rotY only 0 / ±PI/2 → swap dims)
      const swap = Math.abs(Math.sin(opts.rotY || 0)) > 0.5;
      const hw = (swap ? d : w) / 2, hd = (swap ? w : d) / 2;
      const rect = [x - hw, z - hd, x + hw, z + hd];
      obstacles.push({ rect });
      m.userData.obstacleRect = rect;
    }
    return m;
  };

  /* ------------------------------------------------- one bungalow shell */
  // footprint w (x) x d (z), walls 0.3 thick, door on `face` side
  const buildHouse = (spec) => {
    const { x, z, w = 10, d = 8, face = 'S', seedName = 'HOUSE' } = spec;
    const H = 3.2, T = 0.3;
    const med = spec.style === 'med';
    const hseed = (seedName || 'H').split('').reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
    const MED_T = ['#d8cdb0', '#cfc0a0', '#d9c9a8', '#c8b894', '#e0d6bc'];
    const medWallMat = med ? paintedConcrete(MED_T[hseed % MED_T.length]) : null;
    const medTrimM = med ? MATS.pconc((hseed % 7) + 2) : null;
    const g = new THREE.Group();
    scene.add(g);

    // floor + roof
    const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.24, d), floorMat);
    floor.position.set(x, 0.12, z);
    floor.receiveShadow = true;
    g.add(floor);
    if (!med) {
      const roof = new THREE.Mesh(worldUV(new THREE.BoxGeometry(w + 0.6, 0.3, d + 0.6), 3), roofMat);
      roof.position.set(x, H + 0.15, z);
      roof.castShadow = true;
      g.add(roof);
    }

    // outer walls: door opening (1.6 wide) in the middle of `face`
    const wallRects = [];          // structural wall rects (safehouse AI data)
    const seg = (w, d, x, z) => {
      const m = box(w, H, d, x, H / 2, z, med ? medWallMat : wallMat, { obstacle: true });
      if (m.userData.obstacleRect) wallRects.push(m.userData.obstacleRect);
      return m;
    };
    const dw = 1.6;
    const wx0 = x - w / 2 + T / 2, wx1 = x + w / 2 - T / 2;
    const wz0 = z - d / 2 + T / 2, wz1 = z + d / 2 - T / 2;
    const sideLen = w - dw;

    if (face === 'S' || face === 'N') {
      const fz = face === 'S' ? wz1 : wz0;
      seg(sideLen / 2, T, x - (dw + sideLen / 2) / 2, fz);   // left of door
      seg(sideLen / 2, T, x + (dw + sideLen / 2) / 2, fz);   // right of door
      box(dw, H - 2.2, T, x, 2.2 + (H - 2.2) / 2, fz, med ? medWallMat : wallMat, { obstacle: true }); // lintel
      // back wall solid
      seg(w, T, x, face === 'S' ? wz0 : wz1);
      // side walls with inner doorway (1.4 wide) between hall and rooms
      const s1 = d / 2 - 1.1, s2 = d - 2.8 - s1;
      seg(T, s1, wx0, wz0 + s1 / 2); seg(T, s1, wx1, wz0 + s1 / 2);
      seg(T, s2, wx0, wz1 - s2 / 2); seg(T, s2, wx1, wz1 - s2 / 2);
    } else {
      const fx = face === 'E' ? wx1 : wx0;
      seg(T, sideLen / 2, fx, z - (dw + sideLen / 2) / 2);
      seg(T, sideLen / 2, fx, z + (dw + sideLen / 2) / 2);
      box(T, H - 2.2, dw, fx, 2.2 + (H - 2.2) / 2, z, med ? medWallMat : wallMat, { obstacle: true });
      seg(T, d, face === 'E' ? wx0 : wx1, z);
      const s1 = w / 2 - 1.1, s2 = w - 2.8 - s1;
      seg(s1, T, wx0 + s1 / 2, wz0); seg(s1, T, wx1 - s1 / 2, wz0);
      seg(s2, T, wx0 + s2 / 2, wz1); seg(s2, T, wx1 - s2 / 2, wz1);
    }

    // interior divider: hallway + rooms, doorway gap in the middle
    const dwx = 1.4;
    if (face === 'S' || face === 'N') {
      seg(w - 2 * T - dwx, T, x - dwx / 2, z + (face === 'S' ? -1.1 : 1.1) - (face === 'S' ? 0 : 0) + (face === 'S' ? 1.1 : -1.1) * 0);
      // simpler: divider 1.1m from door wall, gap centered
    }
    // divider wall across the house with a centered doorway
    const divZ = face === 'S' ? z + d / 2 - 3.4 : face === 'N' ? z - d / 2 + 3.4 : null;
    const divX = face === 'E' ? x + w / 2 - 3.4 : face === 'W' ? x - w / 2 + 3.4 : null;
    if (divZ !== null) {
      const leftW = (w - 2 * T) / 2 - dwx / 2;
      seg(leftW, T, x - dwx / 2 - leftW / 2, divZ);
      seg(leftW, T, x + dwx / 2 + leftW / 2, divZ);
    } else {
      const leftD = (d - 2 * T) / 2 - dwx / 2;
      seg(T, leftD, divX, z - dwx / 2 - leftD / 2);
      seg(T, leftD, divX, z + dwx / 2 + leftD / 2);
    }

    /* ---- furniture + room dressing ---- */
    const sgn = face === 'S' || face === 'E' ? 1 : -1;
    if (face === 'S' || face === 'N') {
      // living room (door side): sofa + table
      box(2.6, 0.55, 1.0, x - w / 4, 0.5, divZ - sgn * 1.0, clothMat, { obstacle: true });
      box(1.4, 0.42, 0.8, x - w / 4, 0.34, divZ - sgn * 2.4, woodMat, { obstacle: true });
      // kitchen (far corner): counter + fridge
      box(2.4, 0.9, 0.6, x + w / 4 - 0.4, 0.45, wz0 + (face === 'S' ? 0.55 : d - 0.55), woodMat, { obstacle: true });
      box(0.7, 1.8, 0.65, wx0 + 0.7, 0.9, wz0 + (face === 'S' ? 0.6 : d - 0.6), clothMat, { obstacle: true });
      // bedroom (far side): bed + wardrobe
      box(1.5, 0.5, 2.2, x - w / 4, 0.4, divZ + sgn * 1.6, clothMat, { obstacle: true });
      box(1.1, 1.9, 0.5, x + w / 4 - 0.3, 0.95, divZ + sgn * 0.6, woodMat, { obstacle: true });
    } else {
      box(1.0, 0.55, 2.6, divX - sgn * 1.0, 0.5, z - d / 4, clothMat, { obstacle: true });
      box(0.8, 0.42, 1.4, divX - sgn * 2.4, 0.34, z - d / 4, woodMat, { obstacle: true });
      box(0.6, 0.9, 2.4, wx0 + (face === 'E' ? 0.55 : w - 0.55), 0.45, z + d / 4 - 0.4, woodMat, { obstacle: true });
      box(0.65, 1.8, 0.7, wx0 + (face === 'E' ? 0.6 : w - 0.6), 0.9, wz0 + 0.7, clothMat, { obstacle: true });
      box(2.2, 0.5, 1.5, divX + sgn * 1.6, 0.4, z - d / 4, clothMat, { obstacle: true });
      box(0.5, 1.9, 1.1, divX + sgn * 0.6, 0.95, z + d / 4 - 0.3, woodMat, { obstacle: true });
    }

    /* ---- Mediterranean dressing: pitched tile roof, shuttered windows,
       door surround, chimney (visual only — walls/obstacles unchanged) ---- */
    if (med) {
      const over = 0.42, rh = 0.95;
      const halfD = d / 2 + over;
      const ang = Math.atan2(rh, halfD);
      const slopeLen = Math.hypot(rh, halfD);
      const geos = [];
      for (const sign of [-1, 1]) {
        const geo = new THREE.BoxGeometry(w + over * 2, 0.1, slopeLen + 0.02);
        geo.rotateX(sign * -ang);
        geo.translate(x, H + rh / 2, z + sign * halfD / 2);
        geos.push(geo);
      }
      const roofMesh = new THREE.Mesh(mergeGeometries(geos), MATS.tile(0xa3543c, (hseed % 4) + 1));
      roofMesh.castShadow = true;
      roofMesh.receiveShadow = true;
      g.add(roofMesh);
      // ridge cap + fascia
      const ridge = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, 0.14, 0.4), MATS.tile(0x8f4432, 2));
      ridge.position.set(x, H + rh + 0.06, z);
      g.add(ridge);
      // gable infills at the x ends (triangle-ish slabs under the slopes)
      for (const sx of [-1, 1]) {
        const gab = new THREE.Mesh(new THREE.BoxGeometry(0.16, rh * 0.9, d * 0.7), medWallMat);
        gab.position.set(x + sx * (w / 2 - 0.05), H + rh * 0.42, z);
        g.add(gab);
      }
      // shuttered windows on the front + back + sides (flush-mounted panes)
      const doorOff = dw; // front door sits centred; windows flank it
      const winM = MATS.whiteFrame();
      for (const [wx2, wz2, side] of [
        [x - w / 4, face === 'S' ? z + d / 2 - T / 2 : face === 'N' ? z - d / 2 + T / 2 : z + d / 2 - T / 2, face === 'N' ? 'N' : 'S'],
        [x + w / 4, face === 'S' ? z + d / 2 - T / 2 : face === 'N' ? z - d / 2 + T / 2 : z + d / 2 - T / 2, face === 'N' ? 'N' : 'S']
      ]) {
        windowUnit(g, shootables, side, wx2, 1.75, wz2, 0.95, 1.05, {
          mats: MATS, frameMat: winM, sillMat: medTrimM, seed: hseed, shutters: true, shutterMat: MATS.wood(), streak: false, depth: 0.1,
          curtains: hseed % 3 !== 0
        });
      }
      // one window on each side wall
      const sideSides = face === 'S' || face === 'N' ? ['W', 'E'] : ['S', 'N'];
      for (const side of sideSides) {
        const [cx2, cz2] = side === 'W' ? [x - w / 2 + T / 2, z] : side === 'E' ? [x + w / 2 - T / 2, z]
          : side === 'N' ? [x, z - d / 2 + T / 2] : [x, z + d / 2 - T / 2];
        windowUnit(g, shootables, side, cx2, 1.75, cz2, 0.9, 1.0, {
          mats: MATS, frameMat: winM, sillMat: medTrimM, seed: hseed + 1, shutters: true, shutterMat: MATS.wood(), streak: false, depth: 0.1
        });
      }
      // chimney block on the ridge
      if (hseed % 3 !== 2) {
        const chx = x + (hseed % 2 ? w * 0.22 : -w * 0.18);
        detail(g, shootables, new THREE.BoxGeometry(0.5, 1.15, 0.5), medTrimM, chx, H + rh + 0.4, z, { shadow: false });
      }
    }

    /* ---- ceiling lamp (cheap emissive + one point light) ---- */
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), lampMat);
    lamp.position.set(x, H - 0.4, z);
    g.add(lamp);
    const pl = new THREE.PointLight(0xffc964, 0.85, 9, 2);
    pl.position.set(x, H - 0.5, z);
    g.add(pl);

    /* ---- interior dressing: blood stain + trash ---- */
    const stain = new THREE.Mesh(
      new THREE.PlaneGeometry(1.8, 1.3),
      new THREE.MeshBasicMaterial({ color: 0x4a120c, transparent: true, opacity: 0.75, depthWrite: false })
    );
    stain.rotation.x = -Math.PI / 2;
    stain.position.set(x + 0.8, 0.245, z - 0.6);
    g.add(stain);

    /* ---- front door: hinged panel + removable obstacle ---- */
    const hinge = new THREE.Group();
    const fz = face === 'S' ? z + d / 2 : face === 'N' ? z - d / 2 : null;
    const fx = face === 'E' ? x + w / 2 : face === 'W' ? x - w / 2 : null;
    if (fz !== null) {
      hinge.position.set(x - dw / 2, 0, fz);
      const panel = new THREE.Mesh(new THREE.BoxGeometry(dw, 2.2, 0.09), woodMat);
      panel.position.set(dw / 2, 1.1, 0);
      panel.castShadow = true;
      panel.userData.shootable = true;
      hinge.add(panel);
    } else {
      hinge.position.set(fx, 0, z - dw / 2);
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.09, 2.2, dw), woodMat);
      panel.position.set(0, 1.1, dw / 2);
      panel.castShadow = true;
      panel.userData.shootable = true;
      hinge.add(panel);
    }
    scene.add(hinge);
    shootables.push(hinge.children[0]);

    const cx = fz !== null ? x : fx;
    const cz = fz !== null ? fz : z;
    const rect = fz !== null ? [x - dw / 2, cz - 0.15, x + dw / 2, cz + 0.15]
                             : [cx - 0.15, z - dw / 2, cx + 0.15, z + dw / 2];
    obstacles.push({ rect });
    const entry = obstacles[obstacles.length - 1];
    const door = {
      open: false, hinge, cx, cz,
      baseRotY: fz !== null ? 0 : Math.PI / 2,
      faceSign: 1,
      entry,
      toggle() {
        this.open = !this.open;
        hinge.rotation.y = this.open ? -Math.PI * 0.55 * (fz !== null ? 1 : 1) : 0;
        if (this.open) {
          const i = obstacles.indexOf(entry);
          if (i >= 0) obstacles.splice(i, 1);        // nav re-checks live array
        } else if (!obstacles.includes(entry)) {
          obstacles.push(entry);
        }
      }
    };
    doors.push(door);

    /* ---- safehouse wiring (item: zone-aware missions) ----
       The designated open house becomes CONFIG.rescueHouse so the mission
       system (hostage rescue + escort navigation through doors/walls) works
       on THIS house's real geometry instead of the sector-7 default. */
    if (spec.safehouse) {
      const sgnX = face === 'E' ? 1 : face === 'W' ? -1 : 0;
      const sgnZ = face === 'S' ? 1 : face === 'N' ? -1 : 0;
      const doorFront = sgnX ? [fx, z] : [x, fz];
      const roomDoor = sgnX ? [divX, z] : [x, divZ];
      const outX = sgnX ? fx + sgnX * 2.2 : x;
      const outZ = sgnZ ? fz + sgnZ * 2.2 : z;
      const roomNode = sgnX ? [divX + sgnX * 1.9, z] : [x, divZ + sgnZ * 1.9];
      const cornerA = sgnX ? [outX, z - 4.2] : [x - 4.2, outZ];
      const cornerB = sgnX ? [outX, z + 4.2] : [x + 4.2, outZ];
      CONFIG.rescueHouse = {
        x, z, w, d, wallH: H, seedName: spec.seedName,
        doorFront, doorRoom: roomDoor,
        hostage: spec.hostage || [x - w / 4, z],
        doors: [roomDoor, roomNode, doorFront, cornerA, cornerB],
        walls: wallRects
      };
    }
    return door;
  };

  for (const spec of housesSpec) buildHouse(spec);

  /* ------------------------------------------------ interact integration */
  const nearest = (pos) => {
    let best = null, bd = 2.3;
    for (const d of doors) {
      const dist = Math.hypot(pos.x - d.cx, pos.z - d.cz);
      if (dist < bd) { bd = dist; best = d; }
    }
    return best;
  };

  return {
    doors,
    /** shows "OPEN/CLOSE DOOR" when near — called each frame from main.js */
    prompt(pos) { return nearest(pos); },
    /** E/USE pressed: toggle the nearest door, true when handled */
    interact(pos) {
      const d = nearest(pos);
      if (!d) return false;
      d.toggle();
      return true;
    }
  };
}
