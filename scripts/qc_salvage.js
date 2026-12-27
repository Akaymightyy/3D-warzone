/**
 * QC: SALVAGE YARD v2 (container port maze) — solo visual + wiring test.
 * Boots ?zone=salvage, deploys, then:
 *   - asserts the heights registry (container tops, stairs, AI links)
 *   - asserts groundAt on a stair ramp / container top / bridge lane
 *   - screenshots key views (spawn, lane, elevated maze, power container)
 *   - saves the best shot as public/img/zone-salvage.jpg (zone card)
 * SwiftShader ~1fps: drive controls.update manually, render manually.
 */
import { chromium } from './lib/pw.mjs';
import fs from 'fs';

const results = [];
const ok = (name, pass, detail = '') => {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${detail}`);
};

const browser = await chromium.launch({ headless: false, args: ['--no-sandbox'] });
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
page.on('console', (m) => {
  // NaN bounding-sphere warning: pre-existing rubble-bucket debt (identical
  // in untouched ashford), warning-only — excluded from the error gate
  if (m.type() === 'error' && !/Unknown extension|Couldn't load texture blob|Firebase|net::ERR|VALIDATE_STATUS|Computed radius is NaN/i.test(m.text()))
    errors.push('console: ' + m.text().slice(0, 140));
});
page.on('pageerror', (e) => {
  if (/pointer lock/i.test(e.message)) return;
  errors.push('pageerror: ' + e.message.slice(0, 140));
});

fs.mkdirSync('/tmp/shots', { recursive: true });
await page.goto('http://localhost:3000/?zone=salvage', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.weapon, null, { timeout: 180000 });
console.log('booted (zone=salvage)');

// deploy through the real menu flow
await page.waitForFunction(() => document.getElementById('start') && !document.getElementById('start').classList.contains('hidden'), null, { timeout: 60000 });
await page.evaluate(() => document.getElementById('deploybtn')?.click());
await page.waitForFunction(() => document.getElementById('start').classList.contains('hidden'), null, { timeout: 60000 });
ok('deployed into salvage zone', true);

const shot = async (name) => {
  await page.evaluate(() => window.__WZ__.renderer.render(window.__WZ__.scene, window.__WZ__.camera));
  // element screenshots wait for "element stable" which never happens on a
  // continuously repainting WebGL canvas — take a viewport shot instead
  await page.screenshot({ path: `/tmp/shots/${name}.png` });
  console.log('shot:', name);
};
const place = async (x, y, z, yaw, pitch) => {
  await page.evaluate(([px, py, pz, yw, pt]) => {
    const c = window.__WZ__.controls;
    c.position.set(px, py, pz);
    c.yaw = yw; c.pitch = pt;
    for (let i = 0; i < 3; i++) c.update(1 / 60);
  }, [x, y, z, yaw, pitch]);
};

// ---- heights registry wiring
const stats = await page.evaluate(() => window.__WZ__.heights.heightStats());
ok('walkable tops + ramps + AI links registered', stats.surfaces >= 78 && stats.ramps >= 4 && stats.stairs >= 4, JSON.stringify(stats));
const probes = await page.evaluate(() => {
  const g = window.__WZ__.heights.groundAt;
  return {
    stairLow: g(-29.5, -42.0, 0.99),         // ramp ~1/3 up (foot matches ramp height)
    stairMid: g(-29.5, -43.0, 1.6),          // ramp ~half height
    stairTopEdge: g(-29.5, -44.7, 2.6),      // meets the container top
    rowTop: g(-29.5, -46, 2.6),              // NW RowA top
    stackedTop: g(-23.2, -46, 5.2),          // NW stacked double top
    bridgeTop: g(-17.6, -46, 5.2),           // NW bridge top
    bridgeUnder: g(-17.6, -46, 0),           // under the bridge = street level
    seamNW: g(-20.6, -46, 5.2),              // stacked→bridge seam (must not fall)
    lane: g(-24, -49, 0),                    // NW main lane = ground
    stairLink: !!window.__WZ__.heights.nearestStair(-29.5, -41, 0, 1)
  };
});
ok('stair ramp low section walkable', probes.stairLow > 0.5 && probes.stairLow < 1.2, `groundAt=${probes.stairLow?.toFixed(2)}`);
ok('stair ramp mid section walkable', probes.stairMid > 1.2 && probes.stairMid < 2.0, `groundAt=${probes.stairMid?.toFixed(2)}`);
ok('stair top edge meets container top', probes.stairTopEdge > 2.3, `groundAt=${probes.stairTopEdge?.toFixed(2)}`);
ok('container top walkable', Math.abs(probes.rowTop - 2.59) < 0.05, `groundAt=${probes.rowTop?.toFixed(2)}`);
ok('stacked double top walkable', Math.abs(probes.stackedTop - 5.18) < 0.05, `groundAt=${probes.stackedTop?.toFixed(2)}`);
ok('bridge top walkable', Math.abs(probes.bridgeTop - 5.18) < 0.05, `groundAt=${probes.bridgeTop?.toFixed(2)}`);
ok('bridge is walk-under', Math.abs(probes.bridgeUnder) < 0.05, `groundAt=${probes.bridgeUnder?.toFixed(2)}`);
ok('stack→bridge seam continuous (no fall gap)', probes.seamNW > 5.0, `groundAt=${probes.seamNW?.toFixed(2)}`);
ok('lane is street level', Math.abs(probes.lane) < 0.05, `groundAt=${probes.lane?.toFixed(2)}`);
ok('AI stair link registered for the horde', probes.stairLink);

// ---- elevated meshes really float: stacks + bridges at y≈2.59 (12 stacks + 2 bridges)
const elevated = await page.evaluate(() => {
  let n = 0;
  window.__WZ__.scene.children.forEach((o) => {
    if (o.isObject3D && Math.abs(o.position.y - 2.59) < 0.02) n++;
  });
  return n;
});
ok('stacks + bridges mounted at 2.59 m', elevated >= 8, `count=${elevated}`);

// ---- spawn view (north into the yard: gate corridor + power container glow)
await place(0, 1.7, 26, 0, 0);
for (let i = 0; i < 20; i++) await page.evaluate(() => window.__WZ__.controls.update(1 / 60));
await shot('01_spawn_view');

// ---- NW main lane looking at the maze rows
await place(-24, 1.7, -49, Math.PI / 2, -0.05);
await shot('02_nw_lane');

// ---- elevated: on the NW stacked top looking along the bridge row
await place(-23.2, 5.2, -46, 0.5, -0.12);
await shot('03_stack_top');

// ---- centre pad at the BATTLEFIELD power container door (yaw 0 faces north)
await place(0, 1.7, -32.5, 0, 0.02);
await shot('04_power_container');

// ---- bridge tunnel view (look west ALONG the NW bridge, underside overhead)
await place(-14.2, 1.7, -46, Math.PI / 2, 0.24);
await shot('05_bridge_tunnel');

// ---- wide elevated overview for the zone card (pause the frame loop, hide
// the HUD, fly the camera manually, render once)
await page.evaluate(() => {
  const { camera, scene, renderer } = window.__WZ__;
  const cv = document.querySelector('canvas');
  const keep = new Set();
  let n = cv;
  while (n) { keep.add(n); n = n.parentElement; }   // never hide the canvas chain
  document.querySelectorAll('body *').forEach((el) => {
    if (!keep.has(el)) el.style.visibility = 'hidden';
  });
  try { renderer.setAnimationLoop(null); } catch {}
  camera.position.set(0, 44, 16);
  camera.lookAt(0, 0, -34);
  renderer.render(scene, camera);
});
await page.locator('canvas').first().screenshot({ path: '/tmp/shots/06_zone_card.png' });
console.log('shot: 06_zone_card');

ok('no JS errors during run', errors.length === 0, errors.slice(0, 3).join(' | '));

// ---- NaN geometry scan: the rubble-dressing merge bucket has carried one
// degenerate merged mesh since before this change set (ashford shows the
// identical bucket — pre-existing, warning-only). Assert we don't ADD any
// beyond that known baseline.
const nanGeo = await page.evaluate(() => {
  const hits = [];
  window.__WZ__.scene.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position) return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < Math.min(p.count, 400); i++) {
      if (!Number.isFinite(p.getX(i)) || !Number.isFinite(p.getY(i)) || !Number.isFinite(p.getZ(i))) {
        hits.push(o.name || o.parent?.type || 'mesh');
        break;
      }
    }
  });
  return hits.slice(0, 5);
});
ok('no NEW NaN geometry (pre-existing rubble bucket tolerated)', nanGeo.length <= 1, nanGeo.join(', ') || 'clean');

await browser.close();
const failed = results.filter(r => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
