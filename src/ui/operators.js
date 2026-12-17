/**
 * OPERATORS — skin shop + 3D preview (main menu pane).
 */
import { OPERATORS, loadOpState, saveOpState, createOpView } from './opview.js';
export { OPERATORS };

export function createOperators({ game, audio, menus }) {
  const st = loadOpState();
  const credits = () => game.supplies?.credits ?? 0;

  const pane = document.createElement('div');
  pane.className = 'mm-panel';
  pane.dataset.pane = 'operators';
  pane.hidden = true;
  menus.main.querySelector('.mm-panel').parentElement.appendChild(pane);
  const link = document.createElement('button');
  link.textContent = 'OPERATORS';
  menus.main.querySelector('.mm-links').prepend(link);

  let sel = Math.max(0, OPERATORS.findIndex((o) => o.id === st.equipped));
  let pv = null;
  const stopPreview = () => { pv?.dispose(); pv = null; };

  function draw() {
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
            <div class="s">${st.equipped === x.id ? 'EQUIPPED' : st.owned.includes(x.id) ? 'OWNED' : x.price + ' CREDITS'}</div>
          </button>`).join('')}</div>
        <div class="lo-det">
          <div class="op-view"><canvas class="op-cv"></canvas><div class="op-msg"></div></div>
          <h4>${o.name} &middot; <span class="op-tag">${o.tag}</span></h4>
          <button class="lo-btn ${eq ? 'done' : ''}" id="opact" ${!owned && !can ? 'disabled' : ''}>
            ${eq ? 'EQUIPPED' : owned ? 'EQUIP' : can ? `BUY &middot; ${o.price}` : `NEED ${o.price - credits()} MORE CREDITS`}</button>
        </div>
      </div>`;
    pane.querySelectorAll('.lo-card').forEach((c) =>
      c.addEventListener('click', () => { sel = +c.dataset.i; draw(); }));
    pane.querySelector('#opact').addEventListener('click', () => {
      if (!owned) {
        if (!game.supplies?.spend(o.price)) return;
        st.owned.push(o.id); audio.pickupBlip?.();
      }
      st.equipped = o.id; saveOpState(st); draw();
    });
    stopPreview();
    pv = createOpView(pane.querySelector('.op-cv'), pane.querySelector('.op-msg'));
    pv.show(o);
  }

  link.addEventListener('click', () => { draw(); menus._tab('operators'); });
  // stop the preview renderer whenever the sheet switches away
  const orig = menus._tab.bind(menus);
  menus._tab = (name) => { if (name !== 'operators') stopPreview(); return orig(name); };

  return { equipped: () => st.equipped, owned: () => [...st.owned] };
}
