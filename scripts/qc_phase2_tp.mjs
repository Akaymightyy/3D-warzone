// PHASE 2 QC: weapon-class full-body clips on the LIVE third-person body.
// Switches through the arsenal and asserts the baked class clips resolve
// (s_pistol_* / s_rpg_* / s_shotgun_*), captures TP screenshots per weapon,
// and records one pistol walk + switch sequence.
//   SERVER=... OUT=... [REC=1] node scripts/qc_phase2_tp.mjs
import pw from './lib/pw.mjs';
import fs from 'fs';

const OUT = process.env.OUT || '/tmp/render/tp2';
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const ok = (name, pass, detail = '') => { results.push({ name, pass }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };

const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const page = await (await browser.newContext({
  viewport: { width: 560, height: 360 },
  ...(process.env.REC === '1' ? { recordVideo: { dir: OUT + '-video', size: { width: 560, height: 360 } } } : {})
})).newPage();
page.on('pageerror', (e) => console.log('[p2] pageerror:', String(e).slice(0, 200)));
await page.addInitScript(() => { try { localStorage.setItem('wz.cam', 'tps'); } catch { /* */ } });
await page.goto((process.env.SERVER || 'http://localhost:3000') + '/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 500 });
await page.evaluate(() => { const W = window.__WZ__; for (let i = 0; i < 7; i++) W.hud.menus.unlockGun(i); });
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 120000, polling: 500 });
console.log('[p2] deployed (TPS cam)');
await page.evaluate(() => { window.__WZ__.game.gunOwned = () => true; });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const settle = () => page.evaluate(() => new Promise((res) => {
  let k = 0; const t = () => { if (++k >= 5) res(); else requestAnimationFrame(t); }; requestAnimationFrame(t);
}));
const animState = () => page.evaluate(() => {
  const t = window.__tps;
  const a = t?.av?.anim;
  return { cur: a?.curName || null, cls: a?.cls ?? null, baked: !!t?.av?._baked, ikw: a ? +a.armIKW.toFixed(2) : null };
});

// wait for the baked layer to attach
await page.waitForFunction(() => { const t = window.__tps; return t?.av?.anim?.ok; }, null, { timeout: 120000, polling: 500 });
const base = await animState();
ok('baked layer on the live TPS body', base.baked, `cls=${base.cls}`);

// walk-forward: force movement via the controls state
const walk = async (ms = 2600) => {
  await page.keyboard.down('w');
  await sleep(ms);
  await page.keyboard.up('w');
};

// ---- rifle baseline, then per-weapon class clips
const CASES = [[0, 'bolt', 's_idle'], [4, 'm9', 's_pistol_'], [3, 'rpg', 's_rpg_'], [6, 'shotgun', 's_shotgun_'], [5, 'mp5', 's_idle']];
for (const [idx, name, expect] of CASES) {
  await page.evaluate((i) => window.__WZ__.weapon.switchTo(i), idx);
  await page.waitForFunction((i) => { const w = window.__WZ__.weapon; return w.cur === i && w.switching < 0; }, idx, { timeout: 300000, polling: 500 });
  await sleep(1600); await settle();
  const st = await animState();
  const clsOk = name === 'mp5' ? (st.cur === 's_idle') : (st.cur || '').startsWith(expect) || (st.cls === 'pistol' && (st.cur || '').startsWith('s_pistol'));
  ok(`${name}: class clip plays (${expect}…)`, clsOk, `cur=${st.cur} cls=${st.cls} ikw=${st.ikw}`);
  if (name === 'm9') {
    // pistol WALK: wait for the draw one-shot to release the body, then the
    // stance alias must resolve s_pistol_walk (not the rifle walk)
    await page.waitForFunction(() => { const a = window.__tps?.av?.anim; return a && !a.busy; }, null, { timeout: 180000, polling: 500 });
    await walk();
    const st2 = await animState();
    // rigs WITH the baked s_pistol_walk (army_lowpoly / army_frank) play it;
    // other rigs keep the shared walk whose arms the re-seater re-grips to the
    // pistol every frame — both are correct pistol walks
    const walkOk = (st2.cur || '') === 's_pistol_walk'
      || ((st2.cur || '') === 's_walk' && st2.cls === 'pistol');
    ok('pistol walk = correct stance (baked clip or re-seated arms)', walkOk, `cur=${st2.cur} cls=${st2.cls}`);
    await walk(1200);
  }
  await snap(name);
}
async function snap(name) {
  // orbit the TPS body: side-on full-body framing via the game camera is not
  // available — capture the standard third-person view (full body visible)
  try { await page.screenshot({ path: `${OUT}/tp-${name}.png`, timeout: 30000 }); console.log('[p2] shot', name); }
  catch { console.log('[p2] shot skip', name); }
}

// ---- reload + armIKW cycle on the pistol body (already covered by qc_anim_sm for rifle)
await page.evaluate(() => window.__WZ__.weapon.switchTo(4));
await page.waitForFunction(() => { const w = window.__WZ__.weapon; return w.cur === 4 && w.switching < 0; }, null, { timeout: 300000, polling: 500 });
await page.evaluate(() => { const w = window.__WZ__.weapon; w.state.mag = 3; w.reload(); });
await page.waitForFunction(() => { const a = window.__tps?.av?.anim; return a && /pistol_reload/.test(a.curName || ''); }, null, { timeout: 120000, polling: 300 });
const rl = await animState();
ok('pistol body plays s_pistol_reload', /s_pistol_reload/.test(rl.cur || ''), `cur=${rl.cur}`);
await snap('m9-reload');

console.log('[p2] done:', results.filter((r) => r.pass).length, 'passed,', results.filter((r) => !r.pass).length, 'failed');
if (process.env.REC === '1') {
  await page.close();
  const dir = OUT + '-video';
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(dir)) fs.renameSync(dir + '/' + f, dir + '/' + (process.env.TAG || 'phase2') + '.webm');
  console.log('[p2] video saved →', dir);
}
await browser.close();
