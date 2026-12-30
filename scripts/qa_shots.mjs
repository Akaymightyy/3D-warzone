// Visual QA probe — boots the REAL game on ?zone=<id>, deploys, teleports the
// camera through named viewpoints and saves screenshots.
//   SHOTS_DIR=... ZONE=breakwater node scripts/qa_shots.mjs [before|after]
// SwiftShader renders slowly: waits are frame-count driven.
import { chromium } from './lib/pw.mjs';
import fs from 'fs';

const ZONE = process.env.ZONE || 'breakwater';
const TAG = process.argv[2] || 'after';
const SHOTS_DIR = process.env.SHOTS_DIR || `/tmp/render/qa/${ZONE}-${TAG}`;
fs.mkdirSync(SHOTS_DIR, { recursive: true });

const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1024, height: 576 } });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + String(e).slice(0, 200)));
page.on('console', (m) => {
  if (m.type() === 'error' && !/firestore|gstatic|favicon|ERR_|Unknown extension|Couldn't load texture|VALIDATE_STATUS|NaN/i.test(m.text()))
    errs.push('console: ' + m.text().slice(0, 160));
});

const frames = (n) => page.evaluate((n) => new Promise((res) => {
  let k = 0;
  const tick = () => { if (++k >= n) res(); else requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}), n);

await page.goto(`http://localhost:3000/?zone=${ZONE}`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.game.ballistics, null, { timeout: 300000, polling: 500 });
await page.evaluate(() => {
  window.__WZ__.quality.setTier?.(1, true);
  for (let i = 0; i < 7; i++) window.__WZ__.hud.menus.unlockGun(i);
});
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 120000, polling: 500 });
await frames(10);
console.log('[qa] deployed on', await page.evaluate(() => window.__loadedZone));

// viewpoint: [name, x, z, eyeY, yawDeg, pitchDeg]
const VIEWS = ZONE === 'breakwater' ? [
  ['spawn-plaza', 0, 38, 1.7, 180, 0],
  ['gate-arch', -65, 30, 2.0, 180, -2],
  ['port01-facade', -70, -38, 1.7, 0, 0],
  ['port01-door', -70, -48, 1.7, 0, 0],
  ['warehouse-street', -92, -30, 1.7, 180, 0],
  ['town-row', -90, -60, 1.7, -90, 4],
  ['curtain-macro', -91, -48, 1.75, 90, 0],
  ['town-close', -93, -26, 1.7, -107, 2],
  ['yard-lane', 0, -70, 1.7, 0, 0],
  ['yard-container-top', 12, -61, 4.6, 30, 8],
  ['quay-cranes', 52, -30, 1.7, 90, 6],
  ['ship-wide', 44, -10, 1.7, 80, 2],
  ['ship-deck-close', 62, -40, 1.7, 75, 4],
  ['helipad-apache', 44, -90, 1.7, 60, 2],
  ['checkpoint-bunker', 14, 38, 1.7, -150, 0],
  ['control-tower', -34, 44, 1.7, 180, 0],
  ['watchtower-quay', 46, -64, 1.7, 70, -4],
  ['customs-depot', -84, -88, 1.7, 0, 2],
  ['north-mole', 0, -116, 1.7, 0, 0],
  ['breakwater-arm', 60, 30, 1.7, 45, 2],
  ['roof-high', -70, -58, 1.7, 15, -8]
] : [
  ['spawn-dispatch', 0, 26, 1.7, 180, 0],
  ['bridge-lane', 0, -24, 1.7, 180, 0],
  ['bridge-under', 0, -29, 1.6, 90, 0],
  ['site-a-marker', -30, -50, 1.7, -60, 0],
  ['turbine-hall-facade', -30, -62, 1.7, -92, 0],
  ['turbine-hall-close', -50, -62, 1.7, -90, 0],
  ['turbine-roof-stacks', -38, -42, 1.7, -110, 14],
  ['gatehouse', 0, -70, 1.7, 180, 0],
  ['gatehouse-close', 0, -76, 1.7, 180, 0],
  ['switchyard', 0, -58, 1.7, 0, 0],
  ['transformers', 0, -66, 1.7, 40, 2],
  ['site-b-marker', 36, -50, 1.7, 60, 0],
  ['cooling-towers', 44, -70, 1.7, 0, 6],
  ['cooling-close', 46, -64, 1.7, -30, 0],
  ['tank-farm', 50, -30, 1.7, 30, 2],
  ['tank-close', 44, -22, 1.7, -10, 0],
  ['steam-line', -30, -86, 1.7, 90, 0],
  ['pump-house', 56, -62, 1.7, 90, 0],
  ['repair-shed', -56, -6, 1.7, -90, 0],
  ['intake-east', 40, -84, 1.7, 20, 0]
];

const yaw = (deg) => deg * Math.PI / 180;
const FILTER = (process.env.FILTER || '').split(',').filter(Boolean);
for (const [name, x, z, eye, yawDeg, pitchDeg] of VIEWS) {
  if (FILTER.length && !FILTER.some((f) => name.includes(f))) continue;
  await page.evaluate(([x, z, eye, yawDeg, pitchDeg]) => {
    const YAW = yawDeg * Math.PI / 180, PITCH = (pitchDeg ?? 0) * Math.PI / 180;
    const W = window.__WZ__, g = W.game, c = W.controls;
    const gy = W.heights?.groundAt ? W.heights.groundAt(x, z, 26) : 0;
    const y = gy;
    g.playerPos.set(x, y, z);
    c.groundY = y; c.vy = 0; c.skydive = null;
    g.dead = false; if (typeof g.health === 'number') g.health = g.maxHealth ?? 100;
    W.camera.position.set(x, y + eye, z);
    W.camera.rotation.set(0, 0, 0);
    W.camera.rotation.order = 'YXZ';
    W.camera.rotation.y = YAW;
    W.camera.rotation.x = -PITCH;
    W.camera.updateMatrixWorld(true);
    for (const zb of W.zombies?.zombies || []) zb.active = false;
  }, [x, z, eye, yawDeg, pitchDeg]);
  await frames(6);
  await page.screenshot({ path: `${SHOTS_DIR}/${name}.png` });
  console.log('[qa] shot', name);
}
console.log('[qa] errors:', errs.length ? errs.slice(0, 8) : 'none');
fs.writeFileSync(`${SHOTS_DIR}/errors.json`, JSON.stringify(errs, null, 2));
await browser.close();
