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
  hips: /^(mixamorighips|pelvis)/,
  lThigh: /^(lthigh|mixamorigleftupleg)/, lCalf: /^(lcalf|mixamorigleftleg)/, lFoot: /^(lfoot|mixamorigleftfoot)/,
  rThigh: /^(rthigh|mixamorigrightupleg)/, rCalf: /^(rcalf|mixamorigrightleg)/, rFoot: /^(rfoot|mixamorigrightfoot)/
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

    root.updateMatrixWorld(true);
    const B = {};
    root.traverse((o) => {
      if (!o.isBone) return;
      const c = clean(o.name);
      for (const k in RX) if (!B[k] && RX[k].test(c)) B[k] = o;
    });
    this.rigid = Object.keys(RX).some((k) => !B[k]);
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
    this.rest = {};
    for (const k in B) {
      this.rest[k] = { q: B[k].quaternion.clone(), mq: modelQ(root, B[k]) };
    }
    this.hipsPos = B.hips.position.clone();
    this.scale = B.hips.parent ? B.hips.parent.getWorldScale(new V()).y / root.getWorldScale(new V()).y : 1;
  }

  setDown(on) { this.downTarget = on ? 1 : 0; }

  /** vr / vf = velocity to the soldier's right / forward in m/s; sprint just tunes the style */
  update(dt, vr, vf, sprint = false) {
    dt = Math.min(dt, 0.1);
    const speed = Math.hypot(vr, vf);
    const moving = speed > 0.25 && this.downTarget === 0;
    this.w += ((moving ? 1 : 0) - this.w) * Math.min(1, dt * 9);
    this.down += (this.downTarget - this.down) * Math.min(1, dt * 5);

    if (this.rigid) return this._rigid(dt, speed);

    const { B, rest, side, fwd } = this;
    // swing direction: forward, backward or sideways, whatever the body is doing
    if (moving) {
      const d = fwd.clone().multiplyScalar(vf).addScaledVector(side, -vr).normalize();
      this.dir.lerp(d, Math.min(1, dt * 10)).normalize();
    }
    const A = clamp(0.28 + 0.055 * speed, 0.3, 0.72);                 // thigh swing (rad)
    if (moving) this.phase += (speed / (this.legLen * A)) * dt;      // ground speed = foot speed: no sliding
    const run = clamp((speed - 3) / 4, 0, 1);
    const knee = 0.6 + 0.55 * run;
    const w = this.w, ph = this.phase;
    const axis = new V().crossVectors(this.dir, UP).normalize();      // forward swing = +angle about this
    const Dq = (a) => new Q().setFromAxisAngle(axis, a);

    // trunk: lean into the run, slight dip; the rifle arms follow through refreshArms
    const lean = new Q().setFromAxisAngle(new V().crossVectors(fwd, UP).normalize(), -clamp(0.03 + 0.03 * speed, 0, 0.2) * w);
    const hipsMq = lean.clone().multiply(rest.hips.mq);
    const hipsParent = B.hips.parent ? modelQ(this.root, B.hips.parent) : new Q();
    B.hips.quaternion.copy(hipsParent.clone().invert().multiply(hipsMq));
    B.hips.position.copy(this.hipsPos);

    for (const s of ['l', 'r']) {
      const off = s === 'l' ? 0 : Math.PI;
      const th = A * Math.sin(ph + off) * w;
      const kn = (knee * Math.max(0, Math.cos(ph + off)) + 0.06) * w;
      let thAbs = th, kneeAbs = kn;
      if (this.down > 0.001) {                 // fallen: one leg drawn up, one out
        const d = this.down, up = s === 'l';
        thAbs = th * (1 - d) + (up ? 1.0 : 0.35) * d;
        kneeAbs = kn * (1 - d) + (up ? 1.7 : 0.7) * d;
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
    const lift = new V(0, this.ankleY - lowest, 0);
    if (B.hips.parent) lift.applyQuaternion(modelQ(this.root, B.hips.parent).invert());
    B.hips.position.add(lift.divideScalar(this.scale));
    B.hips.updateMatrixWorld(true);
    this.refreshArms?.();
  }

  /** soldier without a skeleton: bob, lean and sway as one piece */
  _rigid(dt, speed) {
    const sp = clamp(speed, 0, 9);
    if (sp > 0.25) this.phase += dt * (5 + sp * 0.9);
    const w = this.w;
    this.body.position.y = this.restY + Math.abs(Math.sin(this.phase)) * 0.045 * w;
    this.body.rotation.x = -clamp(0.03 + 0.03 * sp, 0, 0.2) * w;
    this.body.rotation.z = Math.sin(this.phase) * 0.045 * w;
  }
}
