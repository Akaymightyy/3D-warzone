/**
 * Salvage Yard v2 geometry validation.
 * Checks: container mesh overlaps, obstacle-rect containment for spawns/
 * pickups/fires, perimeter seal, stair placement.
 * Run: node scripts/validate_salvage.mjs
 */
import { LAYOUT } from '../src/world/zone-salvage.js';

const hw = (rot) => Math.abs(Math.cos(rot)) * 1.25 + Math.abs(Math.sin(rot)) * 3.05 + 0.15;
const hz = (rot) => Math.abs(Math.sin(rot)) * 1.25 + Math.abs(Math.cos(rot)) * 3.05 + 0.15;
// mesh extents (no collision pad) — what actually intersects visually
// (GLB bakes the 6.1 m length on local Z: rotY 0 → long on Z)
const mhw = (rot) => Math.abs(Math.cos(rot)) * 1.22 + Math.abs(Math.sin(rot)) * 3.05;
const mhz = (rot) => Math.abs(Math.sin(rot)) * 1.22 + Math.abs(Math.cos(rot)) * 3.05;
const rectOf = (c) => {
  const r = c.rotY || 0;
  return [c.position[0] - hw(r), c.position[2] - hz(r), c.position[0] + hw(r), c.position[2] + hz(r)];
};
const meshRectOf = (c) => {
  const r = c.rotY || 0;
  return [c.position[0] - mhw(r), c.position[2] - mhz(r), c.position[0] + mhw(r), c.position[2] + mhz(r)];
};
const overlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) *
  Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
const inRect = (r, x, z, pad = 0) => x > r[0] - pad && x < r[2] + pad && z > r[1] - pad && z < r[3] + pad;

const cs = LAYOUT.containers;
const rects = cs.map((c, i) => ({ i, r: rectOf(c), c }));
let bad = 0;

// 1. container MESH intersections (visual overlap; allow < 0.1 m2 touch)
console.log('--- container pair overlaps (mesh AABB, area > 0.1) ---');
const meshRects = cs.map((c, i) => ({ i, r: meshRectOf(c), c }));
for (let i = 0; i < meshRects.length; i++) {
  for (let j = i + 1; j < meshRects.length; j++) {
    const a = meshRects[i], b = meshRects[j];
    const ar = overlap(a.r, b.r);
    if (ar > 0.1) {
      const bridge = a.c.bridge || b.c.bridge;
      console.log(`  #${i}(${a.c.position}) vs #${j}(${b.c.position}) area=${ar.toFixed(2)}${bridge ? ' (bridge pair — ok)' : ''}`);
      if (!bridge) bad++;
    }
  }
}
console.log(`containers: ${cs.length} (${cs.filter(c => c.stacked).length} stacked, ${cs.filter(c => c.bridge).length} bridges, ${cs.filter(c => c.power).length} power)`);

// 2. spawn / pickup / dressing points not inside container rects
const solid = rects.filter(({ c }) => !c.bridge);
const checkPts = (label, pts) => {
  console.log(`--- ${label} ---`);
  for (const [x, z] of pts) {
    const hit = solid.find(({ r }) => inRect(r, x, z, 0.2));
    if (hit) { console.log(`  INSIDE #${hit.i} ${hit.c.position}: (${x}, ${z})`); bad++; }
  }
};
checkPts('zombie spawnPoints', LAYOUT.zombies.spawnPoints);
checkPts('zombie spawnTables', LAYOUT.zombies.spawnTables.map(t => t.point));
checkPts('ammo pickups', LAYOUT.ammoPickups.points.map(p => [p.x, p.z]));
checkPts('fires', LAYOUT.fires.map(f => f.pos));
checkPts('burntCars', LAYOUT.burntCars.map(b => b.pos));
checkPts('containerStairs (low/high)', LAYOUT.containerStairs.flatMap(s => {
  // sample the stair run for collisions
  const pts = [];
  for (let t = 0.1; t < 1; t += 0.25) pts.push([s.x, s.z - s.len / 2 + s.len * t]);
  return pts;
}));

// 3. perimeter seal: walk the yard wall line, find gaps wider than 1.5 m
console.log('--- perimeter seal ---');
const seals = [
  { line: 'N', fixed: -64, axis: 'x', from: -36, to: 36 },
  { line: 'S', fixed: 4, axis: 'x', from: -36, to: 36 },
  { line: 'W', fixed: -36, axis: 'z', from: -64, to: 4 },
  { line: 'E', fixed: 36, axis: 'z', from: -64, to: 4 }
];
for (const s of seals) {
  const gaps = [];
  let g0 = null;
  for (let t = s.from; t <= s.to; t += 0.25) {
    const x = s.axis === 'x' ? t : s.fixed, z = s.axis === 'x' ? s.fixed : t;
    // the wall band: containers centered on the line cover ±1.4 (incl. pad)
    const band = rects.filter(({ r }) => x > r[0] - 0.01 && x < r[2] + 0.01 && z > r[1] - 1.4 && z < r[3] + 1.4);
    const gate = (s.line === 'N' || s.line === 'S') ? Math.abs(t) < 4.5 : (s.line === 'W' || s.line === 'E') ? t > -34 && t < -24 : false;
    const covered = band.length > 0 || gate;
    if (!covered && g0 === null) g0 = t;
    if (covered && g0 !== null) { if (t - g0 > 1.5) gaps.push([g0, t]); g0 = null; }
  }
  if (g0 !== null && s.to - g0 > 1.5) gaps.push([g0, s.to]);
  console.log(`  ${s.line}: ${gaps.length ? 'GAPS ' + JSON.stringify(gaps) : 'sealed (gates allowed)'}`);
  bad += gaps.length;
}

// 4. stairs vs container rects (touch ok, deep overlap bad)
console.log('--- stairs rects ---');
for (const s of LAYOUT.containerStairs) {
  const alongZ = s.rotY === 0 || s.rotY === Math.PI;
  const r = alongZ
    ? [s.x - s.w / 2, s.z - s.len / 2, s.x + s.w / 2, s.z + s.len / 2]
    : [s.x - s.len / 2, s.z - s.w / 2, s.x + s.len / 2, s.z + s.w / 2];
  const hits = solid.filter(({ r: cr }) => overlap(r, cr) > 0.4);
  console.log(`  stairs@(${s.x},${s.z}) rotY=${s.rotY.toFixed(2)} → ${hits.length ? 'overlaps ' + hits.map(h => `#${h.i}${h.c.position}`).join(', ') : 'clear'}`);
  bad += hits.length;
}

// 5. lanes passable: min corridor between rows sampled along each lane rect
console.log('--- nav walk vs container rects (lane centres clear) ---');
for (const w of LAYOUT.nav.walk) {
  const cx = (w.x0 + w.x1) / 2, cz = (w.z0 + w.z1) / 2;
  const hit = solid.find(({ r }) => inRect(r, cx, cz, 0.1));
  if (hit) { console.log(`  lane centre inside #${hit.i} ${hit.c.position}: rect [${w.x0},${w.z0},${w.x1},${w.z1}]`); bad++; }
}

console.log(bad === 0 ? '\nALL CHECKS PASSED' : `\n${bad} PROBLEM(S) FOUND`);
process.exit(bad === 0 ? 0 : 1);
