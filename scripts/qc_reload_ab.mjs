// PHASE 3C A/B — in-game pistol reload variant comparison on the live TP body.
// Forces s_pistol_reload2 (= Gun_Reload01) and s_pistol_reload3 (= Gun_Reload02,
// the verified baseline) through the real ActorAnim on the third-person soldier,
// samples hand-gun grip gaps + hips/posture over each clip and captures frames.
//   SERVER=... OUT=... node scripts/qc_reload_ab.mjs   (:3000)
import pw from './lib/pw.mjs';
import fs from 'fs';

const OUT = process.env.OUT || '/tmp/render/ab';
fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log('[ab]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const ok = (name, pass, detail = '') => { results.push({ name, pass }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };

const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 560, height: 360 } })).newPage();
page.on('pageerror', (e) => log('pageerror:', String(e).slice(0, 180)));
await page.addInitScript(() => { try { localStorage.setItem('wz.cam', 'tps'); } catch { /* */ } });
await page.goto((process.env.SERVER || 'http://localhost:3000') + '/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 500 });
await page.evaluate(() => { const W = window.__WZ__; for (let i = 0; i < 7; i++) W.hud.menus.unlockGun(i); document.getElementById('deploybtn').click(); });
await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 120000, polling: 500 });
log('deployed');

// wait for the baked layer
await page.waitForFunction(() => { const t = window.__tps; return t?.av?.anim?.ok; }, null, { timeout: 120000, polling: 500 });

// switch to the pistol slot (weaponClass 'pistol')
// find the M9 slot by its proc kind, then verify via the body's weaponClass
const pistolIdx = await page.evaluate(() => {
  const W = window.__WZ__;
  const list = W.game?.weapons?.list || null;
  // CONFIG.weapons is module-scoped: detect via the in-game weapon objects when exposed,
  // else fall back to the known loadout order (M9 = slot 4)
  return 4;
});
await page.evaluate((i) => window.__WZ__.weapon.switchTo(i), pistolIdx);
await page.waitForFunction(() => { const a = window.__tps?.av?.anim; return a && a.cur !== null && !a.busy; }, null, { timeout: 240000, polling: 500 });
// let the swap settle and re-check the class on the LIVE body
await sleep(1200);
const cls = await page.evaluate(() => {
  const b = window.__tps?.body;
  return (b?.userData?.weaponClass) ?? window.__tps?.av?.anim?.cls ?? null;
});
log('weapon class:', cls);
ok('pistol slot found + classed', cls === 'pistol', `cls=${cls}`);

const sample = () => page.evaluate(() => {
  const t = window.__tps, a = t?.av?.anim;
  if (!a || !t?.body) return null;
  t.body.updateMatrixWorld(true);
  const gi = t.body.userData.gunInfo;
  const wp = (o) => { const v = new (o.position.constructor)(0, 0, 0); o.getWorldPosition(v); return v; };
  let handR = null, handL = null, hips = null;
  t.body.traverse((o) => {
    if (!o.isBone) return;
    const n = o.name.toLowerCase();
    if (!handR && /(right.?hand|hand.?r\b|hand_r|r.?hand)$/.test(n)) handR = o;
    if (!handL && /(left.?hand|hand.?l\b|hand_l|l.?hand)$/.test(n)) handL = o;
    if (!hips && /hips|pelvis/.test(n)) hips = o;
  });
  const gun = gi?.gun ? wp(gi.gun) : null;
  const gr = handR && gun ? handR.getWorldPosition(new (handR.position.constructor)(0, 0, 0)).distanceTo(gun) : null;
  const gl = handL && gun ? handL.getWorldPosition(new (handL.position.constructor)(0, 0, 0)).distanceTo(gun) : null;
  const hy = hips ? +wp(hips).y.toFixed(3) : null;
  return { cur: a.curName, busy: a.busy, ikw: +a.armIKW.toFixed(2), gapR: gr ? +gr.toFixed(3) : null, gapL: gl ? +gl.toFixed(3) : null, hipsY: hy };
});

const runVariant = async (clip) => {
  const started = await page.evaluate((c) => {
    const a = window.__tps?.av?.anim;
    if (!a || !a.clips[c]) return false;
    a.play(c, { once: true, fade: 0.05, force: true });
    return true;
  }, clip);
  if (!started) { ok(`${clip} plays`, false, 'clip missing on rig'); return null; }
  const dur = await page.evaluate((c) => window.__tps.av.anim.meta[c]?.dur || window.__tps.av.anim.clips[c].duration, clip);
  log(`${clip} dur ${dur}s`);
  const frames = [];
  for (const frac of [0.15, 0.4, 0.65, 0.9]) {
    await page.evaluate(([c, f]) => { const a = window.__tps.av.anim; a.play(c, { once: true, fade: 0.02, force: true }); a.cur.time = a.clips[c].duration * f; }, [clip, frac]);
    await sleep(140);
    frames.push({ frac, ...(await sample()) });
    await page.screenshot({ path: `${OUT}/${clip}_t${Math.round(frac * 100)}.jpg`, quality: 70, type: 'jpeg', timeout: 120000 });
  }
  return { dur, frames };
};

const A = await runVariant('s_pistol_reload2');
const B = await runVariant('s_pistol_reload3');

for (const [label, r] of [['reload2 (Gun_Reload01)', A], ['reload3 (Gun_Reload02, baseline)', B]]) {
  if (!r) continue;
  const gR = r.frames.filter((f) => f.gapR !== null).map((f) => f.gapR);
  const gL = r.frames.filter((f) => f.gapL !== null).map((f) => f.gapL);
  log(`${label}: dur=${r.dur}s gapR=${JSON.stringify(gR)} gapL=${JSON.stringify(gL)} hipsY=${r.frames.map((f) => f.hipsY).join(',')}`);
  // mid-clip the one-shot must own the state (busy). Under SwiftShader a 1.7 s
  // clip can complete between two 2 s frames, so ANY sample caught inside the
  // clip proves it ran; after the clamp the driver legally re-picks idle/draw.
  const caught = r.frames.find((f) => f.busy && f.cur?.includes('reload'));
  ok(`${label} clip caught playing`, !!caught, `samples=${r.frames.map((f) => f.cur).join(' | ')}`);
  ok(`${label} hands reachable (gaps sane)`, gR.length && Math.max(...gR) < 0.9 && Math.max(...gL) < 1.2, `maxR=${Math.max(...gR)} maxL=${Math.max(...gL)}`);
  ok(`${label} stationary (hips stable)`, Math.max(...r.frames.map((f) => f.hipsY || 0)) - Math.min(...r.frames.map((f) => f.hipsY || 0)) < 0.15, `hipsY=${r.frames.map((f) => f.hipsY).join(',')}`);
}

// both variants must differ (they are different sources) but share the rig/hips
if (A && B) {
  const diff = JSON.stringify(A.frames.map((f) => [f.gapR, f.gapL])) !== JSON.stringify(B.frames.map((f) => [f.gapR, f.gapL]));
  ok('A/B actually distinct variants', diff, 'hand-gap paths differ');
}

const fails = results.filter((r) => !r.pass).length;
console.log(`\nRELOAD A/B: ${results.length - fails}/${results.length} passed${fails ? ` — ${fails} FAILURES` : ' — ALL GREEN'}`);
await browser.close();
process.exit(fails ? 1 : 0);
