// PHASE 3D FINAL VISUAL VERIFICATION — every shipped soldier skin, real paths:
//   PART A — the LOCAL player body (soldier roster: military / frank) driven by
//            REAL keyboard input through the full state matrix.
//   PART B — ALL SIX rigs through the REAL multiplayer RemoteAvatars path
//            (avatars.sync + avatars.tick: the exact production code remote
//            players use), one body per rig, the same state for all at once,
//            then death + weapon-follow + stand-back-up.
//   OUT=/tmp/render/p3d node scripts/phase3d_visual.mjs
import pw from './lib/pw.mjs';
import fs from 'fs';

const OUT = process.env.OUT || '/tmp/render/p3d';
fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log('[p3d]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage'] });
const page = await (await browser.newContext({ viewport: { width: 400, height: 300 } })).newPage();
let nerr = 0;
page.on('pageerror', (e) => { nerr++; log('pageerror:', String(e).slice(0, 200)); });
await page.addInitScript(() => {
  try {
    localStorage.setItem('wz.cam', 'tps');
    const ops = ['recruit', 'trooper', 'frank', 'military', 'scifi', 'robot', 'business'];
    localStorage.setItem('wz.operators.v1', JSON.stringify({ owned: ops, equipped: 'military' }));
    const sld = ['assault', 'recon', 'desert', 'ghost', 'urban', 'heavy'];
    localStorage.setItem('wz.soldiers.v1', JSON.stringify({ owned: sld, equipped: 'assault' }));
  } catch { /* */ }
});
// boot with retries: SwiftShader/Firebase waits are flaky in this sandbox
let booted = false;
for (let attempt = 1; attempt <= 3 && !booted; attempt++) {
  try {
    await page.goto((process.env.SERVER || 'http://localhost:3000') + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 150000, polling: 500 });
    booted = true;
  } catch (e) { log(`boot attempt ${attempt} failed:`, String(e).slice(0, 120)); }
}
if (!booted) { console.error('FATAL: game never booted'); process.exit(9); }
await page.evaluate(() => { const W = window.__WZ__; for (let i = 0; i < 5; i++) W.hud.menus.unlockGun(i); });
await page.evaluate(() => document.getElementById('deploybtn').click());
let deployed = false;
for (let attempt = 1; attempt <= 2 && !deployed; attempt++) {
  try {
    await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 150000, polling: 500 });
    deployed = true;
  } catch (e) {
    log(`deploy attempt ${attempt} failed — retrying click`);
    await page.evaluate(() => document.getElementById('deploybtn').click()).catch(() => {});
  }
}
if (!deployed) { console.error('FATAL: never deployed'); process.exit(9); }
log('deployed, TPS cam — PART A (local body, real input)');

const settle = () => page.evaluate(() => new Promise((res) => {
  let k = 0; const t = () => { if (++k >= 4) res(); else requestAnimationFrame(t); }; requestAnimationFrame(t);
}));
const anim = () => page.evaluate(() => {
  const a = window.__tps?.av?.anim;
  return a ? { cur: a.curName, cls: a.cls || '', ikw: +a.armIKW.toFixed(2), busy: a.busy } : null;
});
const shot = async (name) => {
  const st = await anim();
  try { await page.screenshot({ path: `${OUT}/${name}.png`, timeout: 30000 }); log(name, JSON.stringify(st)); }
  catch { log(name, 'SHOT SKIP', JSON.stringify(st)); }
};
const reframe = () => page.evaluate(() => {
  const g = window.__WZ__.game, sp = g._spawnRef || (g._spawnRef = g.playerPos.clone());
  g.playerPos.set(sp.x, sp.y, sp.z);
  const c = window.__WZ__.controls;
  c.groundY = sp.y; c.vy = 0;
  c.yaw = Math.PI; c.pitch = 0;
  window.__WZ__.camera.updateMatrixWorld(true);
});
const to = async (idx) => {
  await page.waitForFunction(() => !window.__WZ__.weapon.state?.reloading, null, { timeout: 60000, polling: 500 }).catch(() => {});
  await page.evaluate((i) => window.__WZ__.weapon.switchTo(i), idx);
  await page.waitForFunction((i) => { const w = window.__WZ__.weapon; return w.cur === i && w.switching < 0; }, idx, { timeout: 300000, polling: 500 });
  await page.waitForFunction(() => { const a = window.__tps?.av?.anim; return a && !a.busy; }, null, { timeout: 300000, polling: 500 }).catch(() => {});
  await settle();
};

// ---- PART A: military body (assault) — full matrix with real input
await reframe();
await to(1);                                   // AKM
await reframe(); await shot('a-mil-idle');
await page.keyboard.down('w'); await sleep(2200); await shot('a-mil-walk');
await page.keyboard.down('a'); await sleep(900); await shot('a-mil-strafe');
await page.keyboard.up('a');
await page.keyboard.down('s'); await sleep(1100); await shot('a-mil-back');
await page.keyboard.up('s');
await page.keyboard.down('Shift'); await sleep(1500); await shot('a-mil-sprint');
await page.keyboard.down(' '); await sleep(260); await shot('a-mil-jump');
await page.keyboard.up(' '); await page.keyboard.up('Shift');
await sleep(700); await shot('a-mil-land');
await page.keyboard.down('ControlLeft'); await sleep(1100); await shot('a-mil-crouch');
await page.keyboard.down('w'); await sleep(1300); await shot('a-mil-cwalk');
await page.keyboard.up('w'); await page.keyboard.up('ControlLeft'); await sleep(700);
// slide: sprint then C
await reframe();
await page.keyboard.down('w'); await page.keyboard.down('Shift'); await sleep(900);
await page.keyboard.down('c'); await sleep(420); await shot('a-mil-slide');
await page.keyboard.up('c'); await page.keyboard.up('Shift'); await page.keyboard.up('w'); await sleep(900);
await reframe();
await page.evaluate(() => window.__WZ__.weapon.setAds(true));
await sleep(900); await settle(); await shot('a-mil-aim');
await page.evaluate(() => window.__WZ__.weapon.tryFire());
await sleep(240); await shot('a-mil-fire');
await sleep(700); await page.evaluate(() => window.__WZ__.weapon.setAds(false)); await sleep(500);
await page.evaluate(() => { const w = window.__WZ__.weapon; if (w.state.mag === w.def.magSize) w.state.mag = Math.max(0, w.state.mag - 4); w.reload(); });
await sleep(1300); await shot('a-mil-reload'); await sleep(3200);
// RPG kneel (crouch + RPG)
await reframe(); await to(3);
await page.keyboard.down('ControlLeft'); await sleep(1400); await settle(); await shot('a-mil-rpg-kneel');
await page.keyboard.up('ControlLeft');
await page.keyboard.down('ControlLeft'); await page.keyboard.up('ControlLeft'); await sleep(900);   // untoggle crouch
// M9: sample reload variants through the real reload path (the M9 reload
// state lasts ~4 s — the long clip — so each attempt needs its full cycle
// before the next trigger or the weapon ignores it)
await reframe(); await to(4);
const seq = [];
for (let i = 0; i < 6; i++) {
  await page.evaluate(() => { const w = window.__WZ__.weapon; w.state.mag = Math.max(0, w.state.mag - 3); w.reload(); });
  await sleep(1150);
  const st = await anim(); seq.push(st?.cur || '?');
  if (st && /reload[23]/.test(st.cur)) await shot(`a-mil-m9-${st.cur.replace('s_pistol_', '')}`);
  await sleep(3400);
  await page.waitForFunction(() => !window.__WZ__.weapon.state?.reloading, null, { timeout: 30000, polling: 500 }).catch(() => {});
  await sleep(600);
}
log('m9 reload variant sequence (military):', seq.join(' -> '));
await page.keyboard.down('w'); await sleep(1400); await shot('a-mil-m9-walk');
await page.keyboard.up('w');

// ---- PART A2: frank body (ghost) — subset with real input
await page.evaluate(() => {
  localStorage.setItem('wz.soldiers.v1', JSON.stringify({ owned: ['assault', 'ghost'], equipped: 'ghost' }));
  location.reload();
});
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 300000, polling: 500 });
await page.evaluate(() => { const W = window.__WZ__; for (let i = 0; i < 7; i++) W.hud.menus.unlockGun(i); });
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 300000, polling: 500 });
log('frank body deployed');
await reframe(); await to(1);
await reframe(); await shot('a-frank-idle');
await page.keyboard.down('w'); await sleep(2000); await shot('a-frank-walk');
await page.keyboard.up('w'); await sleep(600);
await page.keyboard.down('Shift'); await page.keyboard.down('w'); await sleep(1400); await shot('a-frank-sprint');
await page.keyboard.up('Shift'); await page.keyboard.up('w'); await sleep(700);
await reframe();
await page.evaluate(() => window.__WZ__.weapon.setAds(true));
await sleep(900); await settle(); await shot('a-frank-aim');
await sleep(500); await page.evaluate(() => window.__WZ__.weapon.setAds(false)); await sleep(400);
await reframe(); await to(3);
await page.keyboard.down('ControlLeft'); await sleep(1400); await settle(); await shot('a-frank-rpg-kneel');
await page.keyboard.up('ControlLeft');
await page.keyboard.down('ControlLeft'); await page.keyboard.up('ControlLeft'); await sleep(600);   // untoggle crouch

// ---- PART B: all six rigs through the REAL RemoteAvatars path
log('PART B — avatar row (recruit/frank/military/scifi/robot/business)');
await page.evaluate(() => {
  const W = window.__WZ__, g = W.game;
  const sp = g.playerPos.clone();
  const yaw = W.controls.yaw;
  const fwd = new W.THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));   // camera forward (YXZ)
  const right = new W.THREE.Vector3(fwd.z, 0, -fwd.x);
  const base = sp.clone().addScaledVector(fwd, 7.5);
  const RIGS = ['recruit', 'frank', 'military', 'scifi', 'robot', 'business'];
  const mk = (i) => ({
    uid: 'p3d-' + i, name: RIGS[i].toUpperCase(), op: RIGS[i],
    x: base.x + right.x * (i - 2.5) * 2.4, y: sp.y, z: base.z + right.z * (i - 2.5) * 2.4,
    ry: yaw, weapon: 1, mode: 'idle', hp: 100, alive: true, wave: 1, kills: 0
  });
  window.__p3d = { recs: [0, 1, 2, 3, 4, 5].map(mk), base, fwd, right, yaw, RIGS, dt: 0, last: performance.now(), drive: null };
  // per-frame driver: sync() every frame like the real remote feed does
  window.__p3d.drive = (tNow) => {
    const P = window.__p3d;
    P.dt = Math.min(0.1, (tNow - P.last) / 1000); P.last = tNow;
    window.__avatars.sync(P.recs);
    requestAnimationFrame(P.drive);
  };
  requestAnimationFrame(window.__p3d.drive);
});
await page.waitForFunction(() => {
  const A = window.__avatars;
  return [...A.map.values()].filter((a) => a.body && a.body.userData.animRig).length >= 6;
}, null, { timeout: 300000, polling: 500 });
log('all 6 avatar bodies built');
const setMode = (mode, move) => page.evaluate(({ mode, move }) => {
  const P = window.__p3d;
  for (const r of P.recs) {
    r.mode = mode;
    if (move != null) { r.x = P.base.x + P.right.x * (P.RIGS.indexOf(r.op) - 2.5) * 2.4 + P.fwd.x * move; r.z = P.base.z + P.right.z * (P.RIGS.indexOf(r.op) - 2.5) * 2.4 + P.fwd.z * move; }
    else { r.x = P.base.x + P.right.x * (P.RIGS.indexOf(r.op) - 2.5) * 2.4; r.z = P.base.z + P.right.z * (P.RIGS.indexOf(r.op) - 2.5) * 2.4; }
    if (r.weapon !== 1 && mode !== 'reload') { /* weapon stays per script */ }
  }
}, { mode, move });
const rowState = () => page.evaluate(() => {
  const out = {};
  for (const a of window.__avatars.map.values()) {
    out[a.data.op] = {
      cur: a.anim ? a.anim.curName : '(none)', cls: a.anim?.cls || '', baked: !!a._baked,
      ikw: a.anim ? +a.anim.armIKW.toFixed(2) : null, down: !!a._down
    };
  }
  return out;
});
const rowShot = async (name) => { const st = await rowState(); try { await page.screenshot({ path: `${OUT}/${name}.png`, timeout: 30000 }); log(name, JSON.stringify(st)); } catch { log(name, 'SHOT SKIP'); } return st; };
// camera framing: aim the local player camera at the row (stand back, look at it)
await page.evaluate(() => {
  const P = window.__p3d, W = window.__WZ__;
  W.controls.yaw = P.yaw; W.controls.pitch = -0.08;
});
await sleep(1500); await settle();
await setMode('idle', null); await sleep(2200); await rowShot('b-row-idle');
// walk: advance positions each frame through the driver
await page.evaluate(() => {
  const P = window.__p3d;
  P._walk = (tNow) => {
    const dt = P.dt;
    for (const r of P.recs) { r.mode = 'walk'; r.x += P.fwd.x * 2.2 * dt; r.z += P.fwd.z * 2.2 * dt; }
    window.__avatars.sync(P.recs);
    P._walk && requestAnimationFrame(P._walk);
  };
  P._walk && requestAnimationFrame(P._walk);
});
await sleep(1800); await rowShot('b-row-walk');
await page.evaluate(() => { const P = window.__p3d; P._walk = null; });   // stop walker (drive keeps syncing)
await sleep(200);
await page.evaluate(() => {
  const P = window.__p3d;
  P._run = (tNow) => { const dt = P.dt;
    for (const r of P.recs) { r.mode = 'run'; r.x += P.fwd.x * 4.5 * dt; r.z += P.fwd.z * 4.5 * dt; }
    window.__avatars.sync(P.recs); requestAnimationFrame(P._run); };
  P._run && requestAnimationFrame(P._run);
});
await sleep(1500); await rowShot('b-row-run');
await page.evaluate(() => { window.__p3d._run = null; }); await sleep(200);
await page.evaluate(() => {
  const P = window.__p3d;
  P._spr = (tNow) => { const dt = P.dt;
    for (const r of P.recs) { r.mode = 'sprint'; r.x += P.fwd.x * 6.2 * dt; r.z += P.fwd.z * 6.2 * dt; }
    window.__avatars.sync(P.recs); requestAnimationFrame(P._spr); };
  P._spr && requestAnimationFrame(P._spr);
});
await sleep(1400); await rowShot('b-row-sprint');
await page.evaluate(() => { window.__p3d._spr = null; }); await sleep(300);
await setMode('idle', null); await sleep(1200);
// strafe right + backpedal (real sideways velocity through the yaw frame)
await page.evaluate(() => {
  const P = window.__p3d;
  P._str = (tNow) => { const dt = P.dt;
    for (const r of P.recs) { r.mode = 'walk'; r.x += P.right.x * 1.8 * dt; r.z += P.right.z * 1.8 * dt; }
    window.__avatars.sync(P.recs); requestAnimationFrame(P._str); };
  P._str && requestAnimationFrame(P._str);
});
await sleep(1400); await rowShot('b-row-strafe');
await page.evaluate(() => { window.__p3d._str = null; }); await sleep(200);
await page.evaluate(() => {
  const P = window.__p3d;
  P._bak = (tNow) => { const dt = P.dt;
    for (const r of P.recs) { r.mode = 'walk'; r.x -= P.fwd.x * 1.4 * dt; r.z -= P.fwd.z * 1.4 * dt; }
    window.__avatars.sync(P.recs); requestAnimationFrame(P._bak); };
  P._bak && requestAnimationFrame(P._bak);
});
await sleep(1400); await rowShot('b-row-back');
await page.evaluate(() => { window.__p3d._bak = null; }); await sleep(300);
// jump + land
await setMode('jump', null); await sleep(420); await rowShot('b-row-jump');
await setMode('idle', null); await sleep(1400); await rowShot('b-row-land');
// crouch + cwalk + slide
await setMode('crouch', null); await sleep(1600); await rowShot('b-row-crouch');
await page.evaluate(() => {
  const P = window.__p3d;
  P._cwk = (tNow) => { const dt = P.dt;
    for (const r of P.recs) { r.mode = 'cwalk'; r.x += P.fwd.x * 1.2 * dt; r.z += P.fwd.z * 1.2 * dt; }
    window.__avatars.sync(P.recs); requestAnimationFrame(P._cwk); };
  P._cwk && requestAnimationFrame(P._cwk);
});
await sleep(1500); await rowShot('b-row-cwalk');
await page.evaluate(() => { window.__p3d._cwk = null; }); await sleep(300);
await page.evaluate(() => {
  const P = window.__p3d;
  P._sld = (tNow) => { const dt = P.dt;
    for (const r of P.recs) { r.mode = 'slide'; r.x += P.fwd.x * 2.6 * dt; r.z += P.fwd.z * 2.6 * dt; }
    window.__avatars.sync(P.recs); requestAnimationFrame(P._sld); };
  P._sld && requestAnimationFrame(P._sld);
});
await sleep(900); await rowShot('b-row-slide');
await page.evaluate(() => { window.__p3d._sld = null; }); await sleep(800);
log('PART B done part 1 — weapons: pistols for reload2/3, RPG for kneel');

// per-rig weapons: 2 pistol rigs (M9), 2 RPG rigs, 2 rifle rigs
await page.evaluate(() => {
  const P = window.__p3d;
  const WPN = { recruit: 1, frank: 4, military: 3, scifi: 4, robot: 3, business: 1 };
  for (const r of P.recs) r.weapon = WPN[r.op];
});
await sleep(6000);   // swap-down / swap-up cycle per avatar (real _swapGun path)
await setMode('idle', null); await sleep(1500);

// aim across the row (weapon-class aim clips + re-seated hands)
await setMode('aim', null); await sleep(2000); await rowShot('b-row-aim');
await setMode('idle', null); await sleep(1200);
// weaponized walk: pistol rigs on the newly baked s_pistol_walk, rpg rigs shouldered
await page.evaluate(() => {
  const P = window.__p3d;
  P._w2 = (tNow) => { const dt = P.dt;
    for (const r of P.recs) { r.mode = 'walk'; r.x += P.fwd.x * 2.0 * dt; r.z += P.fwd.z * 2.0 * dt; }
    window.__avatars.sync(P.recs); P._w2 && requestAnimationFrame(P._w2); };
  requestAnimationFrame(P._w2);
});
await sleep(1800); await rowShot('b-row-walk-armed');
await page.evaluate(() => { window.__p3d._w2 = null; }); await sleep(300);

// pistol reload variants: 8 real reload triggers per pistol rig, log every clip
const pistolRigs = ['frank', 'scifi'];
const reloadSeq = {};
for (const rig of pistolRigs) {
  reloadSeq[rig] = [];
  for (let i = 0; i < 8; i++) {
    await setMode('idle', null); await sleep(500);
    await page.evaluate((r) => { const rec = window.__p3d.recs.find((x) => x.op === r); rec.mode = 'reload'; }, rig);
    await sleep(1000);
    const st = await rowState();
    const cur = st[rig]?.cur || '?';
    reloadSeq[rig].push(cur);
    if (/reload[23]/.test(cur)) await page.screenshot({ path: `${OUT}/b-${rig}-${cur.replace(/^s_/, '')}.png`, timeout: 30000 }).catch(() => {});
    await sleep(1800);
  }
  log(`reload sequence ${rig}:`, reloadSeq[rig].join(' -> '));
}
// RPG kneel close-up: pull the two RPG rigs forward, others step back
await page.evaluate(() => {
  const P = window.__p3d;
  for (const r of P.recs) {
    const i = P.RIGS.indexOf(r.op);
    const near = (r.op === 'military' || r.op === 'robot');
    r.mode = 'crouch';
    r.x = P.base.x + P.right.x * (near ? (i - 2.5) * 2.4 : (i - 2.5) * 9) + P.fwd.x * (near ? 4.2 : -3);
    r.z = P.base.z + P.right.z * (near ? (i - 2.5) * 2.4 : (i - 2.5) * 9) + P.fwd.z * (near ? 4.2 : -3);
  }
});
await sleep(2400); await rowShot('b-row-rpg-kneel');
// hand-contact metrics (all rigs, kneel + aim stance)
const contact = () => page.evaluate(() => {
  const V = window.__WZ__.THREE.Vector3;
  const out = {};
  for (const a of window.__avatars.map.values()) {
    const b = a.body; if (!b) continue;
    b.updateMatrixWorld(true);
    let gun = b.userData.gunInfo?.gun || null;
    const hands = {};
    b.traverse((o) => {
      if (!o.isBone) return;
      const c = o.name.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!hands.R && /^(rhand|mixamorigrighthand|bip01rhand|rhand1)/.test(c)) hands.R = o;
      if (!hands.L && /^(lhand|mixamoriglefthand|bip01lhand|lhand1)/.test(c)) hands.L = o;
    });
    const gp = gun ? gun.getWorldPosition(new V()) : null;
    const d = (bone) => bone && gp ? +bone.getWorldPosition(new V()).distanceTo(gp).toFixed(2) : null;
    out[a.data.op] = { mode: a.data.mode, L: d(hands.L), R: d(hands.R), gun: !!gun };
  }
  return out;
});
log('hand-contact (kneel/crouch):', JSON.stringify(await contact()));
await rowShot('b-row-rpg-kneel-hands');
await setMode('aim', null); await sleep(1800);
log('hand-contact (aim):', JSON.stringify(await contact()));
await setMode('idle', null); await sleep(1200);

// DEATH: the real MP death path (p.alive=false -> die() + weapon freeze)
await page.evaluate(() => { for (const r of window.__p3d.recs) { r.alive = false; r.mode = 'idle'; } });
await sleep(300);
const dieNames = await rowState();
log('death clip picks:', JSON.stringify(Object.fromEntries(Object.entries(dieNames).map(([k, v]) => [k, v.cur]))));
await sleep(2600); await rowShot('b-row-death');
const deathCheck = await page.evaluate(() => {
  const V = window.__WZ__.THREE.Vector3;
  const out = {};
  for (const a of window.__avatars.map.values()) {
    const b = a.body; if (!b) continue;
    b.updateMatrixWorld(true);
    let gun = b.userData.gunInfo?.gun || null;
    const bp = b.getWorldPosition(new V());
    out[a.data.op] = {
      down: !!a._down, cur: a.anim ? a.anim.curName : '?',
      bodyRotX: +b.rotation.x.toFixed(2),
      gunStillThere: !!gun,
      gunNearBody: gun ? +gun.getWorldPosition(new V()).distanceTo(bp).toFixed(2) : null,
      gunParentIsBone: !!(gun && gun.parent && gun.parent.isBone)
    };
  }
  return out;
});
log('death check:', JSON.stringify(deathCheck));
// RECOVERY: alive=true -> reset() stands the body back up
await page.evaluate(() => { for (const r of window.__p3d.recs) { r.alive = true; r.mode = 'idle'; } });
await sleep(1800); await rowShot('b-row-recovery');
const recCheck = await rowState();
log('recovery check:', JSON.stringify(Object.fromEntries(Object.entries(recCheck).map(([k, v]) => [k, v.cur]))));

console.log(JSON.stringify({ nerr, reloadSeq }), 'page errors + reload sequences');
await browser.close();
console.log('[p3d] matrix done →', OUT);
