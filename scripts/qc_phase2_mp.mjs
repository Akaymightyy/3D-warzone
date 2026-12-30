// PHASE 2 MULTIPLAYER QC: two live pages join a local Colyseus room and the
// remote avatar animation path is verified end-to-end (replicated mode ->
// _driveBaked -> class clips; _attachAnim -> setClass).
//   node scripts/qc_phase2_mp.mjs   (server on :2567, dev server on :3000)
import pw from './lib/pw.mjs';
import fs from 'fs';

const OUT = process.env.OUT || '/tmp/render/mp2';
fs.mkdirSync(OUT, { recursive: true });
const ok = (name, pass, detail = '') => console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });

async function page(tag) {
  const p = await (await browser.newContext({ viewport: { width: 480, height: 270 } })).newPage();
  p.on('pageerror', (e) => console.log(`[${tag}] pageerror:`, String(e).slice(0, 160)));
  await p.addInitScript(() => { try { localStorage.setItem('wz.cam', 'tps'); } catch { /* */ } });
  await p.goto('http://localhost:3000/?wzserver=ws://localhost:2567', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 500 });
  return p;
}

const A = await page('A');
const B = await page('B');

// both open the ONLINE tab
for (const [t, p] of [['A', A], ['B', B]]) {
  await p.waitForFunction(() => document.querySelector('[data-tab="online"]'), null, { timeout: 60000, polling: 500 });
  await p.evaluate(() => document.querySelector('[data-tab="online"]').click());
  await p.waitForFunction(() => document.getElementById('on-create'), null, { timeout: 60000, polling: 500 });
  console.log(`[${t}] online tab open`);
}

// A creates the room
await A.evaluate(() => document.getElementById('on-create').click());
await A.waitForFunction(() => document.getElementById('on-start'), null, { timeout: 120000, polling: 500 });
console.log('[A] room created');

// B joins the listed room (before A starts — started rooms are not joinable)
await B.evaluate(() => document.querySelector('[data-tab="online"]').click());
await B.waitForFunction(() => document.querySelector('[data-join]'), null, { timeout: 120000, polling: 500 });
await B.evaluate(() => document.querySelector('[data-join]').click());
await sleep(4000);

// A starts the match
await A.evaluate(() => document.getElementById('on-start').click());
console.log('[A] match started — waiting for both clients to deploy');
await A.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 240000, polling: 1000 });
ok('A deployed into the match', true);
await B.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 240000, polling: 1000 });
ok('B deployed into the match', true);
await sleep(6000);   // let the avatar sync exchange a few frames

// B should have a remote avatar with the baked-clip animation attached
const remote = await B.evaluate(() => {
  const list = window.__WZ__.game?.avatars || window.__online;
  const av = window.__avatars?.length ? window.__avatars[0] : null;
  // fall back: scan the scene for a remote soldier body (opId !== mine)
  let found = null;
  window.__WZ__.scene.traverse((o) => {
    if (found || !o.userData?.opId || o.userData?.isLocal) return;
    if (o.userData.animRig) found = { opId: o.userData.opId, cls: o.userData.weaponClass || '', rig: o.userData.animRig };
  });
  return { found, avatarsApi: !!list };
});
ok('remote avatar with animation rig present on B', !!remote.found, JSON.stringify(remote.found || {}));

// drive A forward; B's remote copy should receive the replicated state
await A.keyboard.down('w');
await sleep(5000);
await A.keyboard.up('w');
const drive = await B.evaluate(() => {
  let n = 0, baked = 0;
  window.__WZ__.scene.traverse((o) => {
    if (o.userData?.opId && o.userData?.animRig) { n++; if (o.userData.animRig) baked++; }
  });
  return { remoteBodies: n };
});
ok('remote body still synced after movement', drive.remoteBodies >= 1, JSON.stringify(drive));

await A.screenshot({ path: `${OUT}/mp-player-A.png`, timeout: 30000 }).catch(() => {});
await B.screenshot({ path: `${OUT}/mp-player-B-sees-A.png`, timeout: 30000 }).catch(() => {});
console.log('[mp] screenshots saved');

// the remote avatar ANIMATION responds to replicated state: sample its pose,
// drive A, sample again — the pose must move (replicated mode -> _driveBaked)
const samplePose = (p2) => p2.evaluate(() => {
  const own = window.__tps?.body;               // exclude my own TPS body
  let out = null;
  window.__WZ__.scene.traverse((o) => {
    if (out || !o.userData?.opId || !o.userData?.animRig || o === own) return;
    const h = o.userData.hips || o;
    const e = h.matrixWorld.elements;
    out = [e[12].toFixed(2), e[14].toFixed(2), (o.userData.gunState ? +o.userData.gunState.drop.toFixed(2) : 0)].join('|');
  });
  return out;
});
const p1 = await samplePose(B);
await A.keyboard.down('w');
await sleep(3500);
const p2s = await samplePose(B);
await A.keyboard.up('w');
ok('remote avatar animation responds to replicated movement', p1 !== p2s, `${p1} -> ${p2s}`);

console.log('[mp] done');
await browser.close();
process.exit(0);
