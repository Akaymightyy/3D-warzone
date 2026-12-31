// BLOB HUNT 8: enumerate every super_human.glb-derived mesh in the live scene:
// world position, holder chain, visibility, material color — find why parts
// float at y=130.
// Run: node scripts/probe_blobhunt8.mjs (:3000)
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
  const out = { supers: [], holders: [] };
  const wp = new W.THREE.Vector3();
  // find every holder chain that contains a node named like the super model
  scene.traverse((o) => {
    if (!o.isMesh) return;
    let isSuper = false, chain = [];
    let p = o.parent;
    while (p && p !== scene) {
      chain.unshift(p.name || p.type);
      if (/temp_l|cleaner|super|Sketchfab/i.test(p.name || '')) isSuper = true;
      p = p.parent;
    }
    if (!isSuper) return;
    o.getWorldPosition(wp);
    const m = o.material;
    out.supers.push({
      name: (o.name || '(anon)').slice(0, 30),
      world: [+wp.x.toFixed(1), +wp.y.toFixed(1), +wp.z.toFixed(1)],
      visible: o.visible,
      color: m?.color ? '#' + m.color.getHexString() : '?',
      chain: chain.join('<').slice(0, 80)
    });
  });
  // holders: scene-level Group whose children include Sketchfab_Scene
  for (const c of scene.children) {
    if (c.type === 'Group' && c.children.some((k) => k.name === 'Sketchfab_Scene')) {
      const bb = new W.THREE.Box3().setFromObject(c);
      out.holders.push({
        holderY: +c.position.y.toFixed(1), visible: c.visible,
        kids: c.children.map((k) => k.name || k.type).slice(0, 4),
        boxMin: bb.min.toArray().map((v) => +v.toFixed(1)),
        boxMax: bb.max.toArray().map((v) => +v.toFixed(1))
      });
    }
  }
  // zombie pool state for supers
  const zs = (W.zombies?.zombies || []).filter((z) => z.variant === 'X' || z.super || z.boss).map((z) => ({
    variant: z.variant, pos: [+z.pos.x.toFixed(1), +z.pos.y?.toFixed?.(1) ?? z.pos.y, +z.pos.z.toFixed(1)],
    active: z.active, state: z.state
  }));
  out.superZombies = zs;
  out.zombieCount = (W.zombies?.zombies || []).length;
  return out;
});
console.log('[hunt8]', JSON.stringify(res, null, 1));
await browser.close();
process.exit(0);
