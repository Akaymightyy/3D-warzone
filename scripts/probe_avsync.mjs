/* Probe 6: why doesn't __avatars.sync create REMOTE1? Step-by-step introspection. */
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';

const log = (...a) => console.log('[probe6]', ...a);
const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 480, height: 270 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => log('[pageerror]', String(e).slice(0, 300)));
page.on('console', (m) => { if (m.type() === 'error') console.log('[cerr]', String(m.text()).slice(0, 200)); });

await page.addInitScript(() => { try { localStorage.setItem('wz.cam', 'tps'); } catch { /* */ } });
await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 500 });
await page.waitForFunction(() => document.getElementById('deploybtn'), null, { timeout: 90000, polling: 500 });
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start').classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 500 });
log('deployed');

const info = await page.evaluate(() => {
  const out = {};
  out.hasAv = typeof window.__avatars !== 'undefined';
  try { out.size0 = window.__avatars.map.size; } catch (e) { out.size0 = 'ERR ' + e.message; }
  try {
    window.__avatars.sync([{ uid: 'R1', name: 'x', x: 6, z: 6, y: 0, ry: 0, hp: 100, kills: 0, weapon: 0, alive: true, mode: 'idle', sh: 0, op: null, sld: null }]);
    out.synced = true;
  } catch (e) { out.syncErr = String(e).slice(0, 200); }
  try { out.size1 = window.__avatars.map.size; } catch (e) { out.size1 = 'ERR ' + e.message; }
  try {
    const a = [...window.__avatars.map.values()][0];
    out.a = a ? { uid: a.uid, human: !!a._human, anim: !!a.anim, baked: !!a._baked, rootAdded: !!a.root.parent } : null;
  } catch (e) { out.aErr = String(e).slice(0, 200); }
  return out;
});
console.log(JSON.stringify(info, null, 1));

await page.waitForTimeout(10000);
const info2 = await page.evaluate(() => {
  const av = window.__avatars;
  const a = [...av.map.values()][0];
  return {
    size: av.map.size,
    a: a ? { uid: a.uid, human: !!a._human, anim: !!a.anim, baked: !!a._baked, bodyKind: a.body ? (a.body.type || a.body.constructor.name) : null, visible: a.root.visible } : null,
    group: av.group ? { children: av.group.children.length, visible: av.group.visible, inScene: !!av.group.parent } : null
  };
});
console.log('after 10s:', JSON.stringify(info2, null, 1));
await browser.close();
