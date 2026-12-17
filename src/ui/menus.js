/**
 * Main menu + pause menu (DOM). Look: dark teal tactical UI with orange accents.
 * Owns no game state: it calls back into the HUD (onStart, onResume, onRedeploy,
 * onLoadoutPick, onSound, setQuality).
 */
import './menus.css';
import { CONFIG } from '../config.js';
import { MISSIONS } from '../missions/missions.js';
import * as Account from '../backend/auth.js';

const LS = 'wz_menu_v1';
const load = () => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; } };
const save = (o) => { try { localStorage.setItem(LS, JSON.stringify(o)); } catch { /* private mode */ } };

const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const escAttr = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** clear "button -> what it does" rows, shared by main + pause menu */
export function controlRows(touch) {
  const rows = touch ? [
    ['L STICK', 'Move'], ['RIGHT SIDE', 'Look'], ['FIRE', 'Shoot'],
    ['AIM', 'Zoom / scope'], ['R', 'Reload'], ['LOCK', 'Lock on zombie'],
    ['SWAP', 'Switch weapon'], ['USE', 'Truck in / out']
  ] : [
    ['WASD', 'Move'], ['MOUSE', 'Look'], ['LMB / RMB', 'Fire / Aim'], ['R', 'Reload'],
    ['Q', 'Lock on zombie'], ['1-4', 'Weapons'], ['E', 'Truck in / out'], ['SHIFT', 'Sprint']
  ];
  return rows.map(([k, v]) => `<div class="kr"><b>${k}</b><span>${v}</span></div>`).join('');
}

export class Menus {
  constructor(hud) {
    this.hud = hud;
    this.s = Object.assign({ weapon: 0, sound: true, quality: 0, bestKills: 0, bestTime: 0 }, load());
    this.defs = CONFIG.weapons;
    this.sel = Math.min(this.s.weapon, this.defs.length - 1);
    this.fetchRanks = null;          // injected by main.js when cloud is up
    this._buildMain();
    this._buildPause();
    Account.onAccount(() => this._renderAccount());   // live account state
  }

  persist() { save(this.s); }

  /* ------------------------------------------------------------- main */
  _buildMain() {
    const o = this.hud.el.start;
    o.classList.add('mmov');
    o.innerHTML = `
      <div class="mm">
        <div class="mm-bg"></div>
        <div class="mm-smoke s1"></div><div class="mm-smoke s2"></div><div class="mm-smoke s3"></div>
        <div class="mm-embers"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
        <img class="mm-soldier" src="/ui/soldier.svg" alt="" draggable="false">
        <div class="mm-vig"></div>
        <header class="mm-head">
          <div class="mm-title">3D WAR<b>ZONE</b><span class="mm-ob">OUTBREAK</span></div>
          <div class="mm-sub">SURVIVE THE OUTBREAK.</div>
        </header>
        <main class="mm-menu">
          <button class="mm-play" id="deploybtn">FREE ROAM</button>
          <button class="mm-eq" data-tab="campaign">CAMPAIGN &nbsp;&#9656;</button>
          <button class="mm-eq" data-tab="loadout">PRIMARY &nbsp;<b id="mmeq"></b> &nbsp;&#9656;</button>
          <nav class="mm-links">
            <button data-tab="account">ACCOUNT</button>
            <button data-tab="ranks">RANKS</button>
            <button data-tab="settings">SETTINGS</button>
            <button data-tab="howto">HOW TO PLAY</button>
            <button data-tab="credits">CREDITS</button>
          </nav>
        </main>
        <section class="mm-sheet" hidden>
          <button class="mm-close" aria-label="Close">&times;</button>
          <div class="mm-panel" data-pane="howto" hidden>
            <h3 class="mm-h">HOW TO PLAY</h3>
            <p class="mm-p">The outbreak has taken the city. Loot ammo and medkits, survive each wave, find the truck.</p>
            <div class="hints" id="hints"></div>
          </div>
          <div class="mm-panel" data-pane="campaign" hidden></div>
          <div class="mm-panel" data-pane="loadout" hidden></div>
          <div class="mm-panel" data-pane="ranks" hidden></div>
          <div class="mm-panel" data-pane="account" hidden></div>
          <div class="mm-panel" data-pane="settings" hidden></div>
          <div class="mm-panel" data-pane="credits" hidden>
            <h3 class="mm-h">CREDITS</h3>
            <p class="mm-p">Game by Awwal Abdulhakeem &mdash; Akay Mighty Concept.<br>Built with Three.js.</p>
            <p class="mm-p">3D models: jeep (mortalityrexotable), sandbag wall (wallstreetgoat), Lagos Danfo bus (Iam_thearchitect), all CC-BY-4.0 via Sketchfab. Full list in CREDITS.md.</p>
          </div>
        </section>
        <footer class="mm-bot">
          <span>BEST KILLS &nbsp;<b id="mmbk">0</b></span>
          <span>BEST SURVIVAL &nbsp;<b id="mmbt">0:00</b></span>
          <span class="mm-net" id="mmnet">LINKING&hellip;</span>
          <span class="mm-ver">SECTOR 7</span>
        </footer>
      </div>`;
    this.main = o;
    o.querySelectorAll('[data-tab]').forEach((b) =>
      b.addEventListener('click', () => this._tab(b.dataset.tab)));
    o.querySelector('.mm-close').addEventListener('click', () => this._tab(null));
    this._renderLoadout();
    this._renderCampaign();
    this._renderSettings(o.querySelector('[data-pane="settings"]'));
    this.refresh();
  }

  /** campaign pane: live missions deploy, locked ones wait for content */
  _renderCampaign() {
    const pane = this.main.querySelector('[data-pane="campaign"]');
    const done = new Set(this.s.missionsDone || []);
    const playable = MISSIONS.filter((m) => !m.locked && m.objectives.length);
    const cleared = playable.length > 0 && playable.every((m) => done.has(m.id));
    pane.innerHTML = `
      <h3 class="mm-h">CAMPAIGN</h3>
      ${cleared ? '<div class="cmp-clear">&#9733; CAMPAIGN CLEARED — SECTOR 7 SECURED &nbsp;&middot;&nbsp; +500 BONUS &#10003;</div>' : ''}
      <p class="mm-p">${cleared
        ? 'All operations complete. Free roam continues under endless waves — or replay any operation.'
        : 'Pick an operation. Rewards land in your Warzone Credits.'}</p>
      <div class="cmp">${MISSIONS.map((m, i) => {
        const isDone = done.has(m.id);
        // sequential unlock: live content behind a completed previous mission
        const live = !m.locked && (i === 0 || done.has(MISSIONS[i - 1].id));
        const tag = isDone ? 'COMPLETED &#10003;'
          : live ? 'DEPLOY &#9656;'
          : m.locked ? 'COMING SOON'
          : `FINISH ${MISSIONS[i - 1].id.toUpperCase()} FIRST`;
        return `<button class="cmp-m ${live ? '' : 'locked'} ${isDone ? 'done' : ''}" data-mission="${m.id}" ${live ? '' : 'disabled'}>
          <b>${m.id.toUpperCase()}</b><span>${m.name}</span>
          <i>${tag}</i>
        </button>`;
      }).join('')}</div>`;
    pane.querySelectorAll('[data-mission]:not(.locked)').forEach((b) =>
      b.addEventListener('click', () => {
        this.hud.missionToStart = b.dataset.mission;
        this._tab(null);
        this.hud.onStart && this.hud.onStart();
      }));
  }

  /** Missions manager reports a completed operation */
  markMissionDone(id) {
    this.s.missionsDone = [...new Set([...(this.s.missionsDone || []), id])];
    this.persist();
    this._renderCampaign();
  }

  _tab(name) {
    this.main.querySelectorAll('.mm-panel').forEach((p) => { p.hidden = p.dataset.pane !== name; });
    this.main.querySelector('.mm-sheet').hidden = !name;
    this.main.querySelector('.mm').classList.toggle('sheet-open', !!name);
    if (name === 'ranks') this._loadRanks();
    if (name === 'account') this._renderAccount();
  }

  refresh() {
    this.main.querySelector('#mmeq').textContent = this.defs[this.s.weapon].name;
    this.main.querySelector('#mmbk').textContent = this.s.bestKills;
    this.main.querySelector('#mmbt').textContent = fmtTime(this.s.bestTime);
  }

  /* ------------------------------------------------------------ cloud */
  /** Backend chip in the footer (ONLINE / setup hint / OFFLINE). */
  setNetStatus(text, online) {
    const el = this.main.querySelector('#mmnet');
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('ok', !!online);
    el.classList.toggle('bad', !online);
  }

  /** Merge the cloud profile (players/{uid}) into local settings. */
  syncFromCloud(cloud) {
    if (!cloud) return;
    const before = (this.s.missionsDone || []).length;
    this.s.bestKills = Math.max(this.s.bestKills || 0, cloud.bestKills || 0);
    this.s.bestTime = Math.max(this.s.bestTime || 0, cloud.bestTime || 0);
    this.s.missionsDone = [...new Set([
      ...(this.s.missionsDone || []), ...(cloud.missionsDone || [])
    ])];
    if (!this.s.name && cloud.name) this.s.name = String(cloud.name).slice(0, 14);
    this.persist(); this.refresh();
    if ((this.s.missionsDone || []).length !== before) this._renderCampaign();
  }

  /** Leaderboard pane, fed by save.fetchLeaderboard() via this.fetchRanks. */
  async _loadRanks() {
    const pane = this.main.querySelector('[data-pane="ranks"]');
    const esc = (s) => String(s ?? '').replace(/[<>&"]/g, (c) =>
      ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
    const draw = (rows, note) => {
      pane.innerHTML = `
        <h3 class="mm-h">ZONE RANKS</h3>
        ${note ? `<p class="mm-p">${note}</p>` : ''}
        ${rows ? (rows.length
          ? `<div class="ranks">${rows.map((r, i) => `
            <div class="rk ${i === 0 ? 'top' : ''}">
              <i>${String(i + 1).padStart(2, '0')}</i>
              <b>${esc(r.name)}</b>
              <span>${r.kills} KILLS &middot; WAVE ${r.wave || 0} &middot; ${fmtTime(r.survived || 0)}</span>
            </div>`).join('')}</div>`
          : '<p class="mm-p">No runs logged yet. Finish a run to claim rank one.</p>')
        : ''}`;
    };
    draw([], 'Scanning Firebase&hellip;');
    const rows = this.fetchRanks ? await this.fetchRanks() : null;
    if (!rows) {
      draw(null, this.netHint
        || 'Cloud leaderboard not connected yet. Enable Firebase (see BACKEND_SETUP.md) and refresh.');
      return;
    }
    draw(rows);
  }

  /** Account pane: guest notice + Google / email / phone sign-in + status. */
  _renderAccount() {
    const pane = this.main?.querySelector('[data-pane="account"]');
    if (!pane || pane.hidden) return;      // identity may change while closed
    const acc = Account.currentAccount();
    const err = (msg) => {
      const e = pane.querySelector('#acerr');
      if (!e) return;
      if (msg) { e.textContent = msg; e.hidden = false; } else e.hidden = true;
    };

    if (acc.signedIn && !acc.isGuest) {
      const badge = acc.provider === 'google.com' ? 'GOOGLE'
        : acc.provider === 'password' ? 'EMAIL'
        : acc.provider === 'phone' ? 'PHONE' : 'ACCOUNT';
      pane.innerHTML = `
        <h3 class="mm-h">ACCOUNT</h3>
        <div class="ac-id">
          <i class="ac-badge">${badge}</i>
          <div><b>${escAttr(acc.name || 'OPERATOR')}</b>
            <span>${escAttr(acc.email || acc.phone || acc.uid.slice(0, 12))}</span></div>
        </div>
        <p class="mm-p">Progress, bests and campaign completions are saved to this account and sync to any device you sign in from.</p>
        <button class="ac-btn" id="acsignout">SIGN OUT</button>
        <div class="ac-err" id="acerr" hidden></div>`;
      pane.querySelector('#acsignout').addEventListener('click', async (e) => {
        e.currentTarget.disabled = true;
        const r = await Account.signOutUser();
        if (!r.ok) err(r.error);
      });
      return;
    }

    pane.innerHTML = `
      <h3 class="mm-h">ACCOUNT</h3>
      <p class="mm-p">${acc.signedIn
        ? 'Guest mode — progress lives on this device only. Sign in to keep it forever and post to Zone Ranks from any device.'
        : 'Sign in to unlock cloud saves, Zone Ranks and cross-device progress. Guest progress is kept when you sign in.'}</p>
      <button class="ac-btn main" id="acgoogle">CONTINUE WITH GOOGLE</button>
      <div class="ac-box">
        <h4 class="ac-sub">EMAIL / PASSWORD</h4>
        <input class="ac-in" id="acemail" type="email" autocomplete="email" placeholder="you@example.com">
        <input class="ac-in" id="acpass" type="password" autocomplete="current-password" placeholder="password (min 6 chars)">
        <div class="ac-row">
          <button class="ac-btn" id="aclogin">SIGN IN</button>
          <button class="ac-btn ghost" id="acsignup">CREATE ACCOUNT</button>
        </div>
        <button class="ac-link" id="acforgot">FORGOT PASSWORD?</button>
      </div>
      <div class="ac-box">
        <h4 class="ac-sub">PHONE (SMS CODE)</h4>
        <input class="ac-in" id="acphone" type="tel" inputmode="tel" placeholder="+234 801 234 5678" value="${escAttr(this.s.phoneHint || '+234')}">
        <button class="ac-btn" id="acsendcode">SEND CODE</button>
        <input class="ac-in" id="accode" inputmode="numeric" maxlength="8" placeholder="6-digit code" hidden>
        <button class="ac-btn" id="acverify" hidden>VERIFY &amp; SIGN IN</button>
      </div>
      <div class="ac-err" id="acerr" hidden></div>
      <div id="ac-recaptcha"></div>`;

    const val = (id) => (pane.querySelector(id)?.value || '').trim();
    // Account.* methods never throw — they resolve { ok, error }; the
    // onAccount listener re-renders this pane when the identity changes.
    const withBusy = async (btn, fn) => {
      btn.disabled = true;
      const r = await fn().catch((e) => ({ ok: false, error: String(e?.message || e) }));
      btn.disabled = false;
      err(r.ok ? null : (r.error || 'Sign-in failed'));
      return r;
    };

    pane.querySelector('#acgoogle').addEventListener('click', (e) =>
      withBusy(e.currentTarget, () => Account.signInGoogle()));

    pane.querySelector('#aclogin').addEventListener('click', (e) =>
      withBusy(e.currentTarget, async () => {
        const em = val('#acemail'), pw = val('#acpass');
        if (!em || !pw) return { ok: false, error: 'Enter your email and password' };
        return Account.signInEmail(em, pw);
      }));

    pane.querySelector('#acsignup').addEventListener('click', (e) =>
      withBusy(e.currentTarget, async () => {
        const em = val('#acemail'), pw = val('#acpass');
        if (!em || pw.length < 6) return { ok: false, error: 'Email + a password of at least 6 characters' };
        return Account.signUpEmail(em, pw, this.s.name || '');
      }));

    pane.querySelector('#acforgot').addEventListener('click', (e) =>
      withBusy(e.currentTarget, async () => {
        const em = val('#acemail');
        if (!em) return { ok: false, error: 'Type your email above first' };
        const r = await Account.resetPassword(em);
        if (r.ok) err('RESET LINK SENT — CHECK YOUR INBOX');
        return r;
      }));

    pane.querySelector('#acsendcode').addEventListener('click', (e) => {
      const phone = val('#acphone').replace(/\s+/g, '');
      if (!/^\+\d{8,15}$/.test(phone)) {
        err('Use the full number with country code, e.g. +2348012345678');
        return;
      }
      this.s.phoneHint = phone; this.persist();
      withBusy(e.currentTarget, async () => {
        const r = await Account.startPhone(phone);
        if (r.ok) {
          pane.querySelector('#accode').hidden = false;
          pane.querySelector('#acverify').hidden = false;
          e.currentTarget.textContent = 'RESEND CODE';
          err('CODE SENT — CHECK YOUR SMS');
        }
        return r;
      });
    });

    pane.querySelector('#acverify').addEventListener('click', (e) =>
      withBusy(e.currentTarget, async () => {
        const code = val('#accode');
        if (!code) return { ok: false, error: 'Enter the SMS code' };
        return Account.confirmPhone(code);
      }));
  }

  _renderLoadout() {
    const pane = this.main.querySelector('[data-pane="loadout"]');
    const D = this.defs;
    const maxDmg = Math.max(...D.map((d) => d.damage));
    const rpm = (d) => Math.round(60 / d.cooldown);
    const maxRpm = Math.max(...D.map(rpm));
    const maxMag = Math.max(...D.map((d) => d.magSize));
    const draw = () => {
      const d = D[this.sel];
      const bar = (label, v, max, txt) =>
        `<div class="st">${label}<i><u style="width:${Math.max(6, (v / max) * 100)}%"></u></i><span>${txt}</span></div>`;
      pane.innerHTML = `
        <h3 class="mm-h">PRIMARY WEAPON</h3>
        <div class="lo">
          <div class="lo-list">${D.map((w, i) => `
            <button class="lo-card ${i === this.sel ? 'on' : ''}" data-i="${i}">
              <div class="n">${w.name}</div>
              <div class="s">${w.auto ? 'AUTO' : w.bolt ? 'BOLT' : 'SEMI'} &middot; MAG ${w.magSize}</div>
            </button>`).join('')}</div>
          <div class="lo-det">
            <h4>${d.name}</h4>
            ${bar('DAMAGE', d.damage, maxDmg, d.damage)}
            ${bar('RATE', rpm(d), maxRpm, rpm(d))}
            ${bar('MAGAZINE', d.magSize, maxMag, d.magSize)}
            ${bar('RESERVE', d.reserve, 210, d.reserve)}
            <button class="lo-btn ${this.sel === this.s.weapon ? 'done' : ''}" id="loeq">${this.sel === this.s.weapon ? 'EQUIPPED' : 'EQUIP'}</button>
          </div>
        </div>`;
      pane.querySelectorAll('.lo-card').forEach((c) =>
        c.addEventListener('click', () => { this.sel = +c.dataset.i; draw(); }));
      pane.querySelector('#loeq').addEventListener('click', () => {
        this.s.weapon = this.sel; this.persist(); this.refresh(); draw();
      });
    };
    draw();
  }

  /** graphics + sound rows (used by both the main menu and pause) */
  _renderSettings(host) {
    const Q = ['AUTO', 'LOW', 'MED', 'HIGH'];
    const draw = () => {
      host.innerHTML = `
        <h3 class="mm-h">SETTINGS</h3>
        <div class="row">CALLSIGN<input class="mm-name" maxlength="14" placeholder="OPERATOR" value="${escAttr(this.s.name || '')}"></div>
        <div class="row">GRAPHICS<div class="seg" data-k="q">${Q.map((q, i) => `<button data-v="${i}" class="${i === this.s.quality ? 'on' : ''}">${q}</button>`).join('')}</div></div>
        <div class="row">SOUND<div class="seg" data-k="s"><button data-v="1" class="${this.s.sound ? 'on' : ''}">ON</button><button data-v="0" class="${this.s.sound ? '' : 'on'}">OFF</button></div></div>`;
      host.querySelectorAll('.mm-name').forEach((inp) => inp.addEventListener('input', () => {
        this.s.name = inp.value.toUpperCase().replace(/[^A-Z0-9 _-]/g, '').trim();
        this.persist();
        this.hud.onNameChange && this.hud.onNameChange(this.s.name);
      }));
      host.querySelectorAll('[data-k="q"] button').forEach((b) => b.addEventListener('click', () => {
        this.s.quality = +b.dataset.v; this.persist(); this.hud.setQuality(this.s.quality); redrawAll();
      }));
      host.querySelectorAll('[data-k="s"] button').forEach((b) => b.addEventListener('click', () => {
        this.s.sound = b.dataset.v === '1'; this.persist();
        this.hud.onSound && this.hud.onSound(this.s.sound); redrawAll();
      }));
    };
    (this._setHosts ||= []).push(draw);
    const redrawAll = () => this._setHosts.forEach((f) => f());
    draw();
  }

  /* ------------------------------------------------------------ pause */
  _buildPause() {
    const o = this.hud.el.pause;
    o.classList.add('pmov');
    o.innerHTML = `
      <div class="pm">
        <div class="pm-box">
          <div class="pm-col">
            <h2 class="pm-title">PAUSED</h2>
            <div class="pm-sub">OUTBREAK &middot; SECTOR 7</div>
            <div class="pm-run"><div>KILLS<b id="pmk">0</b></div><div>SURVIVED<b id="pmt">0:00</b></div></div>
            <button class="pm-btn main" id="resumebtn">RESUME</button>
            <button class="pm-btn" id="pmrestart">RESTART RUN</button>
            <button class="pm-btn" id="pmset">SETTINGS</button>
            <button class="pm-btn" id="pmmenu">MAIN MENU</button>
          </div>
          <div class="pm-col" id="pmright">
            <h3 class="mm-h">CONTROLS</h3>
            <div class="mm-keys" id="pmkeys"></div>
            <div class="pm-set" id="pmsettings" hidden></div>
          </div>
        </div>
      </div>`;
    this.pause = o;
    this._renderSettings(o.querySelector('#pmsettings'));
    o.querySelector('#pmset').addEventListener('click', () => {
      const st = o.querySelector('#pmsettings');
      st.hidden = !st.hidden;
      o.querySelector('#pmkeys').previousElementSibling.hidden = !st.hidden;
      o.querySelector('#pmkeys').hidden = !st.hidden;
    });
    o.querySelector('#resumebtn').addEventListener('click', () => this.hud.resumeFromPause());
    o.querySelector('#pmrestart').addEventListener('click', () => this.hud.restartFromPause());
    o.querySelector('#pmmenu').addEventListener('click', () => {
      // soft return: reset the run and show the main menu without a page reload
      this.hud.onMainMenu && this.hud.onMainMenu();
    });
  }

  showPause(kills, seconds) {
    this.pause.querySelector('#pmk').textContent = kills;
    this.pause.querySelector('#pmt').textContent = fmtTime(seconds);
    this.pause.querySelector('#pmkeys').innerHTML = controlRows(this.hud.isTouch);
  }

  recordRun(kills, seconds) {
    const newBestKills = kills > this.s.bestKills;
    const newBestTime = seconds > this.s.bestTime;
    if (newBestKills) this.s.bestKills = kills;
    if (newBestTime) this.s.bestTime = seconds;
    this.persist(); this.refresh();
    return { newBestKills, newBestTime };
  }
}
