// WarzoneRoom — ONE shared world per room.
//  * The HOST picks the zone when creating the room; the server owns that value.
//  * Every joiner is told the host's zone in "welcome" and must load it, then send "ready".
//  * Gameplay ("go") starts only after EVERY connected player reported ready for THAT zone.
//  * Player state is validated + clamped here and broadcast as one snapshot at 20 Hz.
//  * Dropped players can reconnect within 30 s and keep identity/hp/position (no duplicate).
//  * mode 'dm' (DEATHMATCH): the SERVER owns all combat. Clients send
//    fire {o, d, w, fd} = origin, direction, weapon id, optional wall-hit
//    distance — NEVER a damage number. The server ray-tests the shot against
//    each target's position history (~150 ms lag compensation), applies the
//    weapon table damage (headshots via a head sphere), tracks kills/deaths,
//    grants respawn 3 s after death (spawn chosen farthest from enemies,
//    2 s spawn protection) and runs lobby -> countdown -> run -> match_end.
import { Room } from '@colyseus/core';
import { weaponAt } from './weapons.js';
import { DM_SPAWNS, ringSpawns, adoptSpawns } from './zones.js';

const ZONES = ['sector-7', 'ashford', 'ironcast', 'granite', 'foundry', 'salvage', 'caldera', 'breakwater']; // overridden by ZONE_IDS env
const TICK = 50;            // ms (20 Hz)
const RECONNECT_S = 30;
const MAX_SPEED = 14;       // m/s, anti-teleport (vehicles included)
const BOUND = 256;
const TAU = Math.PI * 2;
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrapYaw = (y) => { y = num(y) % TAU; if (y > Math.PI) y -= TAU; if (y < -Math.PI) y += TAU; return y; };

/* ---- deathmatch tuning ---- */
const COUNTDOWN_MS = 3000;      // lobby -> run countdown
const LOBBY_AFTER_MS = 6000;    // match_end stays on screen, then back to lobby
const RESPAWN_LOCK_MS = 3000;   // respawn accepted 3 s after death
const SPAWN_PROTECT_MS = 2000;  // shots at a respawned player do nothing for 2 s
const LAG_COMP_MS = 150;        // shots test positions up to this old
const BODY_R = 0.42;            // capsule radius (m)
const BODY_LO = 1.55;           // capsule bottom above the feet
const BODY_HI = 0.15;           // capsule top above the eye point
const HEAD_R = 0.26;            // head sphere radius
const HEAD_UP = 0.12;           // head sphere centre above the eye point
const EYE_Y = 1.7;
// ENERGY SHIELD (mirrors src/player/shield.js): 100 energy, hits drain 1:1, 0 = collapse and
// the barrier stays down until it has fully recharged; recharge starts after 5 s without damage.
const SH_MAX = 100;
const SH_DELAY_MS = 5000;
const SH_RATE = 20;             // energy per second while recharging
const SH_UPKEEP = 2.5;          // energy/s drained while the barrier is switched ON (it is a combat tool)
const SH_RISE_SLACK = 25;       // co-op: a client-reported value may rise at most this fast
// the client sends a foot-stable y (foot + eye height) and the posture in `anim`; shots are tested against the
// real, lowered head/body so a slide or crouch ducks rounds aimed at standing height (matches controls.js)
const stanceDrop = (anim) => (anim === 'slide' ? 0.95 : anim === 'crouch' || anim === 'cwalk' ? 0.62 : 0);

// cheap per-connection rate limits (messages/second with a small burst);
// excess is dropped silently — a normal client never comes close
const RL = {
  s:       { r: 35, b: 60 },   // state: normal clients send at 20 Hz
  fire:    { r: 20, b: 40 },   // MP5 spams 14/s; the per-weapon gate does the real limiting
  chat:    { r: 4,  b: 8 },
  zdmg:    { r: 10, b: 20 },   // several zombies can strike one player in a second
  hit:     { r: 12, b: 30 },
  host:    { r: 20, b: 40 },   // zstate relay: 8 Hz normal
  respawn: { r: 2,  b: 4 },    // dm: retry loop while dead
  shield:  { r: 2,  b: 4 }     // toggle button
};

export class WarzoneRoom extends Room {
  maxClients = 8;

  onCreate(opts = {}) {
    const allowed = (process.env.ZONE_IDS ? process.env.ZONE_IDS.split(',') : ZONES);
    this.zone = allowed.includes(opts.zone) ? opts.zone : allowed[0];
    // 'dm' is the deathmatch mode; the legacy 'pvp' string is treated as 'dm'
    this.mode = ['coop', 'pvp', 'dm'].includes(opts.mode) ? (opts.mode === 'pvp' ? 'dm' : opts.mode) : 'coop';
    this.killLimit = this.mode === 'dm' ? clamp(Math.round(num(opts.killLimit, 20)), 5, 50) : 0;
    this.timeLimit = this.mode === 'dm' ? clamp(Math.round(num(opts.timeLimit, 600)), 120, 1800) : 0;
    this.phase = 'lobby';      // lobby -> count -> run -> end -> lobby
    this.hostSession = null;
    this.started = false;
    this.players = new Map(); // uid -> player
    this._rl = new Map();     // sessionId -> { kind -> token bucket }
    this.dmSpawns = [];       // client-computed spawn list (validated), else zones.js fallback
    this.setMetadata({ zone: this.zone, mode: this.mode, host: String(opts.name || 'Host').slice(0, 16),
      started: false, phase: 'lobby', killLimit: this.killLimit, timeLimit: this.timeLimit });
    if (opts.isPublic === false) this.setPrivate(true);
    this.maxClients = clamp(num(opts.maxPlayers, 4), 2, 8);

    this.onMessage('ready', (c, m) => {
      const p = this._by(c); if (!p) return;
      // only counts if the client actually loaded THIS zone
      p.ready = m && m.zone === this.zone;
      if (!p.ready) c.send('zone_mismatch', { zone: this.zone });
      else {
        // dm: the loading client sends the zone's real spawn list (it knows
        // the layout); adopt it for respawns if it validates
        if (this.mode === 'dm' && Array.isArray(m?.spawns)) {
          const s = adoptSpawns(m.spawns, BOUND);
          if (s) this.dmSpawns = s;
        }
        if (this.started) c.send('go', { zone: this.zone, mode: this.mode, t: Date.now() }); // late joiner / refresh / reconnect resume
      }
      this._checkGo();
    });
    this.onMessage('s', (c, m) => { if (this._ok(c, 's')) this._state(c, m); });
    this.onMessage('fire', (c, m) => {
      if (this.mode === 'dm') return this._dmFire(c, m);   // server-decided combat
      const p = this._by(c); if (!p || !p.alive || !this._ok(c, 'fire')) return;
      this.broadcast('fire', { id: p.uid, o: m?.o, d: m?.d, w: String(m?.w || '').slice(0, 16) }, { except: c });
    });
    this.onMessage('hit', (c, m) => this._hit(c, m));
    // client -> host: "I shot zombie X" (host owns the zombie simulation)
    this.onMessage('zhit', (c, m) => { const p = this._by(c); const h = this.clients.find((k) => k.sessionId === this.hostSession);
      if (p && h && h !== c) h.send('zhit', { by: p.uid, id: String(m?.id || '').slice(0, 24), d: clamp(num(m?.d, 0), 0, 200), x: num(m?.x), z: num(m?.z) }); });
    this.onMessage('chat', (c, m) => { const p = this._by(c); if (!p || !this._ok(c, 'chat')) return;
      this.broadcast('chat', { id: p.uid, n: p.name, t: String(m?.t || '').slice(0, 120) }); });
    this.onMessage('respawn', (c) => this._respawn(c));
    // ENERGY SHIELD is manual: the player switches it on when a fight gets heavy.
    // The server owns the energy in dm; in co-op the owning client reports its own state.
    this.onMessage('shield', (c, m) => {
      const p = this._by(c); if (!p || !p.alive || !this._ok(c, 'shield')) return;
      const on = !!m?.on;
      if (this.mode === 'dm' && on && (p.shDown || p.sh <= 0)) return;   // still recharging: refused
      p.shOn = on;
    });
    // co-op: a client reports its OWN death — it owns its health (armour, medkits).
    // dm ignores this: the server decides death from the shots it validates.
    this.onMessage('down', (c) => {
      if (this.mode !== 'coop') return;
      const p = this._by(c); if (!p || !p.alive) return;
      p.alive = false; p.hp = 0;
      this.broadcast('died', { id: p.uid });
    });
    // host-only: a zombie strike landed on a REMOTE player (the host's zombie
    // sim is authoritative). The victim is told the amount and applies it
    // locally; the server hp is just the mirror everyone else sees.
    this.onMessage('zdmg', (c, m) => {
      if (this.mode !== 'coop') return;
      if (c.sessionId !== this.hostSession || !this._ok(c, 'zdmg')) return;
      const b = this.players.get(String(m?.to));
      if (!b || !b.alive) return;
      const d = clamp(num(m?.d, 0), 1, 60);
      b.hp = Math.max(0, b.hp - d);
      this.clients.forEach((k) => {
        if (k === b.client) k.send('dmg', { id: b.uid, d, hp: b.hp });
        else k.send('dmg', { id: b.uid, hp: b.hp });
      });
    });
    // host-only: authoritative AI/wave data is relayed to everyone else untouched
    this.onMessage('host', (c, m) => { if (c.sessionId === this.hostSession && this._ok(c, 'host')) this.broadcast('host', m, { except: c }); });
    this.onMessage('start', (c) => { if (c.sessionId === this.hostSession) { this._wantStart = true; this._checkGo(true); } });

    this.setSimulationInterval(() => this._tick(), TICK);
  }

  onAuth(client, opts) { return true; }

  onJoin(client, opts = {}) {
    const uid = String(opts.uid || client.sessionId).slice(0, 40);
    const key = String(opts.key || '').slice(0, 64);
    let p = this.players.get(uid);
    if (p && p.key !== key) throw new Error('player id already in this room'); // uids are public, the key is not
    if (p) { // same uid joined again: take over (page refresh) — never a duplicate avatar
      try { p.client?.leave(4000); } catch {}
      p.client = client; p.connected = true;
    } else {
      p = { uid, key, name: String(opts.name || 'Soldier').slice(0, 16), client, hp: 100, alive: true, kills: 0, deaths: 0,
            x: 0, y: EYE_Y, z: 0, yaw: 0, anim: 'idle', w: '', ready: false, connected: true, t: Date.now(), seq: 0,
            diedAt: 0, spawnProtectUntil: 0, lastFireAt: 0, hist: [],
            sh: SH_MAX, shDown: false, shOn: false, shHurtAt: 0 };
      this.players.set(uid, p);
    }
    client.userData = { uid };
    if (!this.hostSession) this.hostSession = client.sessionId;
    if (p.uid === this.hostUid) this.hostSession = client.sessionId;
    if (!this.hostUid) this.hostUid = uid;
    p.ready = false; // must (re)load the room's zone
    client.send('welcome', { id: uid, zone: this.zone, mode: this.mode, phase: this.phase,
      killLimit: this.killLimit, timeLimit: this.timeLimit, host: this.hostUid, started: this.started,
      players: [...this.players.values()].map((q) => this._pub(q)) });
    this.broadcast('joined', this._pub(p), { except: client });
  }

  async onLeave(client, consented) {
    const p = this._by(client); if (!p || p.client !== client) return; // stale socket (replaced by a refresh)
    p.connected = false;
    if (!consented) {
      // an empty room would be destroyed at once: keep it alive while its only player may come back
      this.autoDispose = false;
      try { const back = await this.allowReconnection(client, RECONNECT_S); this.autoDispose = true; p.connected = true; p.client = back; back.send('reconnected', { zone: this.zone });
        if (this.hostUid === p.uid) this.hostSession = back.sessionId; return; } catch { /* timed out */ }
      this.autoDispose = true;
    }
    this.players.delete(p.uid);
    this._rl.delete(client.sessionId);
    this.broadcast('left', { id: p.uid });
    if (this.hostUid === p.uid) { // host migration: oldest remaining player
      const n = this.players.values().next().value;
      if (n) { this.hostUid = n.uid; this.hostSession = n.client.sessionId; this.broadcast('host_changed', { id: n.uid }); }
    }
    this._checkGo();
    if (this.clients.length === 0) this.disconnect();     // nobody left and nobody coming back
  }

  _by(c) { return this.players.get(c.userData?.uid); }

  /** token-bucket rate limit: true if this connection may send one more of `kind` */
  _ok(c, k) {
    const spec = RL[k]; if (!spec) return true;
    const now = Date.now();
    let buckets = this._rl.get(c.sessionId);
    if (!buckets) { buckets = {}; this._rl.set(c.sessionId, buckets); }
    let b = buckets[k];
    if (!b) { b = { n: spec.b, t: now }; buckets[k] = b; }
    b.n = Math.min(spec.b, b.n + ((now - b.t) / 1000) * spec.r);
    b.t = now;
    if (b.n < 1) return false;
    b.n -= 1;
    return true;
  }
  _pub(p) { return { id: p.uid, n: p.name, x: p.x, y: p.y, z: p.z, r: p.yaw, a: p.anim, w: p.w, o: p.op || '', hp: p.hp, sh: Math.round(p.sh), sd: p.shDown ? 1 : 0, so: p.shOn ? 1 : 0, k: p.kills, d: p.deaths, al: p.alive ? 1 : 0, c: p.connected ? 1 : 0 }; }

  _state(c, m) {
    const p = this._by(c); if (!p || !m || !this.started) return;
    if (this.mode === 'dm' && !p.alive) return;            // dead players are frozen until respawn
    const now = Date.now(), dt = Math.max(0.02, (now - p.t) / 1000);
    let x = clamp(num(m.x, p.x), -BOUND, BOUND), z = clamp(num(m.z, p.z), -BOUND, BOUND);
    const y = clamp(num(m.y, p.y), -2, 64);
    // anti-teleport: cap speed, but never reject (a rejected player looks frozen)
    const d = Math.hypot(x - p.x, z - p.z), cap = MAX_SPEED * dt * 3 + 1;
    if (d > cap && p.seeded) { const k = cap / d; x = p.x + (x - p.x) * k; z = p.z + (z - p.z) * k; }
    p.x = x; p.y = y; p.z = z; p.yaw = wrapYaw(m.r ?? m.yaw);
    p.anim = String(m.a || 'idle').slice(0, 12); if (m.o) p.op = String(m.o).replace(/[^\w-]/g, '').slice(0, 16); p.w = String(m.w || p.w).slice(0, 16);
    // co-op: health is client-owned (existing design), so the shield value is only
    // MIRRORED for the other players' bubbles — clamped, and it can never rise faster
    // than a real recharge. dm ignores the field: the server owns the shield there.
    if (this.mode !== 'dm' && Number.isFinite(m.sh)) {
      const lim = Math.min(SH_MAX, p.sh + SH_RISE_SLACK * Math.min(dt, 2) + 2);
      const v = clamp(m.sh, 0, lim);
      if (v < p.sh) p.shHurtAt = now;
      p.shDown = v <= 0 ? true : (p.shDown && v < SH_MAX);
      p.sh = v;
      p.shOn = !!m.so && !p.shDown;
    }
    p.t = now; p.seq++; p.seeded = true;
    // dm: short position history so shots can compensate ~150 ms of lag
    if (this.mode === 'dm') {
      p.hist.push({ t: now, x: p.x, y: p.y - stanceDrop(p.anim), z: p.z });
      while (p.hist.length > 1 && now - p.hist[0].t > 300) p.hist.shift();
      if (p.hist.length > 14) p.hist.shift();
    }
  }

  /** drain the victim's shield first; returns the part of `dmg` that reaches health */
  _shieldAbsorb(p, dmg) {
    const now = Date.now();
    p.shHurtAt = now;
    if (!p.shOn || p.shDown || p.sh <= 0) return dmg;      // switched off / collapsed: full damage to health
    const used = Math.min(p.sh, dmg);
    p.sh -= used;
    if (p.sh <= 0.01) { p.sh = 0; p.shDown = true; p.shOn = false; }
    return dmg - used;
  }

  _shieldReset(p) { p.sh = SH_MAX; p.shDown = false; p.shOn = false; p.shHurtAt = 0; }

  /** server-side recharge (dm). co-op values come from the owning client. */
  _shieldTick(dt) {
    const now = Date.now();
    for (const q of this.players.values()) {
      if (!q.alive) continue;
      if (q.shOn) {                                         // ON: upkeep drain, no recharge
        q.sh = Math.max(0, q.sh - SH_UPKEEP * dt);
        if (q.sh <= 0) { q.sh = 0; q.shDown = true; q.shOn = false; }
        continue;
      }
      if (q.sh >= SH_MAX || now - q.shHurtAt < SH_DELAY_MS) continue;
      q.sh = Math.min(SH_MAX, q.sh + SH_RATE * dt);
      if (q.sh >= SH_MAX) q.shDown = false;
    }
  }

  _hit(c, m) { // legacy pvp damage — superseded by dm's server-side shots; kept for old clients
    if (this.mode !== 'pvp' || !this._ok(c, 'hit')) return;
    const a = this._by(c), b = this.players.get(String(m?.to));
    if (!a || !b || a === b || !a.alive || !b.alive) return;
    if (Math.hypot(a.x - b.x, a.z - b.z) > 220) return;
    const dmg = clamp(num(m.d, 20), 1, 100);
    const spill = this._shieldAbsorb(b, dmg);
    b.hp = Math.max(0, b.hp - spill);
    this.broadcast('dmg', { id: b.uid, by: a.uid, hp: b.hp, sh: Math.round(b.sh), ab: Math.round(dmg - spill) });
    if (b.hp <= 0) { b.alive = false; a.kills++; this.broadcast('died', { id: b.uid, by: a.uid }); }
  }

  /* ------------------------------------------------------------ DEATHMATCH */

  /**
   * dm shot: validate everything, then ray-test the client's claimed ray
   * against OTHER players' server positions. The client only ever says
   * "I fired from o along d with weapon w" — the server computes the damage.
   * fd (optional) is the client's own raycast distance to the first wall it
   * hit; shots are capped there so they cannot kill through buildings the
   * shooter's client already saw. A modified client could lie about fd, but
   * that only changes cover, never damage — and honest clients get correct
   * wall blocking with zero server geometry.
   */
  _dmFire(c, m) {
    const p = this._by(c);
    if (!p || !p.alive || this.phase !== 'run' || !this._ok(c, 'fire')) return;
    const o = m?.o, d = m?.d;
    if (!Array.isArray(o) || o.length < 3 || !o.every(Number.isFinite)
      || !Array.isArray(d) || d.length < 3 || !d.every(Number.isFinite)) return;
    const wIdx = m?.w | 0;
    const w = weaponAt(wIdx);
    if (!w || w.damage <= 0) return;                       // unknown / non-hitscan weapon
    const now = Date.now();
    if (now - p.lastFireAt < w.interval * 750) return;     // under 75% of the fire interval: rejected (leaves room for jitter)
    // anti-cheat: the claimed origin must be near the shooter's server position
    // (a modified client cannot snipe "from" a spot it never reached)
    if (Math.hypot(o[0] - p.x, o[2] - p.z) > 35) return;
    p.lastFireAt = now;
    // cosmetic tracer for everyone else (unchanged from co-op)
    this.broadcast('fire', { id: p.uid, o, d, w: String(wIdx) }, { except: c });
    // normalize direction
    let dx = +d[0], dy = +d[1], dz = +d[2];
    const dl = Math.hypot(dx, dy, dz) || 1;
    dx /= dl; dy /= dl; dz /= dl;
    let maxD = w.range;
    const fd = num(m?.fd, 0);
    if (fd > 0 && fd < maxD) maxD = fd;                    // wall cap from the shooter's own raycast
    // nearest valid target across lag-compensated samples
    let best = null;
    for (const q of this.players.values()) {
      if (q === p || !q.alive || !q.connected) continue;
      if (q.spawnProtectUntil > now) continue;
      if (Math.abs(q.y - o[1]) > 40) continue;             // different storey, cheap reject
      const samples = [{ t: now, x: q.x, y: q.y - stanceDrop(q.anim), z: q.z },
        ...q.hist.filter((h) => now - h.t <= LAG_COMP_MS)];
      for (const s of samples) {
        const hit = this._rayHit(o, [dx, dy, dz], maxD, s);
        if (hit && (!best || hit.t < best.t)) { best = { t: hit.t, q, head: hit.head }; }
      }
    }
    if (!best) return;
    const victim = best.q;
    // shotgun: the client fires 9 spread rays but sends ONE message (the centre
    // ray). Approximate a centre hit at close-mid range with 5 of the pellets.
    const shots = w.pellets > 1 ? 5 : 1;
    const dmg = Math.round(w.damage * shots * (best.head ? w.headMult : 1));
    const spill = this._shieldAbsorb(victim, dmg);
    victim.hp = Math.max(0, victim.hp - spill);
    this.broadcast('dmg', { id: victim.uid, by: p.uid, d: dmg, hp: victim.hp, sh: Math.round(victim.sh),
      ab: Math.round(dmg - spill), head: best.head ? 1 : 0 });
    if (victim.hp <= 0) {
      victim.alive = false; victim.deaths++; victim.diedAt = Date.now(); victim.hist = [];
      p.kills++;
      this.broadcast('died', { id: victim.uid, by: p.uid, w: wIdx, head: best.head ? 1 : 0 });
      if (p.kills >= this.killLimit) this._endMatch('kills', p);
    }
  }

  /** ray (origin o, unit dir d) vs a player sample: vertical capsule + head sphere */
  _rayHit(o, d, maxD, s) {
    // body: infinite cylinder (radius BODY_R) around the vertical axis, clipped to the y-range
    const ex = o[0] - s.x, ez = o[2] - s.z;
    const a = d[0] * d[0] + d[2] * d[2];
    if (a > 1e-9) {
      const b = ex * d[0] + ez * d[2];
      const cc = ex * ex + ez * ez - BODY_R * BODY_R;
      const disc = b * b - a * cc;
      if (disc >= 0) {
        const sq = Math.sqrt(disc);
        for (const t of [(-b - sq) / a, (-b + sq) / a]) {
          if (t < 0 || t > maxD) continue;
          const y = o[1] + d[1] * t;
          if (y >= s.y - BODY_LO && y <= s.y + BODY_HI) return { t, head: false };
        }
      }
    }
    // head: sphere centred slightly above the eye point
    const cy = s.y + HEAD_UP;
    const fx = o[0] - s.x, fy = o[1] - cy, fz = o[2] - s.z;
    const bq = fx * d[0] + fy * d[1] + fz * d[2];
    const cq = fx * fx + fy * fy + fz * fz - HEAD_R * HEAD_R;
    const disc2 = bq * bq - cq;
    if (disc2 >= 0) {
      const t2 = -bq - Math.sqrt(disc2);
      if (t2 >= 0 && t2 <= maxD) return { t: t2, head: true };
    }
    return null;
  }

  /** dm respawn: accepted 3 s after death; spawn farthest from living enemies */
  _respawn(c) {
    const p = this._by(c); if (!p) return;
    if (this.mode !== 'dm') {                              // co-op: instant up (unchanged legacy path)
      if (!p.alive) { p.hp = 100; p.alive = true; this._shieldReset(p); this.broadcast('respawn', { id: p.uid }); }
      return;
    }
    if (p.alive || this.phase !== 'run' || !this._ok(c, 'respawn')) return;
    const now = Date.now();
    const since = now - (p.diedAt || 0);
    if (since < RESPAWN_LOCK_MS) { c.send('respawn_deny', { wait: RESPAWN_LOCK_MS - since }); return; }
    const s = this._pickSpawn(p);
    p.hp = 100; p.alive = true; p.diedAt = 0; this._shieldReset(p);
    p.spawnProtectUntil = now + SPAWN_PROTECT_MS;
    p.x = s[0]; p.z = s[1]; p.y = EYE_Y; p.hist = []; p.seeded = false;
    this.broadcast('respawn', { id: p.uid, x: s[0], y: EYE_Y, z: s[1], pr: SPAWN_PROTECT_MS });
  }

  /** pick the spawn point farthest from every other living player */
  _pickSpawn(p) {
    const list = (this.dmSpawns.length ? this.dmSpawns : (DM_SPAWNS[this.zone] || ringSpawns()));
    const foes = [...this.players.values()].filter((q) => q !== p && q.alive && q.connected);
    let best = list[0], bd = -1;
    for (const s of list) {
      const d = foes.length
        ? Math.min(...foes.map((f) => Math.hypot(f.x - s[0], f.z - s[1])))
        : Math.random() * 10;                              // alone: any point is fine
      if (d > bd) { bd = d; best = s; }
    }
    return best;
  }

  /* ------------------------------------------------------- match flow (dm) */

  _checkGo(force) {
    if (this.started || this.phase !== 'lobby' || !this._wantStart) return;
    const live = [...this.players.values()].filter((p) => p.connected);
    if (!live.length) return;
    const waiting = live.filter((p) => !p.ready);
    if (waiting.length) {
      if (force) {
        this.clients.find((c) => c.sessionId === this.hostSession)?.send('not_ready', { waiting: waiting.map((p) => p.name) });
      }
      return;
    }
    if (this.mode === 'dm') return this._beginCountdown();
    this.started = true; this.setMetadata({ ...this.metadata, started: true });
    this.broadcast('go', { zone: this.zone, t: Date.now() });
  }

  _beginCountdown() {
    if (this.phase !== 'lobby') return;
    this.phase = 'count';
    this.setMetadata({ ...this.metadata, phase: 'count' });
    this.broadcast('count', { t: 3, mode: 'dm', killLimit: this.killLimit, timeLimit: this.timeLimit });
    setTimeout(() => this._beginRun(), COUNTDOWN_MS);
  }

  _beginRun() {
    if (this.phase !== 'count') return;
    this.phase = 'run'; this.started = true;
    const now = Date.now();
    for (const p of this.players.values()) {
      p.kills = 0; p.deaths = 0; p.hp = 100; p.alive = true; this._shieldReset(p);
      p.diedAt = 0; p.spawnProtectUntil = 0; p.hist = []; p.lastFireAt = 0;
    }
    this.matchEndsAt = now + this.timeLimit * 1000;
    this.setMetadata({ ...this.metadata, phase: 'run', started: true });
    this.broadcast('go', { zone: this.zone, mode: 'dm', t: now, killLimit: this.killLimit, endsAt: this.matchEndsAt });
  }

  _endMatch(reason, winnerP) {
    if (this.phase !== 'run') return;
    this.phase = 'end'; this.started = false;
    const board = [...this.players.values()]
      .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)
      .map((p) => ({ id: p.uid, n: p.name, k: p.kills, d: p.deaths }));
    const winner = winnerP ? winnerP.uid : ((board[0] && board[0].k > 0) ? board[0].id : null);
    this.setMetadata({ ...this.metadata, phase: 'end', started: false });
    this.broadcast('match_end', { board, winner, reason, killLimit: this.killLimit });
    setTimeout(() => this._backToLobby(), LOBBY_AFTER_MS);
  }

  _backToLobby() {
    if (this.phase !== 'end') return;
    this.phase = 'lobby';
    this._wantStart = false;   // the host must press START again
    // players stay ready: the zone is still loaded and clients do not send `ready` again
    for (const p of this.players.values()) { p.alive = true; p.hp = 100; this._shieldReset(p); }
    this.setMetadata({ ...this.metadata, phase: 'lobby', started: false });
    this.broadcast('lobby', {});
  }

  _tick() {
    if (!this.started) return;
    if (this.mode === 'dm' && this.phase === 'run' && Date.now() >= this.matchEndsAt) this._endMatch('time');
    if (this.mode === 'dm') this._shieldTick(TICK / 1000);
    const p = {};
    for (const q of this.players.values()) p[q.uid] = this._pub(q);
    this.broadcast('snap', { t: Date.now(), p });
  }
}
