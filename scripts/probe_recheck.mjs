import { chromium } from '/home/z/my-project/scripts/3D-warzone/scripts/lib/pw.mjs';
const zone = process.env.ZONE || 'sector-7';
const W = parseInt(process.env.VW || '480', 10);
const H = parseInt(process.env.VH || '270', 10);
const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '--js-flags=--max-old-space-size=768'] });
const page = await (await browser.newContext({ viewport: { width: W, height: H } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
await page.goto(`http://localhost:3000/?zone=${zone}`, { waitUntil: 'domcontentloaded' });
let booted = false;
for (let i = 0; i < 60; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  const ok = await page.evaluate(() => !!(window.__WZ__ && window.__WZ__.game.ballistics)).catch(() => 'CRASHED');
  if (ok === true || ok === 'CRASHED') { booted = ok === true; console.log('boot:', ok, (i + 1) * 5, 's'); break; }
}
if (!booted) { console.log('BOOT FAILED — errs:', JSON.stringify(errs.slice(0, 3))); await browser.close(); process.exit(1); }
if (process.env.TIER === '1') await page.evaluate(() => { window.__WZ__.game.hud.onQuality?.(1); });
await page.evaluate(() => document.getElementById('deploybtn').click());
let deployed = false;
for (let i = 0; i < 24; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  deployed = await page.evaluate(() => document.getElementById('start')?.classList.contains('hidden') && window.__WZ__.game.mode === 'walk').catch(() => false);
  if (deployed) { console.log('deployed after', (i + 1) * 5, 's'); break; }
}
if (!deployed) { console.log('DEPLOY FAILED — errs:', JSON.stringify(errs.slice(0, 3))); }
else {
  try {
    const stats = await page.evaluate(() => {
      const r = window.__WZ__.renderer.info;
      return {
        calls: r.render.calls, tris: r.render.triangles, geoms: r.memory.geometries, texs: r.memory.textures,
        heapMB: Math.round((performance.memory?.usedJSHeapSize || 0) / 1048576),
        modkit: (window.__MODKIT_QA__ || []).length,
        glbb: (window.__GLBB_QA__ || []).length,
        envvegKeys: window.__ENVVEG__ ? Object.keys(window.__ENVVEG__).join('|').slice(0, 60) : 'none',
      };
    });
    console.log('STATS@' + W + 'x' + H + ':', JSON.stringify(stats));
    if (process.env.COMPOUND === '1') {
      const h = await page.evaluate(() => {
        const g = window.__WZ__.heights.groundAt;
        const s = window.__WZ__.heights.nearestStair;
        const deck = { x: -66, z: -54 };
        const yard = { x: -58, z: -52 };
        const ramp = [];
        for (let x = -70; x <= -62; x += 1) for (let z = -62; z <= -42; z += 1) {
          const y = g(x, z, 2.9); if (y > 0.05 && y < 3.0) ramp.push({ x, z, y: +y.toFixed(2) });
        }
        const snap = window.__WZ__.heights.snapY;
        let stair = 'err';
        try { const st = s(-58, -52, 0, 1); stair = st ? 'link-found' : 'none'; } catch { stair = 'err'; }
        return {
          deckY: +g(deck.x, deck.z).toFixed(2),
          yardY: +g(yard.x, yard.z).toFixed(2),
          rampPts: ramp.length,
          rampMid: ramp.length ? ramp[Math.floor(ramp.length / 2)] : null,
          snapEntry: +snap(-68, -45, 0).toFixed(2),
          snapMid: +snap(-68, -48, 0).toFixed(2),
          stair,
        };
      });
      console.log('HEIGHTS:', JSON.stringify(h));
    }
    await page.screenshot({ path: `/tmp/render/view/recheck-${zone}.png` });
    console.log('screenshot saved');
  } catch (e) {
    console.log('STATS CRASH (renderer died post-deploy):', String(e).slice(0, 120));
    try { await page.screenshot({ path: `/tmp/render/view/recheck-${zone}-crash.png` }); } catch {}
  }
}
console.log('pageErrors total:', errs.length, errs.slice(0, 3));
await browser.close();
