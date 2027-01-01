// Baseline perf probe: deploy in a zone, measure draw calls/tris/fps at phone tier.
// Usage: node scripts/probe_env_baseline.mjs <zone> [zone2 ...]
// Writes /tmp/env_baseline_<zone>.json
import pw from './lib/pw.mjs';
import { writeFileSync } from 'node:fs';

const zones = process.argv.slice(2).length ? process.argv.slice(2) : ['sector-7'];
const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '--js-flags=--max-old-space-size=512'] });

for (const zone of zones) {
  const ctx = await browser.newContext({ viewport: { width: +(process.env.VW || 892), height: +(process.env.VH || 412) } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  await page.goto(`http://localhost:3000/?zone=${zone}`, { waitUntil: 'domcontentloaded' });
  try {
    await page.waitForFunction(() => window.__WZ__ && window.__WZ__.game.ballistics, null, { timeout: 240000, polling: 250 });
    await page.evaluate(() => { window.__WZ__.game.hud.onQuality?.(1); }); // tier 0 = phone
    await page.evaluate(() => document.getElementById('deploybtn').click());
    await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 250 });
    await page.evaluate(() => { for (const z of window.__WZ__.zombies?.zombies || []) z.active = false; });
    await new Promise((r) => setTimeout(r, 3000));
    const out = await page.evaluate(async () => {
      const W = window.__WZ__;
      let tris = 0, meshes = 0;
      W.scene.traverse((o) => { if (o.isMesh || o.isPoints || o.isLine) { meshes++; if (o.geometry?.attributes?.position) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; } });
      // count real rendered frames via renderer.info.reset (fires once per frame)
      const fps = await new Promise((res) => {
        const W = window.__WZ__;
        const orig = W.renderer.info.reset.bind(W.renderer.info);
        W.__frames = 0;
        W.renderer.info.reset = () => { W.__frames++; orig(); };
        setTimeout(() => { W.renderer.info.reset = orig; res(Math.round(W.__frames / 2)); }, 2000);
      });
      const r = W.renderer.info;
      return { tier: W.quality.current ?? W.quality.tier, calls: r.render.calls, geoms: r.memory.geometries, texs: r.memory.textures, meshes, tris: Math.round(tris), fps, vis: document.visibilityState, heapMB: Math.round((performance.memory?.usedJSHeapSize || 0) / 1048576) };
    });
    out.zone = zone;
    out.pageErrors = errs.length;
    writeFileSync(`/tmp/env_baseline_${zone}.json`, JSON.stringify(out, null, 2));
    console.log(JSON.stringify(out));
  } catch (e) {
    console.log(JSON.stringify({ zone, ERROR: String(e).slice(0, 300), pageErrors: errs.length }));
  }
  await ctx.close();
}
await browser.close();
