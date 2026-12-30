/** Warzone Credits + medkit inventory. Wallet syncs to players/{uid}.credits.
 *  Also hosts the ARMOURY store pane: medkits, weapons + upgrades. */
import { saveProfile } from '../backend/save.js';
import { UPGRADE_MAX } from '../config.js';

const KEY = 'wz-supplies-v1';
export const KITS = [
  { id: 'basic', name: 'BASIC MEDKIT', heal: 30, price: 100, max: 5, time: 1.5 },
  { id: 'advanced', name: 'ADVANCED MEDKIT', heal: 60, price: 220, max: 3, time: 2 },
  { id: 'emergency', name: 'EMERGENCY MEDKIT', heal: 100, price: 400, max: 2, time: 0.5 }
];
const COOLDOWN = 8;
export const GRENADE_MAX = 4;
const GRENADE_PRICE = 150;
// throwables: frag is the original; smoke + incendiary ride the same NADE button
export const THROWABLES = {
  gren: { name: 'FRAG GRENADE', max: GRENADE_MAX, price: GRENADE_PRICE, sub: 'AoE BLAST' },
  smoke: { name: 'SMOKE GRENADE', max: 3, price: 120, sub: 'BLOCKS ENEMY SIGHT' },
  fire: { name: 'INCENDIARY GRENADE', max: 3, price: 180, sub: 'BURNS AN AREA' }
};
const PLATE_PRICE = 350;   // KEVLAR: refills the vest to 100

export function createSupplies({ game, hud, audio, menus }) {
  let s = { credits: 200, basic: 1, advanced: 0, emergency: 0, gren: 2, smoke: 1, fire: 1, armor: 0 };
  try { s = { ...s, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { /* first run */ }
  const save = (cloud = true) => {
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ }
    menus.setCredits?.(s.credits);
    if (cloud) saveProfile({ credits: s.credits });   // throttled 12s + pending flush
  };
  let using = null, cool = 0;
  let grenHook = null;               // grenades.js refreshes its touch button through this
  let plateHook = null;              // main.js syncs the live armor value through this

  const btn = document.createElement('div');
  btn.className = 'btn medkit';
  const fireBtn = document.getElementById('btnFire');
  if (fireBtn) fireBtn.parentElement.appendChild(btn); // touch UI only; desktop uses the key

  const shop = document.createElement('div');
  shop.className = 'mm-panel';
  shop.dataset.pane = 'shop';
  shop.hidden = true;
  menus.main.querySelector('.mm-panel').parentElement.appendChild(shop);
  const link = document.createElement('button');
  link.textContent = 'ARMOURY';
  link.addEventListener('click', () => { draw(); menus._tab('shop'); });
  menus.main.querySelector('.mm-links').prepend(link);

  function draw() {
    const total = KITS.reduce((n, k) => n + s[k.id], 0);
    const text = cool > 0 ? `${Math.ceil(cool)}s` : `MED ${total}`;
    if (btn.textContent !== text) btn.textContent = text;
  }
  function drawShop() {
    const W = menus.defs;
    const card = (attrs, title, sub, off) =>
      `<button class="lo-card shop" ${attrs} ${off ? 'disabled' : ''}>
        <div class="n">${title}</div>
        <div class="s">${sub}</div></button>`;
    // weapons: standard issue rides free, the rest wait in the store
    const gunRows = W.map((w, i) => {
      const own = menus.gunOwned(i);
      const tag = w.auto ? 'AUTO' : w.bolt ? 'BOLT' : w.projectile ? 'LAUNCHER' : 'SEMI';
      const dmgLv = menus.upgradeLevel(i, 'dmg'), magLv = menus.upgradeLevel(i, 'mag');
      const upgs = own && (dmgLv < UPGRADE_MAX || magLv < UPGRADE_MAX)
        ? `<div class="upgs">` +
          (dmgLv < UPGRADE_MAX ? card(`data-upg="${i}:dmg"`, `DMG+ LV ${dmgLv + 1}/${UPGRADE_MAX} &mdash; ${w.name}`, `${menus.upgradeCost(i, 'dmg')} CREDITS`, s.credits < menus.upgradeCost(i, 'dmg')) : '') +
          (magLv < UPGRADE_MAX ? card(`data-upg="${i}:mag"`, `MAG+ LV ${magLv + 1}/${UPGRADE_MAX} &mdash; ${w.name}`, `${menus.upgradeCost(i, 'mag')} CREDITS`, s.credits < menus.upgradeCost(i, 'mag')) : '') +
          `</div>` : '';
      return (i === 0
        ? card('', `${w.name}`, 'STANDARD ISSUE &#10003;', true)
        : card(`data-gun="${i}"`, `${w.name} &mdash; ${tag}`, own ? 'OWNED &#10003;' : `${w.price} CREDITS`, own || s.credits < w.price)) + upgs;
    }).join('');
    const kitRows = KITS.map((k) =>
      card(`data-id="${k.id}"`, `${k.name} +${k.heal} HP`, `${k.price} CREDITS &middot; OWNED ${s[k.id]}/${k.max}`, s.credits < k.price || s[k.id] >= k.max)).join('');
    const grenRow = Object.entries(THROWABLES).map(([id, th]) =>
      card(`data-gren="${id}"`, `${th.name} &mdash; ${th.sub}`,
        `${th.price} CREDITS &middot; OWNED ${s[id]}/${th.max}`, s.credits < th.price || s[id] >= th.max)).join('');
    const plateRow = card(`data-plate="1"`, 'KEVLAR PLATE &mdash; SOAKS 60% DAMAGE',
      s.armor >= 100 ? 'VEST FULL &#10003;' : `${PLATE_PRICE} CREDITS &middot; ARMOR ${Math.round(s.armor)}/100`,
      s.credits < PLATE_PRICE || s.armor >= 100);
    shop.innerHTML = `<h3 class="mm-h">ARMOURY &middot; ${s.credits} CREDITS</h3>`
      + `<p class="s" style="margin:0 0 6px">WEAPONS &amp; UPGRADES</p>${gunRows}`
      + `<p class="s" style="margin:10px 0 6px">FIELD MEDKITS</p>${kitRows}`
      + `<p class="s" style="margin:10px 0 6px">THROWABLES</p>${grenRow}`
      + `<p class="s" style="margin:10px 0 6px">PROTECTION</p>${plateRow}`
      + '<p class="s">Earn credits: zombies 12-40, wave bonus, daily challenges, battle pass.</p>';
  }
  shop.addEventListener('click', (e) => {
    const card = e.target.closest('[data-id],[data-gun],[data-upg],[data-gren],[data-plate]');
    if (!card) return;
    // kevlar plate: refill the vest to 100
    if (card.dataset.plate != null) {
      if (s.credits < PLATE_PRICE || s.armor >= 100) return;
      s.credits -= PLATE_PRICE; s.armor = 100;
      save(); drawShop();
      hud.notify('KEVLAR PLATED — 100 ARMOR');
      audio.pickupBlip();
      plateHook?.();
      return;
    }
    // throwable refill (frag / smoke / incendiary)
    if (card.dataset.gren != null) {
      const id = THROWABLES[card.dataset.gren] ? card.dataset.gren : 'gren';
      const th = THROWABLES[id];
      if (s.credits < th.price || s[id] >= th.max) return;
      s.credits -= th.price; s[id]++;
      save(); drawShop(); draw();
      grenHook?.(); audio.pickupBlip();
      hud.notify(`${th.name} PICKED UP`);
      return;
    }
    // weapon unlock
    if (card.dataset.gun != null) {
      const w = menus.defs[+card.dataset.gun];
      if (!w || menus.gunOwned(+card.dataset.gun) || s.credits < w.price) return;
      s.credits -= w.price;
      save();
      menus.unlockGun(+card.dataset.gun);
      hud.notify(`${w.name} UNLOCKED — EQUIP IT IN WEAPONS`);
      audio.pickupBlip();
      drawShop(); draw();
      return;
    }
    // weapon upgrade
    if (card.dataset.upg != null) {
      const [gi, kind] = card.dataset.upg.split(':');
      const w = menus.defs[+gi];
      if (menus.buyUpgrade(+gi, kind)) {
        hud.notify(`${w.name} ${kind.toUpperCase()}+ FITTED`);
        audio.pickupBlip();
      } else hud.notify('NOT ENOUGH CREDITS');
      drawShop(); draw();
      return;
    }
    // medkits
    const k = KITS.find((x) => x.id === card.dataset.id);
    if (!k || s.credits < k.price || s[k.id] >= k.max) return;
    s.credits -= k.price; s[k.id]++; save(); drawShop(); draw(); audio.pickupBlip();
  });
  link.addEventListener('click', drawShop);

  function use() {
    if (game.dead || game.paused || using || cool > 0) return;
    const missing = 100 - game.health;
    if (missing <= 0) return hud.notify('HEALTH FULL');
    const owned = KITS.filter((k) => s[k.id] > 0);
    if (!owned.length) return hud.notify('NO MEDKITS');
    // smallest kit that covers the damage, otherwise the biggest one
    const kit = owned.find((k) => k.heal >= missing) || owned[owned.length - 1];
    using = { kit, left: kit.time };
    btn.classList.add('active');
    hud.notify(`USING ${kit.name}`);
  }
  const press = (e) => { e.preventDefault(); e.stopPropagation(); use(); };
  btn.addEventListener('touchstart', press, { passive: false });
  btn.addEventListener('mousedown', press);
  addEventListener('keydown', (e) => { if (e.code === 'KeyH' && !e.repeat) use(); });
  draw();
  menus.setCredits?.(s.credits);

  return {
    update(dt) {
      if (using && (using.left -= dt) <= 0) {
        s[using.kit.id]--; save();
        game.heal(using.kit.heal);
        audio.pickupBlip();
        using = null; cool = COOLDOWN;
        btn.classList.remove('active');
      }
      cool = Math.max(0, cool - dt);
      draw();
    },
    earn(n) { s.credits += n; save(); },
    /** loot: add medkits / grenades up to their caps; returns how many were really added */
    give(id, n = 1) {
      const cap = THROWABLES[id]?.max ?? (KITS.find((k) => k.id === id)?.max ?? 0);
      const add = Math.max(0, Math.min(n, cap - (s[id] || 0)));
      if (!add) return 0;
      s[id] = (s[id] || 0) + add; save(); draw();
      if (THROWABLES[id]) grenHook?.();
      return add;
    },
    /** backpack readout */
    snapshot() { return { basic: s.basic, advanced: s.advanced, emergency: s.emergency, gren: s.gren, smoke: s.smoke, fire: s.fire, armor: s.armor, credits: s.credits }; },
    get credits() { return s.credits; },
    spend(n) { if (s.credits < n) return false; s.credits -= n; save(); return true; },
    /* ---- frag grenades (physics live in grenades.js; the count lives here) */
    get grenades() { return s.gren; },
    set onGren(fn) { grenHook = fn; },
    useGrenade() { return this.useThrowable('gren'); },
    /** count of one throwable type: 'gren' | 'smoke' | 'fire' */
    throwCount(type) { return THROWABLES[type] ? (s[type] || 0) : 0; },
    useThrowable(type) {
      if (!THROWABLES[type] || (s[type] || 0) <= 0) return false;
      s[type]--; save(); grenHook?.();
      return true;
    },
    /* ---- kevlar: main.js reads armor at boot and reports soaked damage back */
    get armor() { return s.armor; },
    set onPlate(fn) { plateHook = fn; },
    setArmor(n) {
      const v = Math.max(0, Math.min(100, n));
      if (v === s.armor) return;
      s.armor = v; save();
      if (v <= 0) hud.notify('KEVLAR VEST SHREDDED');
      plateHook?.();
      drawShop();
    },
    /** Cloud wallet is authoritative at boot: adopt players/{uid}.credits.
      * Undefined = no cloud wallet yet (first run / migration) -> push local up. */
    adoptCloud(n) {
      if (!Number.isFinite(n)) { save(); return; }
      n = Math.max(0, Math.round(n));
      if (n === s.credits) return;
      const d = n - s.credits;
      s.credits = n;
      save(false);                                   // cloud already holds this value
      hud.notify?.(d > 0 ? `WALLET UPDATED — +${d} CREDITS` : `WALLET UPDATED — ${d} CREDITS`);
      drawShop();
    },
    reset() { using = null; cool = 0; btn.classList.remove('active'); draw(); }
  };
}
