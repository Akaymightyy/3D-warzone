/* STAGE A in-game verification (peer part): LIVE game (port 3000).
   A synced PEER (recruit body, M9 pistol) walking at 1.5 m/s on the real
   avatars.js netcode path must play the NEW s_pistol_walk; stopping must
   return to s_pistol_idle. */
import pw from './lib/pw.mjs';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const log = (...a) => console.log('[peer9]', ...a);
const results = [];
const ok = (name, pass, detail = '') => { results.push({ name, pass }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };

const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 320, height: 180 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => log('[pageerror]', String(e).slice(0, 200)));

await page.addInitScript(() => {
  try { localStorage.setItem('wz.cam', 'tps'); localStorage.setItem('wz_menu_v1', JSON.stringify({ weapon: 0, sound: true, quality: 0 })); } catch { /* */ }
});
await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 500 });
await page.waitForFunction(() => document.getElementById('deploybtn'), null, { timeout: 90000, polling: 500 });
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start').classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 500 });
log('deployed');

const peerSt = () => page.evaluate(() => {
  const a = window.__avatars?.map?.get('PWALK_QC');
  const an = a?.anim;
  return { exists: !!a, baked: !!a?._baked, cur: an ? an.curName : null, busy: an ? !!an.busy : null, cls: a?.body?.userData?.weaponClass ?? null, op: a?.body?.userData?.opId ?? null };
});
const waitP = async (fn, ms, poll = 500) => {
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < ms) {
    last = await peerSt();
    try { if (last && fn(last)) return { ok: true, st: last }; } catch { /* */ }
    await page.waitForTimeout(poll);
  }
  return { ok: false, st: last };
};

// inject the walking peer (advance x at 1.5 m/s per clamped dt)
await page.evaluate(() => {
  const c = window.__WZ__.controls.position;
  window.__pw = { x: c.x + 2.0, z: c.z + 2.0, moving: true };
  const orig = window.__r.render.bind(window.__r);
  window.__r.render = (...a) => {
    try {
      if (window.__pw.moving) window.__pw.x += 0.075;   // 1.5 m/s at the clamped dt (0.05)
      window.__avatars.sync([{ uid: 'PWALK_QC', name: 'PistolWalk QC',
        x: window.__pw.x, z: window.__pw.z, y: 0,
        ry: -Math.PI / 2, hp: 100, kills: 0, weapon: 4, alive: true, mode: window.__pw.moving ? 'walk' : 'idle', sh: 0, op: 'recruit', sld: null }]);
    } catch (e) { /* */ }
    return orig(...a);
  };
});
log('peer injected (recruit, pistol, walking +X at 1.5 m/s)');

let r = await waitP((s) => s.baked && s.cls === 'pistol', 420000);
ok('peer (recruit, pistol) baked with pistol class', r.ok, JSON.stringify(r.st));
r = await waitP((s) => s.cur === 's_pistol_walk' && !s.busy, 420000);
ok('PEER WALK at 1.5 m/s plays the NEW s_pistol_walk (Stage A deliverable)', r.ok, `cur=${r.st?.cur}`);
try { await page.screenshot({ path: path.join(root, 'download', 'qc_ingame_pistol_walk_peer.jpg'), timeout: 60000 }); } catch (e) { log('screenshot skipped (slow renderer)'); }

// stop the peer -> pistol idle
await page.evaluate(() => { window.__pw.moving = false; });
r = await waitP((s) => s.cur === 's_pistol_idle' && !s.busy, 300000);
ok('peer stop -> s_pistol_idle', r.ok, `cur=${r.st?.cur}`);

await browser.close();
const pass = results.filter((x) => x.pass).length;
console.log(`DONE ${pass}/${results.length}`);
process.exit(pass === results.length ? 0 : 1);
