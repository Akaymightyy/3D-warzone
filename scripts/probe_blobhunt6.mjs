// BLOB HUNT 6: spawn-facing-north view census — what renders at the blob pixels?
// Run: node scripts/probe_blobhunt6.mjs (:3000)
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
const where = await page.evaluate(() => {
  const p = window.__WZ__.game.playerPos;
  return [p.x, p.z, +window.__WZ__.controls.yaw.toFixed(2)];
});
console.log('[spawn] player at', JSON.stringify(where));

const census = await page.evaluate(() => {
  const W = window.__WZ__, scene = W.scene, cam = W.camera, out = [];
  scene.updateMatrixWorld(true);
  const v = new W.THREE.Vector3();
  scene.traverse((o) => {
    if (!(o.isMesh || o.isPoints || o.isSprite)) return;
    if (!o.visible) return;
    let wp;
    if (o.geometry?.boundingSphere) {
      o.geometry.computeBoundingSphere();
      wp = o.geometry.boundingSphere.center.clone().applyMatrix4(o.matrixWorld);
    } else wp = o.getWorldPosition(new W.THREE.Vector3());
    v.copy(wp).project(cam);
    const sx = (v.x * 0.5 + 0.5) * 892, sy = (-v.y * 0.5 + 0.5) * 412;
    if (sx > -20 && sx < 912 && sy > -20 && sy < 432 && v.z < 1) {
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      const g = o.geometry;
      const tris = g ? Math.round((g.index ? g.index.count : g.attributes.position?.count || 0) / 3) : 0;
      out.push({
        kind: o.isPoints ? 'Points' : o.isSprite ? 'Sprite' : 'Mesh',
        name: o.name || '(anon)',
        world: [+wp.x.toFixed(0), +wp.y.toFixed(0), +wp.z.toFixed(0)],
        screen: [Math.round(sx), Math.round(sy)],
        tris,
        color: m?.color ? '#' + m.color.getHexString() : '?',
        map: m?.map ? 'yes' : null,
        alphaTest: m?.alphaTest ?? null,
        chain: (() => { let p = o.parent, s = ''; while (p && p !== scene) { s = (p.name || p.type) + '<' + s; p = p.parent; } return s.slice(0, 40) || 'SCENE'; })()
      });
    }
  });
  return out;
});

// blob pixel targets measured from blobs_hidden5.jpg (north view from spawn)
const targets = [[205, 40], [280, 15], [425, 62], [620, 48], [700, 148], [655, 118], [480, 25]];
for (const t of targets) {
  const near = census.filter((h) => Math.abs(h.screen[0] - t[0]) < 55 && Math.abs(h.screen[1] - t[1]) < 55 && h.tris > 0);
  near.sort((a, b) => a.tris - b.tris);
  console.log(`--- blob px ${JSON.stringify(t)} ---`);
  for (const h of near.slice(0, 4)) console.log(JSON.stringify(h));
}
await browser.close();
process.exit(0);
