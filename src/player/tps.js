/** CoD-style over-the-shoulder camera with the full equipped soldier (toggle: CAM button / V). */
import * as THREE from 'three';
import { isWalkable, circleRectOverlap } from '../world/nav.js';
import { loadOpState, buildSoldier } from '../ui/opview.js';

export class ThirdPerson {
  constructor(scene, game) {
    this.game = game;
    this.root = new THREE.Group();
    this.root.visible = false;
    scene.add(this.root);
    this.body = null; this.key = ''; this.loading = false;
    this.t = 0;
    try { this.active = localStorage.getItem('wz.cam') === 'tps'; } catch { this.active = false; }
    this._off = new THREE.Vector3();
  }

  toggle() {
    this.active = !this.active;
    try { localStorage.setItem('wz.cam', this.active ? 'tps' : 'fps'); } catch { /* private mode */ }
    this.game.hud?.notify?.(this.active ? 'CAMERA: THIRD PERSON' : 'CAMERA: FIRST PERSON');
    return this.active;
  }

  async _rebuild(weapon, key) {
    this.loading = true; this.key = key;
    try {
      const body = await buildSoldier(loadOpState().equipped, weapon.def);
      if (this.body) this.root.remove(this.body);
      this.body = body; this.root.add(body);
    } catch { /* keep the old body */ }
    this.loading = false;
  }

  /** call after controls.update(), before rendering */
  update(dt, camera, controls, weapon) {
    const g = this.game;
    const off = !this.active || g._vmHidden || weapon.scoped || g.dead;
    this.root.visible = !off && !!this.body;
    if (off) {
      // back to first person: give the hands + gun back (unless driving / scoped)
      if (this._hid && weapon.gun) { weapon.gun.visible = !g._vmHidden; this._hid = false; }
      return;
    }
    if (weapon.gun) { weapon.gun.visible = false; this._hid = true; }   // first-person hands go away
    const key = loadOpState().equipped + '|' + (weapon.def.file || weapon.def.proc);
    if (key !== this.key && !this.loading) this._rebuild(weapon, key);

    const ms = controls.moveState;
    this.t += dt;
    if (this.body) this.body.position.y = ms.moving ? Math.abs(Math.sin(ms.bobPhase)) * 0.03 : 0;
    // locomotion: stride follows distance covered; backwards runs the cycle in reverse
    const dx = controls.position.x - (this._px ?? controls.position.x), dz = controls.position.z - (this._pz ?? controls.position.z);
    this._px = controls.position.x; this._pz = controls.position.z;
    const spd = Math.min(12, Math.hypot(dx, dz) / Math.max(dt, 1e-3));
    const fdot = -(dx * Math.sin(controls.yaw) + dz * Math.cos(controls.yaw));
    this._amt = THREE.MathUtils.lerp(this._amt || 0, spd > 0.3 ? 1 : 0, 1 - Math.exp(-12 * dt));
    this._phase = (this._phase || 0) + (fdot >= -0.0001 ? 1 : -1) * spd * dt * 1.9;
    const anim = this.body?.userData.legs;
    if (anim) anim(this._phase, this._amt, THREE.MathUtils.clamp((spd - 4) / 3, 0, 1));
    this.root.position.set(controls.position.x, 0, controls.position.z);
    this.root.rotation.y = controls.yaw;

    // over-the-shoulder: right + up + back, pulling in tight when aiming
    const a = weapon.adsLerp || 0;
    this._off.set(THREE.MathUtils.lerp(0.55, 0.32, a), THREE.MathUtils.lerp(0.22, 0.06, a), THREE.MathUtils.lerp(1.9, 0.75, a));
    this._off.applyQuaternion(camera.quaternion);
    // camera collision: walk out from the head and stop before walls/obstacles
    const px = camera.position.x, pz = camera.position.z;
    let t = 1;
    for (let i = 1; i <= 14; i++) {
      const f = i / 14, x = px + this._off.x * f, z = pz + this._off.z * f;
      let hit = !isWalkable(x, z);
      if (!hit) for (const o of controls.obstacles) {
        if (o.rect ? circleRectOverlap(x, z, 0.45, o.rect)
          : ((x - o.x) ** 2 + (z - o.z) ** 2 < ((o.r || 0.5) + 0.45) ** 2)) { hit = true; break; }
      }
      if (hit) { t = Math.max(0, (i - 1) / 14); break; }
    }
    camera.position.addScaledVector(this._off, t);
    this.root.visible = t > 0.3;       // camera squeezed against a wall: drop the body, act like first person
  }
}
