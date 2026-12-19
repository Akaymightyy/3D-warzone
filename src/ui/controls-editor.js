/**
 * Touch-button editor: drag any control where your thumb wants it, resize it, reset.
 * Offsets are saved as fractions of the screen so they survive different phones.
 */
const KEY = 'wz-controls-v1';
const SHARE = { drive: 'aim', rev: 'reload' };       // context buttons reuse a sibling's spot

const idOf = (el) => {
  const k = (el.id ? el.id.replace(/^btn/, '') : [...el.classList].find((c) => c !== 'btn') || '').toLowerCase();
  return SHARE[k] || k;
};
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
let saved = load();

function applyOne(el) {
  const c = saved[idOf(el)];
  el.style.translate = c ? `${c.x * innerWidth}px ${c.y * innerHeight}px` : '';
  el.style.scale = c && c.s ? String(c.s) : '';
}
/** apply saved positions to every button now on screen (also call after late-created buttons) */
export function applyControlLayout() {
  saved = load();
  document.querySelectorAll('.btn').forEach(applyOne);
}
addEventListener('resize', applyControlLayout);

export function openControlEditor({ hide = [], onClose } = {}) {
  const hud = document.getElementById('hud');
  const hudWasHidden = hud?.classList.contains('hidden');
  const touch = document.getElementById('touch');
  const touchWasHidden = touch?.classList.contains('hidden');
  hud?.classList.remove('hidden');
  touch?.classList.remove('hidden');
  hide.forEach((e) => { if (e) e.style.visibility = 'hidden'; });
  document.body.classList.add('ctl-edit');
  applyControlLayout();

  const bar = document.createElement('div');
  bar.className = 'ctl-bar';
  bar.innerHTML = `<b>EDIT CONTROLS</b><span>Drag a button. Tap one, then use size.</span>
    <button data-a="minus">SIZE &minus;</button><button data-a="plus">SIZE +</button>
    <button data-a="reset">RESET</button><button data-a="done" class="main">DONE</button>`;
  document.body.appendChild(bar);

  let sel = null, drag = null;
  const mark = (el) => { document.querySelectorAll('.btn.ctl-sel').forEach((b) => b.classList.remove('ctl-sel')); sel = el; el?.classList.add('ctl-sel'); };
  const entry = (el) => (saved[idOf(el)] ||= { x: 0, y: 0, s: 1 });

  const down = (e) => {
    const el = e.target.closest?.('.btn');
    if (!el || el.closest('.ctl-bar')) return;
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    mark(el);
    const c = entry(el);
    drag = { el, c, sx: e.clientX, sy: e.clientY, ox: c.x * innerWidth, oy: c.y * innerHeight };
    el.setPointerCapture?.(e.pointerId);
  };
  const move = (e) => {
    if (!drag) return;
    e.preventDefault();
    const r = drag.el.getBoundingClientRect();
    let nx = drag.ox + (e.clientX - drag.sx), ny = drag.oy + (e.clientY - drag.sy);
    // keep it fully on screen
    const cx = r.left - (parseFloat(drag.el.style.translate) || 0);
    nx = Math.max(-cx, Math.min(innerWidth - r.width - cx, nx));
    drag.c.x = nx / innerWidth; drag.c.y = ny / innerHeight;
    applyOne(drag.el);
  };
  const up = () => { if (drag) { localStorage.setItem(KEY, JSON.stringify(saved)); drag = null; } };
  // capture so the game's own touch handlers never fire while editing
  const blockTouch = (e) => { if (e.target.closest?.('.btn')) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); } };
  document.addEventListener('pointerdown', down, true);
  document.addEventListener('pointermove', move, true);
  document.addEventListener('pointerup', up, true);
  ['touchstart', 'touchend', 'touchmove', 'mousedown'].forEach((t) => document.addEventListener(t, blockTouch, true));

  const size = (d) => {
    if (!sel) return;
    const c = entry(sel); c.s = Math.max(0.7, Math.min(1.5, +((c.s || 1) + d).toFixed(2)));
    applyOne(sel); localStorage.setItem(KEY, JSON.stringify(saved));
  };
  bar.addEventListener('click', (e) => {
    const a = e.target.dataset.a;
    if (a === 'plus') size(0.1);
    else if (a === 'minus') size(-0.1);
    else if (a === 'reset') { saved = {}; localStorage.removeItem(KEY); document.querySelectorAll('.btn').forEach((b) => { b.style.translate = ''; b.style.scale = ''; }); }
    else if (a === 'done') close();
  });
  function close() {
    document.removeEventListener('pointerdown', down, true);
    document.removeEventListener('pointermove', move, true);
    document.removeEventListener('pointerup', up, true);
    ['touchstart', 'touchend', 'touchmove', 'mousedown'].forEach((t) => document.removeEventListener(t, blockTouch, true));
    bar.remove(); mark(null);
    document.body.classList.remove('ctl-edit');
    if (hudWasHidden) hud?.classList.add('hidden');
    if (touchWasHidden) touch?.classList.add('hidden');
    hide.forEach((e) => { if (e) e.style.visibility = ''; });
    onClose && onClose();
  }
}
