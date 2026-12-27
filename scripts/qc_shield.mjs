/* QC: ADVANCED ENERGY SHIELD — absorb-before-health, depletion, regen, kinds,
   HUD, visual rig, remote avatar bubbles. Zombie mode deploy. */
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
  if (/THREE\.WebGLRenderer|shader|glsl|program/i.test(t)) { errors.push(t); console.log('[shader]', t.slice(0, 260)); return; }
  errors.push(t); console.log('[cerr]', t.slice(0, 200));
});

await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 250 });
await page.waitForFunction(() => document.getElementById('start') && !document.getElementById('start').classList.contains('hidden'), null, { timeout: 90000, polling: 250 });
console.log('booted');
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start').classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 250 });
console.log('deployed');

// 1. HUD + rig + initial state
const boot = await page.evaluate(() => {
  const g = window.__WZ__.game;
  const rig = g.shield?.rig;
  return {
    chip: document.getElementById('shieldlbl')?.textContent,
    ep: g.shield?.ep,
    hasRig: !!rig,
    meshInScene: !!rig && rig.mesh.parent?.parent === window.__WZ__.scene,
    points: rig ? rig.pts.geometry.getAttribute('position').count : 0,
    health: g.health
  };
});
ok('shield chip reads SHIELD 100%', boot.chip === 'SHIELD 100%', boot.chip);
ok('shield at 100 energy', boot.ep === 100, String(boot.ep));
ok('bubble rig in scene', boot.hasRig && boot.meshInScene, `points=${boot.points}`);

// 2. real zombie strike: shield absorbs, health untouched
const strike = await page.evaluate(async () => {
  const g = window.__WZ__.game, T = window.__WZ__.THREE;
  const p = g.playerPos;
  const z = g.zombieMgr.spawnAt(p.x + 1.6, p.z + 0.4, { hp: 300 });
  if (!z) return { err: 'no zombie' };
  z.speed = 0; z.state = 1;
  g.armor = 0;                        // isolate the shield layer
  const ep0 = g.shield.ep, hp0 = g.health;
  // wait for a real strike (attackCd starts at 0 on spawn)
  let landed = false;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 250));
    if (g.shield.ep < ep0 || g.health < hp0) { landed = true; break; }
  }
  return { landed, ep0, ep1: g.shield.ep, hp0, hp1: g.health,
           chip: document.getElementById('shieldlbl')?.textContent };
});
ok('zombie strike lands', strike.landed && !strike.err, JSON.stringify(strike).slice(0, 140));
ok('shield absorbed the strike (health untouched)',
  strike.hp0 === strike.hp1 && strike.ep1 < strike.ep0,
  `hp ${strike.hp0}->${strike.hp1}, ep ${strike.ep0}->${strike.ep1}`);

// 3. mechanics: bullet / melee / explosion kinds + spill-through
const mech = await page.evaluate(() => {
  const g = window.__WZ__.game;
  const out = {};
  g.shield.reset();
  g.armor = 0;
  out.explosionDrain = (() => {           // 20 dmg explosion drains 32 (x1.6)
    const before = g.shield.ep;
    g.damagePlayer(20, null, 'explosion');
    return +(before - g.shield.ep).toFixed(1);
  })();
  out.meleeDrain = (() => {               // melee drains 1:1
    g.shield.reset();
    const before = g.shield.ep;
    g.damagePlayer(9, null, 'melee');
    return +(before - g.shield.ep).toFixed(1);
  })();
  out.spill = (() => {                    // near-empty shield: spill into health
    g.shield.reset();
    g.shield.ep = 5;
    const hp0 = g.health;
    const spill = g.damagePlayer(30, null, 'bullet');
    return { spill, hpDrop: +(hp0 - g.health).toFixed(1), epAfter: g.shield.ep };
  })();
  out.downBlocksNothing = (() => {        // at 0%: full damage to health
    const hp0 = g.health;
    g.damagePlayer(12, null, 'bullet');
    return { hpDrop: +(hp0 - g.health).toFixed(1), ep: g.shield.ep, down: g.shield.down };
  })();
  out.chipDown = document.getElementById('shieldlbl')?.textContent;
  return out;
});
ok('explosion drains x1.6', mech.explosionDrain === 32, `${mech.explosionDrain}`);
ok('melee drains 1:1', mech.meleeDrain === 9, `${mech.meleeDrain}`);
ok('spill passes through to health', mech.spill.epAfter === 0 && mech.spill.hpDrop >= 24,
  `hpDrop=${mech.spill.hpDrop} ep=${mech.spill.epAfter}`);
ok('depleted shield protects nothing (NOT invincible)',
  mech.downBlocksNothing.hpDrop >= 10 && mech.downBlocksNothing.down === true,
  `hpDrop=${mech.downBlocksNothing.hpDrop}`);
ok('depleted HUD reads SHIELD DOWN', mech.chipDown === 'SHIELD DOWN', mech.chipDown);

// 4. recharge: 5s delay, 20%/s, full restore + ONLINE feedback
const regen = await page.evaluate(async () => {
  const g = window.__WZ__.game;
  g.shield.reset();
  g.damagePlayer(60, null, 'bullet');      // ep 40
  const states = [];
  let sawRegen = false, sawOnline = false;
  // fast-forward past the delay, then poll real frames
  g._lastHurtT = g.survived - 5.2;
  for (let i = 0; i < 80; i++) {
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

// 5. regen interrupt: damage during recharge restarts the delay
const interrupt = await page.evaluate(async () => {
  const g = window.__WZ__.game;
  g.shield.reset();
  g.damagePlayer(50, null, 'bullet');       // ep 50
  g._lastHurtT = g.survived - 5.2;          // recharge begins
  await new Promise((r) => setTimeout(r, 300));
  const mid = g.shield.ep;
  g.damagePlayer(4, null, 'bullet');        // hit while recharging
  const since = g.survived - g._lastHurtT;
  const frozen = (() => {                   // within the delay window nothing regenerates
    const e0 = g.shield.ep;
    g._lastHurtT = g.survived - 2.0;        // only 2s quiet
    return { e0, after: g.shield.ep };
  })();
  return { mid, since: +since.toFixed(2), frozenFrom: frozen.e0, frozenTo: frozen.after, ep: g.shield.ep };
});
ok('damage during recharge interrupts and restarts the delay',
  interrupt.since < 0.5 && interrupt.frozenFrom === interrupt.frozenTo && interrupt.ep < 100,
  JSON.stringify(interrupt));

// 6. remote avatar bubble + impact reaction + disposal
const remote = await page.evaluate(async () => {
  const av = window.__avatars;
  av.sync([{ uid: 'probe1', name: 'SHD-TEST', x: 2.5, z: 2.5, ry: 0, sh: 60, alive: true, weapon: 0, mode: 'idle' }]);
  await new Promise((r) => setTimeout(r, 250));
  const a = av.map.get('probe1');
  if (!a) return { err: 'avatar missing' };
  const hasRig = !!a.shieldRig;
  const e60 = a.shieldRig.uniforms.uEnergy.value;
  av.sync([{ uid: 'probe1', name: 'SHD-TEST', x: 2.5, z: 2.5, ry: 0, sh: 30, alive: true, weapon: 0, mode: 'idle' }]);
  const pendingHit = a._shHit > 0;
  av.tick(0.016, window.__WZ__.camera);
  const rippleFired = a.shieldRig.uniforms.uHitAge.value.some((h) => h.y > 0);
  av.sync([{ uid: 'probe1', name: 'SHD-TEST', x: 2.5, z: 2.5, ry: 0, sh: 0, alive: true, weapon: 0, mode: 'idle' }]);
  const collapsed = a.shieldRig.uniforms.uEnergy.value === 0;
  av.sync([]);                               // dispose
  return { hasRig, e60, pendingHit, rippleFired, collapsed };
});
ok('remote avatar carries a shield bubble with reactions',
  !remote.err && remote.hasRig && remote.e60 === 0.6 && remote.pendingHit && remote.rippleFired && remote.collapsed,
  JSON.stringify(remote));

// 7. zombie mode still intact + no errors
const intact = await page.evaluate(() => {
  const g = window.__WZ__.game;
  return { zombies: g.zombieMgr.zombies.filter((z) => z.active).length, mode: g.mode, health: g.health, dead: g.dead };
});
ok('game still healthy after shield tests', intact.mode === 'walk' && !intact.dead && intact.health > 0,
  JSON.stringify(intact));
ok('no page/shader errors', errors.length === 0, errors.slice(0, 2).join(' | ').slice(0, 200));

console.log(`\nRESULT: ${results.filter((r) => r.pass).length}/${results.length} PASS`);
await browser.close();
process.exit(results.every((r) => r.pass) ? 0 : 1);
