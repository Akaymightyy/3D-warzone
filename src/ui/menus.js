/**
 * Main menu + pause menu (DOM). Look: dark teal tactical UI with orange accents.
 * Owns no game state: it calls back into the HUD (onStart, onResume, onRedeploy,
 * onLoadoutPick, onSound, setQuality).
 */
import './menus.css';
import { CONFIG } from '../config.js';
import { MISSIONS } from '../missions/missions.js';

const LS = 'wz_menu_v1';
const load = () => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; } };
const save = (o) => { try { localStorage.setItem(LS, JSON.stringify(o)); } catch { /* private mode */ } };

const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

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
    this._buildMain();
    this._buildPause();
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
  }

  refresh() {
    this.main.querySelector('#mmeq').textContent = this.defs[this.s.weapon].name;
    this.main.querySelector('#mmbk').textContent = this.s.bestKills;
    this.main.querySelector('#mmbt').textContent = fmtTime(this.s.bestTime);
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
        <div class="row">GRAPHICS<div class="seg" data-k="q">${Q.map((q, i) => `<button data-v="${i}" class="${i === this.s.quality ? 'on' : ''}">${q}</button>`).join('')}</div></div>
        <div class="row">SOUND<div class="seg" data-k="s"><button data-v="1" class="${this.s.sound ? 'on' : ''}">ON</button><button data-v="0" class="${this.s.sound ? '' : 'on'}">OFF</button></div></div>`;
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
