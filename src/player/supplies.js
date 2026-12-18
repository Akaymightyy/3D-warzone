/** Warzone Credits + medkit inventory. Wallet syncs to players/{uid}.credits. */
import { saveProfile } from '../backend/save.js';

const KEY = 'wz-supplies-v1';
export const KITS = [
  { id: 'basic', name: 'BASIC MEDKIT', heal: 30, price: 100, max: 5, time: 1.5 },
  { id: 'advanced', name: 'ADVANCED MEDKIT', heal: 60, price: 220, max: 3, time: 2 },
  { id: 'emergency', name: 'EMERGENCY MEDKIT', heal: 100, price: 400, max: 2, time: 0.5 }
];
const COOLDOWN = 8;

export function createSupplies({ game, hud, audio, menus }) {
  let s = { credits: 200, basic: 1, advanced: 0, emergency: 0 };
  try { s = { ...s, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { /* first run */ }
  const save = (cloud = true) => {
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ }
    menus.setCredits?.(s.credits);
    if (cloud) saveProfile({ credits: s.credits });   // throttled 12s + pending flush
  };
  let using = null, cool = 0;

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
    shop.innerHTML = `<h3 class="mm-h">ARMOURY &middot; ${s.credits} CREDITS</h3>` + KITS.map((k) =>
      `<button class="lo-card shop" data-id="${k.id}" ${s.credits < k.price || s[k.id] >= k.max ? 'disabled' : ''}>
        <div class="n">${k.name} +${k.heal} HP</div>
        <div class="s">${k.price} CREDITS &middot; OWNED ${s[k.id]}/${k.max}</div></button>`).join('') +
      '<p class="s">Earn credits: 10 per zombie, bonus for each wave cleared.</p>';
  }
  shop.addEventListener('click', (e) => {
    const k = KITS.find((x) => x.id === e.target.closest('[data-id]')?.dataset.id);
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
    get credits() { return s.credits; },
    spend(n) { if (s.credits < n) return false; s.credits -= n; save(); return true; },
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
