// WarzoneRoom — ONE shared world per room.
//  * The HOST picks the zone when creating the room; the server owns that value.
//  * Every joiner is told the host's zone in "welcome" and must load it, then send "ready".
//  * Gameplay ("go") starts only after EVERY connected player reported ready for THAT zone.
//  * Player state is validated + clamped here and broadcast as one snapshot at 20 Hz.
//  * Dropped players can reconnect within 30 s and keep identity/hp/position (no duplicate).
import { Room } from '@colyseus/core';

const ZONES = ['sector-7', 'ashford', 'ironcast', 'granite', 'foundry']; // overridden by ZONE_IDS env
const TICK = 50;            // ms (20 Hz)
const RECONNECT_S = 30;
const MAX_SPEED = 14;       // m/s, anti-teleport (vehicles included)
const BOUND = 256;
const TAU = Math.PI * 2;
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrapYaw = (y) => { y = num(y) % TAU; if (y > Math.PI) y -= TAU; if (y < -Math.PI) y += TAU; return y; };

export class WarzoneRoom extends Room {
  maxClients = 8;

  onCreate(opts = {}) {
    const allowed = (process.env.ZONE_IDS ? process.env.ZONE_IDS.split(',') : ZONES);
    this.zone = allowed.includes(opts.zone) ? opts.zone : allowed[0];
    this.mode = ['coop', 'pvp'].includes(opts.mode) ? opts.mode : 'coop';
    this.hostSession = null;
    this.started = false;
    this.players = new Map(); // uid -> player
    this.setMetadata({ zone: this.zone, mode: this.mode, host: String(opts.name || 'Host').slice(0, 16), started: false });
    if (opts.isPublic === false) this.setPrivate(true);
    this.maxClients = clamp(num(opts.maxPlayers, 4), 2, 8);

    this.onMessage('ready', (c, m) => {
      const p = this._by(c); if (!p) return;
      // only counts if the client actually loaded THIS zone
      p.ready = m && m.zone === this.zone;
      if (!p.ready) c.send('zone_mismatch', { zone: this.zone });
      else if (this.started) c.send('go', { zone: this.zone, t: Date.now() }); // late joiner / refresh
      this._checkGo();
    });
    this.onMessage('s', (c, m) => this._state(c, m));
    this.onMessage('fire', (c, m) => { const p = this._by(c); if (!p || !p.alive) return;
      this.broadcast('fire', { id: p.uid, o: m?.o, d: m?.d, w: String(m?.w || '').slice(0, 16) }, { except: c }); });
    this.onMessage('hit', (c, m) => this._hit(c, m));
    // client -> host: "I shot zombie X" (host owns the zombie simulation)
    this.onMessage('zhit', (c, m) => { const p = this._by(c); const h = this.clients.find((k) => k.sessionId === this.hostSession);
      if (p && h && h !== c) h.send('zhit', { by: p.uid, id: String(m?.id || '').slice(0, 24), d: clamp(num(m?.d, 0), 0, 200), x: num(m?.x), z: num(m?.z) }); });
    this.onMessage('chat', (c, m) => { const p = this._by(c); if (p) this.broadcast('chat', { id: p.uid, n: p.name, t: String(m?.t || '').slice(0, 120) }); });
    this.onMessage('respawn', (c) => { const p = this._by(c); if (p && !p.alive) { p.hp = 100; p.alive = true; this.broadcast('respawn', { id: p.uid }); } });
    // host-only: authoritative AI/wave data is relayed to everyone else untouched
    this.onMessage('host', (c, m) => { if (c.sessionId === this.hostSession) this.broadcast('host', m, { except: c }); });
    this.onMessage('start', (c) => { if (c.sessionId === this.hostSession) { this._wantStart = true; this._checkGo(true); } });

    this.setSimulationInterval(() => this._tick(), TICK);
  }

  onAuth(client, opts) { return true; }

  onJoin(client, opts = {}) {
    const uid = String(opts.uid || client.sessionId).slice(0, 40);
    let p = this.players.get(uid);
    if (p) { // same uid joined again: take over (page refresh) — never a duplicate avatar
      try { p.client?.leave(4000); } catch {}
      p.client = client; p.connected = true;
    } else {
      p = { uid, name: String(opts.name || 'Soldier').slice(0, 16), client, hp: 100, alive: true, kills: 0,
            x: 0, y: 1.7, z: 0, yaw: 0, anim: 'idle', w: '', ready: false, connected: true, t: Date.now(), seq: 0 };
      this.players.set(uid, p);
    }
    client.userData = { uid };
    if (!this.hostSession) this.hostSession = client.sessionId;
    if (p.uid === this.hostUid) this.hostSession = client.sessionId;
    if (!this.hostUid) this.hostUid = uid;
    p.ready = false; // must (re)load the room's zone
    client.send('welcome', { id: uid, zone: this.zone, mode: this.mode, host: this.hostUid, started: this.started,
      players: [...this.players.values()].map((q) => this._pub(q)) });
    this.broadcast('joined', this._pub(p), { except: client });
  }

  async onLeave(client, consented) {
    const p = this._by(client); if (!p || p.client !== client) return; // stale socket (replaced by a refresh)
    p.connected = false;
    if (!consented) {
      // an empty room would be destroyed at once: keep it alive while its only player may come back
      this.autoDispose = false;
      try { await this.allowReconnection(client, RECONNECT_S); this.autoDispose = true; p.connected = true; p.client = client; client.send('reconnected', { zone: this.zone });
        if (this.hostUid === p.uid) this.hostSession = client.sessionId; return; } catch { /* timed out */ }
      this.autoDispose = true;
    }
    this.players.delete(p.uid);
    this.broadcast('left', { id: p.uid });
    if (this.hostUid === p.uid) { // host migration: oldest remaining player
      const n = this.players.values().next().value;
      if (n) { this.hostUid = n.uid; this.hostSession = n.client.sessionId; this.broadcast('host_changed', { id: n.uid }); }
    }
    this._checkGo();
    if (this.clients.length === 0) this.disconnect();     // nobody left and nobody coming back
  }

  _by(c) { return this.players.get(c.userData?.uid); }
  _pub(p) { return { id: p.uid, n: p.name, x: p.x, y: p.y, z: p.z, r: p.yaw, a: p.anim, w: p.w, hp: p.hp, k: p.kills, al: p.alive ? 1 : 0, c: p.connected ? 1 : 0 }; }

  _state(c, m) {
    const p = this._by(c); if (!p || !m || !this.started) return;
    const now = Date.now(), dt = Math.max(0.02, (now - p.t) / 1000);
    let x = clamp(num(m.x, p.x), -BOUND, BOUND), z = clamp(num(m.z, p.z), -BOUND, BOUND);
    const y = clamp(num(m.y, p.y), -2, 64);
    // anti-teleport: cap speed, but never reject (a rejected player looks frozen)
    const d = Math.hypot(x - p.x, z - p.z), cap = MAX_SPEED * dt * 3 + 1;
    if (d > cap && p.seeded) { const k = cap / d; x = p.x + (x - p.x) * k; z = p.z + (z - p.z) * k; }
    p.x = x; p.y = y; p.z = z; p.yaw = wrapYaw(m.r ?? m.yaw);
    p.anim = String(m.a || 'idle').slice(0, 12); p.w = String(m.w || p.w).slice(0, 16);
    p.t = now; p.seq++; p.seeded = true;
  }

  _hit(c, m) { // PvP damage — server decides, shooter only claims "I hit X with weapon W"
    if (this.mode !== 'pvp') return;
    const a = this._by(c), b = this.players.get(String(m?.to));
    if (!a || !b || a === b || !a.alive || !b.alive) return;
    if (Math.hypot(a.x - b.x, a.z - b.z) > 220) return;
    const dmg = clamp(num(m.d, 20), 1, 100);
    b.hp = Math.max(0, b.hp - dmg);
    this.broadcast('dmg', { id: b.uid, by: a.uid, hp: b.hp });
    if (b.hp <= 0) { b.alive = false; a.kills++; this.broadcast('died', { id: b.uid, by: a.uid }); }
  }

  _checkGo(force) {
    if (this.started || !this._wantStart) return;
    const live = [...this.players.values()].filter((p) => p.connected);
    if (!live.length) return;
    const waiting = live.filter((p) => !p.ready);
    if (!waiting.length) {
      this.started = true; this.setMetadata({ ...this.metadata, started: true });
      this.broadcast('go', { zone: this.zone, t: Date.now() });
    } else if (force) {
      this.clients.find((c) => c.sessionId === this.hostSession)?.send('not_ready', { waiting: waiting.map((p) => p.name) });
    }
  }

  _tick() {
    if (!this.started) return;
    const p = {};
    for (const q of this.players.values()) p[q.uid] = this._pub(q);
    this.broadcast('snap', { t: Date.now(), p });
  }
}
