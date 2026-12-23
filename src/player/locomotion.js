/**
 * Walk / run / strafe / down animation for the operator skeletons.
 *
 * The skin GLBs ship without animation clips, so the legs are driven straight
 * from the skeleton (works for Mixamo and Biped-style names). Every bone is set
 * from an absolute angle in the soldier's own space, so it doesn't matter how
 * each rig orients its bone axes. The arms are NOT touched: the caller passes
 * `refreshArms`, which re-aims them at the rifle after the body moves.
 * The feet are re-planted every frame (lowest ankle on the floor) and the leg
 * cycle runs at ground speed, so they don't slide.
 *
 * A model with no skeleton (the Trooper is three loose meshes) gets a simple
 * whole-body bob and lean instead.
 */
import * as THREE from 'three';

const V = THREE.Vector3, Q = THREE.Quaternion;
const clean = (n) => n.toLowerCase().replace(/[^a-z0-9]/g, '');
const RX = {
  hips: /^(mixamorighips|pelvis|bip01pelvis)/,
  lThigh: /^(lthigh|bip01lthigh|mixamorigleftupleg)/, lCalf: /^(lcalf|bip01lcalf|mixamorigleftleg)/, lFoot: /^(lfoot|bip01lfoot|mixamorigleftfoot)/,
  rThigh: /^(rthigh|bip01rthigh|mixamorigrightupleg)/, rCalf: /^(rcalf|bip01rcalf|mixamorigrightleg)/, rFoot: /^(rfoot|bip01rfoot|mixamorigrightfoot)/
};
// arms (only swung when the soldier isn't holding a rifle)
const RX_ARM = {
  lUp: /^(lupperarm|bip01lupperarm|mixamorigleftarm)(?!roll|twist)/, lFo: /^(lforearm|bip01lforearm|mixamorigleftforearm)(?!roll|twist)/,
  rUp: /^(rupperarm|bip01rupperarm|mixamorigrightarm)(?!roll|twist)/, rFo: /^(rforearm|bip01rforearm|mixamorigrightforearm)(?!roll|twist)/
};
const UP = new V(0, 1, 0);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** quaternion of `bone` in the model's own space (relative to `root`) */
function modelQ(root, bone, out = new Q()) {
  bone.updateWorldMatrix(true, false);
  const bq = bone.getWorldQuaternion(new Q());
  return out.copy(root.getWorldQuaternion(new Q()).invert()).multiply(bq);
}

/** real lowest / highest point of the skinned meshes in `root`'s space (null when there is no skin) */
export function skinnedBounds(root) {
  root.updateMatrixWorld(true);
  let lo = Infinity, hi = -Infinity;
  const t = new V();
  root.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const n = o.geometry.attributes.position.count;
    for (let i = 0; i < n; i += 3) {
      o.getVertexPosition(i, t);
      const y = root.worldToLocal(o.localToWorld(t)).y;
      lo = Math.min(lo, y); hi = Math.max(hi, y);
    }
  });
  return Number.isFinite(lo) ? { min: lo, max: hi } : null;
}

export class Locomotion {
  /**
   * @param root  the soldier's top group (cloned skeleton inside, at rest or already holding the rifle)
   * @param refreshArms  () => void, re-aims the arms at the gun after the body moved
   */
  constructor(root, refreshArms = null) {
    this.root = root;
    this.refreshArms = refreshArms;
    this.phase = 0;
    this.w = 0;                 // 0 = standing, 1 = fully moving
    this.dir = new V(0, 0, -1); // swing direction (model space), smoothed
    this.down = 0;              // 0..1 fallen
    this.downTarget = 0;
    this.cr = 0;                // 0..1 crouched (knee bend lowers the hips via the foot plant)
    this.air = 0;               // 0..1 airborne (jump): legs tucked, no foot plant
    this.sl = 0;                // 0..1 sliding: leaning back, legs out in front, hips near the floor

    root.updateMatrixWorld(true);
    const B = {};
    root.traverse((o) => {
      if (!o.isBone) return;
      const c = clean(o.name);
      for (const k in RX) if (!B[k] && RX[k].test(c)) B[k] = o;
    });
    root.traverse((o) => {
      if (!o.isBone) return;
      const c = clean(o.name);
      for (const k in RX_ARM) if (!B[k] && RX_ARM[k].test(c)) B[k] = o;
    });
    this.rigid = Object.keys(RX).some((k) => !B[k]);
    // no rifle to hold: let the arms swing like a walker's
    this.freeArms = !refreshArms && Object.keys(RX_ARM).every((k) => B[k]);
    if (this.rigid) {
      this.body = root.children[0] || root;
      this.restY = this.body.position.y;
      return;
    }
    this.B = B;
    const rp = (b) => root.worldToLocal(b.getWorldPosition(new V()));
    // the soldier's left, forward and leg length in model space
    this.side = rp(B.lThigh).sub(rp(B.rThigh)); this.side.y = 0; this.side.normalize();
    this.fwd = new V().crossVectors(this.side, UP).normalize();
    this.legLen = rp(B.lThigh).distanceTo(rp(B.lCalf)) + rp(B.lCalf).distanceTo(rp(B.lFoot));
    // the real sole of the skinned mesh (the model's bounding box ignores the skeleton), so the
    // planted ankle height = ankle above the sole
    this.ankleY = rp(B.lFoot).y - (skinnedBounds(root)?.min ?? 0);
    this.restAnkle = rp(B.lFoot).y;                  // standing pose ankle height: the body's normal height in the air
    this.rest = {};
    for (const k in B) {
      this.rest[k] = { q: B[k].quaternion.clone(), mq: modelQ(root, B[k]) };
    }
    this.armLen = this.freeArms ? rp(B.lUp).distanceTo(rp(B.lFo)) : 0;
    this.hipsPos = B.hips.position.clone();
    this.scale = B.hips.parent ? B.hips.parent.getWorldScale(new V()).y / root.getWorldScale(new V()).y : 1;
  }

  setDown(on) { this.downTarget = on ? 1 : 0; }

  /** vr / vf = velocity to the soldier's right / forward in m/s; sprint just tunes the style;
   *  crouch bends the knees and lets the foot-plant drop the hips (no sliding feet) */
  update(dt, vr, vf, sprint = false, crouch = false, airborne = false, sliding = false) {
    dt = Math.min(dt, 0.1);
    const speed = Math.hypot(vr, vf);
    const moving = speed > 0.25 && this.downTarget === 0;
    this.w += ((moving ? 1 : 0) - this.w) * Math.min(1, dt * 9);
    this.down += (this.downTarget - this.down) * Math.min(1, dt * 5);
    this.cr += ((crouch && !this.downTarget ? 1 : 0) - this.cr) * Math.min(1, dt * 8);
    this.air += ((airborne && !this.downTarget ? 1 : 0) - this.air) * Math.min(1, dt * 14);
    this.sl += ((sliding && !this.downTarget ? 1 : 0) - this.sl) * Math.min(1, dt * 12);
    const stance = Math.max(this.air, this.sl);          // jump and slide replace the walking cycle

    if (this.rigid) return this._rigid(dt, speed);

    const { B, rest, side, fwd } = this;
    // swing direction: forward, backward or sideways, whatever the body is doing
    if (moving) {
      const d = fwd.clone().multiplyScalar(vf).addScaledVector(side, -vr).normalize();
      this.dir.lerp(d, Math.min(1, dt * 10)).normalize();
    }
    const A = clamp(0.28 + 0.055 * speed, 0.3, 0.72) * (1 - 0.3 * this.cr);   // crouch shortens the stride
    if (moving) this.phase += (speed / (this.legLen * A)) * dt * (1 - 0.3 * this.cr);      // ground speed = foot speed: no sliding
    const run = clamp((speed - 3) / 4, 0, 1);
    const knee = 0.6 + 0.55 * run;
    const w = this.w * (1 - stance), ph = this.phase;
    const axis = new V().crossVectors(this.dir, UP).normalize();      // forward swing = +angle about this
    const Dq = (a) => new Q().setFromAxisAngle(axis, a);

    // trunk: lean into the run, slight dip; crouch adds a forward hunch; the rifle arms follow through refreshArms
    const lean = new Q().setFromAxisAngle(new V().crossVectors(fwd, UP).normalize(), -clamp(0.03 + 0.03 * speed, 0, 0.2) * w - 0.34 * this.cr + 0.95 * this.sl - 0.12 * this.air);
    const hipsMq = lean.clone().multiply(rest.hips.mq);
    const hipsParent = B.hips.parent ? modelQ(this.root, B.hips.parent) : new Q();
    B.hips.quaternion.copy(hipsParent.clone().invert().multiply(hipsMq));
    B.hips.position.copy(this.hipsPos);

    for (const s of ['l', 'r']) {
      const off = s === 'l' ? 0 : Math.PI;
      const th = A * Math.sin(ph + off) * w;
      const kn = (knee * Math.max(0, Math.cos(ph + off)) + 0.06) * w;
      let thAbs = th, kneeAbs = kn;
      // crouch: both thighs swing forward, knees bend hard — the foot-plant
      // below then drops the hips so the lowest ankle stays on the floor
      if (this.cr > 0.001) {
        thAbs += 0.95 * this.cr;            // a real crouch: thighs ~55 deg, knees ~100 deg (hips drop ~0.3 m)
        kneeAbs += 1.75 * this.cr;
      }
      // jump: knees drawn up, one leg leading; slide: legs out in front, trailing knee bent
      if (this.air > 0.001) { const a = this.air, lead = s === 'l'; thAbs = thAbs * (1 - a) + (lead ? 0.95 : 0.05) * a; kneeAbs = kneeAbs * (1 - a) + (lead ? 0.9 : 1.35) * a; }
      if (this.sl > 0.001) { const a = this.sl, lead = s === 'l'; thAbs = thAbs * (1 - a) + (lead ? 1.4 : 1.15) * a; kneeAbs = kneeAbs * (1 - a) + (lead ? 0.1 : 1.05) * a; }
      if (this.down > 0.001) {                 // fallen: one leg drawn up, one out
        const d = this.down, up = s === 'l';
        thAbs = thAbs * (1 - d) + (up ? 1.0 : 0.35) * d;
        kneeAbs = kneeAbs * (1 - d) + (up ? 1.7 : 0.7) * d;
      }
      const Wt = Dq(thAbs).multiply(rest[s + 'Thigh'].mq);
      const Wc = Dq(thAbs - kneeAbs).multiply(rest[s + 'Calf'].mq);
      const Wf = rest[s + 'Foot'].mq.clone();
      const parentOfThigh = B[s + 'Thigh'].parent === B.hips ? hipsMq : modelQ(this.root, B[s + 'Thigh'].parent);
      B[s + 'Thigh'].quaternion.copy(parentOfThigh.clone().invert().multiply(Wt));
      B[s + 'Calf'].quaternion.copy(Wt.clone().invert().multiply(Wc));
      B[s + 'Foot'].quaternion.copy(Wc.clone().invert().multiply(Wf));
    }

    // plant the feet: lowest ankle sits on the floor
    B.hips.updateMatrixWorld(true);
    const lowest = Math.min(
      this.root.worldToLocal(B.lFoot.getWorldPosition(new V())).y,
      this.root.worldToLocal(B.rFoot.getWorldPosition(new V())).y
    );
    // lift the hips straight up in model space (the bone's own axes may point anywhere)
    // on the ground: plant the feet. In the air keep the body at its standing height (nothing to plant on)
    const lift = new V(0, (this.ankleY - lowest) * (1 - this.air) + (this.ankleY - this.restAnkle) * this.air, 0);
    if (B.hips.parent) lift.applyQuaternion(modelQ(this.root, B.hips.parent).invert());
    B.hips.position.add(lift.divideScalar(this.scale));
    B.hips.updateMatrixWorld(true);
    if (this.freeArms) this._swingArms(Dq, ph, w, run);
    this.refreshArms?.();
  }

  /** arms swing against the legs; elbows fold more when running. Absolute angles, so any rest pose works. */
  _swingArms(Dq, ph, w, run) {
    const { B, rest } = this;
    for (const s of ['l', 'r']) {
      const off = s === 'l' ? 0 : Math.PI;
      const swing = -(0.24 + 0.36 * run) * Math.sin(ph + off) * w;          // opposite to the same-side leg
      const elbow = (0.10 + (0.22 + 0.62 * run) * (0.55 + 0.45 * Math.sin(ph + off + 1.2))) * w;
      const fallen = this.down;                                              // fallen: arms flop out
      // bring the A-pose arms a little closer, but keep the hands well clear of the body
      const tuck = new Q().setFromAxisAngle(this.fwd, (s === 'l' ? -1 : 1) * 0.16 * w);
      const Wu = Dq(swing * (1 - fallen) - 0.4 * fallen).multiply(tuck).multiply(rest[s + 'Up'].mq);
      const Wf = Dq((swing + elbow) * (1 - fallen) - 0.2 * fallen).multiply(tuck).multiply(rest[s + 'Fo'].mq);
      const parent = modelQ(this.root, B[s + 'Up'].parent);
      B[s + 'Up'].quaternion.copy(parent.invert().multiply(Wu));
      B[s + 'Fo'].quaternion.copy(Wu.clone().invert().multiply(Wf));
    }
    B.lUp.updateMatrixWorld(true); B.rUp.updateMatrixWorld(true);
  }

  /** soldier without a skeleton: bob, lean and sway as one piece */
  _rigid(dt, speed) {
    const sp = clamp(speed, 0, 9);
    if (sp > 0.25) this.phase += dt * (5 + sp * 0.9);
    const w = this.w;
    this.body.position.y = this.restY + Math.abs(Math.sin(this.phase)) * 0.045 * w - 0.35 * this.cr;
    this.body.rotation.x = -clamp(0.03 + 0.03 * sp, 0, 0.2) * w - 0.28 * this.cr;
    this.body.rotation.z = Math.sin(this.phase) * 0.045 * w;
  }
}
