import { chromium } from '/home/z/my-project/scripts/3D-warzone/scripts/lib/pw.mjs';
const zone = process.env.ZONE || 'sector-7';
const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '--js-flags=--max-old-space-size=768'] });
const page = await (await browser.newContext({ viewport: { width: 640, height: 360 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(String(e).slice(0, 250)));
await page.goto(`http://localhost:3000/?zone=${zone}`, { waitUntil: 'domcontentloaded' });
for (let i = 0; i < 60; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  const ok = await page.evaluate(() => !!(window.__WZ__ && window.__WZ__.game.ballistics)).catch(() => 'CRASHED');
  if (ok === true || ok === 'CRASHED') { console.log('boot:', ok, (i + 1) * 5, 's'); break; }
}
await page.evaluate(() => { window.__WZ__.game.hud.onQuality?.(1); });
await page.evaluate(() => document.getElementById('deploybtn').click());
let deployed = false;
for (let i = 0; i < 24; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  deployed = await page.evaluate(() => document.getElementById('start')?.classList.contains('hidden') && window.__WZ__.game.mode === 'walk').catch(() => false);
  if (deployed) { console.log('deployed after', (i + 1) * 5, 's'); break; }
}
if (!deployed) { console.log('DEPLOY FAILED — errs:', JSON.stringify(errs.slice(0, 3))); }
else {
  await new Promise((r) => setTimeout(r, 4000));
  const stats = await page.evaluate(() => {
    const W = window.__WZ__;
    const r = W.renderer.info;
    return { calls: r.render.calls, geoms: r.memory.geometries, texs: r.memory.textures, heapMB: Math.round((performance.memory?.usedJSHeapSize || 0) / 1048576) };
  });
  console.log('DEPLOY STATS:', JSON.stringify(stats));
  await page.screenshot({ path: `/tmp/render/view/deploy-${zone}.png` });
  console.log('deploy screenshot saved');
}
console.log('pageErrors total:', errs.length);
await browser.close();
