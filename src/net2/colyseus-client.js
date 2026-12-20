// Colyseus client adapter. Independent of the Firebase multiplayer (mp.js / rtdb.js / lobby.js).
// Wired by src/net2/online.js (ONLINE tab). Server URL: ?wzserver=, VITE_WZ_SERVER, or the Render default. API:
//   const net = new WZNet(); await net.create({zone, name, uid})  | await net.join(roomId, {name, uid})
//   net.onWelcome  = ({zone}) => load zone (reload page if != window.__loadedZone) THEN net.ready(zone)
//   net.onGo       = () => start gameplay            (host presses start -> net.start())
//   net.onSnapshot = (list) => avatars.sync(list)    (same shape RemoteAvatars.sync already takes)
//   each frame     = net.sendState({x, y: camera.y, z, yaw, anim, weapon})   (throttled to 20 Hz)
const DEFAULT = 'wss://threed-warzone-server.onrender.com';
let q = null; try { q = new URLSearchParams(location.search).get('wzserver'); } catch {}   // ?wzserver=ws://localhost:2567 for local tests
const URL = q || (import.meta.env && import.meta.env.VITE_WZ_SERVER) || DEFAULT;

export class WZNet {
  constructor(url = URL) { this.url = url; this.room = null; this.zone = null; this.started = false; this._last = 0; this._buf = new Map(); }

  async _client() { const { Client } = await import('colyseus.js'); return new Client(this.url); }

  async create({ zone, name, uid, mode = 'coop', maxPlayers = 4, isPublic = true }) {
    return this._bind(await (await this._client()).create('warzone', { zone, name, uid, mode, maxPlayers, isPublic }));
  }
  async join(roomId, { name, uid }) { return this._bind(await (await this._client()).joinById(roomId, { name, uid })); }
  async list() { const r = await fetch(this.url.replace(/^ws/, 'http') + '/rooms'); if (!r.ok) throw new Error('rooms ' + r.status); return r.json(); }

  _bind(room) {
    this.room = room; this.id = room.sessionId;
    try { sessionStorage.setItem('wz.rt', room.reconnectionToken); } catch {}
    room.onMessage('welcome', (m) => { this.zone = m.zone; this.uid = m.id; this.hostUid = m.host; this.onWelcome?.(m); });
    room.onMessage('go', (m) => { this.started = true; this.onGo?.(m); });
    room.onMessage('not_ready', (m) => this.onNotReady?.(m));
    room.onMessage('zone_mismatch', (m) => this.onZoneMismatch?.(m));
    room.onMessage('snap', (m) => {
      const list = [];
      for (const id in m.p) {
        if (id === this.uid) continue;               // never draw yourself
        const p = m.p[id];
        // interpolation target goes straight to RemoteAvatars (lerp 8*dt); yaw already wrapped to [-PI,PI]
        list.push({ uid: id, name: p.n, x: p.x, y: p.y - 1.7, z: p.z, ry: p.r, hp: p.hp, kills: p.k, weapon: p.w, alive: !!p.al, mode: p.a || 'idle', connected: !!p.c });
      }
      this.onSnapshot?.(list, m.t);
    });
    for (const e of ['fire', 'dmg', 'died', 'respawn', 'chat', 'joined', 'left', 'host', 'host_changed', 'reconnected']) room.onMessage(e, (m) => this['on_' + e]?.(m));
    room.onLeave((code) => { this.onLeave?.(code); if (code > 1000 && code !== 4000) this._reconnect(); });
    return this;
  }
  async _reconnect() {
    for (let i = 0; i < 10; i++) {
      try { const tok = sessionStorage.getItem('wz.rt'); this._bind(await (await this._client()).reconnect(tok)); return true; }
      catch { await new Promise((r) => setTimeout(r, 2000)); }
    }
    this.onLost?.(); return false;
  }

  ready(zone = this.zone) { this.room?.send('ready', { zone }); }
  start() { this.room?.send('start'); }
  sendState(s, now = performance.now()) {
    if (!this.room || !this.started || now - this._last < 50) return;
    this._last = now;
    this.room.send('s', { x: s.x, y: s.y, z: s.z, r: s.yaw, a: s.anim, w: s.weapon });
  }
  fire(o, d, w) { this.room?.send('fire', { o, d, w }); }
  hit(to, d) { this.room?.send('hit', { to, d }); }
  respawn() { this.room?.send('respawn'); }
  leave() { try { this.room?.leave(true); } catch {} this.room = null; }
}
