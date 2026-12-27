/* STAGE A in-game verification probe 2/2: LIVE game (port 3000).
   - deploy with the M9 pistol: draw one-shot -> s_pistol_idle
   - keyboard walk (5.4 m/s = run band): pistol RUN falls back to shared s_run
     (correct — the pistol-run clip is a later approved Stage A item)
   - synced PEER at 1.5 m/s (walk band) with pistol: plays the NEW s_pistol_walk
   - peer idle: s_pistol_idle
   - rifle regression: swap to slot 1, shared clips still play
   Screenshots: download/qc_ingame_pistol_walk*.jpg */
import pw from './lib/pw.mjs';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const log = (...a) => console.log('[ingame9]', ...a);
const results = [];
const ok = (name, pass, detail = '') => { results.push({ name, pass }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };

const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 480, height: 270 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => log('[pageerror]', String(e).slice(0, 200)));

await page.addInitScript(() => {
  try {
    localStorage.setItem('wz.cam', 'tps');
    localStorage.setItem('wz_menu_v1', JSON.stringify({ weapon: 4, guns: [0, 1, 2, 3, 4], sound: true, quality: 0 }));
  } catch { /* */ }
});
await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 500 });
await page.waitForFunction(() => document.getElementById('deploybtn'), null, { timeout: 90000, polling: 500 });
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start').classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 500 });
log('deployed with pistol');

const st = () => page.evaluate(() => {
  const t = window.__tps, an = t?.av?.anim;
  return {
    baked: !!t?.av?._baked, cur: an ? an.curName : null, busy: an ? !!an.busy : null,
    op: t?.body?.userData?.opId, cls: t?.body?.userData?.weaponClass
  };
});
const peerSt = () => page.evaluate(() => {
  const a = window.__avatars?.map?.get('PWALK_QC');
  const an = a?.anim;
  return { exists: !!a, baked: !!a?._baked, cur: an ? an.curName : null, busy: an ? !!an.busy : null, cls: a?.body?.userData?.weaponClass ?? null, op: a?.opId ?? null };
});
const waitS = async (fn, ms, poll = 500, get = st) => {
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < ms) {
    last = await get();
    try { if (last && fn(last)) return { ok: true, st: last }; } catch { /* */ }
    await page.waitForTimeout(poll);
  }
  return { ok: false, st: last };
};

let r = await waitS((s) => s.baked, 420000);
ok('local body baked (pistol equipped)', r.ok, JSON.stringify(r.st));
ok('body weaponClass is pistol', r.st?.cls === 'pistol', r.st?.cls);
r = await waitS((s) => !s.busy && s.cur === 's_pistol_idle', 420000);
ok('draw one-shot drains -> s_pistol_idle', r.ok, `cur=${r.st?.cur} busy=${r.st?.busy}`);

// keyboard walk = 5.4 m/s = run band: pistol run falls back to shared s_run
await page.keyboard.down('w');
r = await waitS((s) => s.cur === 's_run' && !s.busy, 240000);
ok('keyboard walk (run band): pistol falls back to shared s_run (pistol-run clip is a later approved item)', r.ok, `cur=${r.st?.cur}`);
if (r.ok) { try { await page.screenshot({ path: path.join(root, 'download', 'qc_ingame_pistol_run_band.jpg'), timeout: 90000 }); } catch (e) { log('screenshot skipped (slow renderer)'); } }
await page.keyboard.up('w');

// PEER walking at 1.5 m/s with pistol -> the NEW clip on the real netcode path
await page.evaluate(() => {
  const t0 = { x: window.__WZ__.controls.position.x + 2.0, z: window.__WZ__.controls.position.z + 2.0 };
  window.__pw = { t: 0, x: t0.x, z: t0.z };
  const orig = window.__r.render.bind(window.__r);
  window.__r.render = (...a) => {
    try {
      window.__pw.t++;
      window.__pw.x += 0.075;                    // 1.5 m/s at the clamped dt (0.05)
      window.__avatars.sync([{ uid: 'PWALK_QC', name: 'PistolWalk QC',
        x: window.__pw.x, z: window.__pw.z, y: 0,
        ry: -Math.PI / 2, hp: 100, kills: 0, weapon: 4, alive: true, mode: 'walk', sh: 0, op: 'recruit', sld: null }]);
    } catch (e) { /* */ }
    return orig(...a);
  };
});
r = await waitS((s) => s.baked && s.cls === 'pistol', 420000, 500, peerSt);
ok('peer (recruit, pistol) baked with pistol class', r.ok, JSON.stringify(r.st));
r = await waitS((s) => s.cur === 's_pistol_walk' && !s.busy, 420000, 500, peerSt);
ok('PEER WALK at 1.5 m/s plays the NEW s_pistol_walk (Stage A deliverable)', r.ok, `cur=${r.st?.cur}`);
if (r.ok) { try { await page.screenshot({ path: path.join(root, 'download', 'qc_ingame_pistol_walk_peer.jpg'), timeout: 90000 }); } catch (e) { log('screenshot skipped (slow renderer)'); } }

// peer stops -> pistol idle
await page.evaluate(() => { const orig = window.__pw.x; window.__pw.x = orig; window.__pwHold = true; });
r = await waitS((s) => s.cur === 's_pistol_idle' && !s.busy, 240000, 500, peerSt);
ok('peer idle -> s_pistol_idle', r.ok, `cur=${r.st?.cur}`);

// rifle regression on the local body
await page.keyboard.press('1');
r = await waitS((s) => s.cls === 'rifle' && !s.busy, 420000);
ok('swap to rifle: class falls back to rifle', r.ok, JSON.stringify({ cls: r.st?.cls, cur: r.st?.cur }));
await page.keyboard.down('w');
r = await waitS((s) => s.cur === 's_walk' || s.cur === 's_run', 240000);
ok('rifle movement still uses shared clips (no regression)', r.ok, `cur=${r.st?.cur}`);
await page.keyboard.up('w');

await browser.close();
const pass = results.filter((x) => x.pass).length;
console.log(`DONE ${pass}/${results.length}`);
process.exit(pass === results.length ? 0 : 1);
