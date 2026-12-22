/**
 * First-person soldier arms (arms.glb, CC-BY-4.0 — see CREDITS.md).
 * The source model is an unrigged pair of gloved arms, so a skeleton is built
 * here at load: forearm + hand + 5 fingers x 3 joints per arm, with computed
 * skin weights. Poses are described in rifle space (metres):
 *   X right, Y up, -Z toward the muzzle.
 */
import * as THREE from 'three';

const SCALE = 0.43; // model units -> metres
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const PALM = V(-1, 0, 0);

// Joint positions [z, y] of the RIGHT hand in model space (left is mirrored in z).
const FINGERS = [
  { name: 'thumb', p: [[-0.27, 0.09], [-0.212, 0.185], [-0.172, 0.243], [-0.128, 0.284]] },
  { name: 'index', p: [[-0.27, 0.285], [-0.262, 0.355], [-0.252, 0.41], [-0.243, 0.47]] },
  { name: 'middle', p: [[-0.318, 0.29], [-0.317, 0.365], [-0.317, 0.43], [-0.317, 0.498]] },
  { name: 'ring', p: [[-0.36, 0.282], [-0.372, 0.35], [-0.383, 0.41], [-0.396, 0.466]] },
  { name: 'pinky', p: [[-0.40, 0.262], [-0.417, 0.318], [-0.433, 0.36], [-0.448, 0.395]] }
];
const WRIST = [-0.332, 0.06];

const smooth = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);

/** distance of (y,z) to a finger chain + arc length from its first joint */
function chainHit(pts, y, z) {
  let best = { d: Infinity, s: 0 };
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const ay = pts[i].y, az = pts[i].z;
    const dy = pts[i + 1].y - ay, dz = pts[i + 1].z - az;
    const len = Math.hypot(dy, dz);
    let t = ((y - ay) * dy + (z - az) * dz) / (len * len);
    // let the first/last segment extend past its ends
    t = Math.max(i === 0 ? -1 : 0, Math.min(i === pts.length - 2 ? 2 : 1, t));
    const d = Math.hypot(y - ay - dy * t, z - az - dz * t);
    if (d < best.d) best = { d, s: acc + t * len };
    acc += len;
  }
  return best;
}

function splitGeometry(geo, sign) {
  const src = geo.index ? geo.toNonIndexed() : geo;
  const pos = src.attributes.position;
  const keep = [];
  for (let i = 0; i < pos.count; i += 3) {
    if (Math.sign(pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) === sign) keep.push(i, i + 1, i + 2);
  }
  const out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(src.attributes)) {
    const arr = new Float32Array(keep.length * a.itemSize);
    keep.forEach((v, k) => {
      for (let c = 0; c < a.itemSize; c++) arr[k * a.itemSize + c] = a.getComponent(v, c);
    });
    out.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
  }
  return out;
}

class Arm {
  /** side: +1 right hand, -1 left hand */
  constructor(geometry, material, side) {
    this.side = side;
    const mz = side; // right joints have negative z; left mirrors them
    const pos = geometry.attributes.position;

    // lengthen the sleeve so its open end never shows on screen
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y < -0.2) pos.setY(i, -0.2 + (y + 0.2) * 2.1);
    }

    // joint depth (x) = middle of the mesh cross-section around that point
    const depth = (y, z, r = 0.022) => {
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        if (Math.hypot(pos.getY(i) - y, pos.getZ(i) - z) < r) {
          lo = Math.min(lo, pos.getX(i)); hi = Math.max(hi, pos.getX(i));
        }
      }
      return lo === Infinity ? 0 : (lo + hi) / 2;
    };

    const chains = FINGERS.map((f) => f.p.map(([z, y]) => V(depth(y, z * mz), y, z * mz)));
    this.wrist = V(depth(WRIST[1], WRIST[0] * mz, 0.05), WRIST[1], WRIST[0] * mz);
    const elbow = V(depth(-0.3, WRIST[0] * mz, 0.1), -0.45, WRIST[0] * mz);
    this.restAxis = this.wrist.clone().sub(elbow).normalize();

    // ---- bones
    const bone = (parent, at, parentAt) => {
      const b = new THREE.Bone();
      b.position.copy(at).sub(parentAt);
      parent.add(b);
      return b;
    };
    this.root = new THREE.Bone();
    const zero = V(0, 0, 0);
    this.forearm = bone(this.root, this.wrist, zero);
    this.hand = bone(this.root, this.wrist, zero);
    const bones = [this.root, this.forearm, this.hand];
    this.fingers = chains.map((c) => {
      let parent = this.hand, parentAt = this.wrist;
      return [0, 1, 2].map((j) => {
        const b = bone(parent, c[j], parentAt);
        const dir = c[j + 1].clone().sub(c[j]).normalize();
        b.userData.axis = dir.clone().cross(PALM).normalize(); // + bends to palm
        b.userData.idx = bones.push(b) - 1;
        parent = b; parentAt = c[j];
        return b;
      });
    });

    // ---- skin weights
    const lengths = chains.map((c) => [c[0].distanceTo(c[1]), c[1].distanceTo(c[2])]);
    const si = new Uint16Array(pos.count * 4);
    const sw = new Float32Array(pos.count * 4);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i), z = pos.getZ(i);
      let finger = -1, s = 0;
      const thumb = chainHit(chains[0], y, z);
      if (thumb.d < 0.062 && thumb.s > -0.04 && (z - chains[0][0].z) * mz > -0.02) {
        finger = 0; s = thumb.s;
      } else if (y > 0.25) {
        let best = Infinity;
        for (let f = 1; f < 5; f++) {
          const h = chainHit(chains[f], y, z);
          if (h.d < best) { best = h.d; finger = f; s = h.s; }
        }
        if (best > 0.07) finger = -1;
      }

      const w = new Map();
      const wristW = smooth(0.015, 0.105, y); // forearm -> hand
      if (finger >= 0) {
        const [l0, l1] = lengths[finger];
        const soft = finger === 0 ? 0.045 : 0.022;
        const a = smooth(-soft, soft, s);
        const b = smooth(l0 - 0.018, l0 + 0.018, s);
        const c = smooth(l0 + l1 - 0.016, l0 + l1 + 0.016, s);
        const ids = this.fingers[finger].map((x) => x.userData.idx);
        w.set(2, 1 - a);
        w.set(ids[0], a * (1 - b));
        w.set(ids[1], b * (1 - c));
        w.set(ids[2], c);
      } else {
        w.set(1, 1 - wristW);
        w.set(2, wristW);
      }
      const top = [...w].sort((p, q) => q[1] - p[1]).slice(0, 4);
      const sum = top.reduce((t, e) => t + e[1], 0) || 1;
      top.forEach(([id, wt], k) => { si[i * 4 + k] = id; sw[i * 4 + k] = wt / sum; });
    }
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));

    this.mesh = new THREE.SkinnedMesh(geometry, material);
    this.mesh.add(this.root);
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(bones));
    this.mesh.frustumCulled = false;
    this.group = new THREE.Group();
    this.group.scale.setScalar(SCALE);
    this.group.add(this.mesh);
  }

  /**
   * Turn a readable pose description into transforms.
   * at: contact point in rifle space, anchor: [y,z,x] point on the hand that
   * touches it, f: finger direction, p: palm normal, elbow: wrist->elbow.
   */
  pose({ at, anchor = [0.2, -0.32, -0.045], f, p, elbow, curls, thumbIn = 0.3 }) {
    const F = V(...f).normalize();
    const P = V(...p).addScaledVector(F, -V(...p).dot(F)).normalize();
    // model basis (-X = palm, +Y = fingers) -> requested basis
    const basis = (yAxis, palm) => {
      const x = palm.clone().negate();
      return new THREE.Matrix4().makeBasis(x, yAxis, x.clone().cross(yAxis));
    };
    const handQ = new THREE.Quaternion().setFromRotationMatrix(basis(F, P));

    const along = V(...elbow).normalize().negate(); // elbow -> wrist
    const fp = P.clone().addScaledVector(along, -P.dot(along)).normalize();
    const restPalm = PALM.clone().addScaledVector(this.restAxis, -PALM.dot(this.restAxis)).normalize();
    const armQ = new THREE.Quaternion().setFromRotationMatrix(basis(along, fp))
      .multiply(new THREE.Quaternion().setFromRotationMatrix(basis(this.restAxis, restPalm)).invert());

    const [ay, az, ax] = anchor;
    const local = V(ax, ay, az * this.side).sub(this.wrist).multiplyScalar(SCALE).applyQuaternion(handQ);
    return {
      wrist: V(...at).sub(local),
      handQ,
      armQ,
      curls: curls.flat(),
      thumbIn
    };
  }

  /** blend two solved poses into the skeleton */
  apply(a, b, t) {
    const w = this.hand.position.copy(a.wrist).lerp(b.wrist, t).divideScalar(SCALE);
    this.forearm.position.copy(w);
    this.hand.quaternion.slerpQuaternions(a.handQ, b.handQ, t);
    this.forearm.quaternion.slerpQuaternions(a.armQ, b.armQ, t);
    for (let f = 0; f < 5; f++) {
      for (let j = 0; j < 3; j++) {
        const bone = this.fingers[f][j];
        const k = f * 3 + j;
        bone.quaternion.setFromAxisAngle(bone.userData.axis, THREE.MathUtils.lerp(a.curls[k], b.curls[k], t));
        if (f === 0 && j === 0) {
          // bring the thumb in alongside the index finger
          _q.setFromAxisAngle(_x, -this.side * THREE.MathUtils.lerp(a.thumbIn, b.thumbIn, t));
          bone.quaternion.premultiply(_q);
        }
      }
    }
  }
}

const _q = new THREE.Quaternion();
const _x = V(1, 0, 0);

export async function loadArms(loader) {
  const gltf = await loader.loadAsync('/models/arms.glb');
  gltf.scene.updateMatrixWorld(true);
  let src = null;
  gltf.scene.traverse((o) => { if (o.isMesh && !src) src = o; });
  const geo = src.geometry.clone().applyMatrix4(src.matrixWorld);
  const mat = src.material;
  mat.side = THREE.DoubleSide;
  mat.roughness = 0.82;
  // right hand sits at -z in the source file, left hand at +z
  return {
    right: new Arm(splitGeometry(geo, -1), mat, 1),
    left: new Arm(splitGeometry(geo, 1), mat, -1)
  };
}

/**
 * First-person arm skin per operator: the glove-and-sleeve model stays, its material is re-dressed to the
 * equipped operator (uniform tint; metal + glow for WARDEN-X / STRIKER-9). Colours come from the operators'
 * own textures (their average uniform colour).
 */
export const ARM_SKINS = {
  recruit:  null,
  trooper:  { color: 0xa6a58c },
  frank:    { color: 0xb8b09a },
  military: { color: 0xa9a89c },
  business: { color: 0x6a625a },
  scifi:    { color: 0x8793a2, metalness: 0.5, roughness: 0.4, emissive: 0x0a2a3a, emissiveIntensity: 0.25 },
  robot:    { color: 0x7d8a7a, metalness: 0.6, roughness: 0.42, emissive: 0x331500, emissiveIntensity: 0.12 }
};

export function applyArmSkin(arms, opId) {
  const mat = arms?.right?.mesh?.material;
  if (!mat) return;
  mat.userData.base = mat.userData.base || { color: mat.color.getHex(), metalness: mat.metalness, roughness: mat.roughness, emissive: mat.emissive.getHex(), emissiveIntensity: mat.emissiveIntensity };
  const b = mat.userData.base, k = ARM_SKINS[opId] || {};
  mat.color.setHex(k.color ?? b.color);
  mat.metalness = k.metalness ?? b.metalness;
  mat.roughness = k.roughness ?? b.roughness;
  mat.emissive.setHex(k.emissive ?? b.emissive);
  mat.emissiveIntensity = k.emissiveIntensity ?? b.emissiveIntensity;
  mat.needsUpdate = true;
}
