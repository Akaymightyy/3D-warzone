// ONLINE (Colyseus) tab — self-contained. Hooks in main.js are 4 one-liners (see window.__online).
import { WZNet } from './colyseus-client.js';
import { ZONES, computeDmSpawns } from '../world/zones.js';
import { createDmHud } from '../ui/dm.js';
import { loadOpState } from '../ui/opview.js';

const PEND = 'wz.online.pend';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const zname = (id) => (ZONES.find((z) => z.id === id) || { short: id }).short;

export function mountOnline(ctx) {
  const { menus, hud, game, getAvatars, getPose } = ctx;
  const Z = () => ctx.zombieMgr;   // created later than this mount
  const net = new WZNet();
  const loaded = () => window.__loadedZone;
  let rooms = [], players = [], msg = '', busy = false, running = false, listT = 0;
  // deathmatch state: mode comes from the server (welcome/go), kill/death
  // counters are event tallies of SERVER decisions (dmg/died) for display only
  let dmEndsAt = 0, myK = 0, myD = 0, respawnT = null;
  const uid = (() => { try { let u = localStorage.getItem('wz.online.uid'); if (!u) { u = 'u' + Math.random().toString(36).slice(2, 10); localStorage.setItem('wz.online.uid', u); } return u; } catch { return 'u' + Math.random().toString(36).slice(2, 10); } })();
  const myName = () => (menus.s.name || 'OPERATOR').slice(0, 16);
  const dm = createDmHud({ hud });

  /* ---- cinematic server-wake overlay (Render Free cold starts can take ~1 min;
     progress crawls toward 90% while waiting and only hits 100% on a REAL
     connection — retries update this screen in place, they never restart it) ---- */
  const wzc = (() => {
    if (document.getElementById('wzc')) return document.getElementById('wzc');
    const el = document.createElement('div');
    el.id = 'wzc'; el.hidden = true;
    el.innerHTML = `
    <style>
      #wzc{position:fixed;inset:0;z-index:9999;font-family:ui-monospace,Menlo,Consolas,monospace;color:#d8dcd8;
        background:radial-gradient(120% 90% at 50% 8%,#101820 0%,#070a0d 55%,#04060a 100%);overflow:hidden;
        display:flex;align-items:center;justify-content:center}
      #wzc[hidden]{display:none}
      #wzc::before{content:'';position:absolute;inset:0;pointer-events:none;opacity:.5;
        background:repeating-linear-gradient(0deg,rgba(255,255,255,.028) 0 1px,transparent 1px 4px)}
      #wzc::after{content:'';position:absolute;inset:-2px;pointer-events:none;
        background:linear-gradient(115deg,transparent 42%,rgba(151,199,83,.05) 50%,transparent 58%);
        animation:wzc-sweep 7s linear infinite}
      #wzc .wzc-vig{position:absolute;inset:0;box-shadow:inset 0 0 180px 60px rgba(0,0,0,.9);pointer-events:none}
      #wzc .wzc-radar{position:absolute;left:50%;top:52%;width:min(88vmin,720px);height:min(88vmin,720px);
        transform:translate(-50%,-50%);border-radius:50%;border:1px solid rgba(122,166,86,.12);pointer-events:none;
        background:repeating-radial-gradient(circle,rgba(122,166,86,.05) 0 1px,transparent 1px 90px)}
      #wzc .wzc-radar i{position:absolute;left:50%;top:50%;width:50%;height:2px;transform-origin:0 50%;
        background:linear-gradient(90deg,rgba(151,199,83,.35),transparent);animation:wzc-spin 3.6s linear infinite}
      #wzc .wzc-core{position:relative;text-align:center;width:min(92vw,560px);padding:0 18px}
      #wzc .wzc-kicker{font-size:11px;letter-spacing:.28em;color:#7da65e;opacity:.85;margin-bottom:14px;text-shadow:0 0 12px rgba(122,166,86,.35)}
      #wzc .wzc-title{font-size:clamp(26px,7vw,44px);font-weight:800;letter-spacing:.3em;color:#eef2ea;margin:0 0 6px;text-shadow:0 2px 22px rgba(0,0,0,.8)}
      #wzc .wzc-tag{font-size:11px;letter-spacing:.42em;color:#8a938a;margin-bottom:34px}
      #wzc .wzc-bar{position:relative;height:6px;background:#141a17;border:1px solid #26302a;border-radius:3px;overflow:hidden}
      #wzc .wzc-bar i{position:absolute;left:0;top:0;bottom:0;width:0%;border-radius:3px;
        background:linear-gradient(90deg,#5c7a3a,#97c753 70%,#c9e08a);box-shadow:0 0 14px rgba(151,199,83,.55);transition:width .18s linear}
      #wzc .wzc-bar i::after{content:'';position:absolute;inset:0;
        background:linear-gradient(90deg,transparent,rgba(255,255,255,.35),transparent);animation:wzc-shine 1.6s linear infinite}
      #wzc .wzc-row{display:flex;justify-content:space-between;align-items:baseline;margin-top:10px;font-size:12px;letter-spacing:.18em;color:#9aa596}
      #wzc .wzc-row b{color:#cfe3a8;font-size:14px}
      #wzc .wzc-msg{min-height:22px;margin:22px 0 4px;font-size:clamp(13px,3.4vw,16px);letter-spacing:.14em;color:#e4e9df;text-transform:uppercase}
      #wzc .wzc-sub{min-height:16px;font-size:11px;letter-spacing:.2em;color:#78847a}
      #wzc .wzc-sub.err{color:#e08a5c}
      #wzc .wzc-actions{margin-top:26px;display:flex;gap:12px;justify-content:center;min-height:38px}
      #wzc .wzc-actions button{font:inherit;font-size:12px;letter-spacing:.22em;padding:10px 22px;cursor:pointer;
        color:#d8dcd8;background:#10161a;border:1px solid #3a463c;border-radius:3px}
      #wzc .wzc-actions button:hover{border-color:#97c753;color:#eef5df}
      #wzc.wzc-err .wzc-bar i{background:linear-gradient(90deg,#7a3a2a,#e08a5c);box-shadow:0 0 14px rgba(224,138,92,.4)}
      @keyframes wzc-spin{to{transform:rotate(360deg)}}
      @keyframes wzc-sweep{0%{transform:translateX(-70%)}100%{transform:translateX(70%)}}
      @keyframes wzc-shine{0%{transform:translateX(-100%)}100%{transform:translateX(100%)}}
    </style>
    <div class="wzc-vig"></div><div class="wzc-radar"><i></i></div>
    <div class="wzc-core">
      <div class="wzc-kicker">3D WARZONE // ONLINE OPERATIONS</div>
      <h2 class="wzc-title">MULTIPLAYER</h2>
      <div class="wzc-tag">SECURE UPLINK</div>
      <div class="wzc-bar"><i></i></div>
      <div class="wzc-row"><b class="wzc-pct">0%</b><span class="wzc-st"></span></div>
      <p class="wzc-msg"></p>
      <p class="wzc-sub"></p>
      <div class="wzc-actions">
        <button class="wzc-retry" hidden>RETRY NOW</button>
        <button class="wzc-cancel">CANCEL</button>
      </div>
    </div>`;
    document.body.appendChild(el);
    return el;
  })();
  const wzcEls = {
    title: wzc.querySelector('.wzc-title'), tag: wzc.querySelector('.wzc-tag'),
    bar: wzc.querySelector('.wzc-bar i'), pct: wzc.querySelector('.wzc-pct'),
    st: wzc.querySelector('.wzc-st'), msg: wzc.querySelector('.wzc-msg'),
    sub: wzc.querySelector('.wzc-sub'), retry: wzc.querySelector('.wzc-retry'),
    cancel: wzc.querySelector('.wzc-cancel')
  };
  const WAKE_MSGS = ['Waking up battlefield server...', 'Establishing secure connection...',
    'Preparing multiplayer environment...', 'Synchronizing battlefield...', 'Almost ready...'];
  const wzcState = { open: false, p: 0, cap: 90, msgI: -1, msgT: 0, done: false, err: false };
  let wzcTicker = null, flowCancel = null;
  function wzcTick() {   // ease-out crawl toward the cap; ~90% after ~30 s, then it idles just below
    const s = wzcState;
    s.p = Math.min(s.cap, s.p + (s.cap - s.p) * 0.016 + 0.14);
    wzcEls.bar.style.width = s.p.toFixed(1) + '%';
    wzcEls.pct.textContent = Math.floor(s.p) + '%';
    const now = performance.now();
    if (!s.err && !s.done && now - s.msgT > 5000) {
      s.msgT = now; s.msgI = (s.msgI + 1) % WAKE_MSGS.length;
      wzcEls.msg.textContent = WAKE_MSGS[s.msgI];
    }
  }
  function wzcOpen(title, tag) {          // fresh open — progress restarts
    wzcState.open = true; wzcState.cap = 90; wzcState.done = false; wzcState.err = false;
    wzcState.p = 0; wzcState.msgI = -1; wzcState.msgT = 0;
    wzc.classList.remove('wzc-err'); wzcEls.retry.hidden = true; wzcEls.cancel.hidden = false;
    wzcEls.sub.textContent = ''; wzcEls.sub.className = 'wzc-sub'; wzcEls.st.textContent = '';
    wzcEls.msg.textContent = '';
    if (title) wzcEls.title.textContent = title;
    if (tag) wzcEls.tag.textContent = tag;
    wzc.hidden = false;
    if (!wzcTicker) wzcTicker = setInterval(wzcTick, 120);
    wzcTick();
  }
  function wzcRetryInPlace() {            // retry keeps the screen + progress position
    wzcState.err = false; wzcState.done = false; wzcState.msgI = -1; wzcState.msgT = 0;
    wzc.classList.remove('wzc-err'); wzcEls.retry.hidden = true;
    wzcEls.msg.textContent = ''; wzcEls.sub.textContent = ''; wzcEls.sub.className = 'wzc-sub';
    wzc.hidden = false; wzcState.open = true;
    if (!wzcTicker) wzcTicker = setInterval(wzcTick, 120);
  }
  function wzcStatus(text, sub, isErr = false) {   // updates in place — no restart on retries
    if (!wzcState.open) return;
    if (text != null) wzcEls.st.textContent = text;
    wzcEls.sub.textContent = sub || '';
    wzcEls.sub.className = 'wzc-sub' + (isErr ? ' err' : '');
  }
  function wzcDone(msg = 'CONNECTED — DEPLOYING') {  // reached ONLY on a real connection
    if (!wzcState.open) return;
    wzcState.done = true; wzcState.cap = 100; wzcState.p = Math.max(wzcState.p, 92);
    wzcEls.msg.textContent = msg; wzcState.msgI = -1; wzcState.msgT = performance.now();
    wzcEls.st.textContent = ''; wzcEls.sub.textContent = '';
    setTimeout(() => wzcClose(), 650);
  }
  function wzcFail(sub) {                 // honest failure state: no 100%, retry stays available
    wzcState.err = true; wzcState.cap = 90;
    wzc.classList.add('wzc-err');
    wzcEls.msg.textContent = 'UPLINK FAILED';
    wzcEls.retry.hidden = false;
    wzcStatus('FAILED', sub, true);
  }
  function wzcClose() {
    wzcState.open = false; wzc.hidden = true;
    if (wzcTicker) { clearInterval(wzcTicker); wzcTicker = null; }
  }
  wzcEls.cancel.addEventListener('click', () => { const f = flowCancel; wzcClose(); f?.(); });

  /* ---- UI: new tab + pane ---- */
  const pane = document.createElement('div');
  pane.className = 'mm-panel'; pane.dataset.pane = 'online'; pane.hidden = true;
  menus.main.querySelector('.mm-panel').parentElement.appendChild(pane);
  const tabs = menus.main.querySelector('.hm-tabs');
  const tab = document.createElement('button');
  tab.textContent = 'MULTIPLAYER'; tab.dataset.tab = 'online';
  tabs.insertBefore(tab, tabs.querySelector('[data-proxy]'));
  const side = menus.main.querySelector('.hm-left');
  const card = document.createElement('button');
  card.className = 'hm-card'; card.dataset.tab = 'online';
  card.innerHTML = '<b>ONLINE MULTIPLAYER</b><span>Team up &middot; same zone &middot; 2&ndash;4 players</span>';
  side.insertBefore(card, side.children[1]);
  menus.main.querySelectorAll('[data-tab="online"]').forEach((b) => b.addEventListener('click', () => { menus._tab('online'); refreshList(); draw(); }));

  const set = (m) => { msg = m || ''; draw(); };
  function draw() {
    if (net.room) {
      const host = net.hostUid === uid;
      const ok = net.zone === loaded();
      const modeLine = net.mode === 'dm'
        ? `DEATHMATCH &middot; first to ${net.killLimit || 20} kills &middot; ${Math.round((net.timeLimit || 600) / 60)} min`
        : 'CO-OP &middot; survive together';
      pane.innerHTML = `<h3 class="mm-h">ROOM &middot; ${esc(zname(net.zone))}${host ? ' &middot; YOU ARE HOST' : ''}</h3>
        <p class="mm-p">${modeLine}</p>
        <p class="mm-p">${ok ? (running ? 'Match running.' : host ? 'Wait for everyone to show READY, then START.' : 'Ready. Waiting for the host to start.') : 'Loading the host\'s zone&hellip;'}</p>
        <div class="mp-box">${players.map((p) => `<div class="mp-row"><b>${esc(p.n)}</b>${p.id === net.hostUid ? ' (HOST)' : ''} &middot; ${p.c ? 'online' : 'reconnecting…'}</div>`).join('') || '<div class="mp-row">&hellip;</div>'}</div>
        ${host && !running ? '<button class="lo-btn main" id="on-start">START MATCH</button>' : ''}
        <button class="lo-btn" id="on-leave">LEAVE ROOM</button><p class="mm-p">${esc(msg)}</p>`;
      pane.querySelector('#on-start')?.addEventListener('click', () => net.start());
      pane.querySelector('#on-leave').addEventListener('click', leave);
      return;
    }
    pane.innerHTML = `<h3 class="mm-h">ONLINE MULTIPLAYER</h3>
      <p class="mm-p">The host picks the zone and the mode. Everyone loads that same zone before the match starts.</p>
      <div class="mp-grid"><div class="mp-box"><h4>CREATE ROOM</h4>
        <div class="mp-row"><select id="on-zone" class="mp-sel">${ZONES.filter((z) => z.ready).map((z) => `<option value="${z.id}"${z.id === loaded() ? ' selected' : ''}>${esc(z.short)}</option>`).join('')}</select>
        <select id="on-max" class="mp-sel"><option>2</option><option>3</option><option selected>4</option></select></div>
        <div class="mp-row"><select id="on-mode" class="mp-sel"><option value="coop">CO-OP</option><option value="dm">DEATHMATCH</option></select>
        <span id="on-dmopts" hidden><select id="on-kl" class="mp-sel" title="kill limit"><option>5</option><option>10</option><option>15</option><option selected>20</option><option>30</option><option>50</option></select>
        <select id="on-tl" class="mp-sel" title="time limit"><option value="180">3 MIN</option><option value="300">5 MIN</option><option value="600" selected>10 MIN</option><option value="1200">20 MIN</option></select></span></div>
        <button class="lo-btn main" id="on-create"${busy ? ' disabled' : ''}>CREATE ROOM</button></div>
      <div class="mp-box"><h4>OPEN ROOMS</h4>${rooms.length ? rooms.map((r) => `<div class="mp-row"><span>${esc(r.host || 'Host')} &middot; ${esc(zname(r.zone))}${r.mode === 'dm' ? ` &middot; <b>DM</b> (${r.killLimit || 20} kills)` : ''} &middot; ${r.n}/${r.max}</span>
        <button class="lo-btn" data-join="${esc(r.id)}"${r.started ? ' disabled' : ''}>${r.started ? 'STARTED' : 'JOIN'}</button></div>`).join('') : '<p class="mm-p">No rooms yet (first connect can take ~30s while the server wakes).</p>'}
        <button class="lo-btn" id="on-refresh">REFRESH</button></div></div><p class="mm-p">${esc(msg)}</p>`;
    pane.querySelector('#on-mode')?.addEventListener('change', (e) => { pane.querySelector('#on-dmopts').hidden = e.target.value !== 'dm'; });
    pane.querySelector('#on-create').addEventListener('click', () => create(
      pane.querySelector('#on-zone').value, +pane.querySelector('#on-max').value,
      pane.querySelector('#on-mode')?.value || 'coop',
      +(pane.querySelector('#on-kl')?.value || 20), +(pane.querySelector('#on-tl')?.value || 600)));
    pane.querySelector('#on-refresh').addEventListener('click', refreshList);
    pane.querySelectorAll('[data-join]').forEach((b) => b.addEventListener('click', () => join(b.dataset.join)));
  }
  async function refreshList() { try { rooms = await net.list(); } catch { rooms = []; msg = 'Server not reachable (waking up?) — try again in a few seconds.'; } if (!net.room) draw(); }

  /* ---- flows ---- */
  function switchZone(zone, pend) { // the world is built once per page load -> reload into the right zone, then resume
    sessionStorage.setItem(PEND, JSON.stringify(pend));
    menus.s.zone = zone; menus.persist();
    pane.innerHTML = `<p class="mm-p" style="padding:24px">LOADING ${esc(zname(zone))}&hellip;</p>`;
    setTimeout(() => location.reload(), 150);
  }
  /* ---- connect flow: probe -> (if sleeping) cinematic wake -> real create/join ---- */
  let flowGen = 0;   // bumps per flow: stale auto-retry timers/handlers become no-ops
  // bounded silent auto-retry after a failure; RETRY NOW always stays available
  const autoRetry = (token, gen, run, n = 1) => {
    if (token.stop || n > 3 || !wzcState.open) return;
    let left = 15;
    const t = setInterval(() => {
      if (token.stop || gen !== flowGen || !wzcState.open) return clearInterval(t);
      wzcStatus('FAILED', `AUTO-RETRY ${n}/3 IN ${left--}S`, true);
      if (left < 0) { clearInterval(t); run(); }
    }, 1000);
  };
  async function connectFlow(title, run) {
    const token = { stop: false };
    const gen = ++flowGen;
    flowCancel = () => { token.stop = true; wzcClose(); };
    const attempt = async (n = 1) => {
      // already in a room, or the server answered recently -> connect immediately, no screen
      const awake = !!net.room || (net._awakeT && Date.now() - net._awakeT < 45000);
      if (!awake) {
        const probe = await Promise.race([
          net.list().then(() => true).catch(() => false),
          new Promise((r) => setTimeout(() => r('slow'), 1200))
        ]);
        if (token.stop || gen !== flowGen) return 'cancel';
        if (probe !== true) {                       // sleeping or slow -> wake it with exponential backoff
          if (!wzcState.open) wzcOpen(title);
          const ok = await net.wake({
            shouldStop: () => token.stop,
            onConn: (st, inf) => {
              if (st === 'waking') wzcStatus(`ATTEMPT ${inf.attempt}`, inf.attempt > 1 ? `NEXT RETRY IN ${Math.round(inf.delay / 1000)}S` : 'ESTABLISHING UPLINK...');
              else if (st === 'sleeping') wzcStatus(`ATTEMPT ${inf.attempt} FAILED`, `SERVER SLEEPING — RETRY IN ${Math.round(inf.delay / 1000)}S`);
              else if (st === 'awake') wzcStatus('UPLINK ESTABLISHED', `SERVER AWAKE AFTER ${(inf.ms / 1000).toFixed(1)}S`);
            }
          });
          if (token.stop || gen !== flowGen) return 'cancel';
          if (!ok) {
            wzcFail('SERVER UNREACHABLE — IT MAY BE ASLEEP OR OFFLINE');
            wzcEls.retry.onclick = () => { if (gen === flowGen) { wzcRetryInPlace(); attempt(n); } };
            autoRetry(token, gen, () => attempt(n));
            return 'fail';
          }
        }
      }
      // the real connection — success is never faked past this line
      try {
        if (!wzcState.open) wzcOpen(title);
        wzcStatus('CONNECTING TO ROOM...', '');
        await run();
        wzcDone();
        return 'ok';
      } catch (e) {
        if (token.stop || gen !== flowGen) return 'cancel';
        wzcFail(String(e?.message || e).toUpperCase().slice(0, 80));
        wzcEls.retry.onclick = () => { if (gen === flowGen) { wzcRetryInPlace(); attempt(n + 1); } };
        autoRetry(token, gen, () => attempt(n + 1), n);
        return 'fail';
      }
    };
    return attempt();
  }
  async function create(zone, max, mode = 'coop', killLimit = 20, timeLimit = 600) {
    if (zone !== loaded()) return switchZone(zone, { create: { zone, max, mode, killLimit, timeLimit } });
    busy = true;
    try { sessionStorage.setItem(PEND, JSON.stringify({ create: { zone, max, mode, killLimit, timeLimit } })); } catch {}
    const r = await connectFlow('MULTIPLAYER', () => net.create({ zone, name: myName(), uid, maxPlayers: max, mode, killLimit, timeLimit }));
    // on success PEND now holds {join: roomId} (set by onWelcome) so a refresh rejoins
    if (r !== 'ok') { try { sessionStorage.removeItem(PEND); } catch {} }
    busy = false; draw();
  }
  async function join(id) {
    busy = true;
    try { sessionStorage.setItem(PEND, JSON.stringify({ join: id })); } catch {}
    const r = await connectFlow('MULTIPLAYER', () => net.join(id, { name: myName(), uid }));
    if (r !== 'ok') { try { sessionStorage.removeItem(PEND); } catch {} }
    busy = false; draw();
  }
  function leave() {
    net.leave(); running = false; players = []; lastList = []; pendingRemote = null;
    game.shield?.release?.();     // back to local shield authority
    if (remoteT) clearInterval(remoteT);
    clearInterval(respawnT); myK = 0; myD = 0; dmEndsAt = 0;
    dm.setActive(false); dm.reset();
    Z()?.setRemote?.(false); Z()?.setTargets?.([]);
    getAvatars()?.sync([]); hud.setCoopSquad?.([]);
    try { sessionStorage.removeItem(PEND); } catch {}
    draw();
  }

  net.onWelcome = (m) => {
    players = m.players; running = !!m.started;
    // remember the room so a refresh / dropped tab rejoins the SAME match by identity
    try { sessionStorage.setItem(PEND, JSON.stringify({ join: net.room.roomId })); } catch {}
    if (m.zone !== loaded()) {            // joiner is in the wrong zone -> load host's zone, then rejoin by id
      try { sessionStorage.setItem(PEND, JSON.stringify({ join: net.room.roomId })); } catch {}
      return switchZone(m.zone, { join: net.room.roomId });
    }
    // dm: the loader of the zone sends its computed spawn list with `ready`
    // (computeDmSpawns reads the loaded zone's nav + building obstacles);
    // the server re-validates and falls back to its own list if unusable
    net.ready(m.zone, m.mode === 'dm' ? { spawns: computeDmSpawns(() => game.obstacles) } : null);
    if (m.mode === 'dm' && m.phase !== 'lobby' && !running) set('Match in progress — you will join at the next respawn window or lobby.');
    draw();
  };
  net.on_joined = (p) => { players = players.filter((x) => x.id !== p.id).concat(p); draw(); };
  net.on_left = (m) => { players = players.filter((x) => x.id !== m.id); draw(); getAvatars()?.sync(lastList.filter((a) => a.uid !== m.id)); };
  net.on_host_changed = (m) => { net.hostUid = m.id; pendingRemote = m.id !== uid; if (!applyRemote()) armRemoteRetry(); draw(); };
  net.onNotReady = (m) => set('Waiting for: ' + (m.waiting || []).join(', '));
  net.onZoneMismatch = () => set('Wrong zone loaded — reload.');
  // remote mode must survive a fast lobby: if the host hits START while the
  // joiner's zombie assets are still loading (zombieMgr not built yet), keep
  // the pending value and retry until the manager exists
  let pendingRemote = null, remoteT = null;
  const applyRemote = () => {
    const z = Z();
    if (!z || pendingRemote === null) return false;
    z.setRemote(pendingRemote);
    pendingRemote = null;
    return true;
  };
  const armRemoteRetry = () => {
    if (remoteT) clearInterval(remoteT);
    remoteT = setInterval(() => { if (applyRemote() || !running) clearInterval(remoteT); }, 300);
    setTimeout(() => clearInterval(remoteT), 30000);
  };
  net.onGo = (m) => { // everyone is on the same zone -> start playing
    running = true; menus._tab(null);
    if (net.mode === 'dm' || m?.mode === 'dm') {
      // DEATHMATCH: no zombies at all — nobody simulates, waves stay off,
      // remote target list cleared. Deploy through the co-op path.
      dmEndsAt = +m?.endsAt || 0; myK = 0; myD = 0;
      pendingRemote = true; if (!applyRemote()) armRemoteRetry();
      Z()?.setTargets?.([]);
      dm.setActive(true); dm.hideMatchEnd(); dm.hideCountdown();
      hud.notify(`DEATHMATCH — FIRST TO ${net.killLimit || 20} KILLS`);
      hud.onCoopStart?.(); draw();
      return;
    }
    pendingRemote = net.hostUid !== uid;
    if (!applyRemote()) armRemoteRetry();
    hud.onCoopStart?.(); draw();
  };
  net.onCount = (m) => {          // dm: server countdown before the match
    if (net.mode !== 'dm') return;
    menus._tab(null);
    dm.setActive(true);           // the countdown lives in the dm HUD block
    dm.countdown(m?.t || 3);
  };
  net.onMatchEnd = (m) => {       // dm: server-decided match end
    if (net.mode !== 'dm') return;
    running = false; game.shield?.release?.();
    clearInterval(respawnT);
    dm.hideTop();
    dm.matchEnd(m, uid, () => {   // BACK TO LOBBY: menu over the world, online tab, no auto-ready
      document.exitPointerLock?.();
      hud.el.hud?.classList.add('hidden');
      if (hud.el.touch) hud.el.touch.classList.add('hidden');
      hud.el.start.classList.remove('hidden');
      menus._tab('online'); draw();
    });
    set('MATCH OVER');
    draw();
  };
  net.onLobby = () => {           // dm: back to the lobby, everyone un-readied
    if (net.mode !== 'dm') return;
    dm.setActive(false);
    running = false; game.shield?.release?.();
    set('Back in the lobby — the host starts the next match.');
    draw();
  };
  // dm deaths: schedule respawn requests — the server denies everything
  // earlier than 3 s after death, so this just retries until accepted
  const scheduleRespawn = () => {
    clearInterval(respawnT);
    let tries = 0;
    respawnT = setInterval(() => {
      tries++;
      if (!running || tries > 30) { clearInterval(respawnT); return; }
      net.respawn();
    }, 500);
  };
  // dm player names for the feed/scoreboard (server events carry uids)
  const nameOf = (id) => (id === uid ? myName()
    : (lastList.find((a) => a.uid === id)?.name || players.find((p) => p.id === id)?.n || 'SOLDIER'));
  net.onLeave = (code) => { if (code === 4000) return; set('Connection lost — reconnecting…'); };
  // drop handling lives here: _reconnect (in colyseus-client) climbs an
  // exponential ladder through token-restore then same-room rejoin — the
  // server merges the same uid, so there is never a duplicate player row.
  let connT = null;
  net.onConn = (st, inf) => {
    if (st === 'reconnecting') {
      if (!connT) connT = setTimeout(() => {      // no flash for sub-second blips
        if (!wzcState.open) wzcOpen('RECONNECTING', 'RESTORING SESSION');
        wzcStatus(`ATTEMPT ${inf.attempt}`, inf.attempt > 1 ? `NEXT RETRY IN ${Math.round(inf.delay / 1000)}S` : 'RESTORING YOUR SEAT...');
      }, 1200);
    } else if (st === 'restored' || st === 'rejoined') {
      clearTimeout(connT); connT = null;
      if (wzcState.open) wzcDone('SESSION RESTORED');
      set('Connection restored.');
    } else if (st === 'ended') {                  // server is up but the room is gone
      clearTimeout(connT); connT = null;
      wzcClose();
      leave();
      set('The match has ended — the room was closed while you were away.');
    } else if (st === 'lost') {                   // ladder exhausted (server unreachable)
      clearTimeout(connT); connT = null;
      const rid = net.room?.roomId;               // keep the room id for a manual retry
      leave();
      try { if (rid) sessionStorage.setItem(PEND, JSON.stringify({ join: rid })); } catch {}
      if (wzcState.open) wzcFail('COULD NOT RESTORE SESSION — THE SERVER MAY BE SLEEPING');
      set('Disconnected. The server may be asleep — press RETRY NOW or rejoin from the room list.');
    }
  };
  let lastList = [];
  net.onSnapshot = (list) => {
    // the colyseus-client parser already maps the room's `a` posture field to
    // `mode` for avatars.sync (crouch / cwalk / slide / reload / ... render remotely)
    lastList = list.filter((a) => a.connected !== false).map((a) => ({ ...a, weapon: Number(a.weapon) || 0 }));
    getAvatars()?.sync(lastList);
    if (net.mode === 'dm') return;    // no zombies in dm — nobody is a target
    // HOST: remote players become valid zombie targets (zombies hunt everyone)
    if (net.hostUid === uid) Z()?.setTargets?.(lastList.filter((a) => a.alive !== false)
      .map((a) => ({ uid: a.uid, x: a.x, y: (a.y ?? 0) + 1.7, z: a.z, alive: true })));
  };
  // dm: the server's damage verdict mirrors to my hp verbatim (no local
  // armour soak — the server owns hp); the shooter gets a hit marker
  net.on_dmg = (m) => {
    if (net.mode === 'dm') {
      if (m?.id === uid) {
        const src = lastList.find((a) => a.uid === m?.by);
        game.dmDamage?.(Math.max(0, Math.round(m.hp ?? 0)), src ? { x: src.x, z: src.z } : null, m.sh, m.ab);
      } else {
        if (m?.by === uid) hud.hitMarker(false, !!m.head);
        // someone else's shield took the hit: ripple at the shooter's side of their bubble
        if (m?.ab > 0 && m?.id) getAvatars()?.shieldHit?.(m.id, m.by === uid ? null : m.by, m.ab);
      }
      return;
    }
    if (m?.id === uid && Number(m.d) > 0) game.damagePlayer(Number(m.d), null);
  };
  // cosmetic remote gunfire: tracer streak from that avatar's gun;
  // in dm it also pings the radar for a moment (enemies shown on fire only)
  net.on_fire = (m) => {
    getAvatars()?.fxFire?.(m.id, m.o, m.d);
    if (net.mode === 'dm' && Array.isArray(m.o)) ctx.getRadar?.()?.ping?.(m.o[0], m.o[2]);
  };
  net.on_died = (m) => {          // dm: server-decided kill
    if (net.mode !== 'dm') return;
    const victim = nameOf(m?.id), killer = nameOf(m?.by);
    dm.feed(killer, m?.w, victim, !!m?.head);
    if (m?.id === uid) {
      myD++;
      dm.death(killer, m?.w, m?.head);
      scheduleRespawn();
    } else if (m?.by === uid) {
      myK++;
      hud.hitMarker(true, !!m?.head);
      hud.notify(`YOU ELIMINATED ${victim}`);
      hud.menus.addXp?.(25);
    }
  };
  net.on_respawn = (m) => {       // dm: server-chosen spawn teleport
    if (net.mode !== 'dm') return;
    if (m?.id === uid) {
      clearInterval(respawnT);
      game.dmRespawn?.();         // full local redeploy (weapons, health, FX)
      const c = ctx.getControls?.();
      if (c && Number.isFinite(+m.x) && Number.isFinite(+m.z)) {
        c.position.x = +m.x; c.position.z = +m.z;
        c.velocity?.set?.(0, 0, 0);
      }
      hud.el.death?.classList.add('hidden');
      dm.hideDeath();
      dm.protect(+m.pr || 2000);
      hud.notify('SPAWN PROTECTED — 2s');
      c?.lock?.();
    } else {
      getAvatars()?.snapAt?.(m.id, +m.x, 0, +m.z);   // snap, don't lerp
    }
  };
  net.on_host = (m) => { if (m?.type === 'zstate' && Z()?.remote) Z().applyNet(m.z); };
  net.on_zhit = (m) => { // HOST resolves a client's shot against the authoritative zombie pool
    if (net.hostUid !== uid) return;
    const z = Z().zombies.find((q) => q.netid === m.id);
    if (z?.active && Math.hypot(z.pos.x - m.x, z.pos.z - m.z) < 90) Z().damage(z, m.d, { x: z.pos.x, y: 1.2, z: z.pos.z, set() { return this; } }, false);
  };

  /* ---- per-frame hooks (called from main.js) ---- */
  let zT = 0, sT = 0, opT = 0, myOp = '';
  window.__online = {
    active: () => !!net.room,
    net,
    running: () => running,
    dmActive: () => net.mode === 'dm' && running,
    inDm: () => net.mode === 'dm' && !!net.room,   // in a dm room even between matches
    othersAlive: () => lastList.some((a) => a.connected !== false && a.alive !== false),
    zdmg(to, d) { if (net.mode === 'dm') return; net.room?.send('zdmg', { to, d: Math.round(Math.min(60, Math.max(1, d))) }); },
    down() { if (net.mode === 'dm') return; net.room?.send('down'); },   // dm: the server decides death
    up() { if (running && net.mode !== 'dm') net.respawn(); },           // dm respawn is server-driven
    fireFrom(o, d, w, fd) {
      if (!running || !o || !d) return;
      net.fire([+o.x.toFixed(1), +o.y.toFixed(1), +o.z.toFixed(1)],
               [+d.x.toFixed(2), +d.y.toFixed(2), +d.z.toFixed(2)], w, fd);
    },
    tick(dt) {
      if (!net.room || !running) return;
      const p = getPose();
      opT -= dt; if (opT <= 0 || !myOp) { try { myOp = loadOpState().equipped; } catch { myOp = ''; } opT = 3; }
      p.op = myOp;
      p.so = game?.shield?.on ? 1 : 0;
      if (game?.shield && !game.shield.onToggle) game.shield.onToggle = (on) => { if (net.mode === 'dm') net.room?.send('shield', { on }); };
      p.sh = Math.round(game?.shield?.ep ?? 100);      // co-op: mirrored to teammates (display-only); dm: server ignores it
      net.sendState(p);
      // dm: the server owns shield energy — the local bubble just follows its verdict
      if (net.mode === 'dm' && game?.shield) game.shield.mirror(net.self?.sh, !!net.self?.sd, net.self?.so != null ? !!net.self.so : undefined);
      if (net.mode === 'dm') {
        // top bar + scoreboard at 1 Hz; no zombie host relay in dm
        sT += dt;
        if (sT > 1) {
          sT = 0;
          const kl = net.killLimit || 20;
          dm.top(myK, kl, Math.max(0, (dmEndsAt || 0) - Date.now()));
          dm.scoreboard(lastList.map((a) => ({ n: a.name, k: a.kills || 0, d: a.deaths || 0, self: false, host: a.uid === net.hostUid }))
            .concat([{ n: myName(), k: myK, d: myD, self: true, host: net.hostUid === uid }])
            .sort((a, b) => b.k - a.k || a.d - b.d));
        }
        return;
      }
      zT += dt;
      if (net.hostUid === uid && zT > 0.125 && Z()) {
        zT = 0; const map = {};
        for (const z of Z().netSnapshot()) map[z.id] = z;
        net.room.send('host', { type: 'zstate', z: map });
      }
      // teammate health chips (1 Hz, only while the match runs)
      sT += dt;
      if (sT > 1) {
        sT = 0;
        const g = game;
        hud.setCoopSquad?.(lastList.map((a) => ({
          name: a.name, hp: a.hp ?? 100, alive: a.alive !== false, kills: a.kills || 0,
          self: false, host: a.uid === net.hostUid
        })).concat([{
          name: myName(), hp: Math.round(g?.health ?? 100), alive: !g?.dead,
          kills: g?.kills || 0, self: true, host: net.hostUid === uid
        }]).sort((a, b) => b.kills - a.kills));
      }
    },
    hitZombie(z, amount, point, base) { // keeps main.js's hitZombie hook a one-liner
      if (!running) return base(z, amount, point);
      if (net.hostUid === uid) return base(z, amount, point);
      if (z?.netid) { const q = getPose(); net.room.send('zhit', { id: z.netid, d: Math.round(Math.min(200, amount)), x: q.x, z: q.z }); if (point) Z().fxHit(point); }
      return false;
    }
  };

  /* resume after a zone reload */
  try {
    const pend = JSON.parse(sessionStorage.getItem(PEND) || 'null'); sessionStorage.removeItem(PEND);
    if (pend) { menus._tab('online'); draw();
      if (pend.create) create(pend.create.zone, pend.create.max, pend.create.mode, pend.create.killLimit, pend.create.timeLimit);
      else if (pend.join) join(pend.join); }
  } catch {}
  draw();
}
