/* Probe v3: exact same-tick aim (no render-loop staleness), frozen zombie,
   pre-shot LOS readout -> decisive split between occlusion bug vs test artifact. */
import { chromium } from './lib/pw.mjs';

const log = (...a) => console.log('[probe]', ...a);
const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => log('[pageerror]', String(e).slice(0, 220)));

await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 250 });
await page.waitForFunction(() => document.getElementById('start') && !document.getElementById('start').classList.contains('hidden'), null, { timeout: 90000, polling: 250 });
log('booted');
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start').classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 250 });
log('deployed — walk mode');

// ---- deploy pocket scan: is the spawn point clear of close occluders? ----------
const pocket = await page.evaluate(() => {
  const { weapon: w, camera, THREE } = window.__WZ__;
  const eye = new THREE.Vector3(); camera.getWorldPosition(eye);
  const out = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
    const rc = new THREE.Raycaster(eye, dir, 0.05, 3.0);
    const hits = rc.intersectObjects(w._solidTargets(), false);
    out.push(hits.length ? +hits[0].distance.toFixed(2) : null);
  }
  const blocked = out.filter((d) => d !== null && d < 2.0).length;
  return { blockedUnder2m: blocked, rays: out, truckNow: window.__WZ__.game.truck.pos.toArray().map((v) => +v.toFixed(1)) };
});
log('POCKET  :', JSON.stringify(pocket));


await page.evaluate(() => {
  const { game: g, weapon: w } = window.__WZ__;
  window.__probe = { scan: 0, toZ: 0, toH: 0, toR: 0, toP: 0, toD: 0, impact: 0, tracer: 0, zDmg: 0, hDmg: 0 };
  const hs = w._hitscan.bind(w);
  w._hitscan = (def) => { window.__probe.scan++; return hs(def); };
  const zo = g.zombieMgr.damage.bind(g.zombieMgr);
  g.zombieMgr.damage = (z, a, p, cr) => { window.__probe.toZ++; window.__probe.zDmg += a; return zo(z, a, p, cr); };
  const ho = g.hostiles.damage.bind(g.hostiles);
  g.hostiles.damage = (s, a, p, hd) => { window.__probe.toH++; window.__probe.hDmg += a; return ho(s, a, p, hd); };
  const dh = g.dragonHit?.bind(g);
  if (dh) g.dragonHit = (...a) => { window.__probe.toD++; return dh(...a); };
  const im = w._spawnImpact?.bind(w);
  if (im) w._spawnImpact = (...a) => { window.__probe.impact++; return im(...a); };
  const tr = w._spawnTracer?.bind(w);
  if (tr) w._spawnTracer = (...a) => { window.__probe.tracer++; return tr(...a); };

  window.__aimExact = (tx, ty, tz) => {
    const c = window.__WZ__.controls, cam = window.__WZ__.camera, T = window.__WZ__.THREE;
    const eye = new T.Vector3(); cam.getWorldPosition(eye);
    const to = new T.Vector3(tx - eye.x, ty - eye.y, tz - eye.z);
    const yaw = Math.atan2(-to.x, -to.z);
    const pitch = Math.atan2(to.y, Math.hypot(to.x, to.z));
    c.yaw = yaw; c.pitch = pitch;
    cam.rotation.set(pitch, yaw, 0);       // same-tick: no render-loop staleness
    return +to.length().toFixed(2);
  };
  window.__clearBlockers = () => {
    const w = window.__WZ__.weapon, st = w.state;
    if (st) { st.reloading = false; st.mag = Math.max(st.mag ?? 0, 3); }
    w.cooldown = 0; w.switching = -1; w.boltAnim = 0;
  };
  window.__sphereDist = (c, cy, r) => {
    const T = window.__WZ__.THREE, cam = window.__WZ__.camera;
    const origin = new T.Vector3(); cam.getWorldPosition(origin);
    const dir = new T.Vector3(); cam.getWorldDirection(dir);
    const ox = origin.x - c.x, oy = origin.y - cy, oz = origin.z - c.z;
    const b = ox * dir.x + oy * dir.y + oz * dir.z;
    const disc = b * b - (ox * ox + oy * oy + oz * oz - r * r);
    return disc < 0 ? -1 : -b - Math.sqrt(disc);
  };
  window.__los = (t, tr = 0.5, hr = 0.26) => {
    const T = window.__WZ__.THREE, w = window.__WZ__.weapon;
    const fy = t.footY ?? ((t.pos?.y ?? 0) - 1.0);
    const tb = window.__sphereDist(t.pos, fy + 0.95, tr), th = window.__sphereDist(t.pos, fy + 1.58, hr);
    const origin = new T.Vector3(); window.__WZ__.camera.getWorldPosition(origin);
    const dir = new T.Vector3(); window.__WZ__.camera.getWorldDirection(dir);
    const rc = new T.Raycaster(origin, dir, 0.05, 140);
    const wh = rc.intersectObjects(w._solidTargets(), false);
    return { tDist: +Math.min(tb > 0 ? tb : 1e9, th > 0 ? th : 1e9).toFixed(2),
             worldHit: wh.length ? +wh[0].distance.toFixed(2) : null };
  };
  window.__shoot = async (getTarget, n, radii) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      const t = getTarget();
      const fy = t.footY ?? ((t.pos?.y ?? 0) - 1.0);
      const dist = window.__aimExact(t.pos.x, fy + 0.95, t.pos.z);
      const los = window.__los(t, radii?.[0] ?? 0.5, radii?.[1] ?? 0.26);
      const pre = { s: window.__probe.scan, z: window.__probe.toZ, h: window.__probe.toH,
                    d: window.__probe.toD, im: window.__probe.impact, tr: window.__probe.tracer };
      window.__clearBlockers();
      window.__WZ__.weapon.tryFire();
      await new Promise((r) => setTimeout(r, 220));
      const post = { s: window.__probe.scan, z: window.__probe.toZ, h: window.__probe.toH,
                     d: window.__probe.toD, im: window.__probe.impact, tr: window.__probe.tracer };
      const branch = Object.keys(pre).filter((k) => post[k] > pre[k]).join('+') || 'NONE';
      out.push({ i, dist, los, branch, hp: Math.round(t.hp ?? -1) });
    }
    return out;
  };
});
const weaponInfo = await page.evaluate(() => { const d = window.__WZ__.weapon.def; return { name: d.name || d.id, dmg: d.damage, cooldown: d.cooldown }; });
log('weapon:', JSON.stringify(weaponInfo));

// ---- 1. ZOMBIE (frozen) ---------------------------------------------------------
const zres = await page.evaluate(async () => {
  const g = window.__WZ__.game;
  const p = g.playerPos;
  const z = g.zombieMgr.spawnAt(p.x + 7, p.z + 1, { hp: 500 });
  if (!z) return { err: 'spawnAt returned null' };
  z.speed = 0;                       // freeze: aim stays valid
  z.state = 1;
  await new Promise((r) => setTimeout(r, 150));
  const hp0 = z.hp;
  const shots = await window.__shoot(() => z, 3, [0.55, 0.27]);
  return { hp0, hp1: z.hp, shots };
});
log('ZOMBIE  :', JSON.stringify(zres));

// ---- 2. HOSTILE (sanity) --------------------------------------------------------
const hres = await page.evaluate(async () => {
  const g = window.__WZ__.game;
  const p = g.playerPos;
  const h = await g.hostiles.spawn(p.x + 9, p.z - 3, { rank: 'grunt', force: true });
  if (!h) return { err: 'hostile spawn returned null' };
  await new Promise((r) => setTimeout(r, 150));
  const hp0 = h.hp;
  const shots = await window.__shoot(() => h, 2, [0.5, 0.26]);
  return { hp0, hp1: h.hp, shots };
});
log('HOSTILE :', JSON.stringify(hres));

// ---- 3. DRAGON ------------------------------------------------------------------
const dres = await page.evaluate(async () => {
  const g = window.__WZ__.game, T = window.__WZ__.THREE;
  const d = g.dragon;
  if (!d) return { err: 'no dragon object' };
  try { await d.ensureLoaded(); } catch (e) { return { err: 'ensureLoaded threw: ' + e }; }
  if (!d.loaded) return { err: 'dragon model still not loaded', failed: d.failed };
  if (!d.spawn(10)) return { err: 'dragon spawn returned false' };
  await new Promise((r) => setTimeout(r, 300));
  const hp0 = d.hp;
  const tg = d.targets();
  const shots = await window.__shoot(() => {
    const q = d.lockPoint(new T.Vector3());
    return { pos: q, footY: 0, hp: d.hp };
  }, 4, [1.15, 1.15]);
  return { hp0, hp1: d.hp, alive: d.alive, targetsAtStart: tg ? tg.map((t) => ({ r: t.r, head: t.head })) : null, shots };
});
log('DRAGON  :', JSON.stringify(dres));

const verdict = (name, r) => {
  if (r.err) return log(`VERDICT ${name}: SKIP — ${r.err}`);
  const took = (r.hp0 ?? 0) - (r.hp1 ?? 0);
  log(`VERDICT ${name}: ${took > 0 ? 'TAKES DAMAGE OK' : 'INVINCIBLE — BUG'} (hp ${r.hp0} -> ${r.hp1}, loss ${took})`);
};
verdict('ZOMBIE', zres); verdict('HOSTILE', hres); verdict('DRAGON', dres);
log('probe done');
await browser.close();
