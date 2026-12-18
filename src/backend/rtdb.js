/**
 * Realtime Database layer — the fast lane (multiplayer item 11 + presence).
 *
 * Firestore stays the slow lane (profiles, scores, bans, announcements,
 * admin logs, match results). RTDB carries anything that changes faster
 * than ~1/s: player transforms (10/s), zombie states (8/s), shots and hits.
 * The module is lazy: the firebase/database chunk is only fetched on first
 * use, so the menu load time is unchanged, and every helper degrades to a
 * no-op when the RTDB is unreachable — the game never breaks because of it.
 *
 * RTDB security rules cannot read Firestore, so two tiny mirrors live here:
 *   admins/{uid} = true        — bootstrapped once by hand in the console
 *   banned/{uid} = "reason"    — written by the admin dashboard (item 10)
 * Rules: database.rules.json (one paste in the console — BACKEND_SETUP.md).
 */
import { DATABASE_URL } from './config.js';

export const rtdbState = { ok: false, reason: 'OFFLINE' };

let _db = null;     // RTDB instance
let _mod = null;    // firebase/database module handle
let connecting = null;
let presenceUid = null;

export function getRtdb() { return _db; }
export function rtMod() { return _mod; }

/** Lazy single connection. Resolves null when unavailable — never throws. */
export async function getRtdbAsync() {
  if (connecting) return connecting;
  connecting = (async () => {
    if (!navigator.onLine) {
      Object.assign(rtdbState, { ok: false, reason: 'OFFLINE MODE' });
      return null;
    }
    try {
      // dev/test transport (?mpmock=1): in-memory multi-tab RTDB shim so the
      // room flows can be exercised end-to-end before rules are published
      if (new URLSearchParams(location.search).has('mpmock')) {
        _mod = await import('./rtdb-shim.js');
        _db = _mod.getDatabase(null, 'mock://local');
        Object.assign(rtdbState, { ok: true, reason: 'ONLINE' });
        return _db;
      }
      _mod = await import('firebase/database');
      const { getApp } = await import('./index.js');
      // the menu asks for the database before the Firebase app exists: wait for it
      let app = getApp();
      for (let i = 0; i < 150 && !app; i++) { await new Promise((r) => setTimeout(r, 100)); app = getApp(); }
      if (!app) throw Object.assign(new Error('Firebase app never started'), { code: 'no-app' });
      _db = _mod.getDatabase(app, DATABASE_URL);
      Object.assign(rtdbState, { ok: true, reason: 'ONLINE' });
    } catch (err) {
      console.warn('[rtdb] unavailable', err?.code || err);
      Object.assign(rtdbState, { ok: false, reason: 'RTDB UNAVAILABLE' });
      _db = null; _mod = null;
      connecting = null;               // never remember a failure: the next call retries
    }
    return _db;
  })();
  return connecting;
}

const ready = () => !!(_db && _mod);

/* ------------------------------------------------------------- helpers */
/** Every helper resolves false/null on failure — callers stay simple. */

export async function rtGet(path) {
  if (!ready()) return null;
  try { return (await _mod.get(_mod.ref(_db, path))).val(); }
  catch (err) { console.warn('[rtdb] get', path, err?.code || err); return null; }
}

export async function rtSet(path, val) {
  if (!ready()) return false;
  try { await _mod.set(_mod.ref(_db, path), val); return true; }
  catch (err) { console.warn('[rtdb] set', path, err?.code || err); return false; }
}

export async function rtUpdate(path, patch) {
  if (!ready()) return false;
  try { await _mod.update(_mod.ref(_db, path), patch); return true; }
  catch (err) { console.warn('[rtdb] update', path, err?.code || err); return false; }
}

export async function rtRemove(path) {
  if (!ready()) return false;
  try { await _mod.remove(_mod.ref(_db, path)); return true; }
  catch (err) { console.warn('[rtdb] remove', path, err?.code || err); return false; }
}

/** Push + write in one go; returns the new key or null. */
export async function rtPush(path, val) {
  if (!ready()) return null;
  try { return (await _mod.push(_mod.ref(_db, path), val)).key; }
  catch (err) { console.warn('[rtdb] push', path, err?.code || err); return null; }
}

/** runTransaction for counters (room capacity, host handover). */
export async function rtTransaction(path, fn) {
  if (!ready()) return null;
  try { return (await _mod.runTransaction(_mod.ref(_db, path), fn)).snapshot.val(); }
  catch (err) { console.warn('[rtdb] tx', path, err?.code || err); return null; }
}

/**
 * Live listener. cb gets the raw value (null on delete). Returns an
 * unsubscribe function that is safe to call even when not connected.
 */
export function rtOn(path, cb, errCb) {
  if (!ready()) return () => {};
  const un = _mod.onValue(_mod.ref(_db, path),
    (snap) => cb(snap.val()),
    (err) => { console.warn('[rtdb] on', path, err?.code || err); errCb?.(err); });
  return () => { try { (typeof un === 'function' ? un : () => _mod.off?.(un))(); } catch { /* gone */ } };
}

/** Clear this node the moment the socket drops (presence / room heartbeat). */
export function rtOnDisconnectRemove(path) {
  if (!ready()) return;
  try { _mod.onDisconnect(_mod.ref(_db, path)).remove(); }
  catch (err) { console.warn('[rtdb] onDisconnect', path, err?.code || err); }
}

/* ------------------------------------------------------------ presence */
/**
 * Global online flag for the admin dashboard + co-op counts. Switching
 * identities (guest -> account link keeps the uid; sign-out does not) is
 * handled here: the previous flag is cleared before the new one is set.
 */
export async function startPresence(uid) {
  const db = await getRtdbAsync();
  if (!db || !uid) return;
  const banned = await rtGet(`banned/${uid}`);
  if (banned) { rtdbState.reason = 'BANNED'; return; }   // no presence while banned
  if (presenceUid === uid) return;
  if (presenceUid) await rtRemove(`presence/${presenceUid}`);   // identity switch
  presenceUid = uid;
  await rtSet(`presence/${uid}`, true);
  rtOnDisconnectRemove(`presence/${uid}`);                      // socket drop clears it
}

export async function stopPresence() {
  if (!presenceUid) return;
  const uid = presenceUid;
  presenceUid = null;
  await rtRemove(`presence/${uid}`);
}
