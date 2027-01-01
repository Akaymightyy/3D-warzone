// EF88 STAGE 1 — read-only deep inspection: hierarchy, skinned vs rendered
// size, vertex colours, bone list, grip/stock/muzzle landmarks. NO writes.
import pw from './lib/pw.mjs';

const b = await pw.chromium.launch(); const p = await b.newPage();
p.on('pageerror', (e) => console.log('PAGEERROR:', String(e).slice(0, 200)));
await p.goto('http://localhost:5199/tools/bake/index.html');
await p.waitForFunction(() => window.ready, null, { timeout: 60000 });

const out = await p.evaluate(async () => {
  const { THREE, GLTFLoader, MeshoptDecoder } = window.api;
  const V3 = THREE.Vector3;
  const v = new V3(), sv = new V3(), wv = new V3();
  const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const g = await gl.loadAsync('/assets-src/uploads-2027-01/weapons-batch3/rifle_ef88_austeyr.glb');
  const root = g.scene;
  const out = { nodes: [], bones: [], meshes: [], materials: [] };
  root.traverse((o) => {
    if (o.isBone) out.bones.push(o.name);
    if (o.isMesh) out.meshes.push({ name: o.name, skinned: !!o.isSkinnedMesh, tris: Math.round((o.geometry.index?.count || o.geometry.attributes.position.count) / 3), mat: [].concat(o.material).map((m) => m.name) });
    if (o.isObject3D && o.type !== 'Mesh' && o.type !== 'Bone' && o.type !== 'SkinnedMesh') out.nodes.push(o.type + ':' + o.name);
  });
  const seenM = new Set();
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (seenM.has(m)) return;
      seenM.add(m);
      out.materials.push({ name: m.name, vertexColors: !!m.vertexColors, color: '#' + m.color.getHexString(), metalness: m.metalness, roughness: m.roughness, map: !!m.map });
    }
  });
  let hasColorAttr = false;
  const colorSample = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (o.geometry.attributes.color) {
      hasColorAttr = true;
      const c = o.geometry.attributes.color;
      for (let i = 0; i < 5 && i < c.count; i++) colorSample.push([+c.getX(i).toFixed(2), +c.getY(i).toFixed(2), +c.getZ(i).toFixed(2)]);
    }
  });
  out.hasColorAttr = hasColorAttr;
  out.colorSample = colorSample;

  const collect = (skinned) => {
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      const pa = o.geometry.attributes.position;
      for (let i = 0; i < pa.count; i += 3) {
        o.getVertexPosition(i, v);
        if (skinned) o.applyBoneTransform(i, sv); else sv.copy(v);
        wv.copy(sv).applyMatrix4(o.matrixWorld);
        for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], wv.getComponent(k)); hi[k] = Math.max(hi[k], wv.getComponent(k)); }
      }
    });
    return { span: [+(hi[0] - lo[0]).toFixed(2), +(hi[1] - lo[1]).toFixed(2), +(hi[2] - lo[2]).toFixed(2)], minY: +lo[1].toFixed(2), minX: +lo[0].toFixed(2) };
  };
  out.bindSpan = collect(false).span;
  // NOTE: skeleton.pose() degenerates this skeleton (no valid bind inverses) —
  // the visual pose is the AUTHORED bone node transforms, which is exactly
  // what applyBoneTransform reads without pose(). No reset here.
  const posed = collect(true);
  out.renderedSpan = posed.span;
  out.renderedMinY = posed.minY;

  const pts = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const pa = o.geometry.attributes.position;
    for (let i = 0; i < pa.count; i += 2) {
      o.getVertexPosition(i, v);
      o.applyBoneTransform(i, sv);
      wv.copy(sv).applyMatrix4(o.matrixWorld);
      pts.push(wv.clone());
    }
  });
  let minX = [Infinity, null], maxX = [-Infinity, null], lowY = [Infinity, null];
  for (const q of pts) {
    if (q.x < minX[0]) minX = [q.x, q.clone()];
    if (q.x > maxX[0]) maxX = [q.x, q.clone()];
    if (q.y < lowY[0]) lowY = [q.y, q.clone()];
  }
  const xs0 = Math.min(...pts.map((q) => q.x)), xs1 = Math.max(...pts.map((q) => q.x));
  const mid = pts.filter((q) => q.x > xs0 + (xs1 - xs0) * 0.3 && q.x < xs0 + (xs1 - xs0) * 0.7);
  let grip = [Infinity, null];
  for (const q of mid) if (q.y < grip[0]) grip = [q.y, q.clone()];
  const pt = (q) => q && q[1] ? { x: +q[1].x.toFixed(2), y: +q[1].y.toFixed(2), z: +q[1].z.toFixed(2) } : null;
  out.landmarks = {
    muzzleMinX: { x: +minX[0].toFixed(2), y: minX[1] ? +minX[1].y.toFixed(2) : null, z: minX[1] ? +minX[1].z.toFixed(2) : null },
    stockMaxX: { x: +maxX[0].toFixed(2), y: maxX[1] ? +maxX[1].y.toFixed(2) : null, z: maxX[1] ? +maxX[1].z.toFixed(2) : null },
    lowestPoint: { y: +lowY[0].toFixed(2), x: lowY[1] ? +lowY[1].x.toFixed(2) : null, z: lowY[1] ? +lowY[1].z.toFixed(2) : null },
    gripLowMid: pt(grip)
  };
  return out;
}, { timeout: 120000 });

console.log(JSON.stringify(out, null, 1));
await b.close();
