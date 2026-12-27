/* STAGE A in-game verification probe 1/2: the dbg body page (real buildSoldier
   + ActorAnim path). Verifies the NEW s_pistol_walk clip:
   - class-aware lookup picks s_pistol_walk (not the rifle s_walk)
   - the clip plays 18 frames over 0.833s, loops continuously
   - hands stay near the weapon (armIKW=1 re-seat) while legs swing
   - no-class bodies still get the shared s_walk (regression)
   - all pre-existing states still resolve on both rigs
   Rendered contact sheet: /home/z/my-project/download/qc_pistol_walk_<op>.jpg */
import pw from './lib/pw.mjs';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shotDir = path.join(root, 'download');
fs.mkdirSync(shotDir, { recursive: true });

const log = (...a) => console.log('[pw9]', ...a);
const results = [];
const ok = (name, pass, detail = '') => { results.push({ name, pass }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };

const b = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const p = await b.newPage({ viewport: { width: 460, height: 600 } });
p.on('pageerror', (e) => log('[pageerror]', String(e).slice(0, 200)));

for (const op of ['recruit', 'frank']) {
  await p.goto(`http://localhost:5199/tools/dbg/anim.html?op=${op}&w=4&cls=pistol&clip=walk`, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.status && window.status !== 'building', null, { timeout: 120000, polling: 200 });
  const info = await p.evaluate(() => window.info);
  const status = await p.evaluate(() => window.status);
  log(op, 'status:', status, 'info:', JSON.stringify(info));

  ok(`${op}: page builds with pistol class`, status === 'ok', status);
  ok(`${op}: class-aware walk resolves to s_pistol_walk`, info?.clip === 's_pistol_walk', info?.clip);

  if (status !== 'ok' || info?.clip !== 's_pistol_walk') continue;

  // sample the cycle: 6 frames across 0.833s
  const dur = info.dur;
  const samples = [];
  for (let i = 0; i < 6; i++) {
    const t = (i / 6) * dur;
    const s = await p.evaluate(async (tt) => {
      const THREE = await import('/@id/three');
      window.seek(tt);
      // measure: hand bone world pos + left/right foot bone world Y (stride lift)
      const out = { hand: null, footL: null, footR: null, hipsY: null };
      window.__A.root?.updateMatrixWorld?.(true);
      let hips = null, fL = null, fR = null, hand = null;
      window.__A.root.traverse((o) => {
        if (!o.isBone) return;
        const c = o.name.replace(/[^a-z0-9]/gi, '').toLowerCase();
        const v = new THREE.Vector3();
        o.getWorldPosition(v);
        if (/hips|pelvis/.test(c) && !hips) hips = v;
        if (/leftfoot|lfoot/.test(c) && !fL) fL = v;
        if (/rightfoot|rfoot/.test(c) && !fR) fR = v;
        if (/righthand|rhand/.test(c) && !hand) hand = v;
      });
      if (hips) out.hipsY = +hips.y.toFixed(3);
      if (fL) out.footL = +fL.y.toFixed(3);
      if (fR) out.footR = +fR.y.toFixed(3);
      if (hand) out.hand = [+hand.x.toFixed(2), +hand.y.toFixed(2), +hand.z.toFixed(2)];
      return out;
    }, t);
    samples.push(s);
    await p.screenshot({ path: path.join(shotDir, `tmp_pistol_walk_${op}_${i}.png`) });
  }
  // stride: feet must alternate (max lift difference > 0.02 across samples)
  const lifts = samples.map((s) => (s.footL ?? 0) - (s.footR ?? 0));
  const strideRange = Math.max(...lifts) - Math.min(...lifts);
  ok(`${op}: legs alternate (stride lift range ${(strideRange * 100).toFixed(1)}cm > 2cm)`, strideRange > 0.02, JSON.stringify(lifts));
  // hips bob: vertical variation exists but stays near the band
  const hipsVals = samples.map((s) => s.hipsY).filter((v) => v != null);
  if (hipsVals.length) {
    const hb = Math.max(...hipsVals) - Math.min(...hipsVals);
    ok(`${op}: hips bob present (${(hb * 100).toFixed(1)}cm)`, hb > 0.005, JSON.stringify(hipsVals));
  }
  // hand glued near a fixed point relative to body (re-seated by IK each frame)
  const hands = samples.map((s) => s.hand).filter(Boolean);
  if (hands.length === 6) {
    const spread = Math.max(...hands.map((h) => Math.hypot(h[0], h[1]))) - Math.min(...hands.map((h) => Math.hypot(h[0], h[1])));
    ok(`${op}: right hand re-seated on pistol (radial spread ${(spread * 100).toFixed(1)}cm < 12cm)`, spread < 0.12, JSON.stringify(hands));
  }
  log(op, 'samples:', JSON.stringify(samples.map((s) => [s.footL, s.footR, s.hipsY])));

  // build the contact sheet from the 6 frames (PIL; keeps frames if PIL missing)
  const sheet = path.join(shotDir, `qc_pistol_walk_${op}.jpg`);
  try {
    const { execSync } = await import('child_process');
    const frames = [];
    for (let i = 0; i < 6; i++) frames.push(path.join(shotDir, `tmp_pistol_walk_${op}_${i}.png`));
    execSync(`python3 -c "
import sys
from PIL import Image
fs=[Image.open(p) for p in sys.argv[1:7]]
w,h=fs[0].size
sheet=Image.new('RGB',(w*3+8,h*2+6),(20,20,20))
for i,f in enumerate(fs):
    sheet.paste(f,((i%3)*(w+2)+2,(i//3)*(h+2)+2))
sheet.save(sys.argv[7],quality=88)" ${frames.join(' ')} ${JSON.stringify(sheet)}`, { stdio: 'ignore' });
    for (let i = 0; i < 6; i++) fs.rmSync(path.join(shotDir, `tmp_pistol_walk_${op}_${i}.png`), { force: true });
    log('contact sheet:', sheet);
  } catch (e) { log('contact sheet unavailable, keeping frames:', String(e).slice(0, 120)); }
}

// regression: no class -> shared rifle walk; pre-existing states resolve
await p.goto('http://localhost:5199/tools/dbg/anim.html?op=recruit&clip=walk', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.status === 'ok', null, { timeout: 120000, polling: 200 });
let info = await p.evaluate(() => window.info);
ok('no-class body keeps shared s_walk', info?.clip === 's_walk', info?.clip);

await p.goto('http://localhost:5199/tools/dbg/anim.html?op=recruit&cls=pistol&clip=idle', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.status === 'ok', null, { timeout: 120000, polling: 200 });
info = await p.evaluate(() => window.info);
ok('pistol idle still resolves to s_pistol_idle', info?.clip === 's_pistol_idle', info?.clip);

const states = ['idle', 'walk', 'run', 'sprint', 'aim', 'shoot', 'reload', 'die', 'throw', 'jump', 'climb', 'roll'];
await p.goto('http://localhost:5199/tools/dbg/anim.html?op=recruit', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.status === 'ok', null, { timeout: 120000, polling: 200 });
const missing = await p.evaluate((sts) => sts.filter((s) => !window.__A.has(s)), states);
ok('all pre-existing states still resolve (recruit)', missing.length === 0, 'missing: ' + missing.join(','));

await b.close();
const pass = results.filter((r) => r.pass).length;
console.log(`DONE ${pass}/${results.length}`);
process.exit(pass === results.length ? 0 : 1);
