// QC: PHASE 7 — performance & leak sweep.
// A. draw calls / geometries / textures at the QC quality preset
// B. spawn->kill->prune 20 hostiles: scene + GPU pools must return to baseline
//    (no geometry/texture growth = no leak in the combat loop)
// C. 40 weapon shots + explosions: pooled FX must not grow the renderer stats
// Run: node scripts/qc_perf.mjs   (dev server on :3000)
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';

const log = (...a) => console.log('[qc-perf]', ...a);
const fails = [];
const check = (name, cond, extra = '') => {
  log(`${cond ? 'PASS' : 'FAIL'} — ${name}${extra ? ' :: ' + extra : ''}`);
  if (!cond) fails.push(name);
};

const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 640, height: 360 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + String(e).slice(0, 160)));
await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.game.ballistics,
  null, { timeout: 240000, polling: 250 });
await page.evaluate(() => { window.__WZ__.game.hud.onQuality?.(1); });
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden')
  && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 250 });
log('deployed');

const stats = () => page.evaluate(() => {
  const W = window.__WZ__;
  let tris = 0, meshes = 0;
  W.scene.traverse((o) => { if (o.isMesh || o.isPoints || o.isLine) { meshes++; } });
  const r = W.renderer.info;
  return {
    calls: r.render.calls,
    geoms: r.memory.geometries,
    texs: r.memory.textures,
    meshes,
    hostiles: W.game.hostiles.squads.length,
    heap: performance.memory ? performance.memory.usedJSHeapSize : 0,
  };
});

await page.evaluate(() => { for (const z of window.__WZ__.zombies?.zombies || []) z.active = false; });
await new Promise((r) => setTimeout(r, 2500));
const base = await stats();
log('baseline:', JSON.stringify(base));
check('render draw calls sane at QC preset (< 260)', base.calls > 0 && base.calls < 260, `calls=${base.calls}`);
check('geometry pool bounded (< 1200)', base.geoms < 1200, `geoms=${base.geoms}`);
check('texture pool bounded (< 500)', base.texs < 500, `texs=${base.texs}`);

/* ===== B. spawn / kill / prune 20 hostiles ===== */
const churn = await page.evaluate(async () => {
  const W = window.__WZ__, g = W.game;
  const p = g.playerPos;
  let killed = 0, spawned = 0;
  for (let i = 0; i < 20; i++) {
    const h = await g.hostiles.spawn(p.x + 12, p.z + 6 + i, { force: true, rank: i % 3 ? 'regular' : 'grunt' });
    if (!h) continue;
    spawned++;
    g.hitHostile(h, 99999, h.pos.clone().setY(1), false);   // one-shot kill
    if (h.state === 5) killed++;
    g.hostiles.update(0.5);
  }
  // fast-forward past the 14 s corpse prune (deadT > 14)
  for (let i = 0; i < 40; i++) g.hostiles.update(0.6);
  return { spawned, killed, left: g.hostiles.squads.length };
});
check('all churned hostiles die from a lethal hit', churn.spawned >= 18 && churn.killed === churn.spawned,
  `spawned=${churn.spawned} killed=${churn.killed}`);
check('corpses are pruned after the linger window (<= 2 left)', churn.left <= 2, `left=${churn.left}`);

const after = await stats();
log('after churn:', JSON.stringify(after));
check('geometry pool returns to baseline (+/- 30) after churn', Math.abs(after.geoms - base.geoms) <= 30,
  `${base.geoms} -> ${after.geoms}`);
check('texture pool returns to baseline (+/- 12) after churn', Math.abs(after.texs - base.texs) <= 12,
  `${base.texs} -> ${after.texs}`);

/* ===== C. fire 40 rounds + 3 explosions — pooled FX stay pooled ===== */
const fire = await page.evaluate(() => {
  const W = window.__WZ__, g = W.game, w = W.weapon;
  for (let i = 0; i < 40; i++) {
    w.state.mag = 30; w.state.reserve = 90; w.state.reloading = false; w.switching = -1; w.cooldown = 0;
    try { w.tryFire(); } catch (e) { return { err: String(e).slice(0, 120) }; }
  }
  try { w.explodeAt(g.playerPos.clone().add(new W.THREE.Vector3(6, 0, 6))); } catch (e) { return { err: String(e).slice(0, 120) }; }
  try { w.explodeAt(g.playerPos.clone().add(new W.THREE.Vector3(-8, 0, 4))); } catch (e) { return { err: String(e).slice(0, 120) }; }
  try { w.explodeAt(g.playerPos.clone().add(new W.THREE.Vector3(2, 0, -9))); } catch (e) { return { err: String(e).slice(0, 120) }; }
  return { ok: true };
});
check('40 shots + 3 explosions run without throwing', !fire.err, fire.err || '');

const final = await stats();
log('final:', JSON.stringify(final));
check('geometry pool still bounded after combat (+/- 30 vs baseline)', Math.abs(final.geoms - base.geoms) <= 30,
  `${base.geoms} -> ${final.geoms}`);
check('texture pool still bounded (+/- 12 vs baseline)', Math.abs(final.texs - base.texs) <= 12,
  `${base.texs} -> ${final.texs}`);

const realErrs = errs.filter((e) => !/favicon|firestore|gstatic|ERR_/i.test(e));
check('no page errors during the whole sweep', realErrs.length === 0, realErrs.slice(0, 3).join(' | '));
await browser.close();
log(fails.length ? `RESULT: FAIL (${fails.length})` : 'RESULT: ALL PASS');
process.exit(fails.length ? 1 : 0);
