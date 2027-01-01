// Colyseus client adapter. Independent of the Firebase multiplayer (mp.js / rtdb.js / lobby.js).
// Wired by src/net2/online.js (ONLINE tab). Server URL: ?wzserver=, VITE_WZ_SERVER, or the Render default. API:
//   const net = new WZNet(); await net.wake()  |  await net.create({zone, name, uid})  |  await net.join(roomId, {name, uid})
//   net.onConn = (state, info) => {}   // 'waking'|'sleeping'|'awake'|'reconnecting'|'restored'|'rejoined'|'ended'|'lost'
//   net.onWelcome  = ({zone}) => load zone (reload page if != window.__loadedZone) THEN net.ready(zone)
//   net.onGo       = () => start gameplay            (host presses start -> net.start())
//   net.onSnapshot = (list) => avatars.sync(list)    (same shape RemoteAvatars.sync already takes)
//   each frame     = net.sendState({x, y: camera.y, z, yaw, anim, weapon})   (throttled to 20 Hz)
// Render Free hosting: the service sleeps after ~15 min idle and a cold start can
// take ~1 min. Every HTTP hit below wakes it, so all waits use EXPONENTIAL
// backoff (never a flood) and no path ever fakes success.
const DEFAULT = 'wss://threed-warzone-server.onrender.com';
let q = null; try { q = new URLSearchParams(location.search).get('wzserver'); } catch {}   // ?wzserver=ws://localhost:2567 for local tests
const URL = q || (import.meta.env && import.meta.env.VITE_WZ_SERVER) || DEFAULT;
const httpURL = (u) => u.replace(/^ws/, 'http');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// exponential retry delays (capped at 15 s): 1, 2, 4, 8, 15, 15, …
const BACKOFF = [1000, 2000, 4000, 8000, 15000];
const delayFor = (i) => BACKOFF[Math.min(i, BACKOFF.length - 1)];

// private per-browser secret: the server needs it before a second connection may take over a uid
let memKey = '';
function playerKey() {
  const make = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(36)).join('');
  try { let k = localStorage.getItem('wz.online.key'); if (!k) { k = make(); localStorage.setItem('wz.online.key', k); } return k; }
  catch { return memKey || (memKey = make()); }
}

export class WZNet {
  constructor(url = URL) { this.url = url; this.room = null; this.zone = null; this.started = false; this._last = 0; this._buf = new Map(); this.onConn = null; }

  async _client() { const { Client } = await import('colyseus.js'); return new Client(this.url); }

  /**
   * Wait until the (possibly sleeping) server answers. Resolves true the moment
   * /health responds — when the server is already awake that is a single fast
   * probe, so nobody is blocked. shouldStop() lets the UI cancel the wait.
   */
  async wake({ tries = 30, shouldStop = null, onConn = this.onConn } = {}) {
    const t0 = Date.now();
    for (let i = 0; i < tries; i++) {
      if (shouldStop?.()) return false;
      onConn?.('waking', { attempt: i + 1, delay: delayFor(i), ms: Date.now() - t0 });
      try {
        const ctl = new AbortController();
        const to = setTimeout(() => ctl.abort(), 12000);   // cold starts hang, not fail
        const r = await fetch(httpURL(this.url) + '/health', { signal: ctl.signal });
        clearTimeout(to);
        if (r.ok) { this._awakeT = Date.now(); onConn?.('awake', { ms: Date.now() - t0 }); return true; }
      } catch {}
      onConn?.('sleeping', { attempt: i + 1, delay: delayFor(i), ms: Date.now() - t0 });
      await sleep(delayFor(i));
    }
    onConn?.('lost', { why: 'server' });
    return false;
  }

  async create({ zone, name, uid, mode = 'coop', maxPlayers = 4, isPublic = true, killLimit = 20, timeLimit = 600 }) {
    const key = playerKey();
    this._joinOpts = { name, uid, key };
    try { sessionStorage.setItem('wz.jo', JSON.stringify(this._joinOpts)); } catch {}
    return this._bind(await (await this._client()).create('warzone', { zone, name, uid, key, mode, maxPlayers, isPublic, killLimit, timeLimit }));
  }
  async join(roomId, { name, uid }) {
    const key = playerKey();
    this._joinOpts = { name, uid, key };
    try { sessionStorage.setItem('wz.jo', JSON.stringify(this._joinOpts)); } catch {}
    return this._bind(await (await this._client()).joinById(roomId, { name, uid, key }));
  }
  async list() { const r = await fetch(httpURL(this.url) + '/rooms'); if (!r.ok) throw new Error('rooms ' + r.status); return r.json(); }

  _bind(room) {
    this.room = room; this.id = room.sessionId;
    try { sessionStorage.setItem('wz.rt', room.reconnectionToken); sessionStorage.setItem('wz.room', room.roomId); } catch {}
    room.onMessage('welcome', (m) => { this.zone = m.zone; this.uid = m.id; this.hostUid = m.host;
      this.mode = m.mode || 'coop'; this.phase = m.phase || (m.started ? 'run' : 'lobby');
      this.killLimit = m.killLimit || 0; this.timeLimit = m.timeLimit || 0; this.onWelcome?.(m); });
    room.onMessage('go', (m) => { this.started = true; this.phase = m.mode === 'dm' ? 'run' : this.phase; this.onGo?.(m); });
    room.onMessage('count', (m) => { this.phase = 'count'; this.onCount?.(m); });
    room.onMessage('match_end', (m) => { this.phase = 'end'; this.onMatchEnd?.(m); });
    room.onMessage('lobby', () => { this.phase = 'lobby'; this.onLobby?.(); });
    room.onMessage('respawn_deny', (m) => this.onRespawnDeny?.(m));
    room.onMessage('not_ready', (m) => this.onNotReady?.(m));
    room.onMessage('zone_mismatch', (m) => this.onZoneMismatch?.(m));
    room.onMessage('snap', (m) => {
      const list = [];
      for (const id in m.p) {
        if (id === this.uid) { this.self = m.p[id]; continue; }   // never draw yourself (but keep the server's verdict on me: shield %)
        const p = m.p[id];
        // interpolation target goes straight to RemoteAvatars (lerp 8*dt); yaw already wrapped to [-PI,PI]
        list.push({ uid: id, name: p.n, x: p.x, y: p.y - 1.7, z: p.z, ry: p.r, hp: p.hp, kills: p.k, deaths: p.d || 0,
          weapon: p.w, sh: p.sh, sd: p.sd, so: p.so, op: p.o || '', alive: !!p.al, mode: p.a || 'idle', connected: !!p.c });
      }
      this.onSnapshot?.(list, m.t);
    });
    for (const e of ['fire', 'dmg', 'died', 'respawn', 'chat', 'joined', 'left', 'host', 'host_changed', 'reconnected', 'zhit']) room.onMessage(e, (m) => this['on_' + e]?.(m));
    room.onLeave((code) => { this.onLeave?.(code); if (code > 1000 && code !== 4000) this._reconnect(); });
    // SAFETY NET: colyseus.js can sit silent when the raw socket dies without a
    // close handshake (server process exit, phone network switch). Watch the
    // socket ourselves so a dead server always reaches the reconnect ladder.
    const ws = room.connection?.transport?.ws;
    if (ws?.addEventListener) {
      const onRawClose = () => {
        ws.removeEventListener('close', onRawClose);
        if (this.room !== room) return;          // already left or replaced by a newer room
        this.onLeave?.(1006);
        this._reconnect();
      };
      ws.addEventListener('close', onRawClose);
    }
    return this;
  }

  /**
   * Restore a dropped session WITHOUT duplicating the player row:
   *   1. Colyseus reconnection token -> exact same seat (server keeps the row).
   *   2. joinById on the last room -> the server merges the same uid (one row).
   * If the server itself is up but the room is gone, report 'ended' — the
   * match is over and retrying would be noise.
   */
  async _reconnect() {
    if (this._recRunning) return false;          // raw-socket net + colyseus callback may both call
    this._recRunning = true;
    try {
      let rid = ''; try { rid = sessionStorage.getItem('wz.room') || ''; } catch {}
      const opts = this._joinOpts || (() => { try { return JSON.parse(sessionStorage.getItem('wz.jo') || 'null') || undefined; } catch { return undefined; } })();
      this._awakeChecks = 0;
      for (let i = 0; i < 18; i++) {
        this.onConn?.('reconnecting', { attempt: i + 1, delay: delayFor(i) });
        await sleep(i ? delayFor(i) : 800);
        try { const tok = sessionStorage.getItem('wz.rt');
          if (tok) { this._bind(await (await this._client()).reconnect(tok)); this.onConn?.('restored', {}); return true; } } catch {}
        if (rid) {
          try { this._bind(await (await this._client()).joinById(rid, opts)); this.onConn?.('rejoined', {}); return true; } catch {}
          // both paths failed: is the server awake with no such room? then it ended.
          try {
            const rooms = await this.list();
            if (!rooms.some((x) => x.id === rid)) { this._awakeChecks++; } else { this._awakeChecks = 0; }
            if (this._awakeChecks >= 2) { this.onConn?.('ended', { rid }); this.onLost?.(); return false; }
          } catch { this._awakeChecks = 0; }
        }
      }
      this.onConn?.('lost', { why: 'room' });
      this.onLost?.();
      return false;
    } finally { this._recRunning = false; }
  }

  ready(zone = this.zone, extra = null) { this.room?.send('ready', { zone, ...(extra || {}) }); }
  start() { this.room?.send('start'); }
  sendState(s, now = performance.now()) {
    if (!this.room || !this.started || now - this._last < 50) return;
    this._last = now;
    this.room.send('s', { x: s.x, y: s.y, z: s.z, r: s.yaw, a: s.anim, w: s.weapon, o: s.op, sh: s.sh, so: s.so });
  }
  fire(o, d, w, fd) { this.room?.send('fire', { o, d, w, ...(Number.isFinite(fd) && fd > 0 ? { fd: Math.round(fd) } : {}) }); }
  hit(to, d) { this.room?.send('hit', { to, d }); }
  respawn() { this.room?.send('respawn'); }
  leave() {
    try { this.room?.leave(true); } catch {}
    this.room = null;
    try { sessionStorage.removeItem('wz.rt'); sessionStorage.removeItem('wz.room'); } catch {}
  }
}
