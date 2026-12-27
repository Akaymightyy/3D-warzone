// debug: why did the rect wall not stop the player's bullet?
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';
const log = (...a) => console.log('[dbg]', ...a);
const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 800, height: 450 } })).newPage();
await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls && window.__WZ__.game.ballistics,
  null, { timeout: 240000, polling: 250 });
await page.evaluate(() => { window.__WZ__.game.hud.onQuality?.(1); });
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden')
  && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 250 });
const d = await page.evaluate(() => {
  const W = window.__WZ__, g = W.game, V = W.THREE.Vector3;
  const rects = g.obstacles.filter((o) => o.rect && o.y0 === undefined)
    .map((o) => ({ rect: o.rect, area: (o.rect[2] - o.rect[0]) * (o.rect[3] - o.rect[1]) }))
    .sort((a, b) => b.area - a.area);
  const top = rects.slice(0, 8).map((r) => ({ ...r, w: +(r.rect[2] - r.rect[0]).toFixed(1), d: +(r.rect[3] - r.rect[1]).toFixed(1) }));
  // reproduce the shot scenario on a median rect
  const cand = rects.filter((r) => r.area >= 9 && r.area < 60);
  const out = { top, candidates: cand.length, total: rects.length };
  const r = (cand[0] || rects[0]).rect;
  const [x0, z0, x1, z1] = r;
  const cz = (z0 + z1) / 2;
  const a = new V(x0 - 2.5, 1.5, cz), b = new V(x1 + 1.4, 1.5, cz);
  const dir = b.clone().sub(a); const len = dir.length(); dir.divideScalar(len);
  out.rayLen = +len.toFixed(1);
  out.rd = W.rectDistance(g.obstacles, a.x, a.y, a.z, dir.x, dir.y, dir.z, len);
  out.rd140 = W.rectDistance(g.obstacles, a.x, a.y, a.z, dir.x, dir.y, dir.z, 140);
  out.obstaclesN = g.obstacles.length;
  // is the chosen rect IN the list exactly?
  out.rectIn = g.obstacles.some((o) => o.rect && o.rect[0] === x0 && o.rect[1] === z0 && o.rect[2] === x1 && o.rect[3] === z1);
  return out;
});
log(JSON.stringify(d, null, 1));
await browser.close();
