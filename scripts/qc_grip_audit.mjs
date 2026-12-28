/* GRIP AUDIT probe 1/2 — body-level verification of the SHARED in-game grip
   system (poseWithGun via buildSoldier — the same path TP bodies, allied
   soldiers, hostiles and remote avatars use).

   For every weapon (bolt, akm, ar15, rpg, m9, mp5, shotgun) on the two
   in-game bodies (frank, military) + recruit spot-checks:
   - drives the REAL ActorAnim state machine through idle/walk/run/sprint/
     aim/shoot/reload/jump/land/draw/melee-drop
   - measures hand→gun-axis distance whenever the re-seater is active
     (armIKW=1) — a hand >0.20 m off the gun line FAILS, >0.14 m warns
   - screenshots front / side / back contact sheets for visual inspection

   Output: download/qc_grip_<op>_<weapon>.jpg sheets + metrics + PASS/FAIL. */
import pw from './lib/pw.mjs';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { execSync } from 'child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shotDir = path.join(root, 'download');
fs.mkdirSync(shotDir, { recursive: true });
const log = (...a) => console.log('[grip]', ...a);

const WEAPONS = [
  [0, 'bolt', 'rifle'], [1, 'akm', 'rifle'], [2, 'ar15', 'rifle'], [3, 'rpg', 'rpg'],
  [4, 'm9', 'pistol'], [5, 'mp5', 'smg'], [6, 'shotgun', 'shotgun']
];
const OPS = process.env.GRIP_OPS ? process.env.GRIP_OPS.split(',') : ['frank', 'military'];
const ONLY = process.env.GRIP_WEAPONS ? process.env.GRIP_WEAPONS.split(',').map(Number) : null;

const results = [];
const ok = (name, pass, detail = '') => { results.push({ name, pass }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };
const warnL = (name, detail = '') => console.log(`WARN  ${name}${detail ? ' — ' + detail : ''}`);

// Serialized into the page via eval(). NOTE: bone names carry numeric suffixes
// (mixamorigRightHand_037) — match without an end anchor; traverse order puts
// the hand bone BEFORE its finger children, so first match wins.
const MEASURE = async () => {
  const THREE = await import('/@id/three');
  const body = window.__A.root;
  body.updateMatrixWorld(true);
  const gi = body.userData.gunInfo, gs = body.userData.gunState;
  let rHand = null, lHand = null;
  body.traverse((o) => {
    if (!o.isBone) return;
    const c = o.name.replace(/[^a-z0-9]/gi, '').toLowerCase();
    if (!rHand && (/righthand/.test(c) || /bip01rhand/.test(c))) rHand = o.getWorldPosition(new THREE.Vector3());
    if (!lHand && (/lefthand/.test(c) || /bip01lhand/.test(c))) lHand = o.getWorldPosition(new THREE.Vector3());
  });
  const out = { ikw: +window.__A.armIKW.toFixed(2), clip: window.__A.curName, drop: gs ? +gs.drop.toFixed(2) : null };
  if (gi?.gun) {
    gi.gun.updateMatrixWorld(true);
    const gp = gi.gun.getWorldPosition(new THREE.Vector3());
    const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(gi.gun.getWorldQuaternion(new THREE.Quaternion()));
    const perp = (p) => { if (!p) return null; const v = p.clone().sub(gp); const t = v.dot(dir); return +v.addScaledVector(dir, -t).length().toFixed(3); };
    out.r = perp(rHand); out.l = perp(lHand);
    if (rHand && lHand) out.gap = +rHand.distanceTo(lHand).toFixed(3);
  } else out.noGun = true;
  return out;
};
const MEASURE_SRC = MEASURE.toString();

const ROT = { front: 0, side: Math.PI / 2, back: Math.PI };

const b = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const p = await b.newPage({ viewport: { width: 460, height: 600 } });
p.on('pageerror', (e) => log('[pageerror]', String(e).slice(0, 160)));

const jobs = [];
for (const op of OPS) for (const [wi, wn, cls] of WEAPONS) {
  if (ONLY && !ONLY.includes(wi)) continue;
  jobs.push([op, wi, wn, cls]);
}
if (process.env.GRIP_RECRUIT === '1') jobs.push(['recruit', 4, 'm9', 'pistol'], ['recruit', 1, 'akm', 'rifle']);

const pending = [];
for (const [op, wi, wn, cls] of jobs) {
  const url = `http://localhost:5199/tools/dbg/anim.html?op=${op}&w=${wi}&cls=${cls}&clip=idle`;
  await p.goto(url, { waitUntil: 'domcontentloaded' });
  try {
    await p.waitForFunction(() => window.status && window.status !== 'building', null, { timeout: 150000, polling: 200 });
  } catch { ok(`${op}/${wn}: page builds`, false, 'timeout'); continue; }
  const status = await p.evaluate(() => window.status);
  if (status !== 'ok') { ok(`${op}/${wn}: page builds`, false, status); continue; }
  await p.evaluate((src) => { window.__M = eval('(' + src + ')'); }, MEASURE_SRC);
  const info = await p.evaluate(() => window.info);
  const tag = `${op}_${wn}`;
  const shots = [];

  // snapState(fn, label, views, arg): fn is a REAL function (no Node-scope
  // closures — everything it needs comes through `arg`) that playwright
  // serializes into the page and calls with arg.
  const snapState = async (name, fn, views = ['front'], arg = {}) => {
    const t0 = Date.now();
    const m = await p.evaluate(fn, arg);
    for (const v of views) {
      await p.evaluate((r) => { window.__A.root.rotation.y = Math.PI + r; window.seek(window.__lastT ?? 0.001); }, ROT[v]);
      const f = path.join(shotDir, `tmp_grip_${tag}_${name}${views.length > 1 ? '_' + v : ''}.png`);
      await p.locator('canvas').screenshot({ path: f });
      shots.push([f, `${name}${views.length > 1 ? ' ' + v : ''}`]);
    }
    pending.push([tag, name, m]);
    log(`${tag}/${name}: ${JSON.stringify(m)} (${Date.now() - t0}ms)`);
    return m;
  };
  const durOf = (clip) => p.evaluate((c) => window.__A.clips[window.__A._name(c)].duration, clip);

  await snapState('idle0', async () => {
    window.__A.play('idle', { fade: 0 });
    window.__lastT = 0.001; window.seek(0.001);
    return await window.__M();
  }, ['front', 'side', 'back']);
  await snapState('idle50', async (a) => {
    window.__A.play('idle', { fade: 0 });
    window.__lastT = a.d * 0.5; window.seek(a.d * 0.5);
    return await window.__M();
  }, [], { d: await durOf('idle') });
  await snapState('walk25', async (a) => {
    window.__A.play('walk', { fade: 0 });
    window.__lastT = a.d * 0.25; window.seek(a.d * 0.25);
    return await window.__M();
  }, ['side'], { d: await durOf('walk') });
  await snapState('run25', async (a) => {
    window.__A.play('run', { fade: 0 });
    window.__lastT = a.d * 0.25; window.seek(a.d * 0.25);
    return await window.__M();
  }, [], { d: await durOf('run') });
  await snapState('sprint25', async (a) => {
    if (!window.__A.has('sprint')) return { skip: true };
    window.__A.play('sprint', { fade: 0 });
    window.__lastT = a.d * 0.25; window.seek(a.d * 0.25);
    return await window.__M();
  }, [], { d: await durOf('sprint') });
  await snapState('aim20', async (a) => {
    window.__A.play('aim', { fade: 0 });
    window.__lastT = a.d * 0.2; window.seek(a.d * 0.2);
    return await window.__M();
  }, ['front', 'side'], { d: await durOf('aim') });
  await snapState('aimhold_walk', async (a) => {
    window.__A.aimHold(true);
    window.__A.play('walk', { fade: 0 });
    for (let i = 0; i < 20; i++) window.__tick(0.016);
    window.__lastT = a.d * 0.5; window.seek(a.d * 0.5);
    return await window.__M();
  }, ['side'], { d: await durOf('walk') });
  await snapState('shoot30', async (a) => {
    window.__A.play('shoot', { once: true, fade: 0 });
    window.__lastT = a.d * 0.3; window.seek(a.d * 0.3);
    return await window.__M();
  }, ['front'], { d: await durOf('shoot') });
  await snapState('shootmove', async (a) => {
    window.__A.play('walk', { fade: 0 });
    window.__A.shootMove(1);
    for (let i = 0; i < 12; i++) window.__tick(0.016);
    window.__lastT = a.d * 0.5; window.seek(a.d * 0.5);
    return await window.__M();
  }, ['side'], { d: await durOf('walk') });
  await snapState('reload35', async (a) => {
    window.__A.play('reload', { once: true, fade: 0 });
    for (let i = 0; i < 14; i++) window.__tick(0.016);   // let armIKW ramp out (clip owns the hands)
    window.__lastT = a.d * 0.35; window.seek(a.d * 0.35);
    return await window.__M();
  }, ['front', 'side'], { d: await durOf('reload') });
  await snapState('reloadEnd', async () => {
    window.__A.reload();
    for (let i = 0; i < 160; i++) window.__tick(0.016);
    window.__A.play('idle', { fade: 0.1 });
    for (let i = 0; i < 40; i++) window.__tick(0.016);
    window.__lastT = window.__A.cur ? window.__A.cur.time : 0.001; window.seek(window.__lastT);
    return await window.__M();
  }, []);
  await snapState('jump30', async (a) => {
    window.__A.play('jump', { once: true, fade: 0 });
    window.__lastT = a.d * 0.3; window.seek(a.d * 0.3);
    return await window.__M();
  }, [], { d: await durOf('jump') });
  await snapState('land40', async (a) => {
    window.__A.play('land', { once: true, fade: 0 });
    window.__lastT = a.d * 0.4; window.seek(a.d * 0.4);
    return await window.__M();
  }, [], { d: await durOf('land') });
  if (cls === 'pistol') {
    await snapState('draw40', async (a) => {
      window.__A.play('draw', { once: true, fade: 0 });
      window.__lastT = a.d * 0.4; window.seek(a.d * 0.4);
      return await window.__M();
    }, ['side'], { d: await durOf('draw') });
  }
  await snapState('meleeDrop', async () => {
    const gs = window.__A.root.userData.gunState;
    if (gs) gs.drop = 1;
    window.__A.play('idle', { fade: 0 });
    window.__lastT = 0.001; window.seek(0.001);
    return await window.__M();
  }, ['side']);
  await p.evaluate(() => { const gs = window.__A.root.userData.gunState; if (gs) gs.drop = 0; });

  if (shots.length) {
    const sheet = path.join(shotDir, `qc_grip_${tag}.jpg`);
    const cols = Math.min(3, shots.length);
    execSync(`python3 -c "
import sys
from PIL import Image, ImageDraw
items=[(sys.argv[1+2*i], sys.argv[2+2*i]) for i in range((len(sys.argv)-1)//2)]
fs=[Image.open(f) for f,_ in items]
w,h=fs[0].size
cols=${cols}; rows=(len(fs)+cols-1)//cols
sheet=Image.new('RGB',(w*cols+cols*2+4, (h+26)*rows+4),(18,18,18))
d=ImageDraw.Draw(sheet)
for i,(f,label) in enumerate(items):
    x=(i%cols)*(w+2)+2; y=(i//cols)*(h+28)+2
    sheet.paste(fs[i],(x,y)); d.text((x+4,y+h+4),label,fill=(240,240,240))
sheet.save(sys.argv[-1],quality=85)" ${shots.flatMap(([f, l]) => [f, JSON.stringify(l)]).join(' ')} ${JSON.stringify(sheet)}`, { stdio: 'ignore' });
    for (const [f] of shots) fs.rmSync(f, { force: true });
    log('sheet:', sheet);
  }
}

console.log('\n===== GRIP ASSERTIONS =====');
for (const [tag, name, m] of pending) {
  if (m.skip) { console.log(`SKIP  ${tag}/${name}`); continue; }
  if (m.noGun) { console.log(`INFO  ${tag}/${name}: no gun (clip=${m.clip})`); continue; }
  if (m.drop > 0.5) { ok(`${tag}/${name}: drop lowers gun`, true, `drop=${m.drop}`); continue; }
  if (m.ikw > 0.95) {
    const rOk = m.r != null && m.r <= 0.20, lOk = m.l == null || m.l <= 0.20;
    ok(`${tag}/${name}: hands on gun line (armIKW=${m.ikw})`, rOk && lOk, `r=${m.r} l=${m.l} gap=${m.gap ?? '-'}`);
    if (m.r > 0.14 || (m.l != null && m.l > 0.14)) warnL(`${tag}/${name} hand distance elevated`, `r=${m.r} l=${m.l}`);
  } else {
    console.log(`INFO  ${tag}/${name}: clip owns hands (armIKW=${m.ikw}, clip=${m.clip})`);
  }
}

const pass = results.filter((r) => r.pass).length;
console.log(`\nTOTAL: ${pass}/${results.length} PASS`);
await b.close();
process.exit(pass === results.length ? 0 : 1);
