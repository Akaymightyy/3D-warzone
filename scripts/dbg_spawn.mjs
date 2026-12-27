// debug: why does the spawner stall at 5 active?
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
  const w = window.__WZ__, z = w.zombies, pp = w.game.playerPos;
  const out = { cap: z.cap, liveCap: z.liveCap, toSpawn0: z.toSpawn, wave: z.wave, wState: z.wState };
  // instrument: count attempts vs successes
  let attempts = 0, ok = 0;
  const orig = z._spawnOne.bind(z);
  z._spawnOne = (now) => { attempts++; const r = orig(now); if (r !== false) ok++; return r; };
  z.spawnTimer = 0.2;
  for (let i = 0; i < 6000; i++) z.update(1 / 60, pp, true);
  out.attempts = attempts; out.okSpawns = ok;
  out.toSpawn1 = z.toSpawn;
  out.active = z.zombies.filter((x) => x.active && x.state !== 3).length;
  out.dead = z.zombies.filter((x) => x.active && x.state === 3).length;
  return out;
});
log(JSON.stringify(d));
await browser.close();
