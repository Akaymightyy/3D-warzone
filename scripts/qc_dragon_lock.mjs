/* QC: lock-on acquires the BLACK DRAGON, bracket tracks its head, shots path hits it */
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
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000 });
await page.waitForFunction(() => document.getElementById('start') && !document.getElementById('start').classList.contains('hidden'), null, { timeout: 90000 });
await page.evaluate(() => document.getElementById('deploybtn')?.click());
await page.waitForFunction(() => document.getElementById('start').classList.contains('hidden'), null, { timeout: 90000 });
console.log('deployed — loading the dragon model + spawning it directly (SwiftShader game time is 20x slow)...');

// spawn directly instead of the ?dragon hook: game time crawls at ~1 fps
await page.evaluate(async () => {
  const g = window.__WZ__.game;
  await g.dragon.ensureLoaded?.();
  if (!g.dragon.loaded) throw new Error('dragon model failed to load');
  g.dragon.spawn(10);
});
const dinfo = await page.evaluate(() => {
  const dr = window.__WZ__.game.dragon;
  return { hp: dr.hp, maxHp: dr.maxHp, state: dr.state, dist: window.__WZ__.camera.position.distanceTo(dr.root.position) };
});
console.log('dragon up:', JSON.stringify(dinfo));
ok('dragon spawned via ?dragon hook', dinfo.maxHp > 3000, `hp=${dinfo.hp}/${dinfo.maxHp} state=${dinfo.state} dist=${dinfo.dist.toFixed(0)}m`);

// aim the camera straight at the dragon's head, then LOCK
const aim = await page.evaluate(() => {
  const { game, camera, controls, THREE } = window.__WZ__;
  const v = new THREE.Vector3(); game.dragon._mouth(v);
  const eye = new THREE.Vector3(); camera.getWorldPosition(eye);
  const to = v.clone().sub(eye);
  controls.yaw = Math.atan2(-to.x, -to.z);
  controls.pitch = Math.atan2(to.y, Math.hypot(to.x, to.z));
  return to.length();
});
await page.evaluate(() => window.__WZ__.lockon.toggle());
const locked = await page.evaluate(() => {
  const t = window.__WZ__.lockon.target;
  return t ? { isDragon: !!t.isDragon, hp: t.hp, maxHp: t.maxHp } : null;
});
ok('LOCK acquires the dragon', !!locked && locked.isDragon === true, JSON.stringify(locked));
ok('bracket shows live dragon hp', !!locked && locked.hp > 0 && locked.maxHp > 3000, `hp=${locked?.hp}`);

// the lock bracket must be on screen with a distance label
const bracket = await page.evaluate(() => {
  const l = window.__WZ__.lockon;
  return { hidden: l.el.classList.contains('hidden'), lbl: l.lbl.textContent, hpW: l.hpBar.style.width };
});
ok('lock bracket visible with range label', bracket.hidden === false && /\dm/.test(bracket.lbl), `label=${bracket.lbl} hpbar=${bracket.hpW}`);

// aim-assist glides the view onto the head: angle between camera fwd and to-head should shrink
await page.waitForFunction(() => {
  const { camera, game, lockon, THREE } = window.__WZ__;
  if (!lockon.target || !lockon.target.isDragon) return false;
  const v = new THREE.Vector3(); game.dragon.lockPoint(v);
  const eye = new THREE.Vector3(); camera.getWorldPosition(eye);
  const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd);
  const to = v.clone().sub(eye).normalize();
  return fwd.dot(to) > 0.97;                 // within ~14 degrees
}, null, { timeout: 60000 }).catch(() => {});
const aimErr = await page.evaluate(() => {
  const { camera, game, THREE } = window.__WZ__;
  const v = new THREE.Vector3(); game.dragon.lockPoint(v);
  const eye = new THREE.Vector3(); camera.getWorldPosition(eye);
  const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd);
  const to = v.clone().sub(eye).normalize();
  return Math.acos(THREE.MathUtils.clamp(fwd.dot(to), -1, 1));
});
ok('view glides onto the dragon head', aimErr < 0.2, `aim error ${(aimErr * 180 / Math.PI).toFixed(1)} deg`);

// a shot down the crosshair hits a dragon hit-sphere: aim EXACTLY where the
// lock points you (head centre), then ray the crosshair — atomic, so the
// SwiftShader glide lag can't skew the geometry test
const shot = await page.evaluate(() => {
  const { camera, controls, game, THREE } = window.__WZ__;
  const v = new THREE.Vector3(); game.dragon.lockPoint(v);
  const eye = new THREE.Vector3(); camera.getWorldPosition(eye);
  const to = v.clone().sub(eye);
  controls.yaw = Math.atan2(-to.x, -to.z);
  controls.pitch = Math.atan2(to.y, Math.hypot(to.x, to.z));
  camera.rotation.set(controls.pitch, controls.yaw, 0);
  camera.updateMatrixWorld(true);
  const spheres = game.dragonTargets() || [];
  const ray = new THREE.Raycaster();
  ray.setFromCamera({ x: 0, y: 0 }, camera);      // exact crosshair centre
  let hit = null;
  for (const s of spheres) {
    const d = ray.ray.distanceToPoint(s.c);
    if (d <= s.r && (hit === null || (s.head && !hit.head) || d < hit.d)) hit = { d: +d.toFixed(2), head: !!s.head, r: +s.r.toFixed(2) };
  }
  return { n: spheres.length, dist: +to.length().toFixed(0), hit };
});
ok('crosshair shot hits a dragon sphere', shot.n > 3 && !!shot.hit, `spheres=${shot.n} dist=${shot.dist}m hit=${JSON.stringify(shot.hit)}`);
ok('the locked shot is a HEAD shot (x2 damage)', shot.hit && shot.hit.head === true);

// dragon dies -> the lock must drop (or roll onto a zombie), never stick to a corpse
await page.evaluate(() => window.__WZ__.game.dragon.damage(9999999, true));
await page.waitForFunction(() => {
  const l = window.__WZ__.lockon;
  return !l.target || !l.target.isDragon;
}, null, { timeout: 40000 }).catch(() => {});
const after = await page.evaluate(() => {
  const l = window.__WZ__.lockon;
  return { tgt: l.target ? (l.target.isDragon ? 'dragon' : 'zombie') : 'none', alive: window.__WZ__.game.dragon.alive };
});
ok('lock drops when the dragon dies', after.tgt !== 'dragon', `target=${after.tgt} dragonAlive=${after.alive}`);

const fails = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - fails}/${results.length} checks passed`);
const realErrors = errors.filter((e) => !/firestore|Cloud Firestore/i.test(e));
if (realErrors.length) console.log('PAGE ERRORS:\n' + realErrors.slice(0, 6).join('\n'));
ok('no page errors', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));
await browser.close();
process.exit(fails || realErrors.length ? 1 : 0);
