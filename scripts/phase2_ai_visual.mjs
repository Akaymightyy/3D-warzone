// PHASE 2 AI ANIMATION EVIDENCE — SOLDIER COMBAT mode: allies + hostile
// squads spawn with the baked-clip ActorAnim layer. Samples the LIVE clip
// each AI is playing and captures screenshots of them in combat.
//   OUT=/tmp/render/p2ai node scripts/phase2_ai_visual.mjs
import pw from './lib/pw.mjs';
import fs from 'fs';

const OUT = process.env.OUT || '/tmp/render/p2ai';
fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log('[ai]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 560, height: 360 } })).newPage();
page.on('pageerror', (e) => log('pageerror:', String(e).slice(0, 180)));
await page.addInitScript(() => { try { localStorage.setItem('wz.cam', 'tps'); } catch { /* */ } });
await page.goto((process.env.SERVER || 'http://localhost:3000') + '/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 500 });

// select SOLDIER COMBAT (veteran) in the menu
await page.evaluate(() => document.querySelector('button[data-tab="modes"]').click());
await page.waitForSelector('[data-pane="modes"] .md-card', { timeout: 15000 });
await page.evaluate(() => {
  document.querySelector('[data-pane="modes"] [data-md="soldier"]').click();
  document.querySelector('[data-pane="modes"] [data-cdiff="veteran"]').click();
});
await sleep(200);
await page.evaluate(() => document.querySelector('.mm-close')?.click());
await sleep(200);

await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 120000, polling: 500 });
log('deployed — SOLDIER COMBAT (veteran)');

const sample = () => page.evaluate(() => {
  const g = window.__WZ__.game;
  const out = { allies: [], hostiles: [] };
  const read = (s) => {
    const a = s.anim;
    return a && a.ok ? { cur: a.curName, cls: a.cls || '', baked: !!s._useBaked, pos: [+s.pos.x.toFixed(0), +s.pos.z.toFixed(0)] } : { baked: false };
  };
  for (const s of (g.soldiers?.soldiers || [])) if (s.pos) out.allies.push(read(s));
  for (const s of (g.hostiles?.squads ? g.hostiles.squads.flat() : g.hostiles?.hostiles || [])) if (s && s.pos) out.hostiles.push(read(s));
  // hostile squads may be nested; also try a flat scan
  if (!out.hostiles.length && g.hostiles?.s) out.hostiles = Object.values(g.hostiles.s).map(read);
  return out;
});

// wait for squads to spawn and start acting
log('waiting for squads to engage…');
await sleep(20000);
let s1 = await sample();
log('sample 1: allies=' + s1.allies.length, 'hostiles=' + s1.hostiles.length);
if (!s1.hostiles.length) { await sleep(15000); s1 = await sample(); log('sample 1b:', JSON.stringify(s1).slice(0, 400)); }

// log 5 samples 2 s apart — the AI states must CHANGE (walking / aiming / shooting)
const seq = [];
for (let i = 0; i < 5; i++) {
  const s = await sample();
  const cur = (arr) => arr.map((x) => x.cur || 'procedural').join(',');
  seq.push(`t+${i * 2}s A[${cur(s.allies).slice(0, 90)}] H[${cur(s.hostiles).slice(0, 90)}]`);
  await sleep(2000);
}
log('AI clip sequence:\n  ' + seq.join('\n  '));

// teleport the camera next to a hostile (framing only — the AI acts on its own)
await page.evaluate(() => {
  const g = window.__WZ__.game;
  let best = null, bd = Infinity;
  for (const s of (g.hostiles?.squads ? g.hostiles.squads.flat() : g.hostiles?.hostiles || [])) {
    if (!s?.pos) continue;
    const d = Math.hypot(s.pos.x - g.playerPos.x, s.pos.z - g.playerPos.z);
    if (d < bd) { bd = d; best = s; }
  }
  if (best) {
    g.playerPos.set(best.pos.x - Math.sin(best.yaw) * 6, best.pos.y ?? 0, best.pos.z - Math.cos(best.yaw) * 6);
    const c = window.__WZ__.controls;
    c.groundY = g.playerPos.y; c.vy = 0;
    window.__WZ__.camera.position.set(g.playerPos.x, g.playerPos.y + 1.7, g.playerPos.z);
    const dy = Math.atan2(best.pos.x - g.playerPos.x, best.pos.z - g.playerPos.z);
    c.yaw = dy + Math.PI;   // face the hostile
    window.__WZ__.camera.updateMatrixWorld(true);
  }
});
await sleep(2500);
await page.screenshot({ path: `${OUT}/ai-hostile-combat.png`, timeout: 30000 }).catch(() => log('shot skip hostile'));
log('hostile shot saved');

// teleport near an ally
await page.evaluate(() => {
  const g = window.__WZ__.game;
  const s = (g.soldiers?.soldiers || [])[0];
  if (s?.pos) {
    g.playerPos.set(s.pos.x - Math.sin(s.yaw) * 5, s.pos.y ?? 0, s.pos.z - Math.cos(s.yaw) * 5);
    const c = window.__WZ__.controls;
    c.groundY = g.playerPos.y; c.vy = 0;
    window.__WZ__.camera.position.set(g.playerPos.x, g.playerPos.y + 1.7, g.playerPos.z);
    c.yaw = Math.atan2(s.pos.x - g.playerPos.x, s.pos.z - g.playerPos.z) + Math.PI;
    window.__WZ__.camera.updateMatrixWorld(true);
  }
});
await sleep(2500);
await page.screenshot({ path: `${OUT}/ai-ally.png`, timeout: 30000 }).catch(() => log('shot skip ally'));
log('ally shot saved');

const final = await sample();
log('final sample:', JSON.stringify(final).slice(0, 500));
console.log('[ai] done →', OUT);
await browser.close();
