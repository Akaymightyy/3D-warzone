/**
 * Cloud save layer — Firestore documents:
 *   players/{uid}  : persistent profile (name, bests, missions, settings)
 *   scores/{id}    : one entry per finished run (leaderboard source)
 * All functions are no-ops unless the backend is in 'cloud' mode.
 */
import { state, getDb, onState } from './index.js';

const fs = () => window.__fsMod;
let profileCache = null;
let lastProfileWrite = 0;
let pendingProfile = null;

/** Merge saved data (cloud or local) into a single profile object. */
export function currentProfile() {
  return profileCache;
}

/** Fetch players/{uid}; returns the doc data or null (missing / offline). */
export async function loadProfile() {
  const db = getDb();
  if (!db || !state.uid) return null;
  try {
    const snap = await fs().getDoc(fs().doc(db, 'players', state.uid));
    profileCache = snap.exists() ? snap.data() : null;
    return profileCache;
  } catch (err) {
    console.warn('[backend] loadProfile', err);
    return null;
  }
}

/** Throttled profile write (min 12s between writes unless force=true). */
export async function saveProfile(patch, force = false) {
  const db = getDb();
  if (!db || !state.uid) return false;
  const now = Date.now();
  if (!force && now - lastProfileWrite < 12000) {
    pendingProfile = { ...(pendingProfile || {}), ...patch };   // flush later
    return false;
  }
  lastProfileWrite = now;
  const data = { ...(pendingProfile || {}), ...patch };
  pendingProfile = null;
  try {
    await fs().setDoc(fs().doc(db, 'players', state.uid), {
      ...data,
      uid: state.uid,
      updatedAt: fs().serverTimestamp()
    }, { merge: true });
    return true;
  } catch (err) {
    console.warn('[backend] saveProfile', err);
    pendingProfile = { ...(pendingProfile || {}), ...data };
    return false;
  }
}

/** Append a finished run to the scores collection (leaderboard entry). */
export async function submitRun({ kills, survived, wave }) {
  const db = getDb();
  if (!db || !state.uid) return false;
  try {
    await fs().addDoc(fs().collection(db, 'scores'), {
      uid: state.uid,
      name: (profileCache?.name || 'OPERATOR').slice(0, 16),
      kills: Math.max(0, Math.floor(kills || 0)),
      survived: Math.max(0, Math.floor(survived || 0)),
      wave: Math.max(0, Math.floor(wave || 0)),
      createdAt: fs().serverTimestamp()
    });
    return true;
  } catch (err) {
    console.warn('[backend] submitRun', err);
    return false;
  }
}

/** Top runs by kills. Returns [{name, kills, survived, wave, createdAt}] or null. */
export async function fetchLeaderboard(max = 10) {
  const db = getDb();
  if (!db) return null;
  try {
    const q = fs().query(
      fs().collection(db, 'scores'),
      fs().orderBy('kills', 'desc'),
      fs().orderBy('createdAt', 'desc'),
      fs().limit(max)
    );
    const snap = await fs().getDocs(q);
    return snap.docs.map((d) => d.data());
  } catch (err) {
    console.warn('[backend] fetchLeaderboard', err);
    return null;
  }
}

/** HOST: persist a finished co-op match (matches collection, create-only). */
export async function submitMatch({ room, zone, wave, players }) {
  const db = getDb();
  if (!db || !state.uid) return false;
  try {
    await fs().addDoc(fs().collection(db, 'matches'), {
      room: String(room || '').slice(0, 6),
      zone: String(zone || '').slice(0, 24),
      wave: Math.max(0, Math.floor(wave || 0)),
      players: (players || []).slice(0, 4).map((p) => ({
        name: String(p.name || '').slice(0, 16),
        kills: Math.max(0, Math.floor(p.kills || 0))
      })),
      byUid: state.uid,
      endedAt: fs().serverTimestamp()
    });
    return true;
  } catch (err) {
    console.warn('[backend] submitMatch', err);
    return false;
  }
}

/** Chip text for the menu footer. */
export function statusText() {
  return state.reason;
}

export { onState };

/** Read this account's ban (null if none) — game-side enforcement. */
export async function checkBan() {
  const db = getDb();
  if (!db || !state.uid) return null;
  try {
    const snap = await fs().getDoc(fs().doc(db, 'bans', state.uid));
    return snap.exists() ? snap.data() : null;
  } catch { return null; }
}

/** Does admins/{uid} exist? (players can read only their own doc; nobody can write it) */
export async function checkAdmin() {
  const db = getDb();
  if (!db || !state.uid) return false;
  try {
    const snap = await fs().getDoc(fs().doc(db, 'admins', state.uid));
    return snap.exists();
  } catch { return false; }
}

/** config/game (maintenance flag, notice, multipliers) — read once at boot. */
export async function fetchGameConfig() {
  const db = getDb();
  if (!db) return {};
  try {
    const snap = await fs().getDoc(fs().doc(db, 'config', 'game'));
    return snap.exists() ? snap.data() : {};
  } catch { return {}; }
}

/** Latest live announcement for the menu. */
export async function fetchAnnouncement() {
  const db = getDb();
  if (!db) return null;
  try {
    const q = fs().query(fs().collection(db, 'announcements'),
      fs().orderBy('createdAt', 'desc'), fs().limit(5));
    const snap = await fs().getDocs(q);
    for (const d of snap.docs) { if (d.data().active) return d.data(); }
    return null;
  } catch { return null; }
}
