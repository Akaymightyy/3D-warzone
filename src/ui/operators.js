/**
 * OPERATORS — skin shop + 3D preview (main menu pane).
 * State is re-read on every draw so cloud merges land instantly, and each
 * card shows its unlock requirement (credits) + selection status + the
 * gameplay perk the operator grants in the field.
 */
import { OPERATORS, loadOpState, saveOpState, createOpView } from './opview.js';
import { CONFIG } from '../config.js';
import { setBodySource } from './soldierdefs.js';
export { OPERATORS };

export function createOperators({ game, audio, menus }) {
  const credits = () => game.supplies?.credits ?? 0;

  const pane = document.createElement('div');
  pane.className = 'mm-panel';
  pane.dataset.pane = 'operators';
  pane.hidden = true;
  menus.main.querySelector('.mm-panel').parentElement.appendChild(pane);
  const link = document.createElement('button');
  link.textContent = 'OPERATORS';
  menus.main.querySelector('.mm-links').prepend(link);

  let sel = Math.max(0, OPERATORS.findIndex((o) => o.id === loadOpState().equipped));
  let pv = null;
  const stopPreview = () => { pv?.dispose(); pv = null; };

  function draw() {
    const st = loadOpState();               // fresh: cloud sync may have landed
    sel = Math.min(sel, OPERATORS.length - 1);
    const o = OPERATORS[sel];
    const owned = st.owned.includes(o.id);
    const eq = st.equipped === o.id;
    const can = credits() >= o.price;
    pane.innerHTML = `
      <h3 class="mm-h">OPERATORS &middot; ${credits()} CREDITS</h3>
      <div class="lo op">
        <div class="lo-list">${OPERATORS.map((x, i) => `
          <button class="lo-card ${i === sel ? 'on' : ''}" data-i="${i}">
            <div class="n">${x.name}</div>
            <div class="s">${st.equipped === x.id ? '&#10003; EQUIPPED' : st.owned.includes(x.id) ? 'OWNED' : x.price + ' CREDITS'}</div>
          </button>`).join('')}</div>
        <div class="lo-det">
          <div class="op-view"><canvas class="op-cv"></canvas><div class="op-msg"></div></div>
          <h4>${o.name} &middot; <span class="op-tag">${o.tag}</span></h4>
          <div class="op-perk">FIELD PERK: ${o.perkText || 'NONE — KEEPS IT SIMPLE'}</div>
          <button class="lo-btn ${eq ? 'done' : ''}" id="opact" ${!owned && !can ? 'disabled' : ''}>
            ${eq ? 'EQUIPPED' : owned ? 'EQUIP' : can ? `BUY &middot; ${o.price}` : `UNLOCK: ${o.price} CR — NEED ${o.price - credits()} MORE`}</button>
        </div>
      </div>`;
    pane.querySelectorAll('.lo-card').forEach((c) =>
      c.addEventListener('click', () => { sel = +c.dataset.i; draw(); }));
    pane.querySelector('#opact').addEventListener('click', () => {
      if (!owned) {
        if (!game.supplies?.spend(o.price)) return;
        st.owned.push(o.id); audio.pickupBlip?.();
      }
      setBodySource('op'); st.equipped = o.id; saveOpState(st); draw();
    });
    stopPreview();
    pv = createOpView(pane.querySelector('.op-cv'), pane.querySelector('.op-msg'));
    // pose the preview with the currently equipped rifle so the card looks
    // exactly like the operator will in the field
    pv.show(o, CONFIG.weapons[menus.s.weapon || 0]);
  }

  link.addEventListener('click', () => { draw(); menus._tab('operators'); });
  // every other path into the sheet (hm-tabs, close, home) also goes through
  // _tab: draw the pane when it opens, stop the preview renderer when it closes
  const orig = menus._tab.bind(menus);
  menus._tab = (name) => {
    if (name === 'operators' && pane.hidden) draw();
    if (name !== 'operators') stopPreview();
    return orig(name);
  };
  // cloud purchase on another device -> redraw if this pane is open
  addEventListener('wz-operator', () => {
    if (!pane.hidden) draw();
  });

  return { equipped: () => loadOpState().equipped, owned: () => [...loadOpState().owned] };
}
