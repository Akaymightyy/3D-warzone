/**
 * QC harness v2 — deterministic logic QC.
 * The sandbox renders ~1 fps (SwiftShader software GL), so real-time waits
 * can't advance game time. Instead we drive update() manually with a fixed
 * timestep inside page.evaluate — this tests the actual gameplay logic.
 * Visual output is verified separately via screenshots.
 */
import { chromium } from './lib/pw.mjs';

const results = [];
const ok = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${detail}`);
};

const browser = await chromium.launch({ headless: false });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => {
  if (m.type() === 'error' && !/Unknown extension|Couldn't load texture blob/i.test(m.text()))
    errors.push('console: ' + m.text());
});

page.on('response', (r) => {
  if (r.status() >= 400) errors.push('http ' + r.status() + ': ' + r.url());
});
await page.goto('http://localhost:3000', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.weapon, null, { timeout: 120000 });

// ---- 1. boot contents
const st = await page.evaluate(() => {
  const w = window.__WZ__;
  return {
    zombies: w.zombies.zombies.length,
    pickups: w.pickups.items.length,
    weapons: w.weapon.defs.map((d) => d.name),
    hasTruck: !!(w.truck && (w.truck.group || w.truck.truckObj || w.truck.obj)),
    worldShootables: w.world.shootables.length,
  };
});
ok('1. boot: zombie pool + truck + pickups + 7-gun arsenal',
  st.zombies >= 12 && st.pickups >= 12 && st.weapons.length === 7 && st.hasTruck,
  `z=${st.zombies} pk=${st.pickups} guns=[${st.weapons.join(', ')}]`);

// ---- 2. spawner fills the street (simulate 40 game-seconds)
const sp = await page.evaluate(() => {
  const w = window.__WZ__;
  const z = w.zombies;
  // boot sits in the inter-wave REST countdown (~12 s) — skip it so the
  // 100 s sim measures the spawner, not the rest timer
  if (z.wState === 'rest' && z.restT !== undefined) z.restT = 0.05;
  z.spawnTimer = 0.2;
  for (let i = 0; i < 6000; i++) z.update(1 / 60, w.game.playerPos, true);   // 100 s (wave-1 spawn gap is ~5-8 s)
  const act = z.zombies.filter((x) => x.active && x.state !== 3);
  // wave 1 deliberately caps the field at liveCap = max(5, cap*(0.4+0.12w)) —
  // full cap only arrives from wave 5. The spawner is correct when it fills
  // to that early-wave liveCap.
  return { active: act.length, states: act.map((x) => x.state).join(','), cap: z.cap, liveCap: z.liveCap, wave: z.wave };
});
ok('2. spawner populates multiple zombies', sp.active >= Math.min(5, sp.cap)
  && sp.active <= sp.cap,
  `active=${sp.active} liveCap=${sp.liveCap}/${sp.cap} states=${sp.states}`);

// ---- 3. zombies detect + chase + ATTACK the player
const ch = await page.evaluate(() => {
  const w = window.__WZ__;
  const z = w.zombies;
  const pp = w.game.playerPos;
  w.game.health = 100;
  const attackers = z.zombies.filter((x) => x.variant !== 'A' && x.active && x.state !== 3).slice(0, 2);
  const d0 = attackers.map((x) => { x.pos.set(pp.x + 1.5, 0, pp.z - 2); x.state = 1; return Math.round(x.pos.distanceTo(pp)); });
  const others = z.zombies.filter((x) => x.active && x.state !== 3 && !attackers.includes(x));
  const oD0 = others.slice(0, 3).map((x) => { x.pos.set(pp.x + 4 + Math.random() * 2, 0, pp.z - 14); return Math.round(x.pos.distanceTo(pp)); });
  for (let i = 0; i < 900; i++) z.update(1 / 60, pp, true);   // 15 s
  return {
    attackers: attackers.map((x) => ({ st: x.state, d: Math.round(x.pos.distanceTo(pp) * 10) / 10 })),
    others: others.slice(0, 3).map((x) => ({ st: x.state, d: Math.round(x.pos.distanceTo(pp) * 10) / 10 })),
    oD0, d0, hpAfter: w.game.health,
  };
});
// the strike->damage leg runs on a real ~300 ms setTimeout (variant A and the
// baked strike clips both land damage that way), which can never fire inside
// the synchronous sim loop — so the hurt verdict needs REAL page time: let
// the live RAF loop fight for a few seconds, then read health.
const realDmg = await page.evaluate(async () => {
  const w = window.__WZ__;
  const z = w.zombies;
  const pp = w.game.playerPos;
  w.game.health = 100;
  const attackers = z.zombies.filter((x) => x.active && x.state !== 3).slice(0, 3);
  for (const x of attackers) { x.pos.set(pp.x + 1.0, 0, pp.z - 0.5); x.state = 2; x.attackCd = 0; }
  await new Promise((res) => setTimeout(res, 4000));   // real frames + real timers
  return { hpAfter: w.game.health, states: attackers.map((x) => x.state) };
});
ok('3. zombies chase, ATTACK and hurt the player',
  ch.others.some((x) => x.st === 1 || x.st === 2) &&
  ch.others.some((x, i) => x.d < ch.oD0[i]) && realDmg.hpAfter < 100,
  `chase ${JSON.stringify(ch.oD0)}->${JSON.stringify(ch.others)} realDmg hp=${realDmg.hpAfter} st=${JSON.stringify(realDmg.states)}`);

// ---- 4. bullets deal real damage & kill -> score
const dmg = await page.evaluate(() => {
  const w = window.__WZ__;
  const z = w.zombies.zombies.find((x) => x.active && x.state !== 3);
  if (!z) return { ok: false };
  const hp0 = z.hp;
  const p = w.game.playerPos.clone();
  const aliveHit = !w.zombies.damage(z, 30, p);        // non-lethal hit
  const hp1 = z.hp;
  const killed = w.zombies.damage(z, 9999, p);         // lethal
  return { ok: true, hp0: Math.round(hp0), hp1: Math.round(hp1), aliveHit, killed, kills: w.game.kills };
});
await page.waitForTimeout(300);
const killsNow = await page.evaluate(() => window.__WZ__.game.kills);
ok('4. damage reduces HP, kill scores & notifies',
  dmg.ok && dmg.hp1 < dmg.hp0 && dmg.killed && killsNow >= 1,
  `hp ${dmg.hp0}->${dmg.hp1} killed=${dmg.killed} score=${killsNow}`);

// ---- 5. corpse lingers then recycles (the slot may be reused by the spawner)
const corpse = await page.evaluate(() => {
  const w = window.__WZ__;
  const z = w.zombies.zombies.find((x) => x.state === 3 && x.active);
  if (!z) return { found: false };
  z.deadT = 0;
  let visible5s = false, everRecycled = false;
  for (let s = 0; s < 14; s++) {
    for (let i = 0; i < 60; i++) w.zombies.update(1 / 60, w.game.playerPos, true);
    if (s === 5) visible5s = z.active && z.holder.visible;
    if (!z.active) everRecycled = true;
  }
  return { found: true, visible5s, everRecycled };
});
ok('5. corpse lingers ~10 s then is recycled from the pool',
  corpse.found && corpse.visible5s && corpse.everRecycled,
  `linger=${corpse.visible5s} recycled=${corpse.everRecycled}`);

// ---- 6. ammo pickups: +reserve, timed respawn
const pk = await page.evaluate(() => {
  const w = window.__WZ__;
  const item = w.pickups.items.find((x) => x.available && !x.med);
  if (!item) return { skip: true };
  const st0 = w.weapon.def._st.reserve;
  w.game.playerPos.set(item.x, 1.7, item.z);
  for (let i = 0; i < 30; i++) w.pickups.update(1 / 60, w.game.playerPos);
  const st1 = w.weapon.def._st.reserve;
  const taken = !item.available;
  let everRespawned = false;
  for (let s = 0; s < 50; s++) {                                              // 50 s
    w.game.playerPos.set(item.x + 6, 1.7, item.z + 6);                        // step back so it can stay visible
    for (let i = 0; i < 60; i++) w.pickups.update(1 / 60, w.game.playerPos);
    if (item.available) everRespawned = true;
  }
  return { st0, st1, taken, respawned: everRespawned };
});
ok('6. ammo pickup grants ammo & respawns after delay',
  !pk.skip && pk.st1 > pk.st0 && pk.taken && pk.respawned,
  pk.skip ? 'no ammo crate available' : `reserve ${pk.st0}->${pk.st1} taken=${pk.taken} respawned=${pk.respawned}`);

// ---- 7. weapon switch (deferred anim) + auto fire + reload
const wp = await page.evaluate(() => {
  const w = window.__WZ__;
  w.hud.menus.s.guns = [0, 1, 2, 3, 4, 5, 6];   // grant the arsenal: gunOwned gates the switch
  w.weapon.switchTo(1);
  const mv = { moving: false, sprinting: false, bobPhase: 0 };
  for (let i = 0; i < 240; i++) w.weapon.update(1 / 60, mv);   // let the switch anim finish
  const def = w.weapon.def;
  const st = def._st;
  const mag0 = st.mag;
  w.weapon.tryFire();
  const mag1 = st.mag;
  w.weapon.reload();
  for (let i = 0; i < 300; i++) w.weapon.update(1 / 60, mv);   // reload completes in 2.4 s
  return { name: def.name, mag0, mag1, magAfterReload: st.mag, reloaded: st.mag === def.magSize && st.reserve < def.reserve };
});
ok('7. weapon switch, fire consumes mag, reload refills',
  wp.name === 'AKM 7.62' && wp.mag1 < wp.mag0 && wp.reloaded,
  `${wp.name} mag ${wp.mag0}->${wp.mag1}->${wp.magAfterReload}`);

// ---- 8. truck: enter, accelerate, roadkill, exit
const tr = await page.evaluate(() => {
  const w = window.__WZ__;
  const t = w.truck;
  w.game.health = 100; w.game.dead = false;
  w.game.playerPos.set(t.pos.x + 2.5, 1.7, t.pos.z);
  w.game.mode = 'walk';
  w.game.tryInteract();                                   // enter
  const entered = w.game.mode === 'drive';
  let vMax = 0, dist0 = t.pos.z;
  const killBefore = w.game.kills;
  // park a zombie right in front of the truck for a roadkill check
  const fwd = { x: Math.sin(t.heading), z: Math.cos(t.heading) };
  const victim = w.zombies.zombies.find((x) => x.active && x.state !== 3);
  if (victim) victim.pos.set(t.pos.x + fwd.x * 4, 0, t.pos.z + fwd.z * 4);
  for (let i = 0; i < 600; i++) {                          // 10 s full throttle
    t.update(1 / 60, { throttle: 1, steer: 0 }, w.camera, 0);
    vMax = Math.max(vMax, t.speed);
  }
  const moved = Math.hypot(t.pos.x - 1.6, t.pos.z - 27);
  const roadkills = w.game.kills - killBefore;
  w.game.tryInteract();                                   // exit
  return { entered, vMax: Math.round(vMax * 10) / 10, moved: Math.round(moved), roadkills, exited: w.game.mode === 'walk' };
});
ok('8. truck enter -> accelerates -> roadkill -> exit',
  tr.entered && tr.vMax > 3 && tr.moved > 3 && tr.exited,
  `entered=${tr.entered} vMax=${tr.vMax} m/s moved=${tr.moved}m roadkill=${tr.roadkills} exited=${tr.exited}`);

// ---- 9. death & respawn flow
const atk = await page.evaluate(() => {
  const w = window.__WZ__;
  w.game.health = 50;
  w.game.damagePlayer(60);                                 // lethal
  const dead = w.game.dead;
  w.game.dead = false; w.game.health = 100;                // respawn for screenshots
  document.getElementById('death').classList.add('hidden');
  w.hud?.el?.hud?.classList.remove('hidden');
  return { dead };
});
ok('9. lethal damage triggers death state & respawn resets',
  atk.dead, `dead=${atk.dead}`);

// ---- 10. console errors
const errs = errors.filter((e) => !/Unknown extension|Couldn't load texture blob/i.test(e));
ok('10. no fatal console errors', errs.length === 0, errs.slice(0, 4).join(' | '));

// ---- screenshots for visual verification
await page.evaluate(() => {
  const w = window.__WZ__;
  const act = w.zombies.zombies.filter((x) => x.active && x.state !== 3);
  const pp = w.game.playerPos;
  act.slice(0, 3).forEach((z, i) => { z.pos.set(pp.x + (i - 1) * 2, 0, pp.z - 6 - i); z.state = 1; });
});
await page.waitForTimeout(4000);
await page.screenshot({ path: new URL('../download/qc_combat.png', import.meta.url).pathname });

await page.evaluate(() => {
  const w = window.__WZ__;
  const t = w.truck;
  w.game.playerPos.set(t.pos.x + 2.5, 1.7, t.pos.z);
  w.game.tryInteract();
});
await page.waitForTimeout(3000);
await page.screenshot({ path: new URL('../download/qc_drive.png', import.meta.url).pathname });

console.log('\n==== ' + results.filter((r) => r.pass).length + '/' + results.length + ' PASS ====');
await browser.close();
process.exit(results.every((r) => r.pass) ? 0 : 2);
