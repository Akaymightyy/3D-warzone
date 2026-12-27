// debug: zombie melee damage path, ammo pickup grant target, weapon switch gating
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
  const w = window.__WZ__, g = w.game, z = w.zombies, pp = g.playerPos;
  const out = {};
  // --- shield state
  out.shieldOn = !!(g.shield && g.shield.on);
  out.shieldE = g.shield?.energy;
  // --- melee: instrument damagePlayer
  let dmgCalls = [];
  const orig = g.damagePlayer.bind(g);
  g.damagePlayer = (dmg, src, kind) => { dmgCalls.push({ dmg, kind }); return orig(dmg, src, kind); };
  g.health = 100;
  const zs = z.zombies.filter((x) => x.variant !== 'A' && !x.active);
  const zz = zs[0];
  if (zz) {
    z.spawnAt ? null : null;
    zz.active = true; zz.state = 1;
    zz.pos.set(pp.x + 0.9, 0, pp.z);
    zz.footY = 0;
    // walk 8 seconds of sim next to the player
    for (let i = 0; i < 480; i++) z.update(1 / 60, pp, true);
    out.dmgCalls = dmgCalls;
    out.zState = zz.state; out.zDist = +Math.hypot(zz.pos.x - pp.x, zz.pos.z - pp.z).toFixed(2);
    out.zVariant = zz.variant; out.hpAfter = g.health;
    out.canReachMelee = g.canReach(zz.pos.x, 1.2, zz.pos.z, { x: pp.x, y: 1.2, z: pp.z });
  } else out.noZombie = true;
  // --- pickups: what would an ammo pickup grant?
  const item = w.pickups.items.find((x) => x.available);
  if (item) {
    out.pickupKind = item.kind || item.type || JSON.stringify(Object.keys(item));
    out.curWeapon = w.weapon.def.name; out.curReserve = w.weapon.def._st?.reserve;
    w.game.playerPos.set(item.x, 1.7, item.z);
    for (let i = 0; i < 30; i++) w.pickups.update(1 / 60, w.game.playerPos);
    out.afterReserve = w.weapon.def._st?.reserve;
    out.reserves = w.weapon.defs.map((dd) => `${dd.name}:${dd._st?.reserve}`);
  }
  // --- weapon switch: ownership
  out.owned = w.hud.menus.gunOwned ? [0,1,2,3,4,5,6].map((i) => w.hud.menus.gunOwned(i)) : null;
  out.sGuns = w.hud.menus.s?.guns;
  w.weapon.switchTo(1);
  const mv = { moving: false, sprinting: false, bobPhase: 0 };
  for (let i = 0; i < 200; i++) w.weapon.update(1 / 60, mv);
  out.afterSwitchName = w.weapon.def.name;
  out.switching = w.weapon.switching;
  return out;
});
log(JSON.stringify(d, null, 1));
await browser.close();
