/**
 * Co-op multiplayer layer over Firestore (rooms/{room}/players/{uid}).
 *
 * Each operator periodically writes its transform + run stats; every client
 * subscribes to the room's players collection and interpolates remote
 * avatars. Presence = "fresh doc" (heartbeat every 5s, dropped after 15s).
 *
 * Firestore keeps this zero-config beyond creating the database. For
 * twitch-level latency a Realtime Database upgrade is sketched in
 * BACKEND_SETUP.md; writes here are rate-limited to stay inside the free
 * tier (1 sustained write/s per doc).
 */
import { state, getDb } from './index.js';
import { DEFAULT_ROOM } from './config.js';

const HEARTBEAT_MS = 5000;     // write even when standing still
const MOVE_MS = 1000;          // write cadence while moving/turning
const STALE_MS = 15000;        // older than this = left the zone
const MOVE_EPS = 0.35;         // metres moved that force an early write
const ROT_EPS = 0.06;          // radians turned that force an early write

const fs = () => window.__fsMod;

let room = DEFAULT_ROOM;
let joined = false;
let unsub = null;
let lastWrite = 0;
let lastSent = { x: NaN, z: NaN, ry: NaN };
let localSnapshot = null;

const updateListeners = new Set();   // remote operator lists
const presenceListeners = new Set(); // { count, selfOnline, joined: name|null, left: name|null }
let remotes = new Map();             // uid -> { name, x, z, ry, mode, wave, hp, kills, at }

export function onRemoteUpdate(cb) { updateListeners.add(cb); }
export function onPresence(cb) { presenceListeners.add(cb); }

function emitPresence(joinedName = null, leftName = null) {
  const fresh = [...remotes.values()].filter(isFresh);
  const payload = { count: fresh.length + 1, joined: joinedName, left: leftName };
  for (const cb of presenceListeners) cb(payload);
}

function isFresh(p) {
  const ms = p.atMs;
  return ms == null || (Date.now() - ms) < STALE_MS;
}

/** Sign in to the co-op room and start listening for other operators. */
export function joinNet(name) {
  const db = getDb();
  if (!db || !fs() || joined || !state.uid) return false;
  joined = true;
  room = state.room || DEFAULT_ROOM;

  const writeSelf = (extra = {}) => fs().setDoc(
    fs().doc(db, 'rooms', room, 'players', state.uid),
    { name: (name || 'OPERATOR').slice(0, 16), x: 0, z: 0, ry: 0, mode: 'menu',
      wave: 0, hp: 100, kills: 0, ...extra, at: fs().serverTimestamp() },
    { merge: true }
  ).catch((err) => console.warn('[net] self write', err));

  writeSelf();

  unsub = fs().onSnapshot(fs().collection(db, 'rooms', room, 'players'), (snap) => {
    const seen = new Set();
    for (const d of snap.docs) {
      if (d.id === state.uid) continue;
      seen.add(d.id);
      const v = d.data() || {};
      const atMs = v.at?.toMillis?.() ?? null;
      const prev = remotes.get(d.id);
      remotes.set(d.id, {
        uid: d.id, name: v.name || 'OPERATOR', x: v.x || 0, z: v.z || 0,
        ry: v.ry || 0, mode: v.mode || 'walk', wave: v.wave || 0,
        hp: v.hp ?? 100, kills: v.kills || 0, atMs
      });
      if (!prev) emitPresence(v.name || 'OPERATOR', null);
    }
    // someone dropped (stale sweep happens via isFresh at read time)
    for (const [uid, p] of remotes) {
      if (!seen.has(uid) && isFresh(p)) {
        remotes.delete(uid);
        emitPresence(null, p.name);
      }
    }
    emitPresence();
    const fresh = [...remotes.values()].filter(isFresh);
    for (const cb of updateListeners) cb(fresh);
  }, (err) => {
    console.warn('[net] snapshot', err);
    joined = false;   // rules blocked / firestore gone — stay playable offline
  });
  return true;
}

/**
 * Per-frame feed from the game loop. Throttles writes internally:
 * early write on movement/rotation beyond epsilon, then 1/s while moving,
 * 5s heartbeat while still.
 */
export function netTick(dt, local) {
  localSnapshot = local;
  const db = getDb();
  if (!joined || !db || !fs()) return;

  const now = Date.now();
  const moved = Math.hypot(local.x - lastSent.x, local.z - lastSent.z) > MOVE_EPS
    || Math.abs(local.ry - lastSent.ry) > ROT_EPS;
  const elapsed = now - lastWrite;
  // early write after a move/turn burst, heartbeat when standing still
  if (!(moved ? elapsed >= MOVE_MS : elapsed >= HEARTBEAT_MS)) return;

  lastWrite = now;
  lastSent = { x: local.x, z: local.z, ry: local.ry };
  fs().setDoc(
    fs().doc(db, 'rooms', room, 'players', state.uid),
    {
      name: (local.name || 'OPERATOR').slice(0, 16),
      x: local.x, z: local.z, ry: local.ry,
      mode: local.mode, wave: local.wave, hp: local.hp, kills: local.kills,
      at: fs().serverTimestamp()
    },
    { merge: true }
  ).catch((err) => console.warn('[net] broadcast', err));
}

/** Leave the room: delete our presence doc (best effort, fire-and-forget). */
export function leaveNet() {
  const db = getDb();
  if (!joined) return;
  joined = false;
  unsub?.();
  unsub = null;
  if (db && fs() && state.uid) {
    fs().deleteDoc(fs().doc(db, 'rooms', room, 'players', state.uid))
      .catch(() => { /* stale sweep will retire it */ });
  }
  remotes = new Map();
  emitPresence();
  for (const cb of updateListeners) cb([]);
}
