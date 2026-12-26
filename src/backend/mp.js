/**
 * Multiplayer rooms over the Realtime Database (item 11, Phase A).
 *
 * Room layout (mirrors database.rules.json):
 *   rooms/{code}/meta        hostUid, zone, mode, state lobby|playing|ended,
 *                            maxPlayers, isPublic, createdAt, wave
 *   rooms/{code}/players/{uid} name, ready, team, weapon, hp, alive,
 *                            kills, joinedAt  (+ host may kick)
 *   rooms/{code}/state/{uid} x,y,z,yaw,anim,t  — that player only, ~10/s
 *   rooms/{code}/events      shots/hits/deaths (push ids, host cleans)
 *   rooms/{code}/zombies     host-only compact states, ~8 updates/s
 *   rooms/{code}/chat        last 50 messages
 *   publicRooms/{code}       room-list summary (host-maintained)
 *
 * Authority model: the room HOST runs the zombie simulation and resolves
 * hits — host-authoritative, not cheat-proof (documented in the lobby UI).
 * Host migration: when the host disappears, the oldest remaining player
 * claims meta/hostUid through a transaction and takes the simulation over.
 *
 * Cost control: state writes stop when idle, numbers are rounded, event
 * nodes are deleted 10 s after arrival, finished rooms are wiped by the
 * host and stale public listings by any client (rules-gated GC).
 */
import { getRtdbAsync, rtGet, rtSet, rtUpdate, rtRemove, rtPush,
         rtTransaction, rtOn, rtOnDisconnectRemove } from './rtdb.js';
import { state } from './index.js';

/** Identity override for multi-client tests on one browser (?mpuid=P2). */
const mpUid = () => new URLSearchParams(location.search).get('mpuid') || state.uid || '';

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const STATE_MS = 100;            // player state cadence (~10/s while moving)
const STATE_IDLE_MS = 4000;      // write even when still, at this cadence
const STATE_EPS = 0.12;          // metres moved that force an early write
const ZOMBIE_MS = 125;           // host zombie batch cadence (~8/s)
const EVENT_TTL_MS = 10000;      // host deletes consumed events after this
const CHAT_MAX = 50;             // host trims the chat log
const CHAT_RATE = 5;             // messages per window
const CHAT_WINDOW_MS = 10000;
const STALE_HOST_MS = 12000;     // host gone longer than this -> migration
const CLEANUP_MIN_AGE = 1800000; // publicRooms GC age (30 min, mirrors rules)

const now = () => Date.now();
const code6 = () => Array.from(crypto.getRandomValues(new Uint8Array(6)))
  .map((n) => CODE_CHARS[n % CODE_CHARS.length]).join('');
const clampN = (v, min, max) => Math.max(min, Math.min(max, +v || 0));

let room = null;          // active room code or null
let me = null;            // own player snapshot
let meta = null;          // room meta snapshot
let peers = new Map();    // uid -> player + state merged
let isHost = false;
let joinedAt = 0;
let joinedUid = null;     // identity the room was joined under

const unsubs = [];        // live listener cancels
const roomL = new Set();  // onRoomState listeners
const peerL = new Set();  // onPeerState listeners
const chatL = new Set();  // onChat listeners
const eventL = new Set(); // onEvent listeners (host + fx)
const roomsL = new Set(); // onRooms listeners
let chat = [];

export function onRoomState(cb) { roomL.add(cb); cb(snapshot()); }
export function onPeerState(cb) { peerL.add(cb); cb([]); }
export function onChat(cb) { chatL.add(cb); cb(chat); }
export function onEvent(cb) { eventL.add(cb); }
export function onRooms(cb) { roomsL.add(cb); }

const emit = (set, v) => { for (const cb of set) cb(v); };
const emitRoom = () => emit(roomL, snapshot());

export function snapshot() {
  return room ? {
    code: room, meta: { ...meta }, players: [...peers.values()].map((p) => ({ ...p })),
    me: me ? { ...me } : null, isHost, selfUid: mpUid()
  } : null;
}

export function inRoom() { return !!room; }

/* ------------------------------------------------------- room lifecycle */

/** Room-list summary stream (public lobby browser). */
export function watchRooms() {
  getRtdbAsync().then((db) => {
    if (!db) { emit(roomsL, []); return; }
    const un = rtOn('publicRooms', (val) => {
      const list = [];
      for (const [code, r] of Object.entries(val || {})) {
        if (r && r.isPublic && r.state !== 'ended') list.push({ code, ...r });
      }
      list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      emit(roomsL, list);
    });
    unsubs.push(un);
  });
}

/** Any client may GC stale public listings (rules allow > 30 min old). */
export async function gcPublicRooms() {
  const val = await rtGet('publicRooms');
  const stale = [];
  for (const [code, r] of Object.entries(val || {})) {
    if (!r || now() - (r.updatedAt || 0) > CLEANUP_MIN_AGE) stale.push(code);
  }
  await Promise.all(stale.map((c) => rtRemove(`publicRooms/${c}`)));
  return stale.length;
}

/** Create a room; the creator becomes host. zone: map id, isPublic: listing.
 *  op/sld: equipped operator + soldier roster pick — other clients render it. */
export async function createRoom({ name, zone = 'sector-7', isPublic = true, maxPlayers = 4, mode = 'coop', op = null, sld = null }) {
  const db = await getRtdbAsync();
  if (!db || !state.uid) return { ok: false, error: 'OFFLINE' };
  if (mpUid().startsWith('loc-')) {
    return { ok: false, error: 'Still connecting — try again in a second' };
  }
  const banned = await rtGet(`banned/${mpUid()}`);
  if (banned) return { ok: false, error: `You are banned: ${String(banned).slice(0, 80)}` };
  await leaveRoom();
  const code = code6();
  joinedAt = now();
  joinedUid = mpUid();
  const m = {
    hostUid: mpUid(), zone: String(zone).slice(0, 24), mode: mode === 'dm' ? 'dm' : 'coop',
    state: 'lobby', maxPlayers: clampN(maxPlayers, 2, 4),
    isPublic: !!isPublic, createdAt: joinedAt, wave: 0
  };
  me = { name: (name || 'OPERATOR').slice(0, 16), ready: false, team: 0,
    weapon: 0, hp: 100, alive: true, kills: 0, joinedAt,
    ...(op ? { op: String(op).slice(0, 16) } : {}),
    ...(sld ? { sld: String(sld).slice(0, 16) } : {}) };
  const okM = await rtSet(`rooms/${code}/meta`, m);
  const okP = await rtSet(`rooms/${code}/players/${mpUid()}`, me);
  if (!okM || !okP) return { ok: false, error: 'RULES DENIED — publish database.rules.json (see BACKEND_SETUP.md)' };
  if (m.isPublic) await rtSet(`publicRooms/${code}`, {
    hostUid: m.hostUid, name: me.name, players: 1, maxPlayers: m.maxPlayers,
    zone: m.zone, state: m.state, isPublic: true, updatedAt: joinedAt
  });
  rtOnDisconnectRemove(`rooms/${code}/players/${mpUid()}`);
  rtOnDisconnectRemove(`rooms/${code}/state/${mpUid()}`);
  rtOnDisconnectRemove(`presence/${mpUid()}`);   // re-arm (room join re-armed it)
  room = code; meta = m; isHost = true;
  rememberRoom(code);
  subscribe();
  startHostLoops();                    // host is authoritative from creation
  emitRoom();
  return { ok: true, code };
}

/** Join an existing room by its 6-character code. op/sld: appearance picks. */
export async function joinRoom(code, name, op = null, sld = null) {
  const db = await getRtdbAsync();
  const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  if (!db || !state.uid) return { ok: false, error: 'OFFLINE' };
  if (clean.length !== 6) return { ok: false, error: 'Room codes are 6 characters' };
  if (mpUid().startsWith('loc-')) {
    return { ok: false, error: 'Still connecting — try again in a second' };
  }
  const banned = await rtGet(`banned/${mpUid()}`);
  if (banned) return { ok: false, error: `You are banned: ${String(banned).slice(0, 80)}` };
  await leaveRoom();
  const m = await rtGet(`rooms/${clean}/meta`);
  if (!m) return { ok: false, error: 'No room with that code' };
  if (m.state === 'ended') return { ok: false, error: 'That room has ended' };
  const players = (await rtGet(`rooms/${clean}/players`)) || {};
  if (!players[mpUid()] && Object.keys(players).length >= m.maxPlayers) {
    return { ok: false, error: 'Room is full' };
  }
  joinedAt = now();
  joinedUid = mpUid();
  me = { name: (name || 'OPERATOR').slice(0, 16), ready: false, team: 0,
    weapon: 0, hp: 100, alive: true, kills: 0, joinedAt,
    ...(op ? { op: String(op).slice(0, 16) } : {}),
    ...(sld ? { sld: String(sld).slice(0, 16) } : {}) };
  const ok = await rtSet(`rooms/${clean}/players/${mpUid()}`, me);
  if (!ok) return { ok: false, error: 'Join refused — room full or rules unpublished' };
  meta = m;
  room = clean;
  rememberRoom(clean);
  isHost = m.hostUid === mpUid();
  rtOnDisconnectRemove(`rooms/${clean}/players/${mpUid()}`);
  rtOnDisconnectRemove(`rooms/${clean}/state/${mpUid()}`);
  if (m.isPublic) await rtUpdate(`publicRooms/${clean}`, {
    players: Math.min(m.maxPlayers, Object.keys(players).length + 1), updatedAt: joinedAt
  });
  subscribe();
  emitRoom();
  return { ok: true };
}

/** Leave + best-effort cleanup; host hands the room over if others remain. */
export async function leaveRoom() {
  if (!room) return;
  const code = room;
  const wasHost = isHost;
  forgetRoom();
  stopLoops();
  for (const un of unsubs.splice(0)) { try { un(); } catch { /* gone */ } }
  room = null; meta = null; me = null; isHost = false;
  peers = new Map(); chat = [];
  emit(peerL, []); emit(chatL, []); emitRoom();
  await Promise.all([
    rtRemove(`rooms/${code}/players/${mpUid()}`),
    rtRemove(`rooms/${code}/state/${mpUid()}`)
  ]);
  if (wasHost) {
    const players = await rtGet(`rooms/${code}/players`);
    if (!players) {                                  // nobody left — wipe it
      await Promise.all(['meta', 'zombies', 'events', 'chat', 'state']
        .map((k) => rtRemove(`rooms/${code}/${k}`)));
      await rtRemove(`publicRooms/${code}`);
    } else {
      await rtUpdate(`publicRooms/${code}`, {
        hostUid: Object.keys(players)[0], updatedAt: now()
      }).catch(() => { /* migration writes meta anyway */ });
    }
  } else {
    const players = await rtGet(`rooms/${code}/players`);
    const p = players ? Object.values(players) : [];
    if (meta?.isPublic) await rtUpdate(`publicRooms/${code}`, {
      players: Math.max(1, p.length), updatedAt: now()
    });
  }
}

function stopLoops() {
  if (stateTimer) { clearInterval(stateTimer); stateTimer = null; }
  if (zombieTimer) { clearInterval(zombieTimer); zombieTimer = null; }
  if (hostWatch) { clearInterval(hostWatch); hostWatch = null; }
}

/* ------------------------------------------------------------- listeners */

function subscribe() {
  const base = `rooms/${room}`;
  unsubs.push(rtOn(`${base}/meta`, (m) => {
    const prev = meta?.state, prevHost = meta?.hostUid, prevWave = meta?.wave || 0;
    meta = m;
    if (!m) return;                       // room wiped elsewhere
    isHost = m.hostUid === mpUid();
    if (isHost && prevHost !== mpUid()) {
      startHostLoops();
      emit(eventL, { type: 'host-promoted' });   // sim authority moved here
    }
    if (m.state !== prev) emitRoom();     // lobby <-> playing transitions
    if ((m.wave || 0) !== prevWave) emit(eventL, { type: 'wave', wave: m.wave });
    emitRoom();
  }, () => { /* rules denied — stay in local mode */ }));

  unsubs.push(rtOn(`${base}/players`, (val) => {
    const seen = new Set();
    for (const [uid, p] of Object.entries(val || {})) {
      if (!p) continue;
      seen.add(uid);
      const st = peers.get(uid)?.state || null;
      peers.set(uid, { ...p, uid, state: st });
    }
    for (const uid of [...peers.keys()]) {
      if (!seen.has(uid)) {
        peers.delete(uid);
        if (meta?.hostUid === uid) tryHostMigration();
      }
    }
    if (me && val?.[mpUid()]) me = { ...val[mpUid()], uid: mpUid(), state: me.state };
    emitRoom();
  }));

  unsubs.push(rtOn(`${base}/state`, (val) => {
    for (const [uid, s] of Object.entries(val || {})) {
      if (uid === mpUid()) { observeSelfEcho(s); continue; }
      const p = peers.get(uid);
      if (p && s) {
        const prev = p.state;
        p.state = s;
        if (!prev || s.t !== prev.t) p._lastMove = now();
      }
    }
    emit(peerL, [...peers.values()].filter((p) => p.uid !== mpUid() && p.state));
  }));

  unsubs.push(rtOn(`${base}/chat`, (val) => {
    chat = Object.entries(val || {}).map(([id, m]) => ({ id, ...m }))
      .sort((a, b) => (a.t || 0) - (b.t || 0)).slice(-CHAT_MAX);
    emit(chatL, chat);
  }));

  unsubs.push(rtOn(`${base}/events`, (val) => {
    for (const [id, e] of Object.entries(val || {})) {
      if (seenEvents.has(id) || !e) continue;
      seenEvents.add(id);
      if (seenEvents.size > 400) seenEvents.clear();
      if (now() - (e.t || 0) > EVENT_TTL_MS) {
        if (isHost) rtRemove(`rooms/${room}/events/${id}`);
        continue;
      }
      if (isHost) handleHostEvent(e, id);
      emit(eventL, e);
    }
  }));

  unsubs.push(rtOn(`${base}/zombies`, (val) => {
    if (!isHost && val) emit(eventL, { type: 'zstate', z: val });
  }));

  // liveness watchdog: idle heartbeat for everyone + host-staleness check
  hostWatch = setInterval(() => {
    if (!room) return;
    // identity settled/changed mid-room (auth completing, sign-out): leave
    // cleanly — rejoining under the new identity is one click away
    if (joinedUid && mpUid() !== joinedUid) {
      const code = room;
      leaveRoom();
      emit(eventL, { type: 'identity-change', room: code });
      return;
    }
    if (me && now() - lastSentT > STATE_IDLE_MS) pushState(true);
    if (!isHost && meta) {
      const h = peers.get(meta.hostUid);
      if (!h && now() - joinedAt > STALE_HOST_MS) tryHostMigration();
    }
  }, 2000);
}

/* --------------------------------------------------------- host authority */

let hostWatch = null;
let zombieTimer = null;
let zombieProvider = null;    // () => [{id,x,z,yaw,state,hp}] from the sim
const seenEvents = new Set();

/** The zombie manager registers itself as the authoritative sim source. */
export function provideZombies(fn) { zombieProvider = fn; }

function startHostLoops() {
  if (zombieTimer) return;
  zombieTimer = setInterval(() => {
    if (!room || !isHost || !zombieProvider) return;
    const list = zombieProvider().slice(0, 60);
    if (!list.length) return;
    const patch = {};
    for (const z of list) {
      patch[z.id] = { x: +z.x.toFixed(1), z: +z.z.toFixed(1),
        yaw: +z.yaw.toFixed(1), state: z.state, hp: Math.round(z.hp) };
    }
    rtUpdate(`rooms/${room}/zombies`, patch);
  }, ZOMBIE_MS);
}

/**
 * Host-side event resolution. Shots are re-validated against the sim:
 * the game raycasts + applies damage via hostApplyDamage() (main.js owns
 * the raycast because the sim lives there). Consumed events are dropped
 * by the host after 10 s.
 */
function handleHostEvent(e, id) {
  // the generic events listener above already delivers the event to the
  // game (which raycasts + applies damage via the hitZombie hook); this
  // only schedules the cleanup
  setTimeout(() => { if (room && isHost) rtRemove(`rooms/${room}/events/${id}`); }, EVENT_TTL_MS);
}

/** Host: apply a resolved hit (validated position -> damage -> kill credit). */
export async function hostApplyDamage(zid, dmg, shooterUid) {
  if (!room || !isHost) return;
  const z = await rtGet(`rooms/${room}/zombies/${zid}`);
  const hp = clampN(((z?.hp ?? 100)) - clampN(dmg, 0, 200), 0, 100);
  await rtUpdate(`rooms/${room}/zombies/${zid}`, { hp });
  if (hp <= 0 && shooterUid) {
    const k = clampN((peers.get(shooterUid)?.kills || 0) + 1, 0, 100000);
    await rtUpdate(`rooms/${room}/players/${shooterUid}`, { kills: k });
  }
}

let migrating = false;

async function tryHostMigration() {
  if (!room || isHost || !meta || migrating) return;
  migrating = true;
  const players = (await rtGet(`rooms/${room}/players`)) || {};
  const oldest = Object.entries(players)
    .sort((a, b) => (a[1].joinedAt || 0) - (b[1].joinedAt || 0))[0]?.[0];
  migrating = false;
  if (oldest !== mpUid()) return;
  // transaction: exactly one claimant wins the handover
  const claimed = await rtTransaction(`rooms/${room}/meta/hostUid`, (cur) => {
    if (cur !== meta?.hostUid && cur !== null) return undefined;   // someone faster
    return mpUid();
  });
  if (claimed === mpUid()) {
    isHost = true;
    startHostLoops();
    if (meta?.isPublic) rtUpdate(`publicRooms/${room}`, { hostUid: mpUid(), updatedAt: now() });
    emit(eventL, { type: 'host-promoted' });   // sim authority moved here
    emitRoom();
  }
}

/* -------------------------------------------------------- player actions */

export function amHost() { return isHost && !!room; }

/** E2E/debug: room engine internals (safe snapshot, no references). */
export function debugInfo() {
  return { room, isHost, hasProvider: !!zombieProvider, hostTimer: !!zombieTimer,
    peers: peers.size, metaState: meta?.state || null, joinedUid };
}

export async function toggleReady() {
  if (!room || !me) return;
  await rtUpdate(`rooms/${room}/players/${mpUid()}`, { ready: !me.ready });
  if (me) me.ready = !me.ready;
}

export async function startMatch() {
  if (!amHost()) return { ok: false, error: 'Only the host can start' };
  const players = [...peers.values()].filter((p) => p.uid !== mpUid());
  if (players.some((p) => !p.ready)) return { ok: false, error: 'Not everyone is ready' };
  await rtUpdate(`rooms/${room}/meta`, { state: 'playing', wave: 1 });
  startHostLoops();                    // simulate from the first frame
  return { ok: true };
}

export async function endMatch(summary) {
  if (!amHost()) return;
  await rtUpdate(`rooms/${room}/meta`, { state: 'ended' });
  await rtRemove(`rooms/${room}/zombies`);
  await rtRemove(`rooms/${room}/events`);
}

export async function kick(uid) {
  if (!amHost() || uid === mpUid()) return;
  await rtRemove(`rooms/${room}/players/${uid}`);
}

export async function setWave(wave) {
  if (!amHost() || !room) return;
  await rtUpdate(`rooms/${room}/meta`, { wave: clampN(wave, 0, 10000) });
}

const eventTimes = [];
/** Push a short-lived gameplay event (shots, deaths, respawns). Rate-limited
 *  to 8/s client-side; the rules validate every field and cap the payload. */
export async function sendEvent(type, data = {}) {
  if (!room) return false;
  const t = now();
  while (eventTimes.length && t - eventTimes[0] > 1000) eventTimes.shift();
  if (eventTimes.length >= 8) return false;
  eventTimes.push(t);
  return rtPush(`rooms/${room}/events`, { type: String(type).slice(0, 10), uid: mpUid(), t, ...data });
}

const chatTimes = [];
export async function sendChat(msg) {
  if (!room) return { ok: false, error: 'Not in a room' };
  const text = String(msg || '').slice(0, 140).trim();
  if (!text) return { ok: false };
  const t = now();
  while (chatTimes.length && t - chatTimes[0] > CHAT_WINDOW_MS) chatTimes.shift();
  if (chatTimes.length >= CHAT_RATE) return { ok: false, error: 'Slow down — chat rate limit' };
  chatTimes.push(t);
  await rtPush(`rooms/${room}/chat`, {
    name: (me?.name || 'OPERATOR').slice(0, 16), uid: mpUid(), msg: text, t
  });
  return { ok: true };
}

/** HOST: write another player's node (revive/heal — rules allow the host). */
export async function hostSetPlayer(uid, patch) {
  if (!room || !isHost || uid === mpUid()) return false;
  return rtUpdate(`rooms/${room}/players/${uid}`, patch);
}

/** HOST: bump a shooter's authoritative kill counter after a confirmed kill. */
export async function hostCreditKill(uid) {
  if (!room || !isHost || uid === mpUid()) return;
  const k = clampN((peers.get(uid)?.kills || 0) + 1, 0, 100000);
  if (peers.get(uid)) peers.get(uid).kills = k;
  await rtUpdate(`rooms/${room}/players/${uid}`, { kills: k });
}

/** Remember the room so a dropped client can rejoin inside the window. */
function rememberRoom(code) {
  try { sessionStorage.setItem('wz-lastRoom', code); } catch { /* private mode */ }
}

export function forgetRoom() {
  try {
    sessionStorage.removeItem('wz-lastRoom');
    sessionStorage.removeItem('wz-leftAt');
  } catch { /* private mode */ }
}

/**
 * Reconnect: if this tab dropped from a live match less than 30 s ago and
 * the match is still running, rejoin it (page reload keeps sessionStorage).
 */
export async function autoRejoin(name) {
  let code = null, leftAt = 0;
  try {
    code = sessionStorage.getItem('wz-lastRoom');
    leftAt = +sessionStorage.getItem('wz-leftAt') || 0;
  } catch { /* private mode */ }
  if (!code || Date.now() - leftAt > 30000) return null;
  const meta = await rtGet(`rooms/${code}/meta`);
  if (!meta || meta.state !== 'playing') return null;
  const r = await joinRoom(code, name);
  return r.ok ? code : null;
}

/** Persist own combat stats (self-owned fields only; hp also self-writable). */
export async function setSelf(patch) {
  if (!room || !me) return;
  const p = {};
  if (patch.hp != null) p.hp = clampN(patch.hp, 0, 100);
  if (patch.alive != null) p.alive = !!patch.alive;
  if (patch.kills != null) p.kills = clampN(patch.kills, 0, 100000);
  if (patch.weapon != null) p.weapon = clampN(patch.weapon, 0, 9);
  if (patch.ready != null) p.ready = !!patch.ready;
  if (patch.op != null) p.op = String(patch.op).slice(0, 16);      // operator skin id
  if (patch.sld != null) p.sld = String(patch.sld).slice(0, 16);   // soldier roster id
  if (!Object.keys(p).length) return;
  me = { ...me, ...p };
  await rtUpdate(`rooms/${room}/players/${mpUid()}`, p);
}

/* ------------------------------------------------------------ state sync */

let stateTimer = null;
let lastSentT = 0;
let lastSent = { x: NaN, z: NaN, yaw: NaN, anim: '', sh: NaN };
let rtt = null;

/**
 * Feed from the game loop. Writes are throttled inside: early write on
 * movement beyond epsilon, then STATE_MS cadence while moving, a slow
 * heartbeat while still, and nothing at all when nothing changed.
 */
export function mpTick(local) {
  lastLocal = local;
  if (!room || !me) return;
  const moved = Math.hypot(local.x - lastSent.x, local.z - lastSent.z) > STATE_EPS
    || Math.abs(local.yaw - lastSent.yaw) > 0.05
    || local.anim !== lastSent.anim
    || Math.abs((local.sh ?? 100) - (lastSent.sh ?? 100)) > 1
    || (local.so ?? 0) !== (lastSent.so ?? 0);   // shield hits push an update
  if (moved) pushState();
}

let lastLocal = null;

async function pushState(force = false) {
  if (!room || !me) return;
  const local = lastLocal;
  if (!local) return;
  const t = now();
  lastSentT = t;
  lastSent = { x: local.x, z: local.z, yaw: local.yaw, anim: local.anim, sh: local.sh ?? 100, so: local.so ? 1 : 0 };
  const ok = await rtUpdate(`rooms/${room}/state/${mpUid()}`, {
    x: +clampN(local.x, -256, 256).toFixed(1),
    y: +clampN(local.y || 0, 0, 64).toFixed(1),
    z: +clampN(local.z, -256, 256).toFixed(1),
    yaw: +clampN(local.yaw, -4, 4).toFixed(2),
    anim: String(local.anim || 'idle').slice(0, 12),
    so: local.so ? 1 : 0,                              // barrier switched ON (display-only)
    sh: Math.round(clampN(local.sh ?? 100, 0, 100)),   // shield energy: display-only, never trusted
    t
  });
  // round-trip: our own echo comes back on the state listener
  if (ok) pendingPing = t;
}

let pendingPing = null;

/** Called by the state listener with our own node — the RTT estimator. */
export function observeSelfEcho(s) {
  if (pendingPing != null && s?.t === pendingPing) {
    rtt = now() - pendingPing;
    pendingPing = null;
  }
}

export function ping() { return rtt; }
