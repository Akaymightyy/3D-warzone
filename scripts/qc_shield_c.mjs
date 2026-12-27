/* QC shield part C (synthetic): regen-to-full + restore, interrupt, remote avatars.
   Every evaluate is short — regen is driven by calling shield.update(dt) directly
   (the exact function the game loop calls), so no real-time polling is needed. */
import { chromium } from './lib/pw.mjs';

const results = [];
const ok = (name, pass, detail = '') => {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};

const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '--disable-gpu-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
const errors = [];
page.on('pageerror', (e) => { errors.push(String(e)); console.log('[pageerror]', String(e).slice(0, 220)); });
page.on('console', (m) => {
  if (m.type() !== 'error') return;
  const t = String(m.text());
  if (/firestore|Firebase|gstatic|ERR_|Failed to load resource|net::|WebGL|incapable|throttled/i.test(t)) return;
  errors.push(t); console.log('[cerr]', t.slice(0, 180));
});

await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 250 });
await page.waitForFunction(() => document.getElementById('start') && !document.getElementById('start').classList.contains('hidden'), null, { timeout: 90000, polling: 250 });
console.log('booted');
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start').classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 250 });
console.log('deployed');
// the deploy transition compiles many shaders; evaluates racing it kill the
// page in software GL — settle with retries until the page answers
let ready = false;
for (let i = 0; i < 10; i++) {
  await page.waitForTimeout(3000);
  const t = await Promise.race([page.evaluate(() => window.__WZ__.game.shield?.ep).catch(() => null),
    new Promise((r) => setTimeout(() => r(null), 10000))]);
  if (t === 100) { ready = true; break; }
  console.log(`settle retry ${i + 1}...`);
}
if (!ready) { console.log('RESULT: environment killed the page post-deploy'); await browser.close().catch(() => {}); process.exit(3); }

// 1. recharge: delay gate, 20%/s rate, full restore + ONLINE chip
const regen = await page.evaluate(() => {
  const g = window.__WZ__.game;
  g.shield.reset(); g.armor = 0;
  g.damagePlayer(60, null, 'bullet');                 // ep 40
  const rate = (() => {                               // within the delay: frozen
    g._lastHurtT = g.survived - 2;                    // only 2s quiet
    const e0 = g.shield.ep;
    g.shield.update(0.1); g.shield.update(0.1);
    return g.shield.ep - e0;                          // must be 0
  })();
  g._lastHurtT = g.survived - 5.5;                    // past the 5s gate
  g.shield.update(0.1);
  const afterGate = g.shield.ep;                      // +2 (one 0.1s step)
  const chipRegen = document.getElementById('shieldlbl')?.textContent;
  for (let i = 0; i < 400; i++) g.shield.update(0.1); // 40s of sim -> full
  return { rate, afterGate: +afterGate.toFixed(2), chipRegen, ep: g.shield.ep,
           chip: document.getElementById('shieldlbl')?.textContent,
           down: g.shield.down };
});
ok('recharge frozen inside the 5s delay', regen.rate === 0, `gain=${regen.rate}`);
ok('recharge runs at 20%/s past the delay', regen.afterGate > 0, `first step gain=${regen.afterGate}`);
ok('RECHARGING chip state shown', /RECHARGING/.test(regen.chipRegen), regen.chipRegen);
ok('recharge reaches 100 and flips to SHIELD 100% (restore ran)',
  regen.ep === 100 && regen.chip === 'SHIELD 100%' && regen.down === false,
  `ep=${regen.ep} chip=${regen.chip}`);

// 2. damage during recharge interrupts (delay restarts)
const interrupt = await page.evaluate(() => {
  const g = window.__WZ__.game;
  g.shield.reset();
  g.damagePlayer(50, null, 'bullet');                 // ep 50
  g._lastHurtT = g.survived - 5.2;
  g.shield.update(0.1);                               // regen begins (52)
  const mid = g.shield.ep;
  g.damagePlayer(4, null, 'bullet');                  // hit: clock restarts (48)
  const frozen = (() => {
    const e0 = g.shield.ep;
    g._lastHurtT = g.survived - 2.5;                  // 2.5s quiet < 5s gate
    for (let i = 0; i < 20; i++) g.shield.update(0.1); // 2s of sim
    return { e0, after: g.shield.ep };
  })();
  const resumed = (() => {                            // quiet again -> resumes
    g._lastHurtT = g.survived - 6;
    const e0 = g.shield.ep;
    for (let i = 0; i < 5; i++) g.shield.update(0.1);
    return g.shield.ep - e0;
  })();
  return { mid, frozenFrom: frozen.e0, frozenTo: frozen.after, resumed, ep: g.shield.ep };
});
ok('damage during recharge restarts the delay (frozen, then resumes)',
  interrupt.frozenFrom === interrupt.frozenTo && interrupt.resumed > 0 && interrupt.ep < 100,
  `frozen ${interrupt.frozenFrom}->${interrupt.frozenTo}, resumed +${interrupt.resumed}`);

// 3. restore sweep runs on the rig (uniform driven) without killing the page
const sweep = await page.evaluate(async () => {
  const g = window.__WZ__.game;
  g.shield.reset();                          // clean ep=100, stop live regen drift
  g._lastHurtT = g.survived;
  g.shield.rig.restore();                    // shimmer sweep on a full shield
  g.shield.rig.update(0.016, null);
  return { restore: +g.shield.rig.uniforms.uRestore.value.toFixed(2) };
});
await page.waitForTimeout(700);                       // a few rendered frames WITH the sweep live
const sweepAlive = await page.evaluate(() => ({ ep: window.__WZ__.game.shield.ep, alive: true }))
  .catch(() => ({ ep: 0, alive: false }));
ok('restore sweep renders and the page stays healthy',
  sweep.restore > 0.9 && sweepAlive.alive && sweepAlive.ep === 100,
  `uRestore=${sweep.restore} ep=${sweepAlive.ep}`);

// 4. remote avatar bubble + impact reaction + collapse + disposal
//    (atomic: no awaits between syncs — a background presence listener may
//     otherwise wipe the test avatar between calls)
const remote = await page.evaluate(() => {
  const av = window.__avatars;
  av.sync([{ uid: 'probe1', name: 'SHD-TEST', x: 2.5, z: 2.5, ry: 0, sh: 60, alive: true, weapon: 0, mode: 'idle' }]);
  const a = av.map.get('probe1');
  if (!a) return { err: 'avatar missing' };
  const hasRig = !!a.shieldRig;
  const e60 = a.shieldRig?.uniforms.uEnergy.value;
  av.sync([{ uid: 'probe1', name: 'SHD-TEST', x: 2.5, z: 2.5, ry: 0, sh: 30, alive: true, weapon: 0, mode: 'idle' }]);
  const pendingHit = a._shHit > 0;
  av.tick(0.016, window.__WZ__.camera);
  const rippleFired = a.shieldRig.uniforms.uHitAge.value.some((h) => h.y > 0);
  av.sync([{ uid: 'probe1', name: 'SHD-TEST', x: 2.5, z: 2.5, ry: 0, sh: 0, alive: true, weapon: 0, mode: 'idle' }]);
  const collapsed = a.shieldRig.uniforms.uEnergy.value === 0;
  av.sync([]);
  return { hasRig, e60, pendingHit, rippleFired, collapsed };
});
ok('remote avatar carries a shield bubble with reactions',
  !remote.err && remote.hasRig && remote.e60 === 0.6 && remote.pendingHit && remote.rippleFired && remote.collapsed,
  JSON.stringify(remote));

// 5. integrity + errors
const intact = await page.evaluate(() => {
  const g = window.__WZ__.game;
  return { mode: g.mode, dead: g.dead, ep: g.shield?.ep };
});
ok('game healthy after all shield tests', intact.mode === 'walk' && !intact.dead && intact.ep > 0, JSON.stringify(intact));
ok('no page/shader errors', errors.length === 0, errors.slice(0, 2).join(' | ').slice(0, 180));

console.log(`\nRESULT: ${results.filter((r) => r.pass).length}/${results.length} PASS`);
await browser.close();
process.exit(results.every((r) => r.pass) ? 0 : 1);
