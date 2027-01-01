// GTA-style weapon wheel. Hold the weapon button (touch) or X (keyboard), point at a
// slot, release. A quick tap swaps to the last gun used. Resting on a slot that has
// several guns (or clicking / tapping it) steps through them.
import { WEAPON_SVG, weaponKind } from './cod-icons.js';

const SLOTS = [['ar', 'RIFLE'], ['smg', 'SMG'], ['shotgun', 'SHOTGUN'], ['rpg', 'HEAVY'], ['pistol', 'PISTOL'], ['sniper', 'SNIPER']];
const HOLD_MS = 220, DWELL_MS = 520, DRAG_PX = 22;

const CSS = `
#wwheel{position:fixed;inset:0;z-index:60;display:none;background:rgba(5,8,6,.62);touch-action:none;user-select:none;-webkit-user-select:none;font-family:inherit;color:#fff}
#wwheel.on{display:block}
#wwheel .ws{position:absolute;width:clamp(104px,26vmin,170px);height:clamp(62px,21vmin,112px);transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;background:rgba(20,26,22,.92);border:2px solid rgba(255,255,255,.16);border-radius:12px;text-align:center}
#wwheel .ws svg{width:72%;height:34%;fill:currentColor}
#wwheel .ws b{font-size:clamp(9px,2.6vmin,14px);letter-spacing:.04em}
#wwheel .ws small{font-size:clamp(8px,2.3vmin,12px);opacity:.7}
#wwheel .ws.empty{opacity:.3}
#wwheel .ws.cur{border-color:#f0c04a}
#wwheel .ws.hot{background:#3fd06a;color:#06230f;border-color:#fff;transform:translate(-50%,-50%) scale(1.08)}
#wwheel .wc{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);font-size:clamp(9px,2.6vmin,13px);opacity:.75;text-align:center;pointer-events:none}`;

export function initWeaponWheel({ weapon, game, controls }) {
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  const root = document.createElement('div'); root.id = 'wwheel';
  root.innerHTML = '<div class="wc">RELEASE TO SELECT</div>';
  const els = SLOTS.map(([kind, label], i) => {
    const el = document.createElement('div'); el.className = 'ws'; el.dataset.i = i;
    const a = (i / SLOTS.length) * Math.PI * 2 - Math.PI / 2;
    el.style.left = `${50 + Math.cos(a) * 27}%`; el.style.top = `${50 + Math.sin(a) * 36}%`;
    root.appendChild(el);
    return { el, kind, label, guns: [], at: 0 };
  });
  document.body.appendChild(root);

  let open = false, hot = -1, dwell = 0, holdT = 0, pressed = false, downAt = 0, cur = weapon.cur, last = -1;
  const virt = { x: 0, y: 0 };
  const usable = () => !game.paused && !game.dead && game.mode === 'walk';

  const draw = (s) => {
    const idx = s.guns[s.at];
    const d = idx === undefined ? null : weapon.defs[idx];
    s.el.classList.toggle('empty', !d);
    s.el.classList.toggle('cur', idx === weapon.cur);
    const more = s.guns.length > 1 ? ` · ${s.at + 1}/${s.guns.length}` : '';
    s.el.innerHTML = d
      ? `${WEAPON_SVG[s.kind] || ''}<b>${d.name}</b><small>${d._st.mag} / ${d._st.reserve}${more}</small>`
      : `<b>${s.label}</b><small>NONE</small>`;
  };
  const cycle = (i) => { const s = els[i]; if (!s || s.guns.length < 2) return; s.at = (s.at + 1) % s.guns.length; draw(s); };
  const setHot = (i) => {
    if (i === hot) return;
    els[hot]?.el.classList.remove('hot');
    hot = i; clearInterval(dwell);
    if (i < 0) return;
    els[i].el.classList.add('hot');
    dwell = setInterval(() => cycle(i), DWELL_MS);
  };

  function show() {
    if (open || !usable()) return;
    open = true;
    for (const s of els) {
      s.guns = weapon.defs.map((d, i) => i).filter((i) => weaponKind(weapon.defs[i]) === s.kind && game.gunOwned?.(i));
      s.at = Math.max(0, s.guns.indexOf(weapon.cur));
      draw(s);
    }
    virt.x = virt.y = 0;
    weapon.setFireHeld(false); weapon.setAds(false);
    // mouse look steers the wheel instead of the camera while it is open
    controls.wheel = {
      move(dx, dy) {
        virt.x += dx; virt.y += dy;
        const len = Math.hypot(virt.x, virt.y);
        if (len > 120) { virt.x *= 120 / len; virt.y *= 120 / len; }
        if (len > 30) setHot((Math.round((Math.atan2(virt.y, virt.x) + Math.PI / 2) / (Math.PI / 3)) + 6) % 6);
      },
      click() { cycle(hot); }
    };
    root.classList.add('on');
  }
  function hide(select) {
    if (!open) return;
    const s = els[hot];
    open = false; controls.wheel = null; setHot(-1);
    root.classList.remove('on');
    if (select && s && s.guns.length && usable()) weapon.switchTo(s.guns[s.at]);
  }

  const down = (e) => { if (pressed || !usable()) return; pressed = true; downAt = e.timeStamp; holdT = setTimeout(show, HOLD_MS); };
  // `at` = the release event's own time: on a slow phone the hold timer can fire before
  // a quick tap's release is handled, and that must still count as a tap
  const up = (select = true, at = performance.now()) => {
    if (!pressed) return;
    pressed = false; clearTimeout(holdT);
    if (open) {
      const tap = at - downAt < HOLD_MS;
      hide(select && !tap);
      if (!tap) return;
    }
    if (!select || !usable()) return;
    if (last >= 0 && last !== weapon.cur && game.gunOwned?.(last)) weapon.switchTo(last);
    else weapon.cycleWeapon(1);
  };
  // pointer -> slot: straight over a box picks it; anywhere else (once the finger has dragged a little)
  // picks the NEAREST box, so you steer by direction and never have to land on a small target
  let anchor = null;
  const point = (x, y) => {
    const el = document.elementFromPoint(x, y)?.closest('#wwheel .ws');
    if (el) return setHot(Number(el.dataset.i));
    if (!anchor || Math.hypot(x - anchor.x, y - anchor.y) < DRAG_PX) return setHot(-1);
    let best = -1, bd = Infinity;
    els.forEach((s, i) => {
      const r = s.el.getBoundingClientRect();
      const d = Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2));
      if (d < bd) { bd = d; best = i; }
    });
    setHot(best);
  };

  for (const id of ['btnWeapon', 'aslotAlt']) {
    const b = document.getElementById(id);
    if (!b) continue;
    let finger = null;
    b.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); finger = e.changedTouches[0].identifier; anchor = { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY }; down(e); }, { passive: false });
    const mine = (e) => [...e.changedTouches].find((t) => t.identifier === finger);
    b.addEventListener('touchmove', (e) => { const t = mine(e); if (t && open) { e.preventDefault(); point(t.clientX, t.clientY); } }, { passive: false });
    b.addEventListener('touchend', (e) => { if (mine(e)) { e.preventDefault(); up(true, e.timeStamp); } }, { passive: false });
    b.addEventListener('touchcancel', () => up(false));
    b.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); anchor = { x: e.clientX, y: e.clientY }; down(e); });
  }
  root.addEventListener('mousemove', (e) => { if (anchor && !document.pointerLockElement) point(e.clientX, e.clientY); });
  root.addEventListener('touchstart', (e) => {   // a second finger tapping a slot steps through its guns
    e.preventDefault();
    const t = e.changedTouches[0];
    const el = document.elementFromPoint(t.clientX, t.clientY)?.closest('#wwheel .ws');
    if (el) { setHot(Number(el.dataset.i)); cycle(hot); }
  }, { passive: false });
  window.addEventListener('mouseup', (e) => up(true, e.timeStamp));
  window.addEventListener('keydown', (e) => { if (e.code === 'KeyX' && !e.repeat) down(e); });
  window.addEventListener('keyup', (e) => { if (e.code === 'KeyX') up(true, e.timeStamp); });
  window.addEventListener('blur', () => up(false));

  return {
    get isOpen() { return open; },
    /** call once a frame */
    update() {
      if (weapon.cur !== cur) { last = cur; cur = weapon.cur; }
      if (open && !usable()) { pressed = false; hide(false); }
    }
  };
}
