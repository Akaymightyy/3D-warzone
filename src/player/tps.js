/** CoD-style over-the-shoulder camera with the full equipped soldier (toggle: CAM button / V). */
import * as THREE from 'three';
import { isWalkable, circleRectOverlap } from '../world/nav.js';
import { buildSoldier } from '../ui/opview.js';
import { gunTip } from './muzzlefx.js';
import { bodyOpId, fieldSoldier, tintBody } from '../ui/soldierdefs.js';
import { RemoteAvatars } from '../backend/avatars.js';

// the same baked-clip driver the other players use (it only reads the avatar-like object it is given)
const DRIVE = RemoteAvatars.prototype._driveBaked, ATTACH = RemoteAvatars.prototype._attachAnim;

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
      const sld = fieldSoldier();
      const body = await buildSoldier(bodyOpId(), weapon.def);
      if (sld) tintBody(body, sld);   // the roster's uniform re-dress (materials cloned per body)
      if (this.body) this.root.remove(this.body);
      this.body = body; this.root.add(body);
      // full-body clip state machine for your own body too (jump / crouch / slide / sprint / reload / knife / hit)
      this.av = { body, anim: null, _baked: false, _down: false, _vel: 0, tag: null };
      ATTACH.call(null, this.av, body, true);   // draw=true: pistol-class bodies play the draw clip on switch
      this._ls = this.game._firedAt || 0;       // bullets only: blasts (grenades) set _lastShotAt, not _firedAt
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
    const key = bodyOpId() + '|' + (fieldSoldier()?.id || '-') + '|' + (weapon.def.file || weapon.def.proc);
    if (key !== this.key && !this.loading) this._rebuild(weapon, key);

    const ms = controls.moveState;
    this.t += dt;
    // velocity from the real movement (not key presses): the legs match what the body actually does
    const bx = controls.position.x, bz = controls.position.z;
    let vr = 0, vf = 0;
    if (this._px !== undefined && dt > 0) {
      const vx = (bx - this._px) / dt, vz = (bz - this._pz) / dt;
      if (Math.hypot(vx, vz) < 14) {                     // ignore teleports (respawn, truck exit)
        const s = Math.sin(controls.yaw), c = Math.cos(controls.yaw);
        vf = -(vx * s + vz * c); vr = vx * c - vz * s;
      }
    }
    this._px = bx; this._pz = bz;
    const av = this.av;
    if (av && av.body === this.body && av._baked) {
      const w = weapon;
      const nading = performance.now() - (g._lastNadeAt || 0) < 950;
      const mode = nading ? 'nade' : controls.jumping ? 'jump' : ms.sliding ? 'slide' : w.meleeT >= 0 ? 'melee'
        : w.state?.reloading ? 'reload' : ms.crouched ? 'crouch' : ms.sprinting ? 'sprint' : ms.moving ? 'run' : 'idle';
      av._vel = Math.hypot(vr, vf);
      const standing = av._vel < 0.5;
      // held ADS (not while sprinting / sliding / reloading): the driver holds
      // the full aim stance when standing and layers the aim over the legs
      // when moving (strafe / crouch-walk with the weapon shouldered)
      const aiming = w.adsLerp > 0.55 && !ms.sprinting && !ms.sliding && !ms.crouched
        && mode !== 'reload' && mode !== 'melee' && mode !== 'nade' && !controls.jumping;
      if (g._firedAt !== this._ls) {                        // a shot: recoil kick + shot clip
        this._ls = g._firedAt;
        const gs = this.body.userData.gunState; if (gs) gs.kick = 1;
        const fx = g.muzzleFx, gunObj = this.body.userData.gunInfo?.gun;
        if (fx && gunObj && !w.def?.projectile) {            // flash + smoke at the real barrel tip of the body gun
          const tip = gunTip(gunObj, this.root.position, (this._tip ||= new THREE.Vector3()));
          if (tip) { camera.getWorldDirection(this._fdir ||= new THREE.Vector3()); fx.fire(tip, this._fdir, Math.min(1.6, (w.def?.flashSize || 0.35) / 0.35), true, gunObj, this.root.position); }
        }
        const prof = this.body.userData.weaponProfile;
        if (!av.anim.busy && mode !== 'reload' && mode !== 'melee' && mode !== 'nade') {
          if (prof?.upperShot === false) {
            if (standing && !ms.crouched) av.anim.shoot();  // RPG: full-body launcher pose, standing only
          } else if (aiming && standing) av.anim.shoot();   // the aim-pose shot clip IS the stance + recoil
          else av.anim.shootMove?.(prof?.shootTs || 1.2);   // moving: layered over the legs
        }
      }
      DRIVE.call(null, av, { mode: aiming ? 'aim' : mode }, dt, vr, vf);
      this.body.userData.aimArms?.(av.anim.armIKW);
    } else this.body?.userData.rig?.update(dt, vr, vf, ms.sprinting, ms.crouched, controls.jumping, controls.sliding);
    this.root.position.set(bx, controls.groundY || 0, bz);   // follows stairs, floors and roofs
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
