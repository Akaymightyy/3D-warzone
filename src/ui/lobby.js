/**
 * MULTIPLAYER lobby (item 11) — a pane in the main-menu sheet + its tab.
 * COD-style: create / join-by-code / public room list, player cards with
 * ready state, host controls (start, kick), chat. All realtime state flows
 * through src/backend/mp.js; nothing here talks to Firebase directly.
 */
import './home.css';
import { state } from '../backend/index.js';
import { rtdbState, getRtdb, getRtdbAsync, rtMod } from '../backend/rtdb.js';
import * as MP from '../backend/mp.js';
import { loadOpState } from './opview.js';
import { loadSoldierState } from './soldierdefs.js';

export function createLobby({ menus, hud, audio }) {
  getRtdbAsync().then(() => draw());     // resolve the connecting state
  const pane = document.createElement('div');
  pane.className = 'mm-panel';
  pane.dataset.pane = 'mp';
  pane.hidden = true;
  menus.main.querySelector('.mm-panel').parentElement.appendChild(pane);

  // top-bar tab + quick-play side card for discoverability
  const tabs = menus.main.querySelector('.hm-tabs');
  const tab = document.createElement('button');
  tab.textContent = 'MULTIPLAYER';
  tab.dataset.tab = 'mp';
  tabs.insertBefore(tab, tabs.querySelector('[data-proxy]'));
  const sideCard = menus.main.querySelector('.hm-left');
  const card = document.createElement('button');
  card.className = 'hm-card';
  card.dataset.tab = 'mp';
  card.innerHTML = '<b>CO-OP ROOMS</b><span>Team up &middot; 2&ndash;4 players</span>';
  sideCard.insertBefore(card, sideCard.children[1]);
  menus.main.querySelectorAll('[data-tab="mp"]').forEach((b) =>
    b.addEventListener('click', () => { hud.menus._tab('mp'); draw(); }));

  let joining = false;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const draw = () => {
    pane.innerHTML = roomHtml();
    wire();
  };

  function roomHtml() {
    if (!rtdbState.ok && !getRtdb()) {
      return `<h3 class="mm-h">MULTIPLAYER</h3>
        <p class="mm-p">Connecting to the Realtime Database&hellip; (${rtdbState.reason})</p>${diagBox()}`;
    }
    if (!state.uid) {
      return `<h3 class="mm-h">MULTIPLAYER</h3><p class="mm-p">Offline — multiplayer needs the cloud backend.</p>${diagBox()}`;
    }
    const snap = MP.snapshot();
    if (!snap) return lobbyHtml();
    return roomViewHtml(snap);
  }

  function lobbyHtml() {
    return `
      <h3 class="mm-h">MULTIPLAYER</h3>
      <div class="mp-status"><b>${state.uid && !String(state.uid).startsWith('loc-') ? 'ONLINE' : 'NOT SIGNED IN'} &middot; ${esc((hud.menus.s.name || 'OPERATOR').toUpperCase())}</b>
        <span>Create a room and share the code, or join a friend.</span></div>
      <p class="mm-p">Co-op outbreak survival for 2&ndash;4 operators. The room host runs the
      zombie simulation — kills, damage and waves are decided there. Private rooms are
      joinable only with their 6-character code.</p>
      <div class="mp-grid">
        <div class="mp-box">
          <h4>CREATE ROOM</h4>
          <div class="mp-row">
            <label class="mp-tog"><input type="checkbox" id="mp-pub" checked> PUBLIC</label>
            <select id="mp-mode" class="mp-sel"><option value="coop" selected>CO-OP VS ZOMBIES</option><option value="dm">DEATHMATCH (PvP)</option></select>
            <select id="mp-max" class="mp-sel">
              <option value="2">2 PLAYERS</option>
              <option value="3">3 PLAYERS</option>
              <option value="4" selected>4 PLAYERS</option>
            </select>
          </div>
          <button class="lo-btn main" id="mp-create">CREATE ROOM</button>
        </div>
        <div class="mp-box">
          <h4>JOIN BY CODE</h4>
          <input class="mp-code" id="mp-code" maxlength="6" placeholder="ABC123" autocapitalize="characters">
          <button class="lo-btn" id="mp-join">JOIN ROOM</button>
        </div>
      </div>
      <h4 class="mp-sub">PUBLIC ROOMS</h4>
      <div class="mp-list" id="mp-list">${lastRooms.length ? '' : '<p class="mm-p">Scanning&hellip;</p>'}</div>
      <div class="mp-err" id="mp-err" hidden></div>${diagBox()}`;
  }

  const diagBox = () => `<button class="lo-btn ghost" id="mp-diag">TEST CONNECTION</button>
    <pre class="mp-err" id="mp-diagout" style="white-space:pre-wrap" hidden></pre>`;

  /** Say exactly which link in the chain is broken (account, database address, rules). */
  async function diagnose() {
    const out = pane.querySelector('#mp-diagout');
    if (!out) return;
    out.hidden = false;
    const lines = [];
    const show = () => { out.textContent = lines.join('\n'); };
    const slow = (p) => Promise.race([p, new Promise((_, r) => setTimeout(() => r({ code: 'timed out after 8 s' }), 8000))]);
    lines.push(!state.uid ? '1. Account: none yet' : state.uid.startsWith('loc-')
      ? '1. Account: NOT signed in to Firebase (Anonymous sign-in is off or blocked)' : '1. Account: OK');
    show();
    const db = await getRtdbAsync();
    lines.push(db ? '2. Realtime Database library: OK' : `2. Realtime Database library: FAILED (${rtdbState.reason})`);
    show();
    const m = rtMod();
    if (db && m && state.uid) {
      try {
        await slow(m.get(m.ref(db, `presence/${state.uid}`)));
        lines.push('3. Read from database: OK');
      } catch (e) {
        lines.push(`3. Read from database: FAILED — ${e.code || e.message}` + (String(e.code).includes('imed out')
          ? '\n   The database address in src/backend/config.js is probably wrong or blocked (see Realtime Database → Data → the URL at the top).'
          : /denied/i.test(String(e.code)) ? '\n   Publish database.rules.json in Realtime Database → Rules.' : ''));
      }
      show();
      try {
        await slow(m.set(m.ref(db, `presence/${state.uid}`), true));
        lines.push('4. Write to database: OK — multiplayer should work');
      } catch (e) {
        lines.push(`4. Write to database: FAILED — ${e.code || e.message}`);
      }
      show();
    }
  }

  function roomViewHtml(snap) {
    const playing = snap.meta.state === 'playing';
    const ended = snap.meta.state === 'ended';
    const zone = String(snap.meta.zone || 'sector-7').toUpperCase();
    return `
      <h3 class="mm-h">ROOM ${snap.code}${snap.isHost ? ' &middot; YOU ARE HOST' : ''}</h3>
      <p class="mm-p">${playing ? `Match in progress &mdash; deploy! <b>WAVE ${snap.meta.wave || 1}</b> &middot; ${zone}` :
        ended ? 'Match over. Leave the room to start another.' :
        `Waiting in lobby &middot; ${zone}. Everyone must be READY before the host can start.`}</p>
      <div class="mp-codelabel">ROOM CODE &mdash; TAP TO COPY</div>
      <button class="mp-codebig" id="mp-copy">${snap.code}</button>
      <button class="lo-btn" id="mp-wa">SHARE ON WHATSAPP</button>
      <div class="mp-list" id="mp-players">${snap.players.map((p) => `
        <div class="mp-pl ${p.uid === state.uid ? 'me' : ''}">
          <b>${p.name}${p.uid === state.uid ? ' (YOU)' : snap.meta.hostUid === p.uid ? ' (HOST)' : ''}</b>
          <span>${playing ? `HP ${p.hp ?? 100} &middot; ${p.kills || 0} KILLS` : (p.ready ? 'READY' : 'NOT READY')}</span>
          ${snap.isHost && p.uid !== state.uid ? `<button class="mp-kick" data-kick="${p.uid}">KICK</button>` : ''}
        </div>`).join('')}</div>
      <div class="mp-row">
        ${!playing && !ended ? (snap.isHost
          ? '<button class="lo-btn main" id="mp-start">START MATCH</button>'
          : '<button class="lo-btn" id="mp-ready">TOGGLE READY</button>') : ''}
        <button class="lo-btn ghost" id="mp-leave">LEAVE ROOM</button>
      </div>
      ${playing ? '' : `<div class="mp-box mp-chatbox">
        <h4>ROOM CHAT</h4>
        <div class="mp-chat" id="mp-chat"></div>
        <div class="mp-row"><input class="mp-msg" id="mp-msg" maxlength="140" placeholder="Message the squad&hellip;">
        <button class="lo-btn" id="mp-send">SEND</button></div>
      </div>`}
      <div class="mp-err" id="mp-err" hidden></div>`;
  }

  const err = (msg) => {
    const e = pane.querySelector('#mp-err');
    if (!e) return;
    if (msg) { e.textContent = msg; e.hidden = false; } else e.hidden = true;
  };

  function wire() {
    const snap = MP.snapshot();
    const $ = (id) => pane.querySelector(id);
    if ($('#mp-copy')) $('#mp-copy').addEventListener('click', (e) => {
      const code = snap?.code || '';
      navigator.clipboard?.writeText(code).then(() => { e.currentTarget.textContent = 'COPIED'; setTimeout(draw, 900); },
        () => err('Press and hold the code to copy it'));
    });
    if ($('#mp-wa')) $('#mp-wa').addEventListener('click', () => {
      const text = `Join my 3D WARZONE co-op room! Room code: ${snap?.code}  ${location.origin}`;
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    });
    if ($('#mp-diag')) $('#mp-diag').addEventListener('click', diagnose);
    if ($('#mp-create')) $('#mp-create').addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      const r = await MP.createRoom({
        name: hud.menus.s.name || 'OPERATOR',
        zone: 'sector-7',
        isPublic: pane.querySelector('#mp-pub').checked,
        maxPlayers: +pane.querySelector('#mp-max').value,
        mode: pane.querySelector('#mp-mode').value,
        op: loadOpState().equipped,          // other clients render your soldier
        sld: loadSoldierState().equipped
      });
      if (!r.ok) { err(r.error); e.currentTarget.disabled = false; }
      else audio.pickupBlip?.();
      draw();
    });
    if ($('#mp-join')) $('#mp-join').addEventListener('click', () =>
      join(pane.querySelector('#mp-code').value));
    if ($('#mp-start')) $('#mp-start').addEventListener('click', async (e) => {
      const r = await MP.startMatch();
      if (!r.ok) err(r.error);
      else { e.currentTarget.disabled = true; deploy(); }
    });
    if ($('#mp-ready')) $('#mp-ready').addEventListener('click', () => { MP.toggleReady(); audio.pickupBlip?.(); });
    if ($('#mp-leave')) $('#mp-leave').addEventListener('click', async () => { await MP.leaveRoom(); draw(); });
    pane.querySelectorAll('[data-kick]').forEach((b) =>
      b.addEventListener('click', () => { MP.kick(b.dataset.kick); draw(); }));

    if ($('#mp-send')) {
      const send = async () => {
        const inp = pane.querySelector('#mp-msg');
        if (!inp) return;
        const r = await MP.sendChat(inp.value);
        if (!r.ok && r.error) err(r.error);
        if (inp) inp.value = '';
      };
      $('#mp-send').addEventListener('click', send);
      pane.querySelector('#mp-msg')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); send(); }
      });
    }

    // arrived while a match is already running (joined mid-match)
    if (snap && snap.meta.state === 'playing' && !hud.inCoopRun()) deploy();
  }

  // ---- live streams: registered ONCE, render into the pane if visible ----
  let lastRooms = [];
  MP.onRooms((rooms) => {
    lastRooms = rooms;
    const el = pane.querySelector('#mp-list');
    if (!el || MP.inRoom()) return;
    el.innerHTML = rooms.length ? rooms.map((r) => `
      <button class="mp-room" data-code="${r.code}">
        <b>${r.name}</b><span>${r.players}/${r.maxPlayers} &middot; ${r.zone.toUpperCase()} &middot; ${r.state === 'playing' ? 'IN MATCH' : 'LOBBY'}</span>
        <i>JOIN &#9656;</i>
      </button>`).join('')
      : '<p class="mm-p">No public rooms right now — create one!</p>';
    el.querySelectorAll('.mp-room').forEach((b) =>
      b.addEventListener('click', () => join(b.dataset.code)));
  });

  MP.onChat((msgs) => {
    const el = pane.querySelector('#mp-chat');
    if (!el) return;
    el.innerHTML = msgs.slice(-12).map((m) =>
      `<div class="mp-m"><b>${m.name}:</b> ${m.msg}</div>`).join('');
    el.scrollTop = el.scrollHeight;
  });

  MP.onRoomState((snap) => {
    // match start deploys everyone, pane visible or not (co-op auto deploy)
    if (snap?.meta.state === 'playing' && !hud.inCoopRun()) { deploy(); return; }
    if (pane.hidden || !pane.isConnected) return;
    if (!snap) { draw(); return; }
    draw();                     // joins / leaves / ready flips / state changes
  });

  async function join(code) {
    if (joining) return;
    joining = true;
    const r = await MP.joinRoom(code, hud.menus.s.name || 'OPERATOR', loadOpState().equipped, loadSoldierState().equipped);
    joining = false;
    if (!r.ok) err(r.error);
    else audio.pickupBlip?.();
    draw();
  }

  function deploy() {
    if (hud.inCoopRun()) return;
    hud.menus._tab(null);
    hud.onCoopStart && hud.onCoopStart();
  }

  draw();
  return { pane, redraw: draw };
}
