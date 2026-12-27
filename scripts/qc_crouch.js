/**
 * QC: CROUCH system + shoot-while-moving animation layer + slide regression.
 * Two real browser clients on a local Colyseus server (DM mode, no zombies).
 *
 * SwiftShader renders ~0.3-1 fps with two pages, so real-time waits flake.
 * Everything time-based drives the REAL update functions manually with a
 * fixed 1/60 timestep inside page.evaluate (qc_zombie harness approach):
 * input still goes through the real key state / key events, netcode still
 * goes through the real __online.tick -> server -> snapshot path.
 *
 * HONEST SCOPE NOTE: both clients are scripted Playwright pages driving the
 * real game code. That proves the wiring works end to end; it is NOT
 * "two humans played it".
 */
import { chromium } from './lib/pw.mjs';

const results = [];
const ok = (name, pass, detail = '') => {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${detail}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ headless: false, args: ['--no-sandbox'] });
const errors = { host: [], guest: [] };
const mkPage = async (tag, seedUid = null) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  if (seedUid) await ctx.addInitScript((u) => { try { localStorage.setItem('wz.online.uid', u); } catch {} }, seedUid);
  const page = await ctx.newPage();
  page.on('console', (m) => {
    // GLB-embedded materials (Shoesmat, Lantern_01_glass, sm004_body, ...) can
    // fail THREE's shader VALIDATE_STATUS under SwiftShader (software GL) only
    // — the scene renders correctly (verified via canvas captures). Not a JS
    // error and not part of what this QC tests. Real JS exceptions (pageerror)
    // are still always counted.
    if (m.type() === 'error' && !/Unknown extension|Couldn't load texture blob|Firebase|net::ERR|VALIDATE_STATUS/i.test(m.text()))
      errors[tag].push('console: ' + m.text().slice(0, 140));
  });
  // requestPointerLock failures are environmental in the harness (no user
  // gesture / no real display) — they predate this change set
  page.on('pageerror', (e) => {
    if (/pointer lock/i.test(e.message)) return;
    errors[tag].push('pageerror: ' + e.message.slice(0, 120) + ' @ ' + (e.stack || '').split('\n')[1]?.trim().slice(0, 110));
  });
  await page.goto('http://localhost:3000/?wzserver=ws://localhost:2567', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__WZ__ && window.__WZ__.weapon, null, { timeout: 180000 });
  // keep the software-GL page light so the websocket pings always get serviced
  // (a starved main thread lets the server time the socket out mid-test)
  await page.evaluate(() => { try { window.__WZ__.renderer.setPixelRatio(0.35); } catch {} });
  return page;
};

console.log('booting host client...');
const host = await mkPage('host', 'uFRANK02');   // uid hash picks the SGT. FRANK body (baked clips)
console.log('booting guest client...');
const guest = await mkPage('guest');

/* ---------- room flow (DM) ---------- */
const lobby = async (page) => {
  await page.evaluate(() => window.__WZ__.hud.menus._tab('online'));
  await page.waitForSelector('#on-create', { timeout: 30000 });
};
console.log('room flow...');
await lobby(host);
await host.selectOption('#on-mode', 'dm');
await host.click('#on-create');
await host.waitForSelector('#on-start', { timeout: 120000 });

await lobby(guest);
await guest.click('#on-refresh');
await guest.waitForSelector('[data-join]', { timeout: 30000 });
await guest.click('[data-join]');
await guest.waitForFunction(() => window.__online?.net?.room, null, { timeout: 60000 });

await host.click('#on-start');
const running = async (page) => page.waitForFunction(
  () => window.__online?.running() && document.getElementById('start')?.classList.contains('hidden'),
  null, { timeout: 90000 });
await running(host);
await running(guest);
ok('1. dm room: two real clients deployed', true);

const hostUid = await host.evaluate(() => window.__online.net.uid);

/** drive the real controller N fixed steps (1/60) on a page */
const drive = (page, n = 60, sendNet = false) => page.evaluate(({ n, sendNet }) => {
  const c = window.__controls;
  for (let i = 0; i < n; i++) c.update(1 / 60);
  if (sendNet) for (let i = 0; i < 2; i++) window.__online.tick(1 / 30);
  return { y: window.__WZ__.camera.position.y, cr: c.crouchLow, crouched: c.crouched, slideT: c.slideT };
}, { n, sendNet });

const guestState = () => guest.evaluate((uid) => {
  const a = window.__avatars?.map?.get(uid);
  window.__avatars?.tick?.(1 / 30, window.__WZ__.camera);
  return a ? {
    exists: true, baked: !!a._baked, animOk: !!a.anim?.ok, rig: !!a.rig, cr: a.rig ? a.rig.cr : null,
    mode: a?.data?.mode, clip: a?.anim?.curName,
    uAction: !!a?.anim?.uAction, kick: a?.body?.userData?.gunState?.kick > 0,
    rootY: a.root.position.y, y: a.data.y
  } : { exists: false, mapSize: window.__avatars?.map?.size ?? -1 };
}, hostUid);

/* ---------- 2. LOCAL crouch ---------- */
// make sure we start standing (drive a few frames so any leftover easing settles)
await drive(host, 60);
const y0 = (await drive(host, 1)).y;
await host.keyboard.down('ControlLeft'); await host.keyboard.up('ControlLeft');   // real input path
const crouchFlag = (await drive(host, 45)).crouched;                               // ~0.75 s of sim
const cDrop = y0 - (await drive(host, 45)).y;                                      // converged
ok('2a. crouch toggle + eye-height drop (>=0.45 m)', crouchFlag && cDrop >= 0.45, `drop=${cDrop.toFixed(2)}m`);

// crouch movement: real key state, real controller integration
const cSpeed = await host.evaluate(() => {
  const c = window.__controls;
  c.keys['KeyW'] = true;
  const p0 = c.position.clone();
  for (let i = 0; i < 120; i++) c.update(1 / 60);          // 2 s of sim
  c.keys['KeyW'] = false;
  return Math.hypot(c.position.x - p0.x, c.position.z - p0.z) / 2;
});
ok('2b. crouch movement speed ~2.1 m/s (walk 4.6)', cSpeed > 1.5 && cSpeed < 2.9, `v=${cSpeed.toFixed(2)} m/s`);

// sprint must NOT apply while crouched
const sSpeed = await host.evaluate(() => {
  const c = window.__controls;
  c.keys['KeyW'] = true; c.keys['ShiftLeft'] = true;
  const p0 = c.position.clone();
  for (let i = 0; i < 120; i++) c.update(1 / 60);
  c.keys['KeyW'] = false; c.keys['ShiftLeft'] = false;
  return Math.hypot(c.position.x - p0.x, c.position.z - p0.z) / 2;
});
ok('2c. sprint blocked while crouched (no 7.2 m/s)', sSpeed < 3.4, `v=${sSpeed.toFixed(2)} m/s`);

/* ---------- 3. overhead stand-block ---------- */
const overhead = await host.evaluate(() => {
  const c = window.__controls;
  const o = { rect: [c.position.x - 0.6, c.position.z - 0.6, c.position.x + 0.6, c.position.z + 0.6], y0: c.groundY + 1.3, y1: c.groundY + 2.1 };
  c.obstacles.push(o);
  const blocked = !c.canStand();
  const refused = c.toggleCrouch(false) === false && c.crouched === true;
  c.obstacles.splice(c.obstacles.indexOf(o), 1);
  const freed = c.canStand();
  return { blocked, refused, freed };
});
ok('3. overhead obstacle blocks standing up', overhead.blocked && overhead.refused && overhead.freed,
  JSON.stringify(overhead));

/* ---------- 4. slide regression (independent of crouch) ---------- */
await host.keyboard.down('ControlLeft'); await host.keyboard.up('ControlLeft'); // stand up (headroom clear)
await drive(host, 90);                                                         // ease fully up
const yStand = (await drive(host, 1)).y;
ok('4-pre. standing height restored after crouch', Math.abs(yStand - y0) < 0.1, `y=${yStand.toFixed(2)} y0=${y0.toFixed(2)}`);
const p0pos = await host.evaluate(() => ({ x: window.__controls.position.x, z: window.__controls.position.z }));
await host.keyboard.down('KeyC'); await host.keyboard.up('KeyC');              // real input path
const ride = await host.evaluate(({ p0, yStand }) => {
  const c = window.__controls;
  let maxDrop = 0, sawSlide = false;
  for (let i = 0; i < 150; i++) {                                              // ride the whole slide out
    c.update(1 / 60);
    if (c.slideT > 0) sawSlide = true;
    maxDrop = Math.max(maxDrop, yStand - window.__WZ__.camera.position.y);
  }
  return { dist: Math.hypot(c.position.x - p0.x, c.position.z - p0.z), maxDrop, sawSlide, slideT: c.slideT, crouched: c.crouched };
}, { p0: p0pos, yStand });
ok('4a. slide still fires on its own key (C), eye drops ~0.95m, momentum burst',
  ride.sawSlide && ride.maxDrop > 0.7 && ride.dist > 3,
  `dist=${ride.dist.toFixed(1)}m drop=${ride.maxDrop.toFixed(2)} sawSlide=${ride.sawSlide}`);
ok('4b. slide ends by itself, crouch state unaffected', ride.slideT === 0 && ride.crouched === false,
  `slideT=${ride.slideT} crouched=${ride.crouched}`);

/* ---------- 5. REMOTE crouch sync ---------- */
let avatarReady = false;
for (let i = 0; i < 30 && !avatarReady; i++) {
  await drive(host, 30, true);          // keep sending our state
  const g = await guestState();
  // ready = body loaded AND an animation layer attached (baked clips or the
  // procedural rig) — non-baked operator skins crouch through the rig
  avatarReady = g.exists && (g.baked || g.rig);
  if (!avatarReady) await sleep(1000);
}
ok('5-pre. guest has the host avatar with an animation layer ready', avatarReady);

if (avatarReady) {
  const settle = () => sleep(1500);   // let the busy guest main thread drain queued snaps
  // host crouches in place -> remote sees crouch + a crouch-family clip
  await host.keyboard.down('ControlLeft'); await host.keyboard.up('ControlLeft');
  await drive(host, 60, true);
  await drive(host, 10);
  await settle();
  const cSt = await guestState();
  // host walks while crouched -> cwalk mode drives the remote legs.
  // Keys stay held across the observation window so every state sent during
  // the poll carries a real moving-crouch snapshot (no stale-move race).
  await host.evaluate(() => { window.__controls.keys['KeyW'] = true; });
  let wSt = null;
  const tw = Date.now();
  while (Date.now() - tw < 12000) {
    await drive(host, 30, true);            // simulate + send while walking crouched
    const g = await guestState();
    if (g.mode === 'cwalk') { wSt = g; break; }
    await sleep(400);
  }
  await host.evaluate(() => {
    const c = window.__controls;
    c.keys['KeyW'] = false;
    for (let i = 0; i < 30; i++) c.update(1 / 60);   // settle moveState
    for (let i = 0; i < 2; i++) window.__online.tick(1 / 30);
  });
  // stand up again -> back to idle/run locomotion
  await host.keyboard.down('ControlLeft'); await host.keyboard.up('ControlLeft');
  await drive(host, 60, true);
  await drive(host, 10);
  await settle();
  const uSt = await guestState();
  const isC = (s) => /^s_c/.test(s || '');
  ok('5. remote crouch: stance + crouch posture on the guest, back to stand after',
    cSt.mode === 'crouch' && (cSt.baked ? isC(cSt.clip) : (cSt.cr ?? 0) > 0.35)
    && !!wSt && wSt.mode === 'cwalk' && (wSt.baked ? isC(wSt.clip) : (wSt.cr ?? 0) > 0.35)
    && (uSt.mode === 'idle' || uSt.mode === 'run') && (uSt.baked ? !isC(uSt.clip) : (uSt.cr ?? 1) < 0.25),
    `crouch=${cSt.mode}/${cSt.clip}/cr${cSt.cr?.toFixed(2)} cwalk=${wSt?.mode}/${wSt?.clip}/cr${wSt?.cr?.toFixed(2)} stand=${uSt.mode}/${uSt.clip}/cr${uSt.cr?.toFixed(2)}`);

  /* ---------- 6. remote shoot WHILE moving (upper-body layer) ---------- */
  // count fire relays on the guest (wrapping, not replacing, the handler)
  await guest.evaluate(() => {
    const net = window.__online.net;
    window.__fireN = 0;
    const orig = net.on_fire;
    net.on_fire = (m) => { window.__fireN++; orig(m); };
  });
  await host.evaluate(() => {
    const c = window.__controls;
    c.keys['KeyW'] = true;
    for (let i = 0; i < 45; i++) c.update(1 / 60);        // walking while shooting
    const q = { x: c.position.x, y: c.position.y, z: c.position.z };
    const d = { x: Math.sin(c.yaw), y: 0, z: Math.cos(c.yaw) };
    window.__online.fireFrom(q, d, 0, 0);                 // the exact relay weapon.js calls
    c.keys['KeyW'] = false;
  });
  // poll the busy guest main thread: the upper layer lives ~0.73 s once it starts
  let shot = null;
  const t0 = Date.now();
  while (Date.now() - t0 < 12000) {
    const g = await guestState();
    if ((g.uAction || g.kick) && !shot) shot = g;
    if (g.uAction) { shot = g; break; }
    await sleep(300);
  }
  const fireN = await guest.evaluate(() => window.__fireN).catch(() => -1);
  ok('6. remote shoot-while-moving: upper-body shot over a live stride',
    !!shot && shot.uAction && shot.kick && shot.clip !== 's_shoot' && fireN >= 1,
    `fireRelays=${fireN} upperLayer=${shot?.uAction} kick=${shot?.kick} locomotion=${shot?.clip}`);

  /* ---------- 7. remote slide sync preserved ---------- */
  await host.keyboard.down('KeyC'); await host.keyboard.up('KeyC');
  let slSt = null;
  const t1 = Date.now();
  while (Date.now() - t1 < 12000) {
    const g = await guestState();
    if (g.mode === 'slide') { slSt = g; break; }
    await sleep(300);
  }
  await drive(host, 150, true);                           // slide fully out + resend
  let after = null;
  const t2 = Date.now();
  while (Date.now() - t2 < 12000) {
    const g = await guestState();
    if (g.mode !== 'slide') { after = g; break; }
    await sleep(300);
  }
  ok('7. slide sync untouched (remote sees slide, then locomotion resumes)',
    !!slSt && !!after && after.clip !== 's_shoot',
    `slide=${slSt?.mode} after=${after?.mode}/${after?.clip}`);
} else {
  const g = await guestState();
  ok('5. guest avatar diagnostics', false, JSON.stringify(g));
}

/* ---------- 8. errors ---------- */
const errCount = errors.host.length + errors.guest.length;
ok('8. no page errors on either client', errCount === 0, errors.host.concat(errors.guest).slice(0, 3).join(' | '));

const passed = results.filter((r) => r.pass).length;
console.log(`\n${passed}/${results.length} checks passed`);
await browser.close();
process.exit(passed === results.length ? 0 : 1);
