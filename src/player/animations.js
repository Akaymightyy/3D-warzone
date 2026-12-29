/**
 * Hand poses and timelines for the bolt-action rifle.
 * All positions are in rifle space (metres): X right, Y up, -Z muzzle.
 * Tweak poses here; no other file needs to change.
 */
import * as THREE from 'three';

const BORE = new THREE.Vector3(-0.007, 0.056, 0);       // bolt rotation axis
const KNOB = new THREE.Vector3(0.04, -0.03, 0.485);     // handle, relative to bore X/Y
const LIFT = 1.2;    // radians
const PULL = 0.085;  // metres

/** keyframe lookup with smooth easing: [[time, value], ...] */
export function track(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const [t0, v0] = keys[i - 1], [t1, v1] = keys[i];
      return v0 + (v1 - v0) * THREE.MathUtils.smoothstep(t, t0, t1);
    }
  }
  return keys[keys.length - 1][1];
}

/** pick the two poses around t: [[time, pose], ...] */
function between(keys, t) {
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const [t0, a] = keys[i - 1], [t1, b] = keys[i];
      return { a, b, t: THREE.MathUtils.smoothstep(t, t0, t1) };
    }
  }
  const last = keys[keys.length - 1][1];
  return { a: last, b: last, t: 0 };
}

export function buildPoses({ right, left }) {
  const knobPose = {
    anchor: [0.3, -0.25, -0.05],
    f: [-0.75, 0.2, -0.6], p: [-0.25, -0.9, 0.2], elbow: [0.55, -0.62, 0.66],
    curls: [[0.2, 0.4, 0.4], [0.6, 0.9, 0.6], [1.0, 1.2, 0.8], [1.2, 1.3, 0.9], [1.2, 1.3, 0.9]],
    thumbIn: 0.2
  };
  const grip = {
    at: [0.024, 0.002, 0.6], anchor: [0.24, -0.31, -0.05],
    f: [-0.12, -0.55, -0.82], p: [-1, 0, 0], elbow: [0.42, -0.42, 0.8],
    curls: [[0.25, 0.35, 0.3], [0.45, 0.75, 0.5], [1.05, 1.25, 0.85], [1.15, 1.3, 0.85], [1.2, 1.3, 0.85]],
    thumbIn: 0.35
  };
  const fore = {
    at: [-0.004, 0.012, 0.22], anchor: [0.24, -0.31, -0.055],
    f: [0.9, 0.12, -0.42], p: [0.1, 1, 0], elbow: [-0.62, -0.5, 0.62],
    curls: [[0.1, 0.2, 0.2], [0.65, 0.75, 0.5], [0.7, 0.8, 0.5], [0.75, 0.85, 0.55], [0.8, 0.9, 0.6]],
    thumbIn: 0.1
  };
  const pouch = {
    at: [0.16, -0.36, 0.66], f: [-0.5, 0.1, -0.85], p: [-0.4, 0.9, 0], elbow: [0.5, -0.6, 0.65],
    curls: [[0.2, 0.3, 0.3], [0.5, 0.6, 0.4], [0.9, 1, 0.7], [1, 1.1, 0.7], [1, 1.1, 0.7]]
  };
  // magazine-well insertion point (underside rear of the receiver / pistol grip base):
  // hand under the well, fingers up-forward, palm facing back toward the shooter.
  const magRear = {
    at: [0.02, -0.13, 0.16], f: [0, 0.5, -0.85], p: [0.2, 0.85, 0.5], elbow: [0.5, -0.66, 0.62],
    curls: [[0.3, 0.45, 0.35], [0.55, 0.7, 0.5], [0.95, 1.1, 0.75], [1.05, 1.15, 0.8], [1.05, 1.15, 0.8]],
    thumbIn: 0.45
  };
  // slide / charging-handle reach: hand on top of the action, fingers forward, palm down.
  const slideRack = {
    at: [0.02, 0.1, 0.04], f: [0.1, -0.2, -0.95], p: [0.95, 0.12, 0.05], elbow: [0.55, -0.5, 0.72],
    curls: [[0.35, 0.5, 0.4], [0.6, 0.8, 0.55], [1, 1.2, 0.8], [1.1, 1.2, 0.85], [1.1, 1.2, 0.85]],
    thumbIn: 0.3
  };
  const feed = (y) => ({
    at: [0.012, y, 0.47], anchor: [0.34, -0.22, -0.055],
    f: [-0.8, -0.25, -0.5], p: [-0.3, -0.9, 0.15], elbow: [0.55, -0.72, 0.62],
    curls: [[0.25, 0.4, 0.3], [0.5, 0.6, 0.4], [0.9, 1.1, 0.7], [1.1, 1.2, 0.8], [1.1, 1.2, 0.8]],
    thumbIn: 0.25
  });

  const r = {
    grip: right.pose(grip),
    pouch: right.pose(pouch),
    above: right.pose(feed(0.14)),
    press: right.pose(feed(0.09)),
    magRear: right.pose(magRear),
    slideRack: right.pose(slideRack),
    // knob pose is solved once, then slid along with the moving bolt
    knobBase: right.pose({ ...knobPose, at: [0, 0, 0] })
  };
  return { right: r, left: { fore: left.pose(fore) } };
}

/* ------------------------------------------------------------ reload timelines
 * Non-bolt weapons share the same pose vocabulary as the bolt rifle (grip,
 * belt pouch, mag above the well, seat-press, back to grip) but run their own
 * keyframe paths: two-stage seat for box-magazine guns, slide rack for the
 * one-handed pistol. All return a between() segment: { a, b, t }. */

/** box-magazine reload (AKM / AR-15 / MP5 / shotgun tube press): pouch -> above -> seat x2 -> charging rack -> grip */
export function magHandTL(t, poses) {
  const { grip, pouch, above, magRear, slideRack } = poses.right;
  return between([
    [0, grip], [0.1, grip], [0.34, pouch], [0.48, above],
    [0.57, magRear], [0.63, above], [0.69, magRear],
    [0.8, slideRack], [0.88, grip], [1, grip]
  ], t);
}

/** one-handed pistol reload: belt pouch -> seat at the grip base -> slide rack -> grip */
export function pistolHandTL(t, poses) {
  const { grip, pouch, magRear, slideRack } = poses.right;
  return between([
    [0, grip], [0.12, grip], [0.34, pouch], [0.52, magRear],
    [0.64, magRear], [0.72, slideRack], [0.82, grip], [1, grip]
  ], t);
}

/** draw / raise curve: eased lower -> shoulder with a small settle overshoot at the top. 0..1 */
export function drawCurve(k) {
  const e = THREE.MathUtils.smoothstep(k, 0, 1);
  return e === 1 ? 1 : e + Math.sin(Math.min(k, 1) * Math.PI) * 0.06;   // slight overshoot mid-rise
}

export class BoltAction {
  constructor(nodes) {
    this.nodes = nodes;
    this.knobPose = null;
    this._v = new THREE.Vector3();
  }

  knob(lift, slide) {
    const a = lift * LIFT;
    return this._v.set(
      BORE.x + KNOB.x * Math.cos(a) - KNOB.y * Math.sin(a),
      BORE.y + KNOB.x * Math.sin(a) + KNOB.y * Math.cos(a),
      KNOB.z + slide * PULL
    );
  }

  /** right hand on the bolt handle for the current bolt state */
  onKnob(poses, lift, slide) {
    const base = poses.right.knobBase;
    if (!this.knobPose) this.knobPose = { ...base, wrist: new THREE.Vector3() };
    this.knobPose.wrist.copy(base.wrist).add(this.knob(lift, slide));
    return this.knobPose;
  }

  cycle(t) {
    return {
      lift: track([[0.3, 0], [0.4, 1], [0.68, 1], [0.78, 0]], t),
      slide: track([[0.4, 0], [0.53, 1], [0.56, 1], [0.68, 0]], t)
    };
  }

  hand(t, poses, lift, slide) {
    const knob = this.onKnob(poses, lift, slide);
    const g = poses.right.grip;
    return between([[0, g], [0.14, g], [0.3, knob], [0.78, knob], [0.97, g]], t);
  }

  reload(t) {
    return {
      lift: track([[0.08, 0], [0.14, 1], [0.86, 1], [0.91, 0]], t),
      slide: track([[0.15, 0], [0.23, 1], [0.78, 1], [0.86, 0]], t)
    };
  }

  reloadHand(t, poses, lift, slide) {
    const k = this.onKnob(poses, lift, slide);
    const { grip, pouch, above, press } = poses.right;
    return between([
      [0, grip], [0.08, k], [0.23, k], [0.36, pouch], [0.5, above], [0.57, press],
      [0.63, above], [0.69, press], [0.78, k], [0.91, k], [1, grip]
    ], t);
  }

  apply(lift, slide) {
    for (const { node, rest } of this.nodes) {
      node.position.set(rest.x - slide * PULL, rest.y, rest.z);
      if (/_bolt_a$/.test(node.name)) node.rotation.x = -lift * LIFT;
    }
  }

  placeCartridge(mesh, t) {
    const y = track([[0.36, -0.3], [0.5, 0.095], [0.57, 0.062], [0.63, 0.095], [0.69, 0.055]], t);
    const x = track([[0.36, 0.14], [0.5, 0.0]], t);
    const z = track([[0.36, 0.64], [0.5, 0.46]], t);
    mesh.position.set(x, y, z);
  }
}
