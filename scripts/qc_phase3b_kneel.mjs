// PHASE 3B — s_rpg_kneel visual verification on RECRUIT (army_lowpoly).
// Real input (ControlLeft crouch toggle), timeline-sampled screenshots,
// live skinned-mesh measurements: hip height, feet height vs ground,
// hand-to-gun distances (weapon drift), RPG alignment.
//   OUT=/tmp/render/p3b node scripts/qc_phase3b_kneel.mjs
import pw from './lib/pw.mjs';
import fs from 'fs';

const OUT = process.env.OUT || '/tmp/render/p3b';
fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log('[3b]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 560, height: 360 } })).newPage();
page.on('pageerror', (e) => log('pageerror:', String(e).slice(0, 180)));
await page.addInitScript(() => { try { localStorage.setItem('wz.cam', 'tps'); } catch { /* */ } });
await page.goto((process.env.SERVER || 'http://localhost:3000') + '/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 500 });
await page.evaluate(() => { const W = window.__WZ__; for (let i = 0; i < 7; i++) W.hud.menus.unlockGun(i); });
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 120000, polling: 500 });
log('deployed — operator:', await page.evaluate(() => window.__tps?.body?.userData?.opId), 'rig:', await page.evaluate(() => window.__tps?.body?.userData?.animRig));

const settle = () => page.evaluate(() => new Promise((res) => {
  let k = 0; const t = () => { if (++k >= 4) res(); else requestAnimationFrame(t); }; requestAnimationFrame(t);
}));
const to = async (idx) => {
  await page.evaluate((i) => window.__WZ__.weapon.switchTo(i), idx);
  await page.waitForFunction((i) => { const w = window.__WZ__.weapon; return w.cur === i && w.switching < 0; }, idx, { timeout: 300000, polling: 500 });
  await page.waitForFunction(() => { const a = window.__tps?.av?.anim; return a && !a.busy; }, null, { timeout: 240000, polling: 500 }).catch(() => {});
  await settle();
};

// ---- measurements: hips Y, skinned bounds, feet vs ground, hand-gun gaps
const measure = () => page.evaluate(() => {
  const body = window.__tps?.body;
  if (!body) return null;
  body.updateMatrixWorld(true);
  let hips = null, feet = [], hands = [];
  body.traverse((o) => {
    if (!o.isBone) return;
    const n = o.name.toLowerCase();
    if (!hips && /pelvis|hips/.test(n)) hips = o;
    if (/foot|sole|ankle/.test(n)) feet.push(o);
    if (/hand/.test(n)) hands.push(o);
  });
  const gy = (o) => {   // world position from matrixWorld elements (no THREE handle needed)
    o.updateWorldMatrix(true, false);
    const e = o.matrixWorld.elements;
    return { x: +e[12].toFixed(2), y: +e[13].toFixed(2), z: +e[14].toFixed(2) };
  };
  const out = { hips: hips ? gy(hips) : null, feet: feet.map(gy).map((p) => p.y), groundY: window.__WZ__.controls.groundY ?? 0 };
  // gun position + hand-gun gaps
  const gun = body.userData?.gunInfo?.gun;
  if (gun) {
    gun.updateWorldMatrix(true, false);
    const gp = gy(gun);
    out.gun = gp;
    out.handGunGap = hands.map((h) => {
      const p = gy(h);
      return +Math.hypot(p.x - gp.x, p.y - gp.y, p.z - gp.z).toFixed(2);
    });
  }
  const a = window.__tps?.av?.anim;
  out.cur = a?.curName || null;
  out.ikw = a ? +a.armIKW.toFixed(2) : null;
  return out;
});

// ---- 1. standing baseline (RPG shouldered carry)
await to(3);
const stand = await measure();
log('STANDING:', JSON.stringify(stand));
await page.screenshot({ path: `${OUT}/rpg-standing.png`, timeout: 30000 }).catch(() => {});

// ---- 2. crouch (REAL input: ControlLeft toggle) -> s_rpg_kneel
await page.keyboard.down('Control');
await page.keyboard.up('Control');
await page.waitForFunction(() => { const a = window.__tps?.av?.anim; return /kneel/.test(a?.curName || ''); }, null, { timeout: 120000, polling: 300 });
log('KNEEL state reached');
await settle();

// kneel is a 3.458 s LOOP: sample the timeline deterministically
const dur = await page.evaluate(() => window.__tps?.av?.anim?.cur?.getClip()?.duration || 3.458);
const phases = [0.05, 0.45, 0.85];
const kneelMeasures = [];
for (let i = 0; i < phases.length; i++) {
  await page.evaluate((ph) => {
    const a = window.__tps?.av?.anim;
    if (a?.cur) a.cur.time = a.cur.getClip().duration * ph;
    window.__WZ__.camera.updateMatrixWorld(true);
  }, phases[i]);
  await settle();
  const m = await measure();
  kneelMeasures.push(m);
  await page.screenshot({ path: `${OUT}/rpg-kneel-t${Math.round(phases[i] * 100)}.png`, timeout: 30000 }).catch(() => {});
  log(`KNEEL @${Math.round(phases[i] * 100)}%:`, JSON.stringify(m));
}

// ---- 3. transition out: release crouch -> back to the shouldered carry
await page.keyboard.down('Control');
await page.keyboard.up('Control');
await page.waitForFunction(() => { const a = window.__tps?.av?.anim; return /aim/.test(a?.curName || '') && !/kneel/.test(a?.curName || ''); }, null, { timeout: 120000, polling: 300 });
await settle();
const after = await measure();
log('STAND-UP:', JSON.stringify(after));
await page.screenshot({ path: `${OUT}/rpg-standup.png`, timeout: 30000 }).catch(() => {});

// ---- report
const hip = (m) => m?.hips?.y ?? null;
const kneeDrop = hip(stand) !== null && hip(kneelMeasures[0]) !== null
  ? +(hip(stand) - Math.min(...kneelMeasures.map(hip))).toFixed(2) : null;
log('SUMMARY: standing hips Y =', hip(stand), '| kneel min hips Y =', Math.min(...kneelMeasures.map(hip)), '| hip drop =', kneeDrop);
log('SUMMARY: standing gun-hand gaps =', JSON.stringify(stand.handGunGap), '| kneel gun-hand gaps =', JSON.stringify(kneelMeasures[0].handGunGap), '(ikw=0: the clip owns the hands)');
log('SUMMARY: feet vs ground — kneel:', JSON.stringify(kneelMeasures.map((m) => m.feet.map((f) => +(f - m.groundY).toFixed(2)))), '(near 0 = planted)');
console.log('[3b] done →', OUT);
await browser.close();
