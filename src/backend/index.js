/**
 * GameBackend — Firebase init layer for 3D WARZONE: OUTBREAK.
 *
 * Boots the Firebase SDK lazily and reports a precise state so the UI can
 * explain exactly what is missing (Firestore disabled, Anonymous Auth
 * disabled, rules denied, or plain offline). The game must never break
 * because the backend is down: every export degrades to a no-op.
 *
 *   state.mode: 'cloud'   — everything works (auth + firestore)
 *               'local'  — firebase unavailable/not configured, play offline
 *   state.reason — human-readable hint shown on the menu chip
 */
import { firebaseConfig, DEFAULT_ROOM } from './config.js';

const UID_KEY = 'wz_uid_v1';

export const state = {
  ready: false,          // init() finished (ok or failed)
  mode: 'local',         // 'cloud' | 'local'
  reason: 'connecting…', // chip text while connecting
  uid: null,             // firebase uid, or a stable random id as fallback
  anonymousAuth: false,  // signed in with Firebase Anonymous Auth
  room: DEFAULT_ROOM
};

let app = null;
let _db = null;
let _auth = null;
const stateListeners = new Set();

export function onState(cb) { stateListeners.add(cb); cb({ ...state }); }
function setState(patch) {
  Object.assign(state, patch);
  for (const cb of stateListeners) cb({ ...state });
}

/** Firestore instance, or null until cloud mode is confirmed. */
export function getDb() { return _db; }
export function getApp() { return app; }
export function getAuth() { return _auth; }

/** Stable per-browser player id (also used when Auth is unavailable). */
function localUid() {
  let uid = null;
  try { uid = localStorage.getItem(UID_KEY); } catch { /* private mode */ }
  if (!uid) {
    uid = 'loc-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    try { localStorage.setItem(UID_KEY, uid); } catch { /* private mode */ }
  }
  return uid;
}

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, rej) => setTimeout(() => rej(new Error(`${label} timed out`)), ms))
  ]);
}

/**
 * Boot the backend. Resolves fast and never throws — check `state` after.
 * Order: app -> anonymous auth (optional) -> firestore probe (read meta/ping).
 */
export async function initBackend() {
  if (state.ready) return state;
  setState({ uid: localUid() });

  // No network at all: stay fully local, silent about it.
  if (!navigator.onLine) {
    setState({ ready: true, mode: 'local', reason: 'OFFLINE MODE' });
    return state;
  }

  try {
    const [{ initializeApp }, authMod, fsMod] = await Promise.all([
      import('firebase/app'),
      import('firebase/auth'),
      import('firebase/firestore')
    ]);
    app = initializeApp(firebaseConfig);
    // explicit persistence: IndexedDB first, localStorage as a backup, so the login survives
    // the installed app being killed in the background
    try {
      _auth = authMod.initializeAuth(app, {
        persistence: [authMod.indexedDBLocalPersistence, authMod.browserLocalPersistence, authMod.browserSessionPersistence],
        popupRedirectResolver: authMod.browserPopupRedirectResolver
      });
    } catch { _auth = authMod.getAuth(app); }
    // auto long-polling: on phones/networks where the streaming channel is blocked the
    // default transport retries forever (endless "loading"); this falls back by itself.
    try { _db = fsMod.initializeFirestore(app, { experimentalAutoDetectLongPolling: true }); }
    catch { _db = fsMod.getFirestore(app); }
    window.__fsMod = fsMod;   // shared module handle for save.js / net.js
    window.__authMod = authMod;
  } catch (err) {
    console.warn('[backend] SDK load failed', err);
    setState({ ready: true, mode: 'local', reason: 'BACKEND UNAVAILABLE' });
    return state;
  }

  const fs = window.__fsMod;
  const auth = window.__authMod;

  // 1) Anonymous sign-in. If the provider is not enabled we fall back to a
  //    local id — writes will then fail until Anonymous Auth is switched on.
  try {
    // wait for the saved session to load; signInAnonymously() would otherwise
    // replace a signed-in Google/email account with a fresh guest on every launch
    try { await withTimeout(_auth.authStateReady(), 4000, 'auth-restore'); } catch { /* keep going */ }
    const cred = _auth.currentUser ? { user: _auth.currentUser }
      : await withTimeout(auth.signInAnonymously(_auth), 7000, 'auth');
    state.uid = cred.user.uid;
    state.anonymousAuth = true;
  } catch (err) {
    const code = err?.code || '';
    if (code.includes('operation-not-allowed') || code.includes('configuration-not-found') ||
        code.includes('service-not-enabled') || code.includes('admin-restricted-operation')) {
      setState({
        ready: true, mode: 'local', anonymousAuth: false,
        reason: 'ENABLE ANONYMOUS AUTH (see BACKEND_SETUP.md)'
      });
      return state;
    }
    // transient network / timeout — keep the local fallback, keep trying reads
    console.warn('[backend] anonymous sign-in failed', err);
  }

  // 2) Firestore probe: a public read on meta/ping decides cloud vs local.
  //    A timeout almost always means the database was never created — the SDK
  //    retries forever against a non-existent instance.
  try {
    await withTimeout(fs.getDoc(fs.doc(_db, 'meta', 'ping')), 9000, 'firestore');
    setState({ ready: true, mode: 'cloud', reason: 'ONLINE' });
  } catch (err) {
    const code = err?.code || '';
    console.warn('[backend] firestore probe failed', err);
    if (code === 'permission-denied') {
      setState({
        ready: true, mode: 'local',
        reason: 'PUBLISH FIRESTORE RULES (see BACKEND_SETUP.md)'
      });
    } else if (code === 'failed-precondition' || code.includes('not been used') || code === 'not-found') {
      setState({
        ready: true, mode: 'local',
        reason: 'CREATE FIRESTORE DATABASE (see BACKEND_SETUP.md)'
      });
    } else if (code === 'unavailable' || code === 'deadline-exceeded' || code.includes('timed out')) {
      // could not reach it at all: a weak/blocked connection, not a missing database
      setState({ ready: true, mode: 'local', reason: 'CANNOT REACH THE SERVER — CHECK YOUR CONNECTION' });
    } else {
      setState({ ready: true, mode: 'local', reason: 'BACKEND UNREACHABLE' });
    }
  }
  return state;
}
