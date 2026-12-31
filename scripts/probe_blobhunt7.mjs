// BLOB HUNT 7: identify the exact identity of the checkpoint blob meshes
// (white 32-tri at ±7,7,30 + dark glass 40-tri at ±8.5,4.8,32.2) and dump
// the "temp_l.OBJ.cleaner.gles" sky model + US Sketchfab model info.
// Run: node scripts/probe_blobhunt7.mjs (:3000)
import pw from './lib/pw.mjs';

const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 892, height: 412 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('PAGEERR', String(e).slice(0, 160)));

const frames = (n) => page.evaluate((n) => new Promise((res) => {
  let k = 0; const tick = () => { if (++k >= n) res(); else requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}), n);

await page.goto('http://localhost:3000/?zone=breakwater', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.game.ballistics, null, { timeout: 300000, polling: 500 });
await page.evaluate(() => {
  window.__WZ__.quality.setTier?.(1, true);
  for (let i = 0; i < 7; i++) window.__WZ__.hud.menus.unlockGun(i);
});
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 120000, polling: 500 });
await frames(20);
await page.evaluate(() => {
  const W = window.__WZ__, g = W.game;
  g.dead = false; g.health = g.maxHealth ?? 100;
  for (const z of W.zombies?.zombies || []) z.active = false;
});
await frames(8);

const info = await page.evaluate(() => {
  const W = window.__WZ__, scene = W.scene, out = { checkpoint: [], skyObjs: [] };
  scene.updateMatrixWorld(true);
  const wp = new W.THREE.Vector3();
  scene.traverse((o) => {
    if (!o.isMesh && !o.isGroup) return;
    o.getWorldPosition?.(wp);
    const y = wp?.y ?? 0;
    // checkpoint blob meshes
    if (o.isMesh && Math.abs(wp.x) < 12 && Math.abs(wp.z - 31) < 4 && y > 4) {
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      out.checkpoint.push({
        kind: 'mesh', name: o.name || '(anon)',
        world: [+wp.x.toFixed(1), +wp.y.toFixed(1), +wp.z.toFixed(1)],
        tris: Math.round((o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3),
        color: m?.color ? '#' + m.color.getHexString() : '?',
        mapSrc: m?.map?.image?.currentSrc || m?.map?.image?.src || (m?.map ? String(m.map.image?.nodeName || 'canvas/data') : null),
        geoName: o.geometry?.name || null,
        parent: o.parent?.name || o.parent?.type,
        parentKids: o.parent?.children?.length,
        shootable: !!o.userData.shootable
      });
    }
    // sky objects: anything with model bounds > 100m above ground
    if (o.isGroup && y > 100) {
      out.skyObjs.push({ kind: 'group', name: o.name || '(anon)', y: +y.toFixed(0), kids: o.children?.length, chain: (() => { let p = o.parent, s = ''; while (p && p !== scene) { s = (p.name || p.type) + '<' + s; p = p.parent; } return s.slice(0, 60); })() });
    }
  });
  // also dump groups named Sketchfab directly under scene
  const sketch = [];
  for (const c of scene.children) {
    if (/Sketchfab|OBJ|US_/.test(c.name || '') || (c.type === 'Group' && c.position.y > 60)) {
      const bb = new W.THREE.Box3().setFromObject(c);
      sketch.push({ name: c.name || c.type, type: c.type, y: +c.position.y.toFixed(1), box: { min: bb.min.toArray().map((v) => +v.toFixed(1)), max: bb.max.toArray().map((v) => +v.toFixed(1)) }, kids: c.children?.length, visible: c.visible });
    }
  }
  out.sceneTopSketchfab = sketch;
  return out;
});
console.log('[hunt7]', JSON.stringify(info, null, 1));
await browser.close();
process.exit(0);
