/* QC: run/sprint toggle, sprint speed, dodge mechanic, passive regen, difficulty config */
import { chromium } from './lib/pw.mjs';

const results = [];
const ok = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};

const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });

// wait for the game to boot (poll real state, SwiftShader runs ~1fps)
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000 });
await page.waitForFunction(() => document.getElementById('start') && !document.getElementById('start').classList.contains('hidden'), null, { timeout: 90000 });
await page.evaluate(() => document.getElementById('deploybtn')?.click());
await page.waitForFunction(() => document.getElementById('start').classList.contains('hidden'), null, { timeout: 90000 });
await page.waitForFunction(() => window.__WZ__.controls.enabled, null, { timeout: 30000 });
console.log('deployed');

const W = () => page.evaluate(() => window.__WZ__.controls);

// ---- 1. walk speed target (hold W, no run)
await page.keyboard.down('w');
await page.waitForFunction(() => {
  const v = window.__WZ__.controls.velocity;
  return Math.hypot(v.x, v.z) > 4.6;
}, null, { timeout: 30000 }).catch(() => {});
const walkV = await page.evaluate(() => {
  const v = window.__WZ__.controls.velocity;
  return Math.hypot(v.x, v.z);
});
ok('walk speed reaches ~5.4 m/s', walkV > 4.8 && walkV < 6.4, `${walkV.toFixed(2)} m/s (was 4.6)`);

// ---- 2. SHIFT toggles run: one tap arms it, sprint engages while moving
await page.keyboard.down('Shift'); await page.keyboard.up('Shift'); // one toggle press
await page.waitForFunction(() => window.__WZ__.controls.moveState.runArmed === true, null, { timeout: 10000 }).catch(() => {});
const armed = await page.evaluate(() => window.__WZ__.controls.moveState.runArmed);
ok('SHIFT tap arms run (runArmed)', armed === true);
await page.waitForFunction(() => {
  const c = window.__WZ__.controls;
  return c.moveState.sprinting === true && Math.hypot(c.velocity.x, c.velocity.z) > 7.6;
}, null, { timeout: 30000 }).catch(() => {});
const sprintV = await page.evaluate(() => {
  const c = window.__WZ__.controls;
  return { v: Math.hypot(c.velocity.x, c.velocity.z), sp: c.moveState.sprinting, dod: window.__WZ__.game.dodgeState() };
});
ok('sprint speed reaches ~8.8 m/s', sprintV.v > 7.6 && sprintV.v < 9.8, `${sprintV.v.toFixed(2)} m/s (was 7.2)`);
ok('sprinting while run armed', sprintV.sp === true);
ok('dodgeState = sprint while running', sprintV.dod === 'sprint');
const chipShown = await page.evaluate(() => {
  const c = document.getElementById('runchip');
  return c && !c.hidden && c.classList.contains('active');
});
ok('RUN chip visible + lit while sprinting', chipShown === true);

// ---- 3. dodge: stub luck so a dodge is guaranteed; strike while sprinting
const dodgedHp = await page.evaluate(() => {
  const g = window.__WZ__.game;
  window.__rand = Math.random; Math.random = () => 0;   // force the dodge branch
  g.health = 100; g.armor = 0;
  window.__WZ__.zombies._hurt({ pos: { x: 0, y: 1, z: 0 } }, { x: 0, y: 1, z: 0 }, 50);
  return g.health;                                       // read atomically (no pickup race)
});
ok('sprinting dodges the strike (hp unchanged)', dodgedHp === 100, `hp=${dodgedHp}`);

// ---- 4. walking does NOT dodge: disarm run, stop, wait until not dodging
await page.keyboard.up('w');
await page.keyboard.down('Shift'); await page.keyboard.up('Shift');  // disarm
await page.waitForFunction(() => window.__WZ__.game.dodgeState() === null, null, { timeout: 10000 }).catch(() => {});
const dodState = await page.evaluate(() => window.__WZ__.game.dodgeState());
ok('no dodge state while standing', dodState === null, `state=${dodState}`);
const hit = await page.evaluate(() => {
  Math.random = window.__rand;
  const g = window.__WZ__.game;
  g.health = 100; g.armor = 0;
  window.__WZ__.zombies._hurt({ pos: { x: 0, y: 1, z: 0 } }, { x: 0, y: 1, z: 0 }, 20);
  return { hp: g.health, dead: g.dead, mode: g.mode };   // atomic read
});
ok('walking strike lands (no dodge)', hit.hp < 100, `hp=${hit.hp} dead=${hit.dead} mode=${hit.mode}`);

// ---- 5. slide dodges
await page.evaluate(() => {
  Math.random = () => 0;
  const g = window.__WZ__.game;
  g.health = 100; g.armor = 0;
  window.__WZ__.zombies._hurt({ pos: { x: 0, y: 1, z: 0 } }, { x: 0, y: 1.7, z: 0 }, 50);
});
// force slide state for the check
const slideDodge = await page.evaluate(() => {
  const g = window.__WZ__.game;
  const ms = window.__WZ__.controls.moveState;
  ms.sliding = true; const d = g.dodgeState(); ms.sliding = false;
  return d;
});
ok('dodgeState = slide while sliding', slideDodge === 'slide');
await page.evaluate(() => { Math.random = window.__rand; });

// ---- 6. passive regen after 6 s without damage
await page.evaluate(() => {
  const g = window.__WZ__.game;
  g.health = 60; window.__WZ__.hud.setHealth(60);
  g._lastHurtT = g.survived - 8;   // force the regen window
});
await page.waitForFunction(() => window.__WZ__.game.health > 60.5, null, { timeout: 40000 }).catch(() => {});
const regenHp = await page.evaluate(() => window.__WZ__.game.health);
ok('passive regen heals after 6 s calm', regenHp > 60.5, `hp=${regenHp.toFixed(1)} (60 start)`);

// ---- 7. difficulty config landed
const diff = await page.evaluate(() => {
  const z = window.__WZ__.zombies;
  const zed = z.spawnAt(2, 2, { state: 0 });
  const hp = zed ? zed.maxHp : null;
  z._recycle?.(zed);
  return { hp };
});
ok('zombie hp = 62 (easier kills)', Math.abs(diff.hp - 62 * 1.1) < 0.01, `spawned maxHp=${diff.hp}`);

// ---- 8. run toggle flips: tap arms, second tap disarms
await page.keyboard.down('Shift'); await page.keyboard.up('Shift');
const armed2 = await page.evaluate(() => window.__WZ__.controls.moveState.runArmed);
await page.keyboard.down('Shift'); await page.keyboard.up('Shift');
const disarmed = await page.evaluate(() => window.__WZ__.controls.moveState.runArmed);
ok('SHIFT toggle: tap arms, tap again disarms', armed2 === true && disarmed === false, `armed=${armed2} then ${disarmed}`);
await page.keyboard.up('w');

const fails = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - fails}/${results.length} checks passed`);
// Firestore offline in the sandbox is environmental, not a game bug
const realErrors = errors.filter((e) => !/firestore|Cloud Firestore/i.test(e));
if (realErrors.length) console.log('PAGE ERRORS:\n' + realErrors.slice(0, 6).join('\n'));
ok('no page errors', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));
await browser.close();
process.exit(fails || realErrors.length ? 1 : 0);
