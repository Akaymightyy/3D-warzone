// BLOB HUNT 10: identify the holder of the y=130 super_human parts.
// Run: node scripts/probe_blobhunt10.mjs (:3000)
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
await frames(25);

const res = await page.evaluate(() => {
  const W = window.__WZ__, scene = W.scene;
  scene.updateMatrixWorld(true);
  const out = [];
  scene.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    const c = o.geometry.boundingSphere.center.clone().applyMatrix4(o.matrixWorld);
    if (c.y > 60) {
      // walk to top-level ancestor
      let top = o, path = [];
      while (top.parent && top.parent !== scene) { top = top.parent; path.unshift(top.name || top.type); }
      const bb = new W.THREE.Box3().setFromObject(top);
      out.push({
        mesh: o.name || '(anon)',
        world: [+c.x.toFixed(0), +c.y.toFixed(0), +c.z.toFixed(0)],
        color: o.material?.color ? '#' + o.material.color.getHexString() : '?',
        tris: Math.round((o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3),
        topName: top.name || '(anon)', topType: top.type,
        topPos: top.position.toArray().map((v) => +v.toFixed(1)),
        topScale: top.scale.toArray().map((v) => +v.toFixed(3)),
        topVis: top.visible,
        topBox: { min: bb.min.toArray().map((v) => +v.toFixed(1)), max: bb.max.toArray().map((v) => +v.toFixed(1)) },
        path: path.join('<').slice(0, 60)
      });
    }
  });
  // zombie holders cross-ref
  const zs = (W.zombies?.zombies || []).map((z, i) => ({
    i, variant: z.variant, obj: z.obj ? +z.obj.position.y.toFixed(1) : null,
    objVis: z.obj?.visible, holderVis: z.holder?.visible, holderY: z.holder ? +z.holder.position.y.toFixed(1) : null,
    pos: [+z.pos.x.toFixed(0), +z.pos.z.toFixed(0)], state: z.state, active: z.active
  }));
  return { floats: out, zombies: zs };
});
console.log('[hunt10]', JSON.stringify(res, null, 1));
await browser.close();
process.exit(0);
