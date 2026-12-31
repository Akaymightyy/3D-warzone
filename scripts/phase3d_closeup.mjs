// PHASE 3D close-ups v2: single drive loop (sync + scripted movement in ONE
// rAF), non-fatal screenshots. Tight-framed evidence for the money states.
//   OUT=/tmp/render/p3d node scripts/phase3d_closeup.mjs
import pw from './lib/pw.mjs';
import fs from 'fs';

const OUT = process.env.OUT || '/tmp/render/p3d';
fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log('[p3c]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage'] });
const page = await (await browser.newContext({ viewport: { width: 400, height: 300 } })).newPage();
page.on('pageerror', (e) => log('pageerror:', String(e).slice(0, 160)));
await page.addInitScript(() => {
  try {
    localStorage.setItem('wz.cam', 'tps');
    localStorage.setItem('wz.operators.v1', JSON.stringify({ owned: ['recruit', 'trooper', 'frank', 'military', 'scifi', 'robot', 'business'], equipped: 'military' }));
    localStorage.setItem('wz.soldiers.v1', JSON.stringify({ owned: ['assault'], equipped: 'assault' }));
  } catch { /* */ }
});
let booted = false;
for (let attempt = 1; attempt <= 3 && !booted; attempt++) {
  try {
    await page.goto((process.env.SERVER || 'http://localhost:3000') + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 150000, polling: 500 });
    booted = true;
  } catch (e) { log('boot', attempt, 'failed'); }
}
if (!booted) process.exit(9);
await page.evaluate(() => { const W = window.__WZ__; for (let i = 0; i < 5; i++) W.hud.menus.unlockGun(i); });
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 300000, polling: 500 });
log('deployed');

// three-avatar row, CLOSE: frank(M9) military(RPG) scifi(M9), 1.8 m spacing
await page.evaluate(() => {
  const W = window.__WZ__, g = W.game;
  const sp = g.playerPos.clone();
  const yaw = W.controls.yaw;
  const fwd = new W.THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new W.THREE.Vector3(fwd.z, 0, -fwd.x);
  const base = sp.clone().addScaledVector(fwd, 3.2);
  const RIGS = ['frank', 'military', 'scifi'];
  const WPN = { frank: 4, military: 3, scifi: 4 };
  const mk = (i) => ({
    uid: 'p3c-' + i, name: RIGS[i].toUpperCase(), op: RIGS[i],
    x: base.x + right.x * (i - 1) * 1.8, y: sp.y, z: base.z + right.z * (i - 1) * 1.8,
    ry: yaw, weapon: WPN[RIGS[i]], mode: 'idle', hp: 100, alive: true, wave: 1, kills: 0
  });
  window.__p3c = { recs: [0, 1, 2].map(mk), base, fwd, right, yaw, RIGS, dt: 0, last: performance.now(), script: null };
  window.__p3c.drive = (tNow) => {
    const P = window.__p3c;
    P.dt = Math.min(0.1, (tNow - P.last) / 1000); P.last = tNow;
    if (P.script === 'walk') {
      for (const r of P.recs) { if (r.alive !== false && r.mode !== 'crouch' && r.mode !== 'reload') r.mode = 'walk'; r.x += P.fwd.x * 1.5 * P.dt; r.z += P.fwd.z * 1.5 * P.dt; }
    }
    window.__avatars.sync(P.recs);
    requestAnimationFrame(P.drive);
  };
  requestAnimationFrame(window.__p3c.drive);
});
await page.waitForFunction(() => [...window.__avatars.map.values()].filter((a) => a.body && a.body.userData.animRig).length >= 3, null, { timeout: 300000, polling: 500 });
log('3 avatar bodies built');
const setRec = (op, patch) => page.evaluate(({ op, patch }) => { Object.assign(window.__p3c.recs.find((r) => r.op === op), patch); }, { op, patch });
const setScript = (s) => page.evaluate((s) => { window.__p3c.script = s; }, s);
const focus = (i) => page.evaluate((i) => {
  const P = window.__p3c, g = window.__WZ__.game, c = window.__WZ__.controls;
  const r = P.recs[i];
  g.playerPos.set(r.x + P.fwd.x * 1.7, r.y, r.z + P.fwd.z * 1.7);
  c.yaw = P.yaw; c.pitch = 0.02;
}, i);
const rowState = () => page.evaluate(() => {
  const out = {};
  for (const a of window.__avatars.map.values()) out[a.data.op] = { cur: a.anim?.curName, cls: a.anim?.cls || '' };
  return out;
});
const shot = async (name) => {
  try { await page.screenshot({ path: `${OUT}/${name}.png`, timeout: 26000 }); log(name, JSON.stringify(await rowState())); }
  catch (e) { log(name, 'SKIP', String(e).slice(0, 60)); }
};

// 1) armed pistol walk (the newly baked s_pistol_walk) — frank
await setScript('walk'); await sleep(1600);
await setScript(null); await focus(0); await sleep(700);
await shot('c-frank-pistol-walk');

// 2) pistol reload variants — frank + scifi, tight frames
for (const rig of ['frank', 'scifi']) {
  const idx = { frank: 0, scifi: 2 }[rig];
  let got = false;
  for (let i = 0; i < 6 && !got; i++) {
    await setRec(rig, { mode: 'idle' }); await sleep(700);
    await setRec(rig, { mode: 'reload' }); await sleep(900);
    const st = await rowState();
    if (/reload[23]/.test(st[rig].cur)) {
      await focus(idx); await sleep(500);
      await shot(`c-${rig}-${st[rig].cur.replace('s_pistol_', '')}`);
      got = true;
    }
    await sleep(1500);
  }
  if (!got) { await focus(idx); await sleep(400); await shot(`c-${rig}-reload-base`); }
}
await setRec('frank', { mode: 'idle' }); await setRec('scifi', { mode: 'idle' }); await sleep(1200);

// 3) RPG kneel grip — military, both hands on the launcher
await setRec('military', { mode: 'crouch' }); await sleep(2200);
await focus(1); await sleep(700);
await shot('c-military-rpg-kneel');
const contact = await page.evaluate(() => {
  const V = window.__WZ__.THREE.Vector3;
  const a = [...window.__avatars.map.values()].find((a) => a.data.op === 'military');
  const b = a.body; b.updateMatrixWorld(true);
  const gun = b.userData.gunInfo?.gun;
  const hands = {};
  b.traverse((o) => {
    if (!o.isBone) return;
    const c = o.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!hands.R && /^rhand/.test(c)) hands.R = o;
    if (!hands.L && /^lhand/.test(c)) hands.L = o;
  });
  const gp = gun?.getWorldPosition(new V());
  const d = (bn) => bn && gp ? +bn.getWorldPosition(new V()).distanceTo(gp).toFixed(2) : null;
  return { L: d(hands.L), R: d(hands.R) };
});
log('military kneel hand-launcher distance:', JSON.stringify(contact));

// 4) death — weapon frozen to the hand, tight frames per rig
await page.evaluate(() => { for (const r of window.__p3c.recs) { r.alive = false; r.mode = 'idle'; } });
await sleep(2800);
log('death picks:', JSON.stringify(await rowState()));
for (const [op, idx] of [['frank', 0], ['military', 1], ['scifi', 2]]) {
  await focus(idx); await sleep(600);
  await shot(`c-${op}-death`);
}
const deathCheck = await page.evaluate(() => {
  const out = {};
  for (const a of window.__avatars.map.values()) {
    const gun = a.body?.userData.gunInfo?.gun;
    out[a.data.op] = { down: !!a._down, cur: a.anim?.curName, gunParentIsBone: !!(gun && gun.parent && gun.parent.isBone), gunThere: !!gun };
  }
  return out;
});
log('death check:', JSON.stringify(deathCheck));

// 5) recovery
await page.evaluate(() => { for (const r of window.__p3c.recs) { r.alive = true; r.mode = 'idle'; } });
await sleep(1800); await focus(1); await sleep(500);
await shot('c-recovery');
await browser.close();
console.log('[p3c] close-ups done →', OUT);
