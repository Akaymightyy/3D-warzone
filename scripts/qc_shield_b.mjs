/* QC shield part B: recharge, interrupt, remote avatars, integrity. */
import { chromium } from './lib/pw.mjs';

const results = [];
const ok = (name, pass, detail = '') => {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};

const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '--disable-gpu-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => { errors.push(String(e)); console.log('[pageerror]', String(e).slice(0, 260)); });
page.on('console', (m) => {
  if (m.type() !== 'error') return;
  const t = String(m.text());
  if (/firestore|Firebase|gstatic|ERR_|Failed to load resource|net::|WebGL|incapable|throttled/i.test(t)) return;
  errors.push(t); console.log('[cerr]', t.slice(0, 200));
});
page.on('crash', () => console.log('[CRASH] page crashed'));

await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 250 });
await page.waitForFunction(() => document.getElementById('start') && !document.getElementById('start').classList.contains('hidden'), null, { timeout: 90000, polling: 250 });
console.log('booted');
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start').classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 250 });
console.log('deployed');

// 1. recharge: 5s delay, runs to full, RECHARGING + ONLINE feedback
const regen = await page.evaluate(async () => {
  const g = window.__WZ__.game;
  g.shield.reset();
  g.armor = 0;
  g.damagePlayer(60, null, 'bullet');      // ep 40
  let sawRegen = false, sawOnline = false;
  g._lastHurtT = g.survived - 5.2;         // fast-forward past the quiet delay
  for (let i = 0; i < 70; i++) {
    await new Promise((r) => setTimeout(r, 120));
    const chip = document.getElementById('shieldlbl')?.textContent || '';
    if (/RECHARGING/.test(chip)) sawRegen = true;
    if (/SHIELD 100%/.test(chip)) { sawOnline = true; break; }
  }
  return { ep: g.shield.ep, sawRegen, sawOnline, down: g.shield.down };
});
ok('recharge begins after the quiet delay and runs to full',
  regen.sawRegen && regen.sawOnline && regen.ep === 100 && regen.down === false,
  `ep=${regen.ep} regenSeen=${regen.sawRegen} onlineSeen=${regen.sawOnline}`);

// 2. regen interrupt: damage during recharge restarts the delay
const interrupt = await page.evaluate(async () => {
  const g = window.__WZ__.game;
  g.shield.reset();
  g.damagePlayer(50, null, 'bullet');       // ep 50
  g._lastHurtT = g.survived - 5.2;          // recharge begins
  await new Promise((r) => setTimeout(r, 300));
  const mid = g.shield.ep;
  g.damagePlayer(4, null, 'bullet');        // hit while recharging
  const since = g.survived - g._lastHurtT;
  const e0 = g.shield.ep;
  g._lastHurtT = g.survived - 2.0;          // only 2s quiet: must stay frozen
  await new Promise((r) => setTimeout(r, 300));
  return { mid, since: +since.toFixed(2), e0, after: g.shield.ep, ep: g.shield.ep };
});
ok('damage during recharge interrupts and restarts the delay',
  interrupt.since < 0.5 && interrupt.e0 === interrupt.after && interrupt.ep < 100,
  JSON.stringify(interrupt));

// 3. remote avatar bubble + impact reaction + collapse + disposal
const remote = await page.evaluate(async () => {
  const av = window.__avatars;
  av.sync([{ uid: 'probe1', name: 'SHD-TEST', x: 2.5, z: 2.5, ry: 0, sh: 60, alive: true, weapon: 0, mode: 'idle' }]);
  await new Promise((r) => setTimeout(r, 250));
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
  av.sync([]);                               // dispose path
  return { hasRig, e60, pendingHit, rippleFired, collapsed };
});
ok('remote avatar carries a shield bubble with reactions',
  !remote.err && remote.hasRig && remote.e60 === 0.6 && remote.pendingHit && remote.rippleFired && remote.collapsed,
  JSON.stringify(remote));

// 4. game integrity + no errors
const intact = await page.evaluate(() => {
  const g = window.__WZ__.game;
  return { mode: g.mode, health: g.health, dead: g.dead, ep: g.shield?.ep };
});
ok('game still healthy after shield tests', intact.mode === 'walk' && !intact.dead && intact.health > 0,
  JSON.stringify(intact));
ok('no page/shader errors', errors.length === 0, errors.slice(0, 2).join(' | ').slice(0, 200));

console.log(`\nRESULT: ${results.filter((r) => r.pass).length}/${results.length} PASS`);
await browser.close();
process.exit(results.every((r) => r.pass) ? 0 : 1);
