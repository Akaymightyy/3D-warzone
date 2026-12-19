/**
 * Give a static humanoid mesh (no skeleton) a skeleton and skin weights, so it can
 * walk with the same Locomotion rig as the rigged soldiers.
 *
 * Assumes a standing figure in an A/T-pose, facing +Z, character's left on +X.
 * Landmarks (crotch, knees, ankles, shoulders, wrists) come from the shape of the mesh
 * itself with a few human proportions as fallback. Every vertex then follows the nearby
 * bones, weighted by distance to each bone segment (thick for the torso, thin for the
 * arms), so the shoulder and the crotch bend smoothly instead of tearing.
 */
import * as THREE from 'three';

const V = THREE.Vector3;

function segDist(p, a, b) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const apx = p.x - a.x, apy = p.y - a.y, apz = p.z - a.z;
  const len2 = abx * abx + aby * aby + abz * abz || 1e-9;
  const t = Math.max(0, Math.min(1, (apx * abx + apy * aby + apz * abz) / len2));
  const dx = apx - abx * t, dy = apy - aby * t, dz = apz - abz * t;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function autoRig(model, opts = {}) {
  model.updateMatrixWorld(true);
  // 1. bake every mesh into the model's own space
  const parts = [];
  model.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh) parts.push(o); });
  const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();
  const geos = parts.map((m) => {
    const g = m.geometry.clone();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    return g;
  });
  const box = new THREE.Box3();
  for (const g of geos) { g.computeBoundingBox(); box.union(g.boundingBox); }
  const H = box.max.y - box.min.y, bottom = box.min.y;
  const x0 = (box.min.x + box.max.x) / 2;
  const at = (f) => bottom + f * H;

  // landmark finding works on a thinned copy of all vertices
  const pts = [];
  for (const g of geos) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i += 2) pts.push(new V(p.getX(i), p.getY(i), p.getZ(i)));
  }
  const slice = (y0, y1, pred = () => true) => pts.filter((p) => p.y >= y0 && p.y <= y1 && pred(p));
  const centroid = (list) => {
    if (!list.length) return null;
    const c = new V();
    for (const p of list) c.add(p);
    return c.divideScalar(list.length);
  };

  // crotch: the highest slice (38-56% of the height) where the legs are still apart
  let crotchY = at(0.47);
  for (let f = 0.56; f >= 0.38; f -= 0.01) {
    const middle = slice(at(f), at(f) + 0.012 * H, (p) => Math.abs(p.x - x0) < 0.02 * H);
    if (middle.length === 0) { crotchY = at(f); break; }
  }
  const hipY = crotchY + 0.035 * H;
  const ankleY = at(0.06), kneeY = (ankleY + hipY) / 2 - 0.01 * H;
  const shoulderY = at(0.80), neckY = at(0.86), chestY = at(0.70);

  const J = {};
  const zc = centroid(slice(at(0.55), at(0.75)))?.z ?? 0;
  for (const [name, sx] of [['L', 1], ['R', -1]]) {
    const legAt = (y) => centroid(slice(y - 0.02 * H, y + 0.02 * H,
      (p) => sx * (p.x - x0) > 0.01 * H && Math.abs(p.x - x0) < 0.24 * H));
    const hip = legAt(hipY - 0.04 * H) || new V(x0 + sx * 0.07 * H, hipY, zc);
    const knee = legAt(kneeY) || new V(x0 + sx * 0.07 * H, kneeY, zc);
    const ankle = legAt(ankleY + 0.03 * H) || new V(x0 + sx * 0.07 * H, ankleY, zc);
    J[name + 'Hip'] = new V(hip.x, hipY, hip.z);
    J[name + 'Knee'] = new V(knee.x, kneeY, knee.z);
    J[name + 'Ankle'] = new V(ankle.x, ankleY + 0.02 * H, ankle.z);
    const foot = slice(bottom, bottom + 0.07 * H, (p) => sx * (p.x - x0) > 0.01 * H && Math.abs(p.x - x0) < 0.24 * H);
    const toeZ = foot.length ? Math.max(...foot.map((p) => p.z)) : ankle.z + 0.1 * H;
    J[name + 'Toe'] = new V(ankle.x, bottom + 0.025 * H, toeZ);
    // the outer part of the figure between the knees and the chest is hand + forearm
    const hand = slice(at(0.36), at(0.50), (p) => sx * (p.x - x0) > 0.14 * H);
    const handC = centroid(hand) || new V(x0 + sx * 0.22 * H, at(0.44), zc);
    const wrist = new V(handC.x - sx * 0.025 * H, handC.y + 0.045 * H, handC.z);
    const shoulder = new V(x0 + sx * 0.125 * H, shoulderY, zc);
    const elbow = shoulder.clone().lerp(wrist, 0.5);
    elbow.z -= 0.01 * H;
    J[name + 'Shoulder'] = shoulder;
    J[name + 'Elbow'] = elbow;
    J[name + 'Wrist'] = wrist;
    J[name + 'HandTip'] = new V(handC.x + sx * 0.005 * H, handC.y - 0.03 * H, handC.z);
  }
  const pelvisP = new V(x0, hipY, zc);
  const chestP = new V(x0, chestY, zc);
  const neckP = new V(x0, neckY, zc);
  const headTop = new V(x0, bottom + H, zc);

  // 2. skeleton (names chosen so Locomotion and the rifle pose find the bones)
  const bones = [];
  const make = (name, world, parent) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.copy(world).sub(parent ? parent.userData.world : new V());
    b.userData.world = world.clone();
    if (parent) parent.add(b);
    bones.push(b);
    return b;
  };
  const root = make('Bip01', new V(x0, 0, zc));
  const pelvis = make('Pelvis', pelvisP, root);
  const spine = make('Spine', chestP, pelvis);
  const neck = make('Neck', neckP, spine);
  make('Head', neckP.clone().lerp(headTop, 0.4), neck);
  const segs = [   // [bone name, from, to, radius (fraction of height)]
    ['Pelvis', pelvisP, chestP.clone().lerp(pelvisP, 0.4), 0.155],
    ['Spine', chestP.clone().lerp(pelvisP, 0.5), neckP, 0.165],
    ['Head', neckP, headTop, 0.115]
  ];
  for (const n of ['L', 'R']) {
    const thigh = make(n + ' Thigh', J[n + 'Hip'], pelvis);
    const calf = make(n + ' Calf', J[n + 'Knee'], thigh);
    make(n + ' Foot', J[n + 'Ankle'], calf);
    const up = make(n + ' UpperArm1', J[n + 'Shoulder'], spine);
    const fo = make(n + ' Forearm', J[n + 'Elbow'], up);
    make(n + ' Hand1', J[n + 'Wrist'], fo);
    segs.push(
      [n + ' Thigh', J[n + 'Hip'], J[n + 'Knee'], 0.075],
      [n + ' Calf', J[n + 'Knee'], J[n + 'Ankle'], 0.065],
      [n + ' Foot', J[n + 'Ankle'], J[n + 'Toe'], 0.05],
      [n + ' UpperArm1', J[n + 'Shoulder'], J[n + 'Elbow'], 0.052],
      [n + ' Forearm', J[n + 'Elbow'], J[n + 'Wrist'], 0.045],
      [n + ' Hand1', J[n + 'Wrist'], J[n + 'HandTip'], 0.045]
    );
  }
  const names = segs.map((s) => s[0]);
  const boneOf = names.map((n) => bones.find((b) => b.name === n));
  root.updateMatrixWorld(true);

  // 3. weights per vertex: soft falloff around each bone segment; a limb ignores the other side
  const group = new THREE.Group();
  group.name = model.name || 'autorig';
  const skeleton = new THREE.Skeleton(bones);
  const tmp = new V();
  const sideOf = (n) => (n.startsWith('L ') ? 1 : n.startsWith('R ') ? -1 : 0);
  parts.forEach((src, pi) => {
    const g = geos[pi];
    const pos = g.attributes.position, n = pos.count;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    const col = opts.debug ? new Float32Array(n * 3) : null;
    const w = new Float32Array(segs.length);
    for (let i = 0; i < n; i++) {
      tmp.set(pos.getX(i), pos.getY(i), pos.getZ(i));
      let total = 0;
      for (let s = 0; s < segs.length; s++) {
        const [name, a, b, r] = segs[s];
        const sd = sideOf(name);
        let v = 0;
        if (!(sd !== 0 && sd * (tmp.x - x0) < -0.015 * H)) {
          const d = segDist(tmp, a, b) / (r * H);
          v = Math.exp(-d * d * 4.5);
        }
        // the body between the arms stays rigid: arm weight fades in only outside the torso
        if (name.includes('Arm') || name.includes('Forearm') || name.includes('Hand')) {
          const t = Math.min(1, Math.max(0, (Math.abs(tmp.x - x0) - 0.085 * H) / (0.035 * H)));
          v *= t * t * (3 - 2 * t);
        }
        // below the crotch a vertex belongs to a leg, not the pelvis
        if (name === 'Pelvis' && tmp.y < crotchY - 0.01 * H) v *= 0.05;
        w[s] = v; total += v;
      }
      if (total < 1e-4) {                    // far from every bone: take the nearest
        let best = 0, bd = 1e9;
        for (let s = 0; s < segs.length; s++) { const d = segDist(tmp, segs[s][1], segs[s][2]); if (d < bd) { bd = d; best = s; } }
        w.fill(0); w[best] = 1;
      }
      const order = [...w.keys()].sort((p, q) => w[q] - w[p]).slice(0, 4);
      let sum = 0;
      for (const k of order) sum += w[k];
      order.forEach((k, j) => {
        si[i * 4 + j] = bones.indexOf(boneOf[k]);
        sw[i * 4 + j] = w[k] / sum;
      });
      if (col) {
        const nm = names[order[0]];
        const c = nm.includes('Hand') ? [1, 1, 0] : nm.includes('Forearm') ? [1, .5, 0] : nm.includes('UpperArm') ? [1, 0, 0]
          : nm.includes('Thigh') ? [0, 1, 0] : nm.includes('Calf') ? [0, .6, 1] : nm.includes('Foot') ? [0, 0, 1]
          : nm === 'Head' ? [1, 0, 1] : nm === 'Spine' ? [.6, .6, .6] : [.95, .95, .95];
        const lr = sideOf(nm) < 0 ? 0.55 : 1;
        col.set([c[0] * lr, c[1] * lr, c[2] * lr], i * 3);
      }
    }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    if (col) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const mat = opts.debug ? new THREE.MeshBasicMaterial({ vertexColors: true }) : src.material;
    const sm = new THREE.SkinnedMesh(g, mat);
    sm.name = src.name;
    sm.frustumCulled = false;
    group.add(sm);
    sm.bind(skeleton, new THREE.Matrix4());
  });
  group.add(root);
  group.userData.autoRig = { J, H, crotchY };
  return group;
}
