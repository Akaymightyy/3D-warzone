/**
 * Offline animation retargeter (runs in the browser via tools/bake/run.mjs).
 * Source: FBX packs (Quaternius universal rig, Human Soldier rig). Target: any game GLB rig.
 * Method: torso/head = world-space rotation delta from the bind pose; limbs = aim the bone
 * at where the source limb points (so A-pose vs T-pose rest differences do not matter).
 * Output is rotation tracks (+ hips height) resampled at 20 fps, in place (no root motion).
 */
const KEYS = ['hips','s1','s2','s3','neck','head','clavL','uarmL','farmL','handL','thighL','calfL','footL','toeL',
              'clavR','uarmR','farmR','handR','thighR','calfR','footR','toeR'];
const CHILD = { uarmL:'farmL', farmL:'handL', thighL:'calfL', calfL:'footL', footL:'toeL',
                uarmR:'farmR', farmR:'handR', thighR:'calfR', calfR:'footR', footR:'toeR' };
const AIM = new Set(['uarmL','farmL','thighL','calfL','uarmR','farmR','thighR','calfR']);

const clean = (n) => n.replace(/_\d+$/, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const both = (o) => { const r = {}; for (const k in o) { r[k] = o[k]; } return r; };

/* name tables: key -> cleaned bone name (target rigs after stripping the exporter's _NN suffix) */
function sym(l, r) { return { L: l, R: r }; }
function table(type) {
  if (type === 'quatn') type = 'quat';      // same bone names, bound from the file's own node pose
  const ownBind = type === 'mixamown';      // mixamo bone table, bound from the file's own node pose (Guns/Combat pack FBX)
  if (ownBind) type = 'mixamo';
  const t = {};
  const add = (k, v) => { t[k] = v; };
  if (type === 'quat') {            // Quaternius universal (exact names, digits are real)
    add('hips','pelvis'); add('s1','spine01'); add('s2','spine02'); add('s3','spine03'); add('neck','neck01'); add('head','head');
    for (const [S, s] of [['L','l'],['R','r']]) {
      add('clav'+S,'clavicle'+s); add('uarm'+S,'upperarm'+s); add('farm'+S,'lowerarm'+s); add('hand'+S,'hand'+s);
      add('thigh'+S,'thigh'+s); add('calf'+S,'calf'+s); add('foot'+S,'foot'+s); add('toe'+S,'ball'+s);
    }
  } else if (type === 'human') {
    add('hips','bhips'); add('s1','bspine'); add('s3','bchest'); add('neck','bneck'); add('head','bhead');
    for (const S of ['L','R']) {
      add('clav'+S,'bshoulder'+S.toLowerCase()); add('uarm'+S,'bupperarm'+S.toLowerCase()); add('farm'+S,'bforearm'+S.toLowerCase());
      add('hand'+S,'bhand'+S.toLowerCase()); add('thigh'+S,'bthigh'+S.toLowerCase()); add('calf'+S,'bshin'+S.toLowerCase());
      add('foot'+S,'bfoot'+S.toLowerCase()); add('toe'+S,'btoe'+S.toLowerCase());
    }
  } else if (type === 'mixamo') {
    add('hips','mixamorighips'); add('s1','mixamorigspine'); add('s2','mixamorigspine1'); add('s3','mixamorigspine2');
    add('neck','mixamorigneck'); add('head','mixamorighead');
    for (const [S, s] of [['L','left'],['R','right']]) {
      add('clav'+S,'mixamorig'+s+'shoulder'); add('uarm'+S,'mixamorig'+s+'arm'); add('farm'+S,'mixamorig'+s+'forearm');
      add('hand'+S,'mixamorig'+s+'hand'); add('thigh'+S,'mixamorig'+s+'upleg'); add('calf'+S,'mixamorig'+s+'leg');
      add('foot'+S,'mixamorig'+s+'foot'); add('toe'+S,'mixamorig'+s+'toebase');
    }
  } else if (type === 'bip01') {
    add('hips','bip01pelvis'); add('s1','bip01spine'); add('s2','bip01spine1'); add('s3','bip01spine2');
    add('neck','bip01neck'); add('head','bip01head');
    for (const S of ['L','R']) {
      add('clav'+S,'bip01'+S.toLowerCase()+'clavicle'); add('uarm'+S,'bip01'+S.toLowerCase()+'upperarm');
      add('farm'+S,'bip01'+S.toLowerCase()+'forearm'); add('hand'+S,'bip01'+S.toLowerCase()+'hand');
      add('thigh'+S,'bip01'+S.toLowerCase()+'thigh'); add('calf'+S,'bip01'+S.toLowerCase()+'calf');
      add('foot'+S,'bip01'+S.toLowerCase()+'foot'); add('toe'+S,'bip01'+S.toLowerCase()+'toe0');
    }
  } else if (type === 'lowpoly') {
    add('hips','pelvis'); add('s1','spine'); add('s2','spine1'); add('neck','neck'); add('head','head');
    for (const S of ['L','R']) {
      const s = S.toLowerCase();
      add('clav'+S,'bip01'+s+'clavicle'); add('uarm'+S,s+'upperarm'); add('farm'+S,s+'forearm'); add('hand'+S,s+'hand');
      add('thigh'+S,s+'thigh'); add('calf'+S,s+'calf'); add('foot'+S,s+'foot'); add('toe'+S,s+'toe0');
    }
  } else if (type === 'motionlab') {   // Motion Lab human rigs (patch.gg/blendi, MIT): Hips/Spine/Spine1/Spine2/LeftArm...
    add('hips','hips'); add('s1','spine'); add('s2','spine1'); add('s3','spine2');
    add('neck','neck'); add('head','head');
    for (const [S, s] of [['L','left'],['R','right']]) {
      add('clav'+S,s+'shoulder'); add('uarm'+S,s+'arm'); add('farm'+S,s+'forearm'); add('hand'+S,s+'hand');
      add('thigh'+S,s+'upleg'); add('calf'+S,s+'leg'); add('foot'+S,s+'foot'); add('toe'+S,s+'toebase');
    }
  } else if (type === 'autorig') {   // runtime autoRig (src/player/autorig.js): Bip01/Pelvis/Spine/'L Thigh' names, identity local rotations
    add('hips','pelvis'); add('s1','spine'); add('neck','neck'); add('head','head');
    for (const [S, s] of [['L','l'],['R','r']]) {
      add('uarm'+S, s+'upperarm1'); add('farm'+S, s+'forearm'); add('hand'+S, s+'hand1');
      add('thigh'+S, s+'thigh'); add('calf'+S, s+'calf'); add('foot'+S, s+'foot'); add('toe'+S, s+'toe');
    }
  } else if (type === 'zombiea') {
    add('hips','basehumanpelvis'); add('s1','basehumanspine1'); add('s2','basehumanspine2'); add('s3','basehumanribcage');
    add('neck','basehumanneck'); add('head','basehumanhead');
    add('clavL','basehumanlarmcollarbone'); add('uarmL','basehumanlarmupperarm'); add('farmL','basehumanlarmforearm'); add('handL','basehumanlarmpalm');
    add('clavR','basehumanrarmcollarbone'); add('uarmR','basehumanrarmupperarm'); add('farmR','basehumanrarmforearm'); add('handR','basehumanrarmpalm');
    add('thighL','basehumanllegthigh'); add('calfL','basehumanllegcalf'); add('footL','basehumanllegfoot');
    add('thighR','basehumanrthigh'); add('calfR','basehumanrcalf'); add('footR','basehumanrfoot');
  }
  return t;
}
export function rigType(names) {
  const j = names.join(' ');
  if (/mixamorig/.test(j)) return 'mixamo';
  if (/Bip01 Pelvis/.test(j) && /UpperArm1/.test(j)) return 'autorig';
  if (/Bip01_Spine/.test(j) && !/_Pelvis_0/.test(j)) return 'bip01';
  if (/Base_Human/.test(j)) return 'zombiea';
  if (/_Pelvis_0/.test(j)) return 'lowpoly';
  return null;
}

/** map key -> bone object (first match wins) */
export function mapBones(root, type) {
  const tb = table(type), inv = {}, out = {};
  for (const k in tb) inv[tb[k]] = k;
  root.traverse((o) => {
    if (!o.isBone) return;
    const c = (type === 'quat' || type === 'quatn')
      ? o.name.toLowerCase().replace(/[^a-z0-9]/g, '')
      : clean(o.name);
    const k = inv[c];
    if (k && !out[k]) out[k] = o;
  });
  return out;
}

/** world bind quaternions/positions from the skinned mesh's inverse bind matrices */
function bindOf(root, THREE) {
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  const res = new Map();
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    o.skeleton.bones.forEach((b, i) => {
      if (res.has(b)) return;
      m.copy(o.skeleton.boneInverses[i]).invert();
      m.decompose(p, q, s);
      res.set(b, { q: q.clone(), p: p.clone() });
    });
  });
  return res;
}

export function makeRetargeter(THREE, srcScene, srcType, dstScene, dstType) {
  const SB = mapBones(srcScene, srcType), DB = mapBones(dstScene, dstType);
  let sBind = bindOf(srcScene, THREE);
  if (srcType === 'human' || srcType === 'quatn' || srcType === 'mixamown') {          // this pack's skin matrices live in raw FBX space: the model's node pose IS its bind pose
    srcScene.updateMatrixWorld(true);
    sBind = new Map();
    const pp = new THREE.Vector3(), qq = new THREE.Quaternion(), ss = new THREE.Vector3();
    srcScene.traverse((o) => { if (o.isBone) { o.matrixWorld.decompose(pp, qq, ss); sBind.set(o, { q: qq.clone(), p: pp.clone() }); } });
  }
  const dBind = new Map();
  // target bind = its loaded node pose (GLB bones sit in their bind pose)
  dstScene.updateMatrixWorld(true);
  const tmp = new THREE.Vector3(), tq = new THREE.Quaternion(), ts = new THREE.Vector3();
  for (const k in DB) { const b = DB[k]; b.matrixWorld.decompose(tmp, tq, ts); dBind.set(b, { q: tq.clone(), p: tmp.clone() }); }
  const keys = KEYS.filter((k) => SB[k] && DB[k]);
  const missing = KEYS.filter((k) => !DB[k]);
  // virtual middle spine: source rigs with a two-bone spine (the Human Soldier
  // pack walks Hips->Spine->Chest) leave the destination's middle spine bone
  // (mixamorigSpine1 / Bip01_Spine1 / lowpoly Spine1) with no track — the torso
  // bends at its ends but the middle vertebra stays in the bind pose, kinking
  // the mesh on every torso-driven clip. Synthesize it as the proportional
  // in-between of the s1/s3 world deltas: both end orientations still come
  // straight from the source (each key is an absolute world delta), the middle
  // vertebra just interpolates smoothly. No motion is invented — the fraction
  // comes from the destination's own bind-pose bone lengths.
  let s2v = null;
  if (!SB.s2 && SB.s1 && SB.s3 && DB.s1 && DB.s2 && DB.s3) {
    const p1 = dBind.get(DB.s1).p, p2 = dBind.get(DB.s2).p, p3 = dBind.get(DB.s3).p;
    const d13 = p3.distanceTo(p1);
    s2v = { f: d13 > 1e-6 ? Math.min(0.85, Math.max(0.15, p2.distanceTo(p1) / d13)) : 0.5 };
    keys.splice(keys.indexOf('s1') + 1, 0, 's2');
  }
  const bp = (b, map) => map.get(b);

  // full orientation frame of a rig (X = its left, Y = up, Z = forward) so rigs exported
  // with a different up axis / facing still line up
  const frameOf = (B, bind) => {
    const P = (k) => bind.get(B[k]).p;
    let up = P('neck') ? P('neck').clone().sub(P('hips')) : new THREE.Vector3(0, 1, 0);
    up.normalize();
    const left = P('thighL').clone().sub(P('thighR'));
    left.addScaledVector(up, -left.dot(up)).normalize();
    const fwd = new THREE.Vector3().crossVectors(left, up).normalize();
    up.crossVectors(fwd, left).normalize();
    const m = new THREE.Matrix4().makeBasis(left, up, fwd);
    return { q: new THREE.Quaternion().setFromRotationMatrix(m), up };
  };
  const fS = frameOf(SB, sBind), fT = frameOf(DB, dBind);
  const R = fT.q.clone().multiply(fS.q.clone().invert());     // source world -> target world
  const Rinv = R.clone().invert();

  const height = (B, bind, up) => Math.max(0.01,
    bind.get(B.hips).p.dot(up) - Math.min(bind.get(B.footL).p.dot(up), bind.get(B.footR).p.dot(up)));
  const hRatio = height(DB, dBind, fT.up) / height(SB, sBind, fS.up);

  // target bones in hierarchy order (parents first)
  const order = [];
  dstScene.traverse((o) => { for (const k of keys) if (DB[k] === o) order.push(k); });
  const dLocalBind = new Map();
  for (const k of order) dLocalBind.set(k, { q: DB[k].quaternion.clone(), p: DB[k].position.clone() });

  const parentWQ = (b) => { const q = new THREE.Quaternion(); if (b.parent) b.parent.getWorldQuaternion(q); return q; };

  /** pose the target at the source's current pose; returns {quats:{key:[x,y,z,w]}, hips:[x,y,z]} */
  function pose() {
    srcScene.updateMatrixWorld(true);
    const sw = {}, sp = {};
    for (const k of keys) { if (!SB[k]) continue;   // virtual s2 has no source bone
      sw[k] = SB[k].getWorldQuaternion(new THREE.Quaternion()); sp[k] = SB[k].getWorldPosition(new THREE.Vector3()); }
    for (const k in SB) if (!sw[k]) { sw[k] = SB[k].getWorldQuaternion(new THREE.Quaternion()); sp[k] = SB[k].getWorldPosition(new THREE.Vector3()); }
    const out = {};
    for (const k of order) {
      const b = DB[k];
      const lb = dLocalBind.get(k);
      b.quaternion.copy(lb.q);               // bind first, so parent chain is current
      b.updateWorldMatrix(true, false);
      // world delta from the source bind pose (virtual s2: the proportional
      // in-between of the s1/s3 deltas — see the synthesis note above)
      const d = s2v && k === 's2'
        ? sw.s1.clone().multiply(sBind.get(SB.s1).q.clone().invert())
            .slerp(sw.s3.clone().multiply(sBind.get(SB.s3).q.clone().invert()), s2v.f)
        : sw[k].clone().multiply(sBind.get(SB[k]).q.clone().invert());
      const dd = R.clone().multiply(d).multiply(Rinv);
      let Wt = dd.multiply(dBind.get(b).q);
      const ck = CHILD[k];
      if (AIM.has(k) && ck && SB[ck] && DB[ck]) {
        // aim: make the target limb point where the source limb points
        const want = sp[ck].clone().sub(sp[k]).normalize().applyQuaternion(R);
        const childLocal = DB[ck].position.clone();                  // child offset in this bone's space (bind)
        const has = childLocal.length() > 1e-6;
        if (has) {
          const cur = childLocal.normalize().applyQuaternion(Wt);
          const arc = new THREE.Quaternion().setFromUnitVectors(cur, want);
          Wt = arc.multiply(Wt);
        }
      }
      const pq = parentWQ(b);
      const local = pq.invert().multiply(Wt);
      b.quaternion.copy(local);
      out[k] = [local.x, local.y, local.z, local.w];
    }
    // hips height (in place)
    const hb = DB.hips;
    const dy = sp.hips.clone().sub(sBind.get(SB.hips).p).dot(fS.up) * hRatio;
    const wp = dBind.get(hb).p.clone().addScaledVector(fT.up, dy);
    hb.parent.updateWorldMatrix(true, false);
    const lp = hb.parent.worldToLocal(wp);
    hb.position.copy(lp);
    return { quats: out, hips: [lp.x, lp.y, lp.z] };
  }
  /** restore the target to bind */
  function reset() { for (const k of order) DB[k].quaternion.copy(dLocalBind.get(k).q); DB.hips.position.copy(dLocalBind.get('hips').p); }
  return { pose, reset, keys, missing, order, DB, hRatio, bindHipsLocal: dLocalBind.get('hips').p.toArray() };
}
