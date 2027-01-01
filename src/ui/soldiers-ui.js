/**
 * SOLDIER SELECTION — the military roster pane (main-menu sheet).
 * Browse the six playable soldiers, rotate + inspect each one in the 3D
 * preview (drag), read rank/description, buy locked soldiers with Warzone
 * credits and equip the one you deploy as. Mirrors the operators pane's
 * pattern so the premium COD-style look stays consistent.
 */
import './home.css';
import { OPERATORS, createOpView } from './opview.js';
import { SOLDIERS, SOLDIER_BY_ID, loadSoldierState, saveSoldierState, SOLDIER_EVENT, tintBody, setBodySource } from './soldierdefs.js';
import { CONFIG } from '../config.js';

export function createSoldierSelect({ game, audio, menus }) {
  const credits = () => game.supplies?.credits ?? 0;

  const pane = document.createElement('div');
  pane.className = 'mm-panel';
  pane.dataset.pane = 'soldiers';
  pane.hidden = true;
  menus.main.querySelector('.mm-panel').parentElement.appendChild(pane);

  const link = document.createElement('button');
  link.textContent = 'SOLDIERS';
  menus.main.querySelector('.mm-links').prepend(link);

  // top-bar tab next to OPERATORS
  const tabs = menus.main.querySelector('.hm-tabs');
  const tab = document.createElement('button');
  tab.textContent = 'SOLDIERS';
  tab.dataset.tab = 'soldiers';
  tabs.insertBefore(tab, tabs.querySelector('[data-proxy="ARMOURY"]'));

  let sel = Math.max(0, SOLDIERS.findIndex((s) => s.id === loadSoldierState().equipped));
  let pv = null;
  const stopPreview = () => { pv?.dispose(); pv = null; };
  const baseOp = (s) => OPERATORS.find((o) => o.id === s.base) || OPERATORS[0];

  function draw() {
    const st = loadSoldierState();          // fresh: cloud sync may have landed
    sel = Math.min(sel, SOLDIERS.length - 1);
    const s = SOLDIERS[sel];
    const owned = st.owned.includes(s.id);
    const eq = st.equipped === s.id;
    const can = credits() >= s.price;
    pane.innerHTML = `
      <h3 class="mm-h">SOLDIER ROSTER &middot; ${credits()} CREDITS</h3>
      <p class="mm-p">Your combat identity in SOLDIER COMBAT. Drag the soldier to inspect the kit.</p>
      <div class="lo op">
        <div class="lo-list">${SOLDIERS.map((x, i) => `
          <button class="lo-card ${i === sel ? 'on' : ''}" data-i="${i}">
            <div class="n">${x.callsign}</div>
            <div class="s">${x.rank} &middot; ${st.equipped === x.id ? '&#10003; DEPLOYED' : st.owned.includes(x.id) ? 'UNLOCKED' : x.price + ' CR'}</div>
          </button>`).join('')}</div>
        <div class="lo-det">
          <div class="op-view"><canvas class="op-cv"></canvas><div class="op-msg"></div></div>
          <h4>${s.name} &middot; <span class="op-tag">${s.tag}</span></h4>
          <div class="op-perk">RANK: ${s.rank}</div>
          <p class="mm-p" style="min-height:44px">${s.desc}</p>
          <button class="lo-btn ${eq ? 'done' : ''}" id="sldact" ${!owned && !can ? 'disabled' : ''}>
            ${eq ? 'EQUIPPED — DEPLOY READY' : owned ? 'EQUIP SOLDIER' : can ? `UNLOCK &middot; ${s.price} CR` : `LOCKED — ${s.price} CR (NEED ${s.price - credits()} MORE)`}</button>
        </div>
      </div>`;
    pane.querySelectorAll('.lo-card').forEach((c) =>
      c.addEventListener('click', () => { sel = +c.dataset.i; draw(); }));
    pane.querySelector('#sldact').addEventListener('click', () => {
      if (!owned) {
        if (!game.supplies?.spend(s.price)) return;
        st.owned.push(s.id); audio.pickupBlip?.();
        game.hud?.notify?.(`SOLDIER UNLOCKED — ${s.callsign}`);
      }
      setBodySource('soldier'); st.equipped = s.id; saveSoldierState(st); audio.pickupBlip?.(); draw();
    });
    stopPreview();
    pv = createOpView(pane.querySelector('.op-cv'), pane.querySelector('.op-msg'), {
      drag: true, spin: 0.22
    });
    // preview = the soldier's re-dressed field body holding the equipped primary
    pv.show(baseOp(s), CONFIG.weapons[menus.s.weapon || 0], (cur) => tintBody(cur, s));
  }

  const open = () => { draw(); menus._tab('soldiers'); };
  link.addEventListener('click', open);
  tab.addEventListener('click', open);
  // every other path into the sheet (hm-tabs, close, home) goes through _tab:
  // draw when it opens, stop the preview renderer when it closes
  const orig = menus._tab.bind(menus);
  menus._tab = (name) => {
    if (name === 'soldiers' && pane.hidden) draw();
    if (name !== 'soldiers') stopPreview();
    return orig(name);
  };
  // cloud purchase on another device -> redraw if this pane is open
  addEventListener(SOLDIER_EVENT, () => { if (!pane.hidden) draw(); });

  return {
    equipped: () => loadSoldierState().equipped,
    owned: () => [...loadSoldierState().owned]
  };
}
