/**
 * Main menu + pause menu (DOM). Look: dark teal tactical UI with orange accents.
 * Owns no game state: it calls back into the HUD (onStart, onResume, onRedeploy,
 * onLoadoutPick, onSound, setQuality).
 */
import './menus.css';
import { CONFIG, applyWeaponUpgrades, UPGRADE_MAX, UPGRADE_COSTS } from '../config.js';
import { MISSIONS } from '../missions/missions.js';
import { ZONES } from '../world/zones.js';
import * as Account from '../backend/auth.js';
import { checkAdmin } from '../backend/save.js';
import './home.css';
import { openControlEditor } from './controls-editor.js';
import { OPERATORS, loadOpState, createOpView, OP_EVENT } from './opview.js';

const LS = 'wz_menu_v1';
const load = () => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; } };
const save = (o) => { try { localStorage.setItem(LS, JSON.stringify(o)); } catch { /* private mode */ } };

const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const escAttr = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Daily challenge defs — progress reads real profile bests, resets daily. */
const CHALLENGES = [
  { id: 'k5', text: '5 KILLS IN ONE RUN', max: 5, reward: 150,
    cur: (s) => s.bestKills || 0, fmt: (v) => String(Math.floor(v)) },
  { id: 'm2', text: 'SURVIVE 2:00', max: 120, reward: 200,
    cur: (s) => s.bestTime || 0, fmt: (v) => fmtTime(v) },
  { id: 'op1', text: 'CLEAR AN OPERATION', max: 1, reward: 300,
    cur: (s) => (s.missionsDone || []).length, fmt: (v) => String(Math.floor(v)) }
];

/** clear "button -> what it does" rows, shared by main + pause menu */
export function controlRows(touch) {
  const rows = touch ? [
    ['L STICK', 'Move'], ['RIGHT SIDE', 'Look'], ['FIRE', 'Shoot'],
    ['AIM', 'Zoom / scope'], ['R', 'Reload'], ['LOCK', 'Lock on zombie'],
    ['SWAP', 'Switch weapon'], ['USE', 'Truck in / out'], ['NADE', 'Throw grenade (hold = switch frag / smoke / fire)']
  ] : [
    ['WASD', 'Move'], ['MOUSE', 'Look'], ['LMB / RMB', 'Fire / Aim'], ['R', 'Reload'],
    ['Q', 'Lock on zombie'], ['1-4', 'Weapons'], ['E', 'Truck in / out'],
    ['SHIFT', 'RUN on/off'], ['T', 'Energy shield ON/OFF'],
    ['CTRL', 'Crouch'], ['C', 'Slide'], ['SPACE', 'Jump'],
    ['H', 'Medkit'], ['G', 'Throw grenade'], ['Y', 'Switch frag / smoke / incendiary'],
    // Xbox / standard gamepad (src/player/gamepad.js)
    ['PAD STICKS', 'L move · R look'], ['PAD RT / LT', 'Fire / Aim'], ['PAD A / B', 'Jump / Crouch'],
    ['PAD X / Y', 'Reload / Swap gun'], ['PAD LB / RB', 'Lock on / Grenade'],
    ['PAD L3 / R3', 'Sprint / Knife'], ['PAD D-UP', 'Truck in / out'], ['PAD START', 'Pause']
  ];
  return rows.map(([k, v]) => `<div class="kr"><b>${k}</b><span>${v}</span></div>`).join('');
}

export class Menus {
  constructor(hud) {
    this.hud = hud;
    this.s = Object.assign({
      weapon: 0, sound: true, quality: 0, bestKills: 0, bestTime: 0,
      zone: 'sector-7',   // item 7: last selected deploy zone (persisted)
      gamemode: 'zombie', // 'zombie' | 'soldier' — mode select screen choice
      cdiff: 'regular',   // soldier combat difficulty: recruit|regular|veteran|elite
      lifeKills: 0, chal: null, bp: { claimed: [] }
    }, load());
    // gun store: which weapons this operator owns (indices into CONFIG.weapons).
    // Old saves keep every gun up to the one equipped (RPG included if that was
    // the loadout); fresh operators start with the bolt-action only.
    if (!Array.isArray(this.s.guns)) {
      this.s.guns = [0, 1, 2, 3].slice(0, Math.max(1, (this.s.weapon || 0) + 1));
    }
    if (!this.s.upg || typeof this.s.upg !== 'object') this.s.upg = {};
    this.defs = CONFIG.weapons;
    applyWeaponUpgrades(this.defs, this.s.upg);   // bought upgrades apply everywhere at once
    // the world builds for the zone main.js resolved (saved choice or ?zone=
    // URL override) — the menu must agree with the map that actually loaded
    if (window.__loadedZone && ZONES.some((z) => z.id === window.__loadedZone)) {
      this.s.zone = window.__loadedZone;
      save(this.s);
    }
    this.sel = Math.min(this.s.weapon, this.defs.length - 1);
    this.fetchRanks = null;          // injected by main.js when cloud is up
    this.addCredits = null;          // injected by main.js: (n) => supplies.earn(n)
    this.spendCredits = null;        // injected by main.js: (n) => supplies.spend(n)
    this.gunChanged = null;          // injected by main.js: refresh held weapon after a purchase
    this._buildMain();
    this._buildPause();
    this._renderChal();
    Account.onAccount((a) => {
      this._renderAccount(); this._renderWho();
      // admin = the admins/{uid} document exists (same rule the dashboard uses)
      this.isAdmin = false;
      if (a.signedIn && !a.isGuest) {
        const uid = a.uid;
        checkAdmin().then((ok) => {
          if (ok && Account.currentAccount().uid === uid) { this.isAdmin = true; this._renderAccount(); this.main?.querySelectorAll('.mm-admindash').forEach((b) => { b.hidden = false; }); }
        });
      }
    });   // live account state
  }

  persist() {
    queueMicrotask(() => this._renderWho()); save(this.s); }

  /* ------------------------------------------------------------- main */
  _buildMain() {
    const o = this.hud.el.start;
    o.classList.add('mmov');
    o.innerHTML = `
      <div class="mm hm">
        <div class="mm-bg"></div>
        <div class="mm-smoke s1"></div><div class="mm-smoke s2"></div>
        <div class="mm-embers"><i></i><i></i><i></i><i></i><i></i><i></i></div>
        <div class="mm-vig"></div>

        <header class="hm-top">
          <nav class="hm-tabs">
            <button class="on" data-home><svg class="ic" viewBox="0 0 14 14" aria-hidden="true"><path d="M4.5 3 L11 7 L4.5 11 Z"/></svg>PLAY</button>
            <button data-tab="loadout"><svg class="ic" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="3.6"/><path d="M7 1.6v2.4M7 10v2.4M1.6 7h2.4M10 7h2.4"/></svg>WEAPONS</button>
            <button data-proxy="OPERATORS"><svg class="ic" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="4.2" r="2.5"/><path d="M2.2 12.6c0-2.9 2.1-4.4 4.8-4.4s4.8 1.5 4.8 4.4"/></svg>OPERATORS</button>
            <button data-tab="battlepass"><svg class="ic" viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1.6 L8.7 5 L12.4 5.5 L9.7 8.1 L10.3 11.8 L7 10.1 L3.7 11.8 L4.3 8.1 L1.6 5.5 L5.3 5 Z"/></svg>BATTLE PASS</button>
            <button data-tab="barracks"><svg class="ic" viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1.6 L11.8 3.4 V7 c0 2.9-2.1 4.6-4.8 5.9 C4.3 11.6 2.2 9.9 2.2 7 V3.4 Z"/></svg>BARRACKS</button>
            <button data-proxy="ARMOURY"><svg class="ic" viewBox="0 0 14 14" aria-hidden="true"><rect x="2.2" y="4.2" width="9.6" height="7.8"/><path d="M2.2 7.4 h9.6 M5.8 4.2 v3.2"/></svg>STORE</button>
          </nav>
          <div class="hm-cur">
            <span class="hm-chip hm-lv" title="Rank"><em id="hmlv">LV 1</em><span class="xpb"><i id="hmxp"></i></span></span>
            <span class="hm-chip"><i class="coin"></i><b id="hmcred">0</b></span>
            <button class="hm-gear" data-tab="settings" aria-label="Settings">&#9881;</button>
          </div>
        </header>

        <div class="hm-hero"><canvas id="hmcv"></canvas><div class="hm-msg" id="hmmsg"></div></div>
        <div class="hm-who"><b id="hmop">RECRUIT</b><span id="hmtag">STANDARD ISSUE</span><span id="hmid" class="hm-id"></span></div>

        <aside class="hm-left">
          <div class="hm-quick">
            <div class="hm-qt"><b>QUICK PLAY</b><span id="mmsub">Free roam &middot; endless waves</span></div>
            <div class="hm-modes">
              <button class="hm-mchip on" data-modesel="zombie"><b>ZOMBIE MODE</b><span>Waves &middot; survive</span></button>
              <button class="hm-mchip" data-modesel="soldier"><b>SOLDIER COMBAT</b><span>Squads &middot; firefights</span></button>
            </div>
            <div class="hm-qbar">
              <button id="deploybtn" class="hm-play"><i>&#9654;</i> PLAY</button>
              <button class="hm-filter" data-tab="loadout"><i>&#9881;</i> LOADOUT</button>
            </div>
          </div>
          <button class="hm-card" data-tab="campaign"><b>CAMPAIGN</b><span>Operations by zone</span></button>
          <button class="hm-card" data-tab="modes"><b>GAME MODE</b><span id="mmmode">ZOMBIE MODE</span></button>
          <button class="hm-card" data-tab="loadout"><b>PRIMARY</b><span id="mmeq">&mdash;</span></button>
          <button class="hm-card" data-tab="zones"><b>DEPLOY ZONE</b><span id="mmzone">&mdash;</span></button>
          <button class="hm-card" data-tab="ranks"><b>ZONE RANKS</b><span>Global leaderboard</span></button>
          <button class="hm-card" data-tab="howto"><b>HOW TO PLAY</b><span>Controls &amp; tips</span></button>
        </aside>

        <aside class="hm-right">
          <div class="hm-box" id="hmchal"></div>
          <div class="hm-box hm-motd">
            <h4>MESSAGE OF THE DAY</h4>
            <p>The outbreak has taken Sector 7. Clear waves, rescue survivors and earn credits to unlock new operators.</p>
          </div>
        </aside>

        <nav class="mm-links" hidden>
          <button data-tab="account">ACCOUNT</button>
          <button data-tab="ranks">RANKS</button>
          <button data-tab="settings">SETTINGS</button>
          <button data-tab="howto">HOW TO PLAY</button>
          <button data-tab="credits">CREDITS</button>
        </nav>

        <section class="mm-sheet" hidden>
          <button class="mm-close" aria-label="Close">&times;</button>
          <div class="mm-panel" data-pane="howto" hidden>
            <h3 class="mm-h">HOW TO PLAY</h3>
            <p class="mm-p">The outbreak has taken the city. Loot ammo and medkits, survive each wave, find the truck.</p>
            <div class="hints" id="hints"></div>
          </div>
          <div class="mm-panel" data-pane="campaign" hidden></div>
          <div class="mm-panel" data-pane="modes" hidden></div>
          <div class="mm-panel" data-pane="battlepass" hidden></div>
          <div class="mm-panel" data-pane="barracks" hidden>
            <h3 class="mm-h">BARRACKS</h3>
            <div class="hm-grid">
              <button class="lo-card" data-tab="account"><div class="n">ACCOUNT</div><div class="s">Sign in &middot; cloud saves</div></button>
              <button class="lo-card" data-tab="ranks"><div class="n">ZONE RANKS</div><div class="s">Leaderboard</div></button>
              <button class="lo-card" data-tab="settings"><div class="n">SETTINGS</div><div class="s">Graphics &middot; sound</div></button>
              <button class="lo-card" data-tab="howto"><div class="n">HOW TO PLAY</div><div class="s">Controls</div></button>
              <button class="lo-card" data-tab="credits"><div class="n">CREDITS</div><div class="s">Models &amp; sounds</div></button>
            </div>
          </div>
          <div class="mm-panel" data-pane="loadout" hidden></div>
          <div class="mm-panel" data-pane="zones" hidden></div>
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
    o.querySelector('[data-home]').addEventListener('click', () => this._tab(null));
    // STORE / OPERATORS live in modules that add their own hidden link — proxy to it
    o.querySelectorAll('[data-proxy]').forEach((b) => b.addEventListener('click', () => {
      const t = b.dataset.proxy;
      [...o.querySelectorAll('.mm-links button')].find((x) => x.textContent === t)?.click();
    }));
    this._startHero();
    this._renderLoadout();
    this._renderCampaign();
    this._renderSettings(o.querySelector('[data-pane="settings"]'));
    // mode chips on the home screen (quick mode switching without the pane)
    o.querySelectorAll('[data-modesel]').forEach((b) =>
      b.addEventListener('click', () => {
        this.s.gamemode = b.dataset.modesel;
        this.persist(); this._paintMode();
        this.hud.notify?.(`${this.s.gamemode === 'soldier' ? 'SOLDIER COMBAT' : 'ZOMBIE MODE'} SELECTED`);
      }));
    this.refresh();
  }

  /* ------------------------------------------------------- game modes */
  /** paint every mode indicator on the home screen from s.gamemode */
  _paintMode() {
    const sol = this.s.gamemode === 'soldier';
    this.main.querySelectorAll('[data-modesel]').forEach((b) =>
      b.classList.toggle('on', b.dataset.modesel === this.s.gamemode));
    const sub = this.main.querySelector('#mmsub');
    if (sub) sub.textContent = sol ? 'Enemy squads · tactical firefights' : 'Free roam · endless waves';
    const chip = this.main.querySelector('#mmmode');
    if (chip) chip.textContent = sol ? 'SOLDIER COMBAT' : 'ZOMBIE MODE';
  }

  /** GAME MODE pane: the two experiences + soldier-combat difficulty */
  _renderModes() {
    const pane = this.main.querySelector('[data-pane="modes"]');
    if (!pane) return;
    const sol = this.s.gamemode === 'soldier';
    const DIFFS = [
      ['recruit', 'RECRUIT', 'Small squads, shaky aim. Learn the fight.'],
      ['regular', 'REGULAR', 'Standard army squads. Cover, suppress, flank.'],
      ['veteran', 'VETERAN', 'Sharp shooters, aggressive flanks, more armour.'],
      ['elite', 'ELITE', 'Commander squads. No mercy, no mistakes.']
    ];
    pane.innerHTML = `
      <h3 class="mm-h">GAME MODE</h3>
      <p class="mm-p">Two separate warzone experiences. Your soldier, loadout and zone stay the same — the battlefield changes.</p>
      <div class="md-grid">
        <button class="md-card ${!sol ? 'on' : ''}" data-md="zombie">
          <b>ZOMBIE MODE</b>
          <span class="md-tag">SURVIVAL HORROR</span>
          <p>Endless undead waves, hordes, the Black Dragon. Free roam, campaign operations, trucks and squadmates.</p>
          <i>${!sol ? '&#10003; SELECTED' : 'SELECT'}</i>
        </button>
        <button class="md-card ${sol ? 'on' : ''}" data-md="soldier">
          <b>SOLDIER COMBAT</b>
          <span class="md-tag">TACTICAL FPS</span>
          <p>Enemy military squads with real training: cover, suppression, flanks, reloads. Elimination and survival objectives.</p>
          <i>${sol ? '&#10003; SELECTED' : 'SELECT'}</i>
        </button>
      </div>
      <h4 class="mp-sub">SOLDIER COMBAT DIFFICULTY</h4>
      <div class="md-diffs">${DIFFS.map(([id, name, desc]) => `
        <button class="md-diff ${this.s.cdiff === id ? 'on' : ''}" data-cdiff="${id}">
          <b>${name}</b><span>${desc}</span>
        </button>`).join('')}</div>
      <button class="lo-btn main" id="md-deploy">&#9654; DEPLOY INTO ${sol ? 'SOLDIER COMBAT' : 'ZOMBIE MODE'}</button>`;
    pane.querySelectorAll('[data-md]').forEach((b) =>
      b.addEventListener('click', () => {
        this.s.gamemode = b.dataset.md;
        this.persist(); this._paintMode(); this._renderModes();
      }));
    pane.querySelectorAll('[data-cdiff]').forEach((b) =>
      b.addEventListener('click', () => {
        this.s.cdiff = b.dataset.cdiff;
        this.persist(); this._renderModes();
      }));
    pane.querySelector('#md-deploy').addEventListener('click', () => {
      this._tab(null);
      this.hud.deploy?.();
    });
  }

  /** zone select pane (item 7): preview card per zone, saved last choice. */
  _renderZones() {
    const pane = this.main.querySelector('[data-pane="zones"]');
    if (!pane) return;
    pane.innerHTML = `
      <h3 class="mm-h">DEPLOY ZONE</h3>
      <p class="mm-p">Pick where you drop. Progress and ranks are kept per zone; your choice is saved on this device and on your account.</p>
      <div class="zn-grid">${ZONES.map((z) => {
        const active = this.s.zone === z.id && z.ready;
        const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
        return `
        <div class="zn-card ${active ? 'on' : ''} ${z.ready ? '' : 'locked'}">
          <div class="zn-img"><img src="${z.img}" alt="${esc(z.short)}" loading="lazy"></div>
          <div class="zn-body">
            <b>${esc(z.name)}</b>
            <span class="zn-tag">${esc(z.tag)}</span>
            <p>${esc(z.desc)}</p>
            <div class="zn-best">
              <i>BEST HERE</i>
              <span>${this.s.zoneBest?.[z.id]?.kills || 0} KILLS &middot; WAVE ${this.s.zoneBest?.[z.id]?.wave || 0}</span>
            </div>
            ${z.ready
              ? `<button class="zn-sel" data-zid="${z.id}" ${active ? 'disabled' : ''}>${active ? '&#10003; ACTIVE ZONE' : 'SELECT ZONE'}</button>`
              : `<button class="zn-sel" disabled>RECON PENDING</button>`}
          </div>
        </div>`;
      }).join('')}</div>`;
    pane.querySelectorAll('[data-zid]').forEach((b) =>
      b.addEventListener('click', () => {
        const z = ZONES.find((x) => x.id === b.dataset.zid);
        if (!z || !z.ready) return;
        this.s.zone = z.id;
        this.persist();
        // the world (map, fog, spawns) is built once at boot -> reload so the picked zone is the one you play
        if (window.__loadedZone && window.__loadedZone !== z.id) {
          pane.innerHTML = `<p class="mm-p" style="padding:24px">LOADING ${z.short || z.id}…</p>`;
          setTimeout(() => location.reload(), 150);
          return;
        }
        this._renderZones();
        this.refresh();
      }));
  }

  /** campaign pane: live missions deploy, locked ones wait for content.
    * Zone-aware: only the deployed zone's operations show. */
  _renderCampaign() {
    const pane = this.main.querySelector('[data-pane="campaign"]');
    const done = new Set(this.s.missionsDone || []);
    const zoneId = this.s.zone || 'sector-7';
    const zshort = (ZONES.find((z) => z.id === zoneId) || ZONES[0]).short;
    const list = MISSIONS.filter((m) => !m.zone || m.zone === zoneId);
    const playable = list.filter((m) => !m.locked && m.objectives.length);
    const cleared = playable.length > 0 && playable.every((m) => done.has(m.id));
    pane.innerHTML = `
      <h3 class="mm-h">CAMPAIGN &middot; ${zshort}</h3>
      ${cleared ? `<div class="cmp-clear">&#9733; CAMPAIGN CLEARED — ${zshort} SECURED &nbsp;&middot;&nbsp; +500 BONUS &#10003;</div>` : ''}
      <p class="mm-p">${cleared
        ? 'All operations complete here. Free roam continues under endless waves — or replay any operation.'
        : 'Pick an operation. Rewards land in your Warzone Credits.'}</p>
      <div class="cmp">${list.map((m, i) => {
        const isDone = done.has(m.id);
        // sequential unlock: live content behind a completed previous mission
        const live = !m.locked && (i === 0 || done.has(list[i - 1].id));
        const tag = isDone ? 'COMPLETED &#10003;'
          : live ? 'DEPLOY &#9656;'
          : m.locked ? 'COMING SOON'
          : `FINISH ${list[i - 1].id.toUpperCase()} FIRST`;
        return `<button class="cmp-m ${live ? '' : 'locked'} ${isDone ? 'done' : ''}" data-mission="${m.id}" ${live ? '' : 'disabled'}>
          <b>${m.id.toUpperCase()}</b><span>${m.name}</span>
          <i>${tag}</i>
        </button>`;
      }).join('')}</div>`;
    pane.querySelectorAll('[data-mission]:not(.locked)').forEach((b) =>
      b.addEventListener('click', () => {
        this.hud.missionToStart = b.dataset.mission;
        this._tab(null);
        this.hud.deploy();   // same path as PLAY, so the menu closes and the mission is not frozen behind it
      }));
  }

  /** Missions manager reports a completed operation */
  markMissionDone(id) {
    this.s.missionsDone = [...new Set([...(this.s.missionsDone || []), id])];
    this.persist();
    this._renderCampaign();
  }

  /** gun store helpers — supplies.js (the ARMOURY pane) drives the wallet */
  gunOwned(i) { return (this.s.guns || [0]).includes(i); }

  unlockGun(i) {
    if (this.gunOwned(i)) return;
    this.s.guns = [...(this.s.guns || [0]), i];
    this.persist(); this.refresh();
    this._renderLoadout();
    this.gunChanged?.();
  }

  buyUpgrade(i, kind) {              // kind: 'dmg' | 'mag' — returns true on success
    const cur = this.s.upg[i] || (this.s.upg[i] = {});
    const lv = cur[kind] || 0;
    if (lv >= UPGRADE_MAX) return false;
    if (!this.spendCredits?.(UPGRADE_COSTS[lv])) return false;
    cur[kind] = lv + 1;
    applyWeaponUpgrades(this.defs, this.s.upg);
    this.persist();
    this._renderLoadout();
    return true;
  }

  upgradeCost(i, kind) { return UPGRADE_COSTS[(this.s.upg[i]?.[kind] || 0)]; }
  upgradeLevel(i, kind) { return this.s.upg[i]?.[kind] || 0; }

  /** big 3D operator in the middle of the home screen (equipped skin) */
  _startHero() {
    const o = this.main;
    const cv = o.querySelector('#hmcv');
    const msg = o.querySelector('#hmmsg');
    const view = createOpView(cv, msg, {
      spin: 0, sway: 0.35, cam: [0.9, 7.2, 0.8],
      pauseWhen: () => o.classList.contains('hidden') || o.querySelector('.mm').classList.contains('sheet-open')
    });
    const apply = () => {
      const st = loadOpState();
      const op = OPERATORS.find((x) => x.id === st.equipped) || OPERATORS[0];
      o.querySelector('#hmop').textContent = op.name;
      o.querySelector('#hmtag').textContent = op.tag;
      view.show(op, this.defs[this.s.weapon]);     // soldier holds the equipped primary
    };
    this._heroApply = apply;
    addEventListener(OP_EVENT, apply);
    apply();
  }

  setCredits(n) {
    const el = this.main?.querySelector('#hmcred');
    if (el) el.textContent = n;
  }

  _tab(name) {
    const map = { loadout: 'WEAPONS', operators: 'OPERATORS', battlepass: 'BATTLE PASS', barracks: 'BARRACKS', shop: 'STORE' };
    this.main.querySelectorAll('.hm-tabs button').forEach((b) => {
      b.classList.toggle('on', name ? b.textContent === map[name] : b.hasAttribute('data-home'));
    });
    this.main.querySelectorAll('.mm-panel').forEach((p) => { p.hidden = p.dataset.pane !== name; });
    this.main.querySelector('.mm-sheet').hidden = !name;
    this.main.querySelector('.mm').classList.toggle('sheet-open', !!name);
    if (!name) this._renderChal();     // back to PLAY: refresh challenge progress
    if (name === 'ranks') this._loadRanks();
    if (name === 'zones') this._renderZones();
    if (name === 'modes') this._renderModes();
    if (name === 'account') this._renderAccount();
    if (name === 'battlepass') this._renderBattlepass();
  }

  /* ---------------------------------------------- player level / rank */
  static RANKS = ['RECRUIT', 'PRIVATE', 'CORPORAL', 'SERGEANT', 'LIEUTENANT', 'CAPTAIN', 'MAJOR', 'COLONEL', 'GENERAL', 'LEGEND'];
  /** total xp needed to reach level L (L1 = 0) */
  static xpFor(L) { return Math.round(60 * Math.pow(L - 1, 1.6)); }
  static levelOf(xp) { let L = 1; while (L < 55 && xp >= Menus.xpFor(L + 1)) L++; return L; }
  static rankOf(L) { return Menus.RANKS[Math.min(9, Math.floor((L - 1) / 6))]; }
  /** grant XP; each level-up pays credits and shows a banner */
  addXp(n) {
    const before = Menus.levelOf(this.s.xp || 0);
    this.s.xp = (this.s.xp || 0) + Math.round(n);
    const after = Menus.levelOf(this.s.xp);
    this._paintLevel();
    if (after > before) {
      const gift = 100 * (after - before);
      this.addCredits?.(gift);
      this.hud?.notify?.(`RANK UP — LV ${after} ${Menus.rankOf(after)} · +${gift} CR`);
    }
  }
  _paintLevel() {
    const xp = this.s.xp || 0, L = Menus.levelOf(xp);
    const a = Menus.xpFor(L), b = Menus.xpFor(L + 1);
    const lv = this.main?.querySelector('#hmlv'), bar = this.main?.querySelector('#hmxp');
    if (lv) lv.textContent = `LV ${L} ${Menus.rankOf(L)}`;
    if (bar) bar.style.width = (L >= 55 ? 100 : Math.round(100 * (xp - a) / (b - a))) + '%';
  }

  refresh() {
    this._paintLevel();
    this._paintMode();
    this.main.querySelector('#mmeq').textContent = this.defs[this.s.weapon].name;
    if (this._heroGun !== this.s.weapon) { this._heroGun = this.s.weapon; this._heroApply?.(); }
    const zn = this.main.querySelector('#mmzone');
    if (zn) zn.textContent = (ZONES.find((z) => z.id === this.s.zone) || ZONES[0]).short;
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
    this.s.lifeKills = Math.max(this.s.lifeKills || 0, cloud.lifeKills || 0);
    this.s.xp = Math.max(this.s.xp || 0, cloud.xp || 0);
    // purchases follow the account: weapons owned on any device stay owned,
    // upgrade levels take the best of both devices
    const hadGuns = (this.s.guns || []).length;
    this.s.guns = [...new Set([...(this.s.guns || [0]), ...(cloud.guns || [])])];
    if (cloud.upg) {
      for (const [k, v] of Object.entries(cloud.upg)) {
        const cur = this.s.upg[k] || (this.s.upg[k] = {});
        cur.dmg = Math.max(cur.dmg || 0, v.dmg || 0);
        cur.mag = Math.max(cur.mag || 0, v.mag || 0);
      }
      applyWeaponUpgrades(this.defs, this.s.upg);
    }
    if ((this.s.guns || []).length !== hadGuns) this._renderLoadout();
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

    const real = acc.signedIn && !acc.isGuest;
    const profile = `
      <div class="ac-box">
        <h4 class="ac-sub">PROFILE &middot; ${real ? 'LOGGED IN' : 'GUEST (NOT LOGGED IN)'}</h4>
        ${acc.uid ? `<p class="mm-p">YOUR ID (needed for admin setup): <b id="acuid" style="user-select:all;word-break:break-all">${acc.uid}</b></p>
        <button class="ac-btn ghost" id="accopyuid">COPY ID</button>` : ''}
        ${this.isAdmin ? '<button class="ac-btn main mm-admindash">OPEN ADMIN DASHBOARD &rarr;</button>' : ''}
        <input class="ac-in" id="acname" maxlength="14" placeholder="OPERATOR" value="${escAttr(this.s.name || acc.name || '')}">
        <button class="ac-btn" id="acsavename">SAVE USERNAME</button>
      </div>`;
    const bindProfile = () => {
      pane.querySelector('#accopyuid')?.addEventListener('click', () => {
        navigator.clipboard?.writeText(acc.uid).then(() => err('ID COPIED'), () => err('Press and hold the ID to copy it'));
      });
      pane.querySelector('.mm-admindash')?.addEventListener('click', () => window.open('admin.html', '_blank', 'noopener'));
      const save = pane.querySelector('#acsavename');
      save?.addEventListener('click', async () => {
        const name = (pane.querySelector('#acname').value || '').toUpperCase().replace(/[^A-Z0-9 _-]/g, '').trim();
        if (name.length < 3) return err('Username needs at least 3 characters (A-Z, 0-9, space, _ or -)');
        save.disabled = true;
        this.s.name = name; this.persist();
        this.hud.onNameChange && this.hud.onNameChange(name);
        const r = await Account.updateName(name);
        save.disabled = false;
        err(r.ok ? 'USERNAME SAVED' : r.error);
      });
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
        ${profile}
        <p class="mm-p">Progress, bests and campaign completions are saved to this account and sync to any device you sign in from.</p>
        <button class="ac-btn" id="acsignout">SIGN OUT</button>
        <div class="ac-err" id="acerr" hidden></div>`;
      bindProfile();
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
      ${profile}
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

    bindProfile();
    const note = Account.takeAuthNote();
    if (note) setTimeout(() => err(note), 0);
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
      const owned = this.gunOwned(this.sel);
      const bar = (label, v, max, txt) =>
        `<div class="st">${label}<i><u style="width:${Math.max(6, (v / max) * 100)}%"></u></i><span>${txt}</span></div>`;
      const upgBtn = (kind, label) => {
        const lv = this.upgradeLevel(this.sel, kind);
        const maxed = lv >= UPGRADE_MAX;
        const cost = this.upgradeCost(this.sel, kind);
        return `<button class="lo-upg" data-upg="${kind}" ${maxed || !owned ? 'disabled' : ''}>
          ${label} LV ${lv}/${UPGRADE_MAX}${maxed ? ' &middot; MAX' : ` &middot; ${cost} CR`}</button>`;
      };
      pane.innerHTML = `
        <h3 class="mm-h">PRIMARY WEAPON</h3>
        <div class="lo">
          <div class="lo-list">${D.map((w, i) => {
            const own = this.gunOwned(i);
            return `
            <button class="lo-card ${i === this.sel ? 'on' : ''} ${own ? '' : 'locked'}" data-i="${i}">
              <div class="n">${w.name}</div>
              <div class="s">${own ? `${w.auto ? 'AUTO' : w.bolt ? 'BOLT' : w.projectile ? 'LAUNCHER' : 'SEMI'} &middot; MAG ${w.magSize}`
                : `LOCKED &middot; ${w.price} CR`}</div>
            </button>`;
          }).join('')}</div>
          <div class="lo-det">
            <h4>${d.name}</h4>
            ${bar('DAMAGE', d.damage, maxDmg, d.damage)}
            ${bar('RATE', rpm(d), maxRpm, rpm(d))}
            ${bar('MAGAZINE', d.magSize, maxMag, d.magSize)}
            ${bar('RESERVE', d.reserve, 210, d.reserve)}
            ${owned ? `
            <div class="lo-upgs">${upgBtn('dmg', 'DMG+')}${upgBtn('mag', 'MAG+')}</div>
            <button class="lo-btn ${this.sel === this.s.weapon ? 'done' : ''}" id="loeq"
              ${this.sel === this.s.weapon ? 'disabled' : ''}>${this.sel === this.s.weapon ? 'EQUIPPED' : 'EQUIP'}</button>`
            : `<button class="lo-btn buy" id="lobuy">${d.price} CREDITS &mdash; UNLOCK</button>
               <p class="s">Buy weapons and upgrades in the WEAPONS tab or the STORE.</p>`}
          </div>
        </div>`;
      pane.querySelectorAll('.lo-card').forEach((c) =>
        c.addEventListener('click', () => { this.sel = +c.dataset.i; draw(); }));
      pane.querySelector('#loeq')?.addEventListener('click', () => {
        this.s.weapon = this.sel; this.persist(); this.refresh(); draw();
      });
      pane.querySelector('#lobuy')?.addEventListener('click', (e) => {
        const btn = e.currentTarget;
        if (this.spendCredits?.(d.price)) {
          this.unlockGun(this.sel);
          this.hud.notify?.(`${d.name} UNLOCKED`);
          btn.disabled = true;
        } else {
          this.hud.notify?.('NOT ENOUGH CREDITS');
        }
        draw();
      });
      pane.querySelectorAll('[data-upg]').forEach((b) =>
        b.addEventListener('click', () => {
          if (this.buyUpgrade(this.sel, b.dataset.upg)) {
            this.hud.notify?.(`UPGRADE FITTED — ${this.defs[this.sel].name}`);
          } else this.hud.notify?.('NOT ENOUGH CREDITS');
          draw();
        }));
    };
    draw();
  }

  /** graphics + sound rows (used by both the main menu and pause) */
  _renderSettings(host) {
    const Q = ['AUTO', 'LOW', 'MED', 'HIGH'];
    const ADMIN_EMAIL = 'awwalabdul891@gmail.com';
    const draw = () => {
      const admin = this.isAdmin || Account.currentAccount().email === ADMIN_EMAIL;
      host.innerHTML = `
        <h3 class="mm-h">SETTINGS</h3>
        <div class="row">CALLSIGN<input class="mm-name" maxlength="14" placeholder="OPERATOR" value="${escAttr(this.s.name || '')}"></div>
        <div class="row">GRAPHICS<div class="seg" data-k="q">${Q.map((q, i) => `<button data-v="${i}" class="${i === this.s.quality ? 'on' : ''}">${q}</button>`).join('')}</div></div>
        <div class="row">SOUND<div class="seg" data-k="s"><button data-v="1" class="${this.s.sound ? 'on' : ''}">ON</button><button data-v="0" class="${this.s.sound ? '' : 'on'}">OFF</button></div></div>
        ${this.hud.isTouch ? '<button class="pm-btn mm-editctl">EDIT TOUCH CONTROLS</button>' : ''}
        ${admin ? '<button class="pm-btn mm-admindash">ADMIN DASHBOARD &rarr;</button>' : ''}`;
      host.querySelector('.mm-editctl')?.addEventListener('click', () => openControlEditor({ hide: [this.main, this.pause] }));
      const adm = host.querySelector('.mm-admindash');
      if (adm) adm.addEventListener('click', () => window.open('admin.html', '_blank', 'noopener'));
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
    Account.onAccount(() => redrawAll()); // ADMIN button appears/disappears on sign-in/out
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

  /** "NAME · LOGGED IN / GUEST" in the main menu header and pause menu */
  _renderWho() {
    const acc = Account.currentAccount();
    const text = `${this.s.name || acc.name || 'OPERATOR'} \u00b7 ${acc.signedIn && !acc.isGuest ? 'LOGGED IN' : 'GUEST'}`;
    this.main?.querySelectorAll('#hmid').forEach((e) => { e.textContent = text; });
    if (this.pause) {
      let w = this.pause.querySelector('.pm-who');
      if (!w) { w = document.createElement('div'); w.className = 'pm-who'; this.pause.prepend(w); }
      w.textContent = text;
    }
  }

  showPause(kills, seconds) {
    this._renderWho();
    this.pause.querySelector('#pmk').textContent = kills;
    this.pause.querySelector('#pmt').textContent = fmtTime(seconds);
    this.pause.querySelector('#pmkeys').innerHTML = controlRows(this.hud.isTouch);
  }

  recordRun(kills, seconds, zoneId = null) {
    const newBestKills = kills > this.s.bestKills;
    const newBestTime = seconds > this.s.bestTime;
    if (newBestKills) this.s.bestKills = kills;
    if (newBestTime) this.s.bestTime = seconds;
    // item 7: per-zone bests for the zone-select cards
    const zid = zoneId || this.s.zone || 'sector-7';
    this.s.zoneBest = this.s.zoneBest || {};
    const zb = this.s.zoneBest[zid] || { kills: 0, wave: 0 };
    if (kills > (zb.kills || 0)) zb.kills = kills;
    if ((this.hud?.game?.waveMgr?.wave || 0) > (zb.wave || 0)) zb.wave = this.hud?.game?.waveMgr?.wave || 0;
    this.s.zoneBest[zid] = zb;
    this.s.lifeKills = (this.s.lifeKills || 0) + kills;   // battle pass XP
    this.persist(); this.refresh();
    this._renderChal();
    return { newBestKills, newBestTime };
  }

  /* --------------------------------------------- daily challenges + BP */
  /** lifetime kills -> battle pass tier (10 kills per tier, T30 cap) */
  static bpTier(lifeKills) { return Math.min(30, 1 + Math.floor((lifeKills || 0) / 10)); }
  static bpReward(n) { return n % 10 === 0 ? 500 : n % 5 === 0 ? 250 : 100; }

  /** Right-column challenge box — real stats, resets daily, pays credits. */
  _renderChal() {
    const host = this.main?.querySelector('#hmchal');
    if (!host) return;
    const today = new Date().toISOString().slice(0, 10);
    if (this.s.chal?.day !== today) this.s.chal = { day: today, claimed: [] };
    const claimed = this.s.chal.claimed;
    const rows = CHALLENGES.map((c) => {
      const cur = Math.min(c.max, c.cur(this.s));
      const done = c.cur(this.s) >= c.max;
      const got = claimed.includes(c.id);
      const pct = Math.max(4, Math.min(100, (cur / c.max) * 100));
      return `<div class="ch ${done ? 'ok' : ''}">
        <div class="ch-t"><b>${c.text}</b><span>${c.fmt(cur)} / ${c.fmt(c.max)}</span>
          ${got ? '<i class="ch-done">&#10003; +' + c.reward + '</i>'
            : done ? `<button class="ch-claim" data-chal="${c.id}">+${c.reward}</button>`
            : `<i class="ch-rw">+${c.reward}</i>`}
        </div>
        <div class="ch-bar"><u style="width:${pct}%"></u></div>
      </div>`;
    }).join('');
    host.innerHTML = `<h4>DAILY CHALLENGES<span>RESETS DAILY</span></h4>${rows}`;
    host.querySelectorAll('.ch-claim').forEach((b) => b.addEventListener('click', () => {
      const c = CHALLENGES.find((x) => x.id === b.dataset.chal);
      if (!c || c.cur(this.s) < c.max || this.s.chal.claimed.includes(c.id)) return;
      this.s.chal.claimed.push(c.id);
      this.persist();
      this.addCredits?.(c.reward);
      this.hud.notify?.(`DAILY REWARD +${c.reward} CREDITS`);
      this._renderChal();
    }));
  }

  /** BATTLE PASS sheet — COD-style tier track, credits paid on claim. */
  _renderBattlepass() {
    const pane = this.main.querySelector('[data-pane="battlepass"]');
    if (!pane || pane.hidden) return;
    const tier = Menus.bpTier(this.s.lifeKills);
    const claimed = new Set(this.s.bp?.claimed || []);
    const toNext = tier >= 30 ? 0 : tier * 10 - (this.s.lifeKills || 0);
    const cards = [];
    for (let n = 1; n <= 30; n++) {
      const got = claimed.has(n);
      const ready = !got && tier >= n;
      const rw = Menus.bpReward(n);
      cards.push(`<button class="bp-card ${got ? 'got' : ''} ${ready ? 'ready' : ''}"
        data-tier="${n}" ${ready ? '' : 'disabled'}>
        <i>${n}</i>
        <b>${rw >= 500 ? 'CRATE' : 'CREDITS'}<u>+${rw}</u></b>
        <span>${got ? 'RECEIVED &#10003;' : ready ? 'CLAIM' : `TIER ${n}`}</span>
      </button>`);
    }
    pane.innerHTML = `
      <div class="bp-head">
        <div class="bp-title">BATTLE PASS<small>SEASON 1 &middot; THE OUTBREAK</small></div>
        <div class="bp-tier"><i>TIER<b>${tier}</b></i>
          <span>${tier >= 30 ? 'MAX TIER — LEGEND' : `NEXT TIER IN <b>${toNext}</b> KILLS`}</span></div>
      </div>
      <p class="mm-p">Every 10 kills in any run advance one tier. Claim credit rewards here and spend them in <b>ARMOURY</b> and <b>OPERATORS</b>.</p>
      <div class="bp-track" id="bptrack">${cards.join('')}</div>`;
    const track = pane.querySelector('#bptrack');
    const focus = track.querySelector('.bp-card.ready') || track.querySelectorAll('.bp-card')[tier - 1];
    if (focus) track.scrollLeft = focus.offsetLeft - track.clientWidth / 2 + focus.offsetWidth / 2;
    track.querySelectorAll('.bp-card.ready').forEach((b) => b.addEventListener('click', () => {
      const n = +b.dataset.tier;
      this.s.bp.claimed = [...new Set([...(this.s.bp?.claimed || []), n])];
      this.persist();
      this.addCredits?.(Menus.bpReward(n));
      this.hud.notify?.(`TIER ${n} REWARD +${Menus.bpReward(n)} CREDITS`);
      const x = track.scrollLeft;
      this._renderBattlepass();
      const t2 = pane.querySelector('#bptrack');
      if (t2) t2.scrollLeft = x;
    }));
  }
}
