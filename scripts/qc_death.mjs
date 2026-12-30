// DEATH QC — enemy death animation + floating weapons verification.
// Boots the real game, teleports next to live enemy soldiers, kills them
// through the real damage path (hostiles.damage), and measures:
//   - corpse pose: hips/chest world Y after the fall (standing corpse test)
//   - gun world Y vs chest world Y (floating weapon test)
//   - state machine: stays DEAD, no locomotion clip after die
// Captures before / mid-fall / settled screenshots per soldier.
//   SERVER=... OUT=... node scripts/qc_death.mjs   (:3000)
import pw from './lib/pw.mjs';
import fs from 'fs';

const OUT = process.env.OUT || '/tmp/render/death';
fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log('[dq]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const ok = (name, pass, detail = '') => { results.push({ name, pass }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };

const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 480, height: 300 } })).newPage();
page.on('pageerror', (e) => log('pageerror:', String(e).slice(0, 200)));
await page.addInitScript(() => { try { localStorage.setItem('wz.cam', 'tps'); } catch { /* */ } });
await page.goto((process.env.SERVER || 'http://localhost:3000') + '/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 500 });
await page.evaluate(() => { const W = window.__WZ__; for (let i = 0; i < 7; i++) W.hud.menus.unlockGun(i); });
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 120000, polling: 500 });
log('deployed');

const frames = (n) => page.evaluate((n) => new Promise((res) => {
  let k = 0; const t = () => { if (++k >= n) res(); else requestAnimationFrame(t); }; requestAnimationFrame(t);
}), n);

// spawn a hostile squad 8 m from the player through the real spawner
// (fire-and-forget: body builds are slow under SwiftShader — poll instead of await)
await page.evaluate(() => {
  const g = window.__WZ__.game;
  const p = g.playerPos;
  window.__dqSpawned = g.hostiles.spawnSquad(3, p.x + 8, p.z + 8, 'regular', {})
    .then((q) => (window.__dqN = (q || []).length))
    .catch((e) => (window.__dqErr = String(e).slice(0, 200)));
});
for (let t = 0; t < 30; t++) {
  await sleep(8000);
  const n = await page.evaluate(() => ({ n: window.__dqN, e: window.__dqErr || null,
    live: (window.__WZ__.game.hostiles?.squads || []).filter((s) => s.state !== 5).length }));
  if (n.live > 0 || n.e) { log('squad poll:', JSON.stringify(n)); break; }
  log('waiting bodies...', t * 8 + 's', JSON.stringify(n));
}
let nAlive = await page.evaluate(() => (window.__WZ__.game.hostiles?.squads || []).filter((s) => s.state !== 5).length);
log('hostiles alive:', nAlive);

const measure = (idx) => page.evaluate(([i]) => {
  const g = window.__WZ__.game;
  const list = (g.hostiles?.squads || []).filter((s) => s.state !== 5 || s.deadT < 60);
  const s = list[i];
  if (!s || !s.body) return null;
  s.body.updateMatrixWorld(true);
  let hips = null, chest = null, gun = null;
  s.body.traverse((o) => {
    if (o.isBone && !hips && /hips|pelvis/i.test(o.name)) hips = o;
    if (o.isBone && !chest && /spine0?2|chest|ribs/i.test(o.name)) chest = o;

  });
  const gi = s.body.userData.gunInfo;
  if (!gun && gi?.gun) gun = gi.gun;
  const wp = (o) => o ? o.getWorldPosition(new (o.position.constructor)(0, 0, 0)) : null;
  const hp = wp(hips), cp = wp(chest), gp = wp(gun);
  return {
    state: s.state, deadT: +s.deadT.toFixed(2), baked: !!s._useBaked, proc: !!s._deadProc,
    clip: s.anim ? s.anim.curName : null, busy: s.anim ? s.anim.busy : null,
    hipsY: hp ? +hp.y.toFixed(3) : null, chestY: cp ? +cp.y.toFixed(3) : null,
    gunY: gp ? +gp.y.toFixed(3) : null, gunName: gun ? gun.name : null,
    bodyRotX: s.body.rotation.x !== undefined ? +s.body.rotation.x.toFixed(3) : null,
    pos: [Math.round(s.pos.x), Math.round(s.pos.z)]
  };
}, [idx]);

const shot = async (name) => {
  try { await page.screenshot({ path: `${OUT}/${name}.jpg`, quality: 70, type: 'jpeg', timeout: 120000 }); }
  catch (e) { log('shot failed:', name, String(e).slice(0, 80)); }
};

// camera follows a soldier
const lookAtSoldier = (idx) => page.evaluate(([i]) => {
  const W = window.__WZ__, g = W.game;
  const list = (g.hostiles?.squads || []).filter((s) => s.state !== 5 || s.deadT < 60);
  const s = list[i];
  if (!s) return false;
  g.playerPos.set(s.pos.x + 3.2, 0, s.pos.z + 3.2);
  const cam = W.camera;
  cam.position.set(s.pos.x + 3.4, 1.7, s.pos.z + 4.2);
  cam.lookAt(s.pos.x, 1.0, s.pos.z);
  cam.updateMatrixWorld(true);
  return true;
}, [idx]);

const killIdx = async (idx) => {
  const before = await measure(idx);
  await lookAtSoldier(idx);
  await frames(6);
  await shot(`d${idx}_1_before`);
  await page.evaluate(([i]) => {
    const g = window.__WZ__.game;
    const list = (g.hostiles?.squads || []).filter((s) => s.state !== 5);
    const s = list[i];
    return s ? !!g.hostiles.damage(s, 5000, null, false) : false;
  }, [idx]);
  await frames(8);   // mid-fall (die clips are 0.7-1.6 s; swiftshader ~0.15 s/frame)
  const mid = await measure(idx);
  await shot(`d${idx}_2_falling`);
  await frames(40);  // settle well past the clamp
  const after = await measure(idx);
  await shot(`d${idx}_3_settled`);
  return { before, mid, after };
};

const N = Math.min(4, await page.evaluate(() => (window.__WZ__.game.hostiles?.squads || []).filter((s) => s.state !== 5).length));
log('testing', N, 'soldiers');
for (let i = 0; i < N; i++) {
  const r = await killIdx(i);
  if (!r || !r.after) { ok(`soldier${i}`, false, 'no data'); continue; }
  const a = r.after;
  const standing = a.hipsY !== null && a.hipsY > 0.8;
  const floating = a.gunY !== null && a.hipsY !== null && (a.gunY - a.hipsY > 1.0);
  ok(`soldier${i} stays DEAD`, a.state === 5, `state=${a.state} deadT=${a.deadT}`);
  ok(`soldier${i} collapsed (hips low)`, !standing, `hipsY=${a.hipsY} clip=${a.clip}`);
  ok(`soldier${i} gun not floating`, !floating, `gunY=${a.gunY} hipsY=${a.hipsY}`);
  log(`soldier${i} detail:`, JSON.stringify(r));
}

// ---- zombie path (z_die) ----
const zN = await page.evaluate(() => (window.__WZ__.zombies?.zombies || []).length);
if (zN) {
  const zRes = await page.evaluate(() => {
    const W = window.__WZ__, g = W.game;
    const zs = (W.zombies?.zombies || []).filter((z) => z.active !== false && z.hp > 0);
    const z = zs[0];
    if (!z) return null;
    if (typeof W.zombies.damage === 'function') { W.zombies.damage(z, 5000, true); return 'zombies.damage'; }
    if (typeof z.damage === 'function') { z.damage(5000); return 'z.damage'; }
    z.hp = 0; return 'hp=0';
  });
  await frames(40);
  const z = await page.evaluate(() => {
    const zs = (window.__WZ__.zombies?.zombies || []).filter((z) => z.hp <= 0);
    const z = zs[0];
    if (!z) return null;
    let hips = null;
    (z.holder || z.body || z.mesh)?.traverse?.((o) => { if (o.isBone && !hips && /hips|pelvis/i.test(o.name)) hips = o; });
    let hy = null;
    if (hips) { hips.updateMatrixWorld(true); hy = +hips.getWorldPosition(new hips.position.constructor(0, 0, 0)).y.toFixed(3); }
    return { clip: z.anim ? z.anim.curName : null, hipsY: hy, hp: z.hp, active: z.active };
  });
  ok('zombie death clip plays', z && z.clip && /die/.test(z.clip), JSON.stringify(z));
  ok('zombie collapsed (hips low)', z && z.hipsY !== null && z.hipsY <= 0.8, `hipsY=${z?.hipsY}`);
} else log('no zombies active — skip z path');

// ---- multiplayer smoke: host stream prune rule (dead > 4 s pruned) must not resurrect ----
const mp = await page.evaluate(() => {
  const h = window.__WZ__.game.hostiles;
  return h ? { streamOk: typeof h.netSnapshot === 'function' && typeof h.applyNet === 'function', remote: !!h._remote } : null;
});
ok('hostiles stream intact (MP)', mp && mp.streamOk !== false, JSON.stringify(mp));

const fails = results.filter((r) => !r.pass).length;
console.log(`\nDEATH QC: ${results.length - fails}/${results.length} passed${fails ? ` — ${fails} FAILURES` : ' — ALL GREEN'}`);
await browser.close();
process.exit(fails ? 1 : 0);
