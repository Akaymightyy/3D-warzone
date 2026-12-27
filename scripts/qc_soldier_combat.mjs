/* QC: SOLDIER COMBAT + soldier selection + mode select + zombie mode intact */
import { chromium } from './lib/pw.mjs';

const results = [];
const ok = (name, pass, detail = '') => {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};

const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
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

await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 250 });
await page.waitForFunction(() => document.getElementById('start') && !document.getElementById('start').classList.contains('hidden'), null, { timeout: 90000, polling: 250 });
console.log('booted');

// ---- 1. mode select pane: two modes + four difficulty tiers
await page.click('button[data-tab="modes"]');
await page.waitForSelector('[data-pane="modes"] .md-card', { timeout: 15000 });
const mdCards = await page.$$eval('[data-pane="modes"] .md-card', (els) => els.map((e) => e.dataset.md));
ok('mode pane shows ZOMBIE + SOLDIER cards', mdCards.join(',') === 'zombie,soldier', mdCards.join(','));
const diffCount = await page.$$eval('[data-pane="modes"] .md-diff', (els) => els.length);
ok('four difficulty tiers', diffCount === 4, `${diffCount} chips`);

// select SOLDIER COMBAT + VETERAN, then close the sheet (it covers the top nav)
await page.click('[data-pane="modes"] [data-md="soldier"]');
await page.waitForTimeout(150);
await page.click('[data-pane="modes"] [data-cdiff="veteran"]');
await page.waitForTimeout(150);
const modeState = await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('wz_menu_v1') || '{}');
  return { gm: s.gamemode, diff: s.cdiff, chip: document.getElementById('mmmode')?.textContent };
});
ok('SOLDIER COMBAT selected + persisted', modeState.gm === 'soldier' && modeState.diff === 'veteran', JSON.stringify(modeState));
ok('home chip reads SOLDIER COMBAT', modeState.chip === 'SOLDIER COMBAT', modeState.chip);
await page.click('.mm-close');               // close the sheet: the top nav must be clickable
await page.waitForTimeout(250);

// ---- 2. soldier selection screen: 6 soldiers, ranks, unlock + equip
await page.click('button[data-tab="soldiers"]');
await page.waitForTimeout(300);
const paneOpen = await page.evaluate(() => !document.querySelector('[data-pane="soldiers"]')?.hidden);
ok('SOLDIERS pane opens from the top tab', paneOpen);
const cards = await page.$$eval('[data-pane="soldiers"] .lo-card', (els) => els.map((e) => e.querySelector('.n').textContent));
ok('six soldiers listed', cards.length === 6, cards.join(' | '));
const ranks = await page.$$eval('[data-pane="soldiers"] .lo-card', (els) => els.map((e) => e.querySelector('.s').textContent));
ok('ranks shown on cards', ranks.some((r) => /CORPORAL|SERGEANT|PRIVATE/.test(r)), ranks[0]);
// pick the desert warfare soldier and equip (costs 1500 — top the wallet up first; 'credits' is a getter)
await page.evaluate(() => { window.__WZ__.game.supplies.earn(99999); });
const cardCount = await page.$$eval('[data-pane="soldiers"] .lo-card', (els) => els.length);
if (cardCount === 6) {
  await page.$$eval('[data-pane="soldiers"] .lo-card', (els) => els[2].click());   // desert (draw() re-reads credits)
  await page.waitForTimeout(200);
  await page.evaluate(() => document.getElementById('sldact')?.click());
  await page.waitForTimeout(200);
}
const sldState = await page.evaluate(() => JSON.parse(localStorage.getItem('wz.soldiers.v1') || '{}'));
ok('desert soldier equipped', sldState.equipped === 'desert', sldState.equipped);
ok('desert soldier owned after buy', (sldState.owned || []).includes('desert'), JSON.stringify(sldState.owned));

// ---- 3. deploy: combat mode starts, zombies frozen
await page.click('.mm-close').catch(() => {});   // close the soldiers sheet
await page.waitForTimeout(250);
// freeze the render loop FIRST: SwiftShader takes minutes per frame once the
// soldier bodies land in the rendered scene, wedging the main thread. The
// game logic keeps working (async body builds, DOM, manual AI stepping below).
await page.evaluate(() => { window.__WZ__.renderer.setAnimationLoop(null); });
// one deploy click only — a second click re-enters deploy()
await page.evaluate(() => document.getElementById('deploybtn')?.click());
const deployed = await page.waitForFunction(() => document.getElementById('start').classList.contains('hidden'), null, { timeout: 30000, polling: 250 })
  .then(() => true).catch(() => false);
ok('deploy accepted', deployed, deployed ? '' : JSON.stringify(await page.evaluate(() => ({ cls: document.getElementById('start').className, btn: !!document.getElementById('deploybtn') })).catch(() => ({ err: 'page wedged' }))));
const curtain = await page.waitForSelector('.deploypv', { timeout: 3000 }).then(() => true).catch(() => false);
ok('deploy curtain shows the mode', curtain);
await page.waitForFunction(() => window.__WZ__.game.combatMode === true, null, { timeout: 30000, polling: 250 });
const combatState = await page.evaluate(() => ({
  mode: window.__WZ__.game.combatMode,
  frozen: window.__WZ__.zombies.wavesEnabled === false,
  diff: window.__WZ__.game.combat.diff,
  hpMult: window.__WZ__.game.hostiles.diffMult
}));
ok('combat mode active on deploy', combatState.mode === true);
ok('zombie waves frozen in combat mode', combatState.frozen === true, JSON.stringify(combatState));
ok('difficulty veteran applied (hp x1.25)', combatState.diff === 'veteran' && combatState.hpMult > 1.2, JSON.stringify(combatState));

// ---- 4-8. combat runtime, driven deterministically: stop the render loop
// (SwiftShader wedges its main thread once the populated scene renders) and
// step the AI with fixed dt inside one evaluate
const run = await page.evaluate(async () => {
  const out = {};
  const g = window.__WZ__.game;
  try {
    window.__r.setAnimationLoop(null);          // freeze rendering: frees the main thread
    g.combat._nextObjective();                  // the same path the rest timer fires
    // squad bodies build async — wait for the pool to fill
    for (let i = 0; i < 200 && g.hostiles.aliveCount() < 3; i++) {
      await new Promise((r) => setTimeout(r, 100));
    }
    const hs = g.hostiles;
    const s = hs.squads[0];
    out.n = hs.aliveCount();
    out.rank = s?.rank;
    out.marker = !!s?.body?.userData?.mark?.visible;
    out.baked = !!s?.anim;
    out.dist = s ? Math.hypot(s.pos.x - g.playerPos.x, s.pos.z - g.playerPos.z) : -1;
    // 16 sim seconds of AI: hunt sweeps close the distance, detection,
    // combat states, movement, shooting
    const states = {};
    let shotsHeard = 0, playerHpBefore = g.health;
    g.hostiles._shoot = ((orig) => function (a, b) { shotsHeard++; return orig.call(this, a, b); })(g.hostiles._shoot);
    for (let i = 0; i < 700; i++) {   // 35 s: 12 s GET-READY grace, then contact
      g.combat.update(0.05);
      g.hostiles.update(0.05);
      g.soldiers.update(0.05);
      for (const q of hs.squads) states[q.state] = (states[q.state] || 0) + 1;
      await new Promise((r) => setTimeout(r, 0));
    }
    out.aiStates = states;
    out.shotsHeard = shotsHeard;
    out.playerHp = g.health;
    out.playerTookHits = g.health < playerHpBefore || g._lastHurtT !== undefined;
    // player kills one hostile: routing + bounty
    const h = g.hostiles.squads.find((q) => q.state !== 5);
    const before = g.supplies.credits;
    out.kill = h ? g.hitHostile(h, 5000, h.pos.clone()) === true : false;
    out.pay = g.supplies.credits - before;
    // revive (the squad just shot the player for 16 sim seconds — a dead
    // player correctly halts the objective machine), then clear the squad
    g.dead = false; g.health = Math.max(g.health, 60); g._lastHurtT = -99;
    for (const q of [...g.hostiles.squads]) if (q.state !== 5) g.hitHostile(q, 5000, q.pos.clone());
    for (let i = 0; i < 60; i++) g.combat.update(0.05);   // 3 sim s > the 0.8 s poll
    out.restKind = g.combat.objective?.kind;
    out.allies = g.soldiers.soldiers.length;
    out.contracts = typeof g.hostileTargets === 'function' && Array.isArray(g.hostileTargets());
  } catch (e) { out.err = String(e && e.stack || e).slice(0, 300); }
  return out;
});

ok('squad deployed (>=3 hostiles)', run.n >= 3, `${run.n} alive ${run.err || ''}`);
ok('hostiles carry a rank', typeof run.rank === 'string', run.rank);
ok('red contact marker on hostiles', run.marker === true);
ok('baked animation layer attached', run.baked === true);
ok('hostiles drop outside instant-melee range', run.dist > 20, `${(run.dist || 0).toFixed(0)} m from player`);
ok('AI engages: detection + combat states', (run.aiStates?.[1] || 0) + (run.aiStates?.[2] || 0) + (run.aiStates?.[4] || 0) > 0, JSON.stringify(run.aiStates));
ok('enemy soldiers shoot at the player', run.shotsHeard > 0, `${run.shotsHeard} shots`);
ok('allied fireteam deployed', run.allies >= 2, `${run.allies} allies`);
ok('hitHostile kills a hostile', run.kill === true, JSON.stringify(run.kill));
ok('kill pays a bounty', run.pay > 0, `+${run.pay} CR`);
ok('squad cleared -> rest -> next squad pipeline', run.restKind === 'rest', String(run.restKind));
ok('hostileTargets contract live (weapon/lock-on)', run.contracts === true);
if (run.err) console.log('RUNTIME ERR:', run.err);

// ---- 9. back to ZOMBIE MODE: combat.stop() is the exact path the mode
// switch uses (onStart calls it when the mode flips back) — run it on this
// page and drive the wave machine by hand (a second page wedges SwiftShader)
const zrun = await page.evaluate(async () => {
  const g = window.__WZ__.game;
  g.combat.stop();                                  // mode switch path
  const z = g.zombieMgr;
  z.restT = 0.1; z.wavesEnabled = true;
  for (let i = 0; i < 400 && g.zombieTargets().length === 0; i++) {
    z.update(0.05, g.playerPos, true);
    await new Promise((r) => setTimeout(r, 0));
  }
  return { zombies: g.zombieTargets().length, hostiles: g.hostiles.squads.length,
    enabled: z.wavesEnabled === true, mode: g.combatMode === false };
});
ok('combat.stop() re-enables zombie waves', zrun.enabled === true && zrun.mode === true, JSON.stringify(zrun));
ok('zombies spawn again (mode intact)', zrun.zombies > 0, JSON.stringify(zrun));
ok('hostiles cleared on mode switch', zrun.hostiles === 0, `${zrun.hostiles} left over`);

// ---- errors
ok('no page errors', errors.length === 0, errors.slice(0, 3).join(' || '));

await browser.close();
const fails = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - fails}/${results.length} checks passed`);
process.exit(fails ? 1 : 0);
