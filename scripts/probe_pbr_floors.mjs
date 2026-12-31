// PBR floor verification probe: boots a zone, deploys, teleports to fixed
// spots, screenshots the ground (892x412 phone viewport) + reports draw calls.
// Usage: ZONE=sector-7 OUT=/tmp/render/pbr node scripts/probe_pbr_floors.mjs
import pw from './lib/pw.mjs';
import fs from 'fs';

const OUT = process.env.OUT || '/tmp/render/pbr';
const ZONE = process.env.ZONE || 'sector-7';
fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log('[pbr]', ...a);

// per-zone shot list: [name, x, z, yaw, pitch]
const SHOTS = {
  'sector-7': [
    ['road', 0, -60, 0, -0.62],        // Main Ave south: photo asphalt + lane line
    ['kerb', 8.4, -60, 1.57, -0.5],    // sidewalk + kerb edge looking -X at the road
    ['dirt', 55, 5, 0, -0.55],         // RESIDENTIAL dirt yard -> gravel025
  ],
  'ironcast': [
    ['apron', 0, 20, 0, -0.55],        // military dirt apron -> gravel025
  ],
  'caldera': [
    ['croad', 0, -20, 0, -0.62],
    ['clot', 42, 20, 0, -0.55],        // slab yard (must stay slab)
  ],
  'breakwater': [
    ['port', 0, 25, 0, -0.5],          // industrial concrete yard -> concrete047a
  ],
};
const shots = SHOTS[ZONE] || SHOTS['sector-7'];

const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage'] });
const ctx = await browser.newContext({
  viewport: { width: 892, height: 412 },
  isMobile: true, hasTouch: true,
});
const page = await ctx.newPage();
let nerr = 0;
page.on('pageerror', (e) => { nerr++; log('pageerror:', String(e).slice(0, 160)); });
page.on('console', (m) => { if (m.type() === 'error') { nerr++; log('console:', m.text().slice(0, 160)); } });

await page.addInitScript(() => {
  try {
    localStorage.setItem('wz.cam', 'tps');
    localStorage.setItem('wz.operators.v1', JSON.stringify({ owned: ['recruit', 'trooper', 'frank', 'military', 'scifi', 'robot', 'business'], equipped: 'recruit' }));
    localStorage.setItem('wz.soldiers.v1', JSON.stringify({ owned: ['assault'], equipped: 'assault' }));
  } catch { /* */ }
});

let booted = false;
for (let a = 1; a <= 3 && !booted; a++) {
  try {
    await page.goto((process.env.SERVER || 'http://localhost:3000') + `/?zone=${ZONE}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 150000, polling: 500 });
    booted = true;
  } catch (e) { log('boot attempt', a, 'failed'); }
}
if (!booted) { console.error('FATAL: boot failed'); process.exit(9); }

await page.evaluate(() => { const W = window.__WZ__; W.quality.setTier(1, true); for (let i = 0; i < 5; i++) W.hud.menus.unlockGun(i); });
await page.evaluate(() => document.getElementById('deploybtn').click());
let deployed = false;
for (let a = 1; a <= 2 && !deployed; a++) {
  try {
    await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 150000, polling: 500 });
    deployed = true;
  } catch { await page.evaluate(() => document.getElementById('deploybtn').click()).catch(() => {}); }
}
if (!deployed) { console.error('FATAL: deploy failed'); process.exit(9); }
log('deployed on', ZONE);

// let photo PBR webps decode + GPU upload before shooting
await page.waitForTimeout(4000);

const settle = () => page.evaluate(() => new Promise((res) => {
  let k = 0; const t = () => { if (++k >= 8) res(); else requestAnimationFrame(t); }; requestAnimationFrame(t);
}));

for (const [name, x, z, yaw, pitch] of shots) {
  await page.evaluate(({ x, z, yaw, pitch }) => {
    const W = window.__WZ__, g = W.game;
    g.playerPos.set(x, g.playerPos.y, z);
    if (W.controls) { W.controls.yaw = yaw; W.controls.pitch = pitch; }
  }, { x, z, yaw, pitch });
  await settle();
  try {
    await page.screenshot({ path: `${OUT}/${ZONE}_${name}.png`, timeout: 30000 });
    const info = await page.evaluate(() => {
      const W = window.__WZ__;
      const r = W.renderer || (W.postFX && W.postFX.renderer);
      const i = r && r.info;
      return i ? { calls: i.render.calls, tris: i.render.triangles, tex: i.memory.textures } : null;
    });
    log(`${ZONE}/${name}`, 'shot OK', JSON.stringify(info));
  } catch (e) { log(`${ZONE}/${name}`, 'SHOT FAIL', String(e).slice(0, 120)); }
}

log('page errors:', nerr);
await browser.close();
process.exit(nerr > 0 ? 1 : 0);
