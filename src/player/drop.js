/**
 * DROP — parachute insertion at the start of SOLDIER COMBAT.
 *
 * You start 160 m up on the edge of the map, falling fast; the chute opens by
 * itself at 55 m (tap JUMP to open it sooner). Look direction steers, the stick
 * pushes / pulls / strafes. Landing puts you on the nearest walkable ground.
 * Single-player only (co-op rooms deploy on the ground as before).
 */
import * as THREE from 'three';
import * as MP from '../backend/mp.js';
import { CONFIG } from '../config.js';
import { isWalkable } from '../world/nav.js';

const ALT0 = 160;           // start altitude above the ground
const CHUTE_ALT = 55;       // auto-open height
const FREE = { fall: 34, glide: 9, boost: 7, strafe: 4 };
const CHUTE = { fall: 6.5, glide: 5.5, boost: 5, strafe: 4 };

export class Drop {
  constructor(ctx) {
    this.game = ctx.game; this.controls = ctx.controls; this.hud = ctx.hud; this.scene = ctx.scene; this.camera = ctx.camera;
    this.audio = ctx.audio;
    this.active = false; this.open = false;
    // canopy: flat dome over your head + four lines (visible when you look up)
    const g = new THREE.Group();
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(3.4, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x5b6b3a, side: THREE.DoubleSide })
    );
    dome.scale.set(1.5, 0.75, 1.5);
    const stripe = new THREE.Mesh(
      new THREE.SphereGeometry(3.42, 24, 10, 0, Math.PI * 0.5, 0, Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xd8d2b0, side: THREE.DoubleSide })
    );
    stripe.scale.copy(dome.scale);
    const pts = [];
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.4; pts.push(new THREE.Vector3(Math.cos(a) * 5, 0.2, Math.sin(a) * 5), new THREE.Vector3(0, -6.2, 0)); }
    const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x222222 }));
    g.add(dome, stripe, lines);
    g.visible = false; g.frustumCulled = false;
    this.canopy = g; this.scene.add(g);

    this.bar = document.createElement('div');
    this.bar.className = 'dropbar'; this.bar.style.display = 'none';
    this.bar.innerHTML = '<b></b><i></i>';
    this.hud.el.hud.appendChild(this.bar);
  }

  /** begin the jump (called when soldier combat starts on a fresh deploy) */
  start() {
    if (this.active || MP.inRoom()) return;
    const c = this.controls, W = CONFIG.world;
    const tx = c.position.x, tz = c.position.z;                    // where you would have stood: aim for it
    const a = Math.random() * Math.PI * 2;
    const b = W.bounds || { x0: -74, z0: -98, x1: 74, z1: 40 };
    const clampX = (x) => Math.max(b.x0 + 4, Math.min(b.x1 - 4, x)), clampZ = (z) => Math.max(b.z0 + 4, Math.min(b.z1 - 4, z));
    const sx = clampX(tx + Math.cos(a) * 66), sz = clampZ(tz + Math.sin(a) * 66);
    c.position.x = sx; c.position.z = sz;
    c.groundY = ALT0; c.vy = 0; c.jumping = false;
    const dx = tx - sx, dz = tz - sz;
    c.yaw = Math.atan2(-dx, -dz);                                   // forward = (-sin, -cos) points at the target
    c.pitch = -0.55;
    c.skydive = { ...FREE, x0: b.x0 + 1, x1: b.x1 - 1, z0: b.z0 + 1, z1: b.z1 - 1, alt: ALT0 };
    this.target = { x: tx, z: tz };
    this.active = true; this.open = false;
    this.game.hideViewmodel?.(true);
    this.bar.style.display = '';
    this.hud.notify('PARACHUTE DROP — STEER WITH THE STICK, CHUTE OPENS AT ' + CHUTE_ALT + ' m');
  }

  /** open the chute now (jump button) */
  pull() {
    if (!this.active || this.open) return;
    this.open = true;
    Object.assign(this.controls.skydive, CHUTE);
    this.canopy.visible = true;
    this.audio.reload?.();
  }

  update(dt) {
    if (!this.active) return;
    const c = this.controls, sd = c.skydive;
    if (sd) {
      if (!this.open && sd.alt <= CHUTE_ALT) this.pull();
      this.canopy.position.set(c.position.x, c.groundY + CONFIG.world.eyeHeight + 7.5, c.position.z);
      this.canopy.rotation.y = c.yaw;
      this.bar.firstChild.textContent = this.open ? 'PARACHUTE OPEN' : 'FREEFALL';
      this.bar.lastChild.textContent = 'ALT ' + Math.max(0, Math.round(sd.alt)) + ' m' + (this.open ? '' : ' · CHUTE AT ' + CHUTE_ALT + ' m (JUMP = OPEN NOW)');
    } else this._land();
  }

  _land() {
    this.active = false;
    this.canopy.visible = false;
    this.bar.style.display = 'none';
    this.game.hideViewmodel?.(false);
    const c = this.controls;
    c.pitch = 0;
    if (!isWalkable(c.position.x, c.position.z)) {                   // landed off the district network: nearest walkable spot
      let best = null;
      for (let r = 2; r <= 60 && !best; r += 2) {
        for (let k = 0; k < 16 && !best; k++) {
          const a = (k / 16) * Math.PI * 2, x = c.position.x + Math.cos(a) * r, z = c.position.z + Math.sin(a) * r;
          if (isWalkable(x, z)) best = { x, z };
        }
      }
      if (best) { c.position.x = best.x; c.position.z = best.z; }
    }
    this.hud.notify('TOUCHDOWN — FIND COVER');
  }
}
