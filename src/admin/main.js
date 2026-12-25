/**
 * WARZONE ADMIN (item 10) — standalone dashboard at /admin.
 *
 * Auth: Google or email/password (same Firebase project, same accounts).
 * Authorization: admins/{uid} must exist (bootstrap by hand in the console —
 * BACKEND_SETUP.md 4a); clients can NEVER promote themselves (rules forbid
 * writes to admins). Every privileged action is written to adminLogs.
 *
 * Spark-plan notes: no Cloud Functions, so privileged writes are protected
 * by Firestore security rules alone; RTDB mirrors (banned/{uid}) give the
 * multiplayer layer its own server-enforced ban check.
 */
import './admin.css';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithPopup, GoogleAuthProvider, signInWithEmailAndPassword,
         createUserWithEmailAndPassword, onAuthStateChanged, signOut,
         EmailAuthProvider, linkWithCredential } from 'firebase/auth';
import { getFirestore, doc, getDoc, setDoc, deleteDoc, collection, getDocs,
         query, orderBy, limit, addDoc, serverTimestamp, getCountFromServer,
         updateDoc } from 'firebase/firestore';
import { firebaseConfig } from '../backend/config.js';
import { getRtdbAsync, rtGet, rtSet, rtRemove, rtOn } from '../backend/rtdb.js';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const $root = document.getElementById('root');
const fsDate = (t) => t?.seconds ? new Date(t.seconds * 1000).toLocaleString() : '—';

let state = { uid: null, name: '', admin: null, tab: 'overview', status: '' };
let rtdbReady = false;

/* ---------------------------------------------------------------- shell */
const TABS = ['overview', 'players', 'announcements', 'config', 'logs'];
const TITLES = { overview: 'OVERVIEW', players: 'PLAYERS', announcements: 'ANNOUNCEMENTS', config: 'GAME CONFIG', logs: 'ADMIN LOG' };

function render() {
  if (!state.uid) { $root.innerHTML = loginHtml(); wireLogin(); return; }
  if (!state.admin) { $root.innerHTML = deniedHtml(); wireDenied(); return; }
  $root.innerHTML = `
    <header class="ad-top">
      <div><b>WARZONE ADMIN</b><span>${state.name || state.uid.slice(0, 8)}</span></div>
      <button class="ad-btn ghost" id="ad-out">SIGN OUT</button>
    </header>
    <nav class="ad-tabs">${TABS.map((t) => `<button class="ad-tab ${state.tab === t ? 'on' : ''}" data-tab="${t}">${TITLES[t]}</button>`).join('')}</nav>
    <div class="ad-status" id="ad-status">${state.status || ''}</div>
    <main class="ad-main" id="ad-main"></main>`;
  wireTabs();
  panes[state.tab]().catch((e) => status(e.code === 'permission-denied'
    ? 'Rules not published yet — paste firestore.rules in the console (step 3)'
    : e.message));
}

function status(msg) {
  state.status = msg || '';
  const el = document.getElementById('ad-status');
  if (el) el.textContent = msg;
}

const log = (action, target = '') =>
  addDoc(collection(db, 'adminLogs'), { action: action.slice(0, 40), target: String(target).slice(0, 60), by: state.uid, at: serverTimestamp() })
    .catch(() => { /* rules not published yet */ });

/* ------------------------------------------------------------- gate */
const loginHtml = () => `
  <div class="ad-gate">
    <h1>WARZONE ADMIN</h1>
    <p>Dashboard for <b>3D WARZONE: OUTBREAK</b>. Sign in with an account that has an
    <code>admins/{uid}</code> document (see BACKEND_SETUP.md 4a).</p>
    ${state.guest ? '<p class="ad-fine">You are on a <b>guest</b> session from the game. Guests cannot be admins: sign in below with your admin account.</p>' : ''}
    <button class="ad-btn" id="ad-google">CONTINUE WITH GOOGLE</button>
    <div class="ad-sep">or email</div>
    <input class="ad-in" id="ad-em" type="email" placeholder="email">
    <input class="ad-in" id="ad-pw" type="password" placeholder="password">
    <div class="ad-row">
      <button class="ad-btn" id="ad-in">SIGN IN</button>
      <button class="ad-btn ghost" id="ad-up">CREATE ACCOUNT</button>
    </div>
    <div class="ad-err" id="ad-gerr"></div>
    <p class="ad-fine">Accounts here are the same Firebase accounts as the game.</p>
  </div>`;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const deniedHtml = () => `
  <div class="ad-gate">
    <h1>ACCESS DENIED</h1>
    <p>Signed in as <b>${esc(state.name || 'this account')}</b>. It is not an admin yet.</p>
    <p>Its account ID (UID) — the admin list uses this, <b>not</b> the email:</p>
    <div class="ad-in wide" id="ad-uid" style="word-break:break-all;user-select:all">${esc(state.uid)}</div>
    <div class="ad-row">
      <button class="ad-btn" id="ad-copy">COPY ID</button>
      <button class="ad-btn ghost" id="ad-out">SIGN OUT</button>
    </div>
    <p>Console → Firestore → collection <code>admins</code> → document ID = the UID above → field
    <code>admin</code> = <code>true</code> (boolean). Also Realtime Database → <code>admins/&lt;UID&gt;</code> = <code>true</code>. Then reload.</p>
    ${state.canAddPassword ? `
    <p class="ad-fine">Sign in with email + password too? Add a password to <b>${esc(state.email)}</b> (same account, same UID):</p>
    <input class="ad-in" id="ad-newpw" type="password" placeholder="new password (6+ characters)">
    <button class="ad-btn" id="ad-setpw">ADD PASSWORD</button>` : ''}
    <div class="ad-err" id="ad-derr"></div>
  </div>`;

function wireDenied() {
  const msg = (m, ok) => { const e = document.getElementById('ad-derr'); if (e) { e.textContent = m; e.style.color = ok ? '#4be37a' : ''; } };
  document.getElementById('ad-out')?.addEventListener('click', () => signOut(auth));
  document.getElementById('ad-copy')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(state.uid).then(() => msg('UID copied', true), () => msg('Press and hold the ID to copy it'));
  });
  document.getElementById('ad-setpw')?.addEventListener('click', async () => {
    const pw = document.getElementById('ad-newpw').value;
    if (pw.length < 6) return msg('Password needs 6+ characters');
    try {
      await linkWithCredential(auth.currentUser, EmailAuthProvider.credential(state.email, pw));
      state.canAddPassword = false; render();
      status('Password added: you can now sign in with email + password');
    } catch (e) { msg(e.code === 'auth/requires-recent-login' ? 'Sign out, sign in with Google again, then try once more' : e.code || e.message); }
  });
}

function wireLogin() {
  const err = (m) => { const e = document.getElementById('ad-gerr'); if (e) e.textContent = m; };
  document.getElementById('ad-google')?.addEventListener('click', () =>
    signInWithPopup(auth, new GoogleAuthProvider()).catch((e) => err(e.code || e.message)));
  document.getElementById('ad-in')?.addEventListener('click', () =>
    signInWithEmailAndPassword(auth, document.getElementById('ad-em').value.trim(), document.getElementById('ad-pw').value)
      .catch((e) => err(e.code === 'auth/user-not-found' ? 'No account — use CREATE ACCOUNT'
        : e.code === 'auth/invalid-credential' || e.code === 'auth/wrong-password'
          ? 'Wrong email or password. If this email normally signs in with Google: CONTINUE WITH GOOGLE, then ADD PASSWORD on the next screen.'
          : e.code || e.message)));
  document.getElementById('ad-up')?.addEventListener('click', () =>
    createUserWithEmailAndPassword(auth, document.getElementById('ad-em').value.trim(), document.getElementById('ad-pw').value)
      .catch((e) => err(e.code === 'auth/email-already-in-use'
        ? 'This email already has an account (probably Google). CONTINUE WITH GOOGLE, then ADD PASSWORD on the next screen.'
        : e.code || e.message)));
}

onAuthStateChanged(auth, async (user) => {
  // the game signs players in as anonymous guests: that is not an admin login, so show the login form
  state.guest = !!user?.isAnonymous;
  if (state.guest) user = null;
  state.uid = user?.uid || null;
  state.name = user?.email || user?.displayName || '';
  state.email = user?.email || '';
  state.canAddPassword = !!(user?.email && !user.providerData.some((p) => p.providerId === 'password'));
  state.admin = null;
  if (user) {
    try {
      const snap = await getDoc(doc(db, 'admins', user.uid));
      state.admin = snap.exists() ? snap.data() : null;
    } catch { state.admin = null; }
  }
  render();
});

function wireTabs() {
  document.querySelectorAll('.ad-tab').forEach((b) =>
    b.addEventListener('click', () => { state.tab = b.dataset.tab; status(''); render(); }));
  document.getElementById('ad-out')?.addEventListener('click', () => signOut(auth));
}

/* --------------------------------------------------------------- panes */
const panes = {
  async overview() {
    const el = document.getElementById('ad-main');
    const c = async (col) => { try { return (await getCountFromServer(collection(db, col))).data().count; } catch { return '?'; } };
    const [players, scores, matches] = await Promise.all([c('players'), c('scores'), c('matches')]);
    if (!rtdbReady) { await getRtdbAsync(); rtdbReady = true; }
    const presence = await rtGet('presence') || {};
    const online = Object.keys(presence).length;
    const rooms = await rtGet('publicRooms') || {};
    const cfg = await getDoc(doc(db, 'config', 'game'));
    const cfgD = cfg.exists() ? cfg.data() : {};
    el.innerHTML = `
      <div class="ad-grid">
        <div class="ad-card"><b>${players}</b><span>REGISTERED PLAYERS</span></div>
        <div class="ad-card"><b>${online}</b><span>ONLINE NOW</span></div>
        <div class="ad-card"><b>${Object.keys(rooms).length}</b><span>ACTIVE ROOMS</span></div>
        <div class="ad-card"><b>${matches}</b><span>MATCHES PLAYED</span></div>
        <div class="ad-card"><b>${scores}</b><span>RUNS SUBMITTED</span></div>
      </div>
      <h3>ACTIVE ROOMS</h3><div id="ad-rooms"></div>
      <h3>MAINTENANCE</h3>
      <label class="ad-tog"><input type="checkbox" id="ad-maint" ${cfgD.maintenance ? 'checked' : ''}> MAINTENANCE MODE (block PLAY with a notice)</label>
      <div class="ad-row"><input class="ad-in" id="ad-notice" placeholder="Config notice shown in the menu" value="${cfgD.notice || ''}"><button class="ad-btn" id="ad-savecfg">SAVE CONFIG</button></div>`;
    renderRooms(rooms);
    document.getElementById('ad-savecfg').addEventListener('click', async () => {
      await setDoc(doc(db, 'config', 'game'), {
        maintenance: document.getElementById('ad-maint').checked,
        notice: document.getElementById('ad-notice').value.slice(0, 200),
        updatedAt: serverTimestamp()
      }, { merge: true });
      await log('config.update', 'game');
      status('Config saved.');
    });
  },

  async players() {
    const el = document.getElementById('ad-main');
    const q = query(collection(db, 'players'), orderBy('updatedAt', 'desc'), limit(30));
    const snap = await getDocs(q);
    const bans = await getDocs(collection(db, 'bans'));
    const banMap = {}; bans.forEach((b) => { banMap[b.id] = b.data(); });
    state._players = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    el.innerHTML = `
      <input class="ad-in wide" id="ad-search" placeholder="Filter by name / uid…">
      <p class="ad-fine">COINS row — type an amount, then + ADD or − DEDUCT. Writes players/{uid}.credits; the player picks it up on next launch or sign-in. Every move is logged.</p>
      <div id="ad-plist"></div>`;
    const draw = () => {
      const f = (document.getElementById('ad-search').value || '').toLowerCase();
      document.getElementById('ad-plist').innerHTML = state._players
        .filter((p) => !f || (p.name || '').toLowerCase().includes(f) || p.id.includes(f))
        .map((p) => {
          const b = banMap[p.id];
          const susp = b?.suspUntil && new Date(b.suspUntil.seconds * 1000) > new Date();
          return `<div class="ad-pl">
            <div><b>${p.name || '?'}</b><span>${p.id.slice(0, 10)} · ${p.credits ?? 0} coins · best ${p.bestKills || 0} kills · ${fsDate(p.updatedAt)}</span></div>
            <span class="ad-flag ${b ? 'bad' : ''}">${b ? (susp ? 'SUSPENDED' : 'BANNED') : 'OK'}</span>
            <div class="ad-row">
              <button class="ad-btn sm" data-act="ban" data-uid="${p.id}" ${b ? 'disabled' : ''}>BAN</button>
              <button class="ad-btn sm" data-act="susp" data-uid="${p.id}" ${b ? 'disabled' : ''}>SUSPEND 24H</button>
              <button class="ad-btn sm ghost" data-act="unban" data-uid="${p.id}" ${!b ? 'disabled' : ''}>UNBAN</button>
              <button class="ad-btn sm ghost" data-act="reset" data-uid="${p.id}">RESET PROGRESS</button>
            </div>
            <div class="ad-row coins">
              <span class="ad-coin-lab">COINS</span>
              <input class="ad-in coin" id="ad-coin-${p.id}" type="number" min="1" max="1000000" step="1" placeholder="amount">
              <button class="ad-btn sm" data-act="grant" data-uid="${p.id}">+ ADD</button>
              <button class="ad-btn sm ghost" data-act="deduct" data-uid="${p.id}">− DEDUCT</button>
            </div>
          </div>`;
        }).join('') || '<p class="ad-fine">No players yet.</p>';
      document.querySelectorAll('[data-act]').forEach((btn) =>
        btn.addEventListener('click', () => playerAction(btn.dataset.act, btn.dataset.uid)));
    };
    document.getElementById('ad-search').addEventListener('input', draw);
    draw();
  },

  async announcements() {
    const el = document.getElementById('ad-main');
    const q = query(collection(db, 'announcements'), orderBy('createdAt', 'desc'), limit(10));
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    el.innerHTML = `
      <div class="ad-box"><h3>PUBLISH</h3>
        <input class="ad-in" id="ad-ant" placeholder="Title (≤60)" maxlength="60">
        <textarea class="ad-in" id="ad-anb" rows="3" placeholder="Body (≤500)" maxlength="500"></textarea>
        <button class="ad-btn" id="ad-anp">PUBLISH</button></div>
      ${list.map((a) => `<div class="ad-pl">
        <div><b>${a.title}</b><span>${a.body.slice(0, 80)} · ${fsDate(a.createdAt)}</span></div>
        <span class="ad-flag ${a.active ? 'ok' : ''}">${a.active ? 'LIVE' : 'OFF'}</span>
        <div class="ad-row">
          <button class="ad-btn sm" data-an="${a.id}" data-on="${a.active ? 0 : 1}">${a.active ? 'HIDE' : 'SHOW'}</button>
          <button class="ad-btn sm ghost" data-del="${a.id}">DELETE</button>
        </div></div>`).join('') || '<p class="ad-fine">No announcements.</p>'}`;
    document.getElementById('ad-anp').addEventListener('click', async () => {
      const title = document.getElementById('ad-ant').value.trim();
      const body = document.getElementById('ad-anb').value.trim();
      if (!title || !body) return status('Title and body required.');
      await addDoc(collection(db, 'announcements'), { title, body, active: true, by: state.uid, createdAt: serverTimestamp() });
      await log('announcement.publish', title);
      status('Announcement published.');
      panes.announcements();
    });
    document.querySelectorAll('[data-an]').forEach((b) => b.addEventListener('click', async () => {
      await updateDoc(doc(db, 'announcements', b.dataset.an), { active: b.dataset.on === '1' });
      await log('announcement.toggle', b.dataset.an);
      panes.announcements();
    }));
    document.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      await deleteDoc(doc(db, 'announcements', b.dataset.del));
      await log('announcement.delete', b.dataset.del);
      panes.announcements();
    }));
  },

  async config() {
    const cfg = await getDoc(doc(db, 'config', 'game'));
    const d = cfg.exists() ? cfg.data() : {};
    const el = document.getElementById('ad-main');
    el.innerHTML = `
      <div class="ad-box"><h3>GAME CONFIG (config/game)</h3>
        <label class="ad-tog"><input type="checkbox" id="ad-c-maint" ${d.maintenance ? 'checked' : ''}> MAINTENANCE MODE</label>
        <input class="ad-in" id="ad-c-notice" placeholder="Notice text" value="${d.notice || ''}">
        <div class="ad-row">
          <input class="ad-in" id="ad-c-zm" type="number" step="0.1" min="0.5" max="3" value="${d.zombieHpMult ?? 1}">
          <input class="ad-in" id="ad-c-cm" type="number" step="0.1" min="0.5" max="3" value="${d.creditsMult ?? 1}">
        </div>
        <p class="ad-fine">zombieHpMult · creditsMult (0.5–3)</p>
        <button class="ad-btn" id="ad-c-save">SAVE</button></div>`;
    document.getElementById('ad-c-save').addEventListener('click', async () => {
      const clamp = (v, dflt) => Math.min(3, Math.max(0.5, parseFloat(v) || dflt));
      await setDoc(doc(db, 'config', 'game'), {
        maintenance: document.getElementById('ad-c-maint').checked,
        notice: document.getElementById('ad-c-notice').value.slice(0, 200),
        zombieHpMult: clamp(document.getElementById('ad-c-zm').value, 1),
        creditsMult: clamp(document.getElementById('ad-c-cm').value, 1),
        updatedAt: serverTimestamp()
      }, { merge: true });
      await log('config.update', 'game');
      status('Config saved.');
    });
  },

  async logs() {
    const el = document.getElementById('ad-main');
    const q = query(collection(db, 'adminLogs'), orderBy('at', 'desc'), limit(40));
    const snap = await getDocs(q);
    el.innerHTML = snap.docs.map((d) => {
      const v = d.data();
      return `<div class="ad-pl"><div><b>${v.action}</b><span>${v.target || ''} · ${v.by.slice(0, 10)}</span></div><span>${fsDate(v.at)}</span></div>`;
    }).join('') || '<p class="ad-fine">No log entries yet.</p>';
  }
};

/* ------------------------------------------------------- room management */
function renderRooms(rooms) {
  const el = document.getElementById('ad-rooms');
  if (!el) return;
  const entries = Object.entries(rooms);
  el.innerHTML = entries.map(([code, r]) =>
    `<div class="ad-pl"><div><b>${code}</b><span>${r.name || '?'} · ${r.players}/${r.maxPlayers} · ${r.state}</span></div>
     <button class="ad-btn sm ghost" data-close="${code}">CLOSE ROOM</button></div>`).join('')
    || '<p class="ad-fine">No public rooms.</p>';
  el.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', async () => {
    const code = b.dataset.close;
    await rtSet(`rooms/${code}/meta/state`, 'ended');
    await rtRemove(`publicRooms/${code}`);
    await log('room.close', code);
    status(`Room ${code} closed.`);
    renderRooms(await rtGet('publicRooms') || {});
  }));
}

/* ------------------------------------------------------- player actions */
async function playerAction(act, uid) {
  try {
    if (act === 'ban') {
      const reason = prompt('Ban reason (shown to the player):') || 'Rule violation';
      await setDoc(doc(db, 'bans', uid), { banned: true, reason: reason.slice(0, 200), by: state.uid, at: serverTimestamp() });
      await rtSet(`banned/${uid}`, reason.slice(0, 120));            // multiplayer mirror
      await log('player.ban', uid.slice(0, 10));
      status('Player banned (cloud save blocked + multiplayer refused).');
    } else if (act === 'susp') {
      const until = new Date(Date.now() + 24 * 3600 * 1000);
      await setDoc(doc(db, 'bans', uid), { banned: true, reason: 'Suspended 24h', by: state.uid, at: serverTimestamp(), suspUntil: { seconds: Math.floor(until.getTime() / 1000) } });
      await rtSet(`banned/${uid}`, 'Suspended 24h');
      await log('player.suspend', uid.slice(0, 10));
      status('Suspended for 24 hours.');
    } else if (act === 'unban') {
      await deleteDoc(doc(db, 'bans', uid));
      await rtRemove(`banned/${uid}`);
      await log('player.unban', uid.slice(0, 10));
      status('Player unbanned.');
    } else if (act === 'grant' || act === 'deduct') {
      const inp = document.getElementById(`ad-coin-${uid}`);
      const amt = Math.floor(Number(inp?.value));
      if (!Number.isFinite(amt) || amt <= 0 || amt > 1000000) {
        status('Type a coin amount first (1 – 1,000,000).');
        return;
      }
      const snap = await getDoc(doc(db, 'players', uid));
      const cur = snap.exists() ? Math.max(0, Math.floor(snap.data().credits || 0)) : 0;
      const next = act === 'grant' ? cur + amt : Math.max(0, cur - amt);
      await setDoc(doc(db, 'players', uid), {
        credits: next, coinsUpdatedAt: serverTimestamp(), updatedAt: serverTimestamp()
      }, { merge: true });
      await log(act === 'grant' ? 'coins.grant' : 'coins.deduct', `${uid.slice(0, 10)} ${cur}->${next}`);
      status(`Coins ${cur} -> ${next} (${act === 'grant' ? '+' : '-'}${amt}). Player picks it up on next launch / sign-in.`);
      panes.players();
      return;
    } else if (act === 'reset') {
      if (!confirm('Reset this player\'s progress?')) return;
      await updateDoc(doc(db, 'players', uid), {
        bestKills: 0, bestTime: 0, lifeKills: 0, missionsDone: [], updatedAt: serverTimestamp()
      });
      await log('player.reset', uid.slice(0, 10));
      status('Progress reset.');
    }
    panes.players();
  } catch (e) {
    status(e.code === 'permission-denied' ? 'Denied — publish firestore.rules and bootstrap your admin doc (steps 3 + 4a).' : (e.code || e.message));
  }
}

/* ------------------------------------------- multiplayer ban enforcement */
// The game itself checks bans too (main.js reads bans/{uid} at sign-in and
// rtdb presence respects the RTDB mirror). This watch is belt & braces.
getRtdbAsync().then(async () => { rtdbReady = true; });

render();
