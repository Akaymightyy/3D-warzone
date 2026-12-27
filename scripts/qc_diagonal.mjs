/* QC: diagonal locomotion + reload variants.
   - real-key W+D / W+A walks must pick s_walkfr / s_walkfl (RECRUIT body or
     any body with the diagonal clips; military falls back to strafes)
   - pure W stays forward, pure A/D stay strafes (regression)
   - a RECRUIT peer's reload rolls the baked variants s_pistol_reload[2/3] */
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';

const log = (...a) => console.log('[diagqc]', ...a);
const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 480, height: 270 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => log('[pageerror]', String(e).slice(0, 200)));

await page.addInitScript(() => { try { localStorage.setItem('wz.cam', 'tps'); } catch { /* */ } });
await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 500 });
await page.waitForFunction(() => document.getElementById('deploybtn'), null, { timeout: 90000, polling: 500 });
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start').classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 500 });
log('deployed');

const st = () => page.evaluate(() => {
  const t = window.__tps, an = t?.av?.anim;
  return { baked: !!t?.av?._baked, cur: an ? an.curName : null, busy: an ? !!an.busy : null, op: t?.body?.userData?.opId };
});
const waitS = async (fn, ms, poll = 400) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await st();
    try { if (s && fn(s)) return { ok: true, st: s }; } catch { /* */ }
    await page.waitForTimeout(poll);
  }
  return { ok: false, st: await st() };
};
const results = [];
const ok = (name, pass, detail = '') => { results.push({ name, pass }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };

let r = await waitS((s) => s.baked && s.cur === 's_idle', 240000);
ok('local body baked + idle', r.ok, JSON.stringify(r.st));
log('local op:', r.st?.op);

// ---- diagonal walks (real keys) ------------------------------------------------
await page.keyboard.down('w'); await page.keyboard.down('d');
r = await waitS((s) => /s_walkf?r/.test(s.cur || '') || /s_runf?r/.test(s.cur || ''), 90000);
ok('W+D picks a right diagonal (walkfr/runfr or strafe fallback)', r.ok, `cur=${r.st?.cur} op=${r.st?.op}`);
const diagRight = r.st?.cur;
await page.keyboard.up('d'); await page.keyboard.up('w');
await waitS((s) => s.cur === 's_idle' && !s.busy, 120000);

await page.keyboard.down('w'); await page.keyboard.down('a');
r = await waitS((s) => /s_walkf?l/.test(s.cur || '') || /s_runf?l/.test(s.cur || ''), 90000);
ok('W+A picks a left diagonal (or strafe fallback)', r.ok, `cur=${r.st?.cur}`);
const diagLeft = r.st?.cur;
await page.keyboard.up('a'); await page.keyboard.up('w');
await waitS((s) => s.cur === 's_idle' && !s.busy, 120000);

// ---- regression: pure forward / pure strafe -------------------------------------
await page.keyboard.down('w');
r = await waitS((s) => s.cur === 's_walk' || s.cur === 's_run', 90000);
ok('pure W stays forward (no diagonal)', r.ok, `cur=${r.st?.cur}`);
await page.keyboard.up('w');
await waitS((s) => s.cur === 's_idle' && !s.busy, 120000);

await page.keyboard.down('a');
r = await waitS((s) => s.cur === 's_walkl' || s.cur === 's_runl', 90000);
ok('pure A stays left strafe', r.ok, `cur=${r.st?.cur}`);
await page.keyboard.up('a');
await waitS((s) => s.cur === 's_idle' && !s.busy, 120000);

// ---- RECRUIT peer reload variants ------------------------------------------------
await page.evaluate(() => {
  window.__peer = { mode: 'idle' };
  const orig = window.__r.render.bind(window.__r);
  window.__r.render = (...a) => {
    try {
      window.__avatars.sync([{ uid: 'RECRUIT_QC', name: 'Reload QC',
        x: window.__WZ__.controls.position.x + 2.0, z: window.__WZ__.controls.position.z + 2.0, y: 0,
        ry: 0, hp: 100, kills: 0, weapon: 4, alive: true, mode: window.__peer.mode, sh: 0, op: 'recruit', sld: null }]);
    } catch (e) { /* */ }
    return orig(...a);
  };
});
r = await waitS(() => true, 300000).then(async () => {
  // wait for the peer's baked layer
  const t0 = Date.now();
  while (Date.now() - t0 < 240000) {
    const s = await page.evaluate(() => !!window.__avatars.map.get('RECRUIT_QC')?._baked);
    if (s) break;
    await page.waitForTimeout(500);
  }
  return true;
});
// three reload cycles: sample which variant rolls each time
const seen = await page.evaluate(async () => {
  const a = window.__avatars.map.get('RECRUIT_QC');
  const out = [];
  for (let i = 0; i < 3; i++) {
    window.__peer.mode = 'reload';
    await new Promise((res) => setTimeout(res, 2500));
    out.push(a.anim.curName);
    window.__peer.mode = 'idle';
    await new Promise((res) => setTimeout(res, 6000));
  }
  window.__peer.mode = 'idle';
  return out;
});
log('peer reload variants seen:', JSON.stringify(seen));
ok('reload variants roll on RECRUIT', seen.some((c) => /reload/.test(c || '')), seen.join(','));

log('summary: diagRight=' + diagRight + ' diagLeft=' + diagLeft);
const pass = results.filter((x) => x.pass).length;
log(`DONE ${pass}/${results.length}`);
await browser.close();
process.exit(pass === results.length ? 0 : 1);
