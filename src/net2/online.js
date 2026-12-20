// ONLINE (Colyseus) tab — self-contained. Hooks in main.js are 4 one-liners (see window.__online).
import { WZNet } from './colyseus-client.js';
import { ZONES } from '../world/zones.js';

const PEND = 'wz.online.pend';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const zname = (id) => (ZONES.find((z) => z.id === id) || { short: id }).short;

export function mountOnline(ctx) {
  const { menus, hud, game, getAvatars, getPose } = ctx;
  const Z = () => ctx.zombieMgr;   // created later than this mount
  const net = new WZNet();
  const loaded = () => window.__loadedZone;
  let rooms = [], players = [], msg = '', busy = false, running = false, listT = 0;
  const uid = (() => { try { let u = localStorage.getItem('wz.online.uid'); if (!u) { u = 'u' + Math.random().toString(36).slice(2, 10); localStorage.setItem('wz.online.uid', u); } return u; } catch { return 'u' + Math.random().toString(36).slice(2, 10); } })();
  const myName = () => (menus.s.name || 'OPERATOR').slice(0, 16);

  /* ---- UI: new tab + pane ---- */
  const pane = document.createElement('div');
  pane.className = 'mm-panel'; pane.dataset.pane = 'online'; pane.hidden = true;
  menus.main.querySelector('.mm-panel').parentElement.appendChild(pane);
  const tabs = menus.main.querySelector('.hm-tabs');
  const tab = document.createElement('button');
  tab.textContent = 'ONLINE'; tab.dataset.tab = 'online';
  tabs.insertBefore(tab, tabs.querySelector('[data-proxy]'));
  const side = menus.main.querySelector('.hm-left');
  const card = document.createElement('button');
  card.className = 'hm-card'; card.dataset.tab = 'online';
  card.innerHTML = '<b>ONLINE (NEW)</b><span>Same zone &middot; synced players</span>';
  side.insertBefore(card, side.children[1]);
  menus.main.querySelectorAll('[data-tab="online"]').forEach((b) => b.addEventListener('click', () => { menus._tab('online'); refreshList(); draw(); }));

  const set = (m) => { msg = m || ''; draw(); };
  function draw() {
    if (net.room) {
      const host = net.hostUid === uid;
      const ok = net.zone === loaded();
      pane.innerHTML = `<h3 class="mm-h">ROOM &middot; ${esc(zname(net.zone))}${host ? ' &middot; YOU ARE HOST' : ''}</h3>
        <p class="mm-p">${ok ? (running ? 'Match running.' : host ? 'Wait for everyone to show READY, then START.' : 'Ready. Waiting for the host to start.') : 'Loading the host\'s zone&hellip;'}</p>
        <div class="mp-box">${players.map((p) => `<div class="mp-row"><b>${esc(p.n)}</b>${p.id === net.hostUid ? ' (HOST)' : ''} &middot; ${p.c ? 'online' : 'reconnecting…'}</div>`).join('') || '<div class="mp-row">&hellip;</div>'}</div>
        ${host && !running ? '<button class="lo-btn main" id="on-start">START MATCH</button>' : ''}
        <button class="lo-btn" id="on-leave">LEAVE ROOM</button><p class="mm-p">${esc(msg)}</p>`;
      pane.querySelector('#on-start')?.addEventListener('click', () => net.start());
      pane.querySelector('#on-leave').addEventListener('click', leave);
      return;
    }
    pane.innerHTML = `<h3 class="mm-h">ONLINE MULTIPLAYER</h3>
      <p class="mm-p">The host picks the zone. Everyone loads that same zone before the match starts.</p>
      <div class="mp-grid"><div class="mp-box"><h4>CREATE ROOM</h4>
        <div class="mp-row"><select id="on-zone" class="mp-sel">${ZONES.filter((z) => z.ready).map((z) => `<option value="${z.id}"${z.id === loaded() ? ' selected' : ''}>${esc(z.short)}</option>`).join('')}</select>
        <select id="on-max" class="mp-sel"><option>2</option><option>3</option><option selected>4</option></select></div>
        <button class="lo-btn main" id="on-create"${busy ? ' disabled' : ''}>CREATE ROOM</button></div>
      <div class="mp-box"><h4>OPEN ROOMS</h4>${rooms.length ? rooms.map((r) => `<div class="mp-row"><span>${esc(r.host || 'Host')} &middot; ${esc(zname(r.zone))} &middot; ${r.n}/${r.max}</span>
        <button class="lo-btn" data-join="${esc(r.id)}"${r.started ? ' disabled' : ''}>${r.started ? 'STARTED' : 'JOIN'}</button></div>`).join('') : '<p class="mm-p">No rooms yet (first connect can take ~30s while the server wakes).</p>'}
        <button class="lo-btn" id="on-refresh">REFRESH</button></div></div><p class="mm-p">${esc(msg)}</p>`;
    pane.querySelector('#on-create').addEventListener('click', () => create(pane.querySelector('#on-zone').value, +pane.querySelector('#on-max').value));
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
  async function create(zone, max) {
    if (zone !== loaded()) return switchZone(zone, { create: { zone, max } });
    busy = true; set('Creating room… (server may be waking up)');
    try { await net.create({ zone, name: myName(), uid, maxPlayers: max }); set(''); } catch (e) { set('Could not create: ' + (e.message || e)); } busy = false; draw();
  }
  async function join(id) {
    busy = true; set('Joining…');
    try { await net.join(id, { name: myName(), uid }); } catch (e) { set('Could not join: ' + (e.message || e)); } busy = false; draw();
  }
  function leave() { net.leave(); running = false; players = []; lastList = []; pendingRemote = null; if (remoteT) clearInterval(remoteT); Z()?.setRemote?.(false); Z()?.setTargets?.([]); getAvatars()?.sync([]); hud.setCoopSquad?.([]); try { sessionStorage.removeItem(PEND); } catch {} draw(); }

  net.onWelcome = (m) => {
    players = m.players; running = !!m.started;
    if (m.zone !== loaded()) {            // joiner is in the wrong zone -> load host's zone, then rejoin by id
      try { sessionStorage.setItem(PEND, JSON.stringify({ join: net.room.roomId })); } catch {}
      return switchZone(m.zone, { join: net.room.roomId });
    }
    net.ready(m.zone); draw();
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
  net.onGo = () => { // everyone is on the same zone -> start playing
    running = true; menus._tab(null); pendingRemote = net.hostUid !== uid;
    if (!applyRemote()) armRemoteRetry();
    hud.onCoopStart?.(); draw();
  };
  net.onLeave = (code) => { if (code === 4000) return; set('Connection lost — reconnecting…'); };
  net.onLost = () => { leave(); set('Disconnected from server.'); };
  let lastList = [];
  net.onSnapshot = (list) => {
    lastList = list.filter((a) => a.connected !== false).map((a) => ({ ...a, weapon: Number(a.weapon) || 0 }));
    getAvatars()?.sync(lastList);
    // HOST: remote players become valid zombie targets (zombies hunt everyone)
    if (net.hostUid === uid) Z()?.setTargets?.(lastList.filter((a) => a.alive !== false)
      .map((a) => ({ uid: a.uid, x: a.x, y: (a.y ?? 0) + 1.7, z: a.z, alive: true })));
  };
  // a zombie strike on ME (host sim -> server -> victim applies it locally,
  // so armour and medkits keep working)
  net.on_dmg = (m) => { if (m?.id === uid && Number(m.d) > 0) game.damagePlayer(Number(m.d), null); };
  // cosmetic remote gunfire: tracer streak from that avatar's gun
  net.on_fire = (m) => getAvatars()?.fxFire?.(m.id, m.o, m.d);
  net.on_host = (m) => { if (m?.type === 'zstate' && Z()?.remote) Z().applyNet(m.z); };
  net.on_zhit = (m) => { // HOST resolves a client's shot against the authoritative zombie pool
    if (net.hostUid !== uid) return;
    const z = Z().zombies.find((q) => q.netid === m.id);
    if (z?.active && Math.hypot(z.pos.x - m.x, z.pos.z - m.z) < 90) Z().damage(z, m.d, { x: z.pos.x, y: 1.2, z: z.pos.z, set() { return this; } }, false);
  };

  /* ---- per-frame hooks (called from main.js) ---- */
  let zT = 0, sT = 0;
  window.__online = {
    active: () => !!net.room,
    net,
    running: () => running,
    othersAlive: () => lastList.some((a) => a.connected !== false && a.alive !== false),
    zdmg(to, d) { net.room?.send('zdmg', { to, d: Math.round(Math.min(60, Math.max(1, d))) }); },
    down() { net.room?.send('down'); },
    up() { if (running) net.respawn(); },
    fireFrom(o, d, w) {
      if (!running || !o || !d) return;
      net.fire([+o.x.toFixed(1), +o.y.toFixed(1), +o.z.toFixed(1)],
               [+d.x.toFixed(2), +d.y.toFixed(2), +d.z.toFixed(2)], w);
    },
    tick(dt) {
      if (!net.room || !running) return;
      const p = getPose();
      net.sendState(p);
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
      if (pend.create) create(pend.create.zone, pend.create.max); else if (pend.join) join(pend.join); }
  } catch {}
  draw();
}
