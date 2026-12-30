/**
 * HUD: loading screen, deploy overlay, crosshair, hit marker, ammo,
 * health, zombie kill count, survival timer, weapon name, notifications,
 * damage vignette, death screen, mobile buttons (fire / aim / reload /
 * sprint / weapon switch / interact), quality selector.
 */
import { Menus, controlRows } from './menus.js';
import { installCodIcons, WEAPON_SVG, weaponKind, fireModeLabel } from './cod-icons.js';

export class HUD {
  constructor(root) {
    this.root = root;
    this.isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
    this.sprintToggle = false;
    installCodIcons();
    this._build();
  }

  _el(html) {
    const d = document.createElement('div');
    d.innerHTML = html.trim();
    return d.firstChild;
  }

  _build() {
    const el = (h) => this._el(h);
    this.el = {};

    // loading
    this.el.loading = el(`
      <div class="ov overlay" id="loading">
        <div class="loadbox">
          <div class="ltitle">OVERGROWN</div>
          <div class="lsub">Z O M B I E &nbsp; W A R Z O N E</div>
          <div class="bar"><div class="fill" id="loadfill"></div></div>
          <div class="lstatus" id="loadstatus">initializing renderer...</div>
        </div>
      </div>`);
    this.root.appendChild(this.el.loading);

    // start / deploy
    this.el.start = el(`<div class="ov overlay hidden" id="start"></div>`);
    this.root.appendChild(this.el.start);

    // pause
    this.el.pause = el(`<div class="ov overlay hidden" id="pause"></div>`);
    this.root.appendChild(this.el.pause);
    this.menus = new Menus(this);

    // death screen
    this.el.death = el(`
      <div class="ov overlay hidden" id="death">
        <div class="startbox">
          <div class="stitle small dead">K.I.A.</div>
          <div class="dstats" id="deathstats"></div>
          <div class="newrec hidden" id="newrec">NEW RECORD</div>
          <div class="deploy" id="redeploybtn">REDEPLOY</div>
          <div class="deploy ghost" id="deathshare">SHARE SCORE</div>
          <div class="deploy ghost" id="deathmenu">MAIN MENU</div>
        </div>
      </div>`);
    this.root.appendChild(this.el.death);
    this.el.death.querySelector('#deathshare').addEventListener('click', async () => {
      const text = this._shareText || '';
      try {
        if (navigator.share) await navigator.share({ title: 'OVERGROWN', text });
        else { await navigator.clipboard.writeText(text); this.el.death.querySelector('#deathshare').textContent = 'COPIED!'; }
      } catch (e) { /* cancelled */ }
    });

    // crosshair + hitmarker + survival stats
    this.el.hud = el(`
      <div class="hudlayer hidden" id="hud">
        <div class="crosshair">
          <span class="ch ch-u"></span><span class="ch ch-d"></span>
          <span class="ch ch-l"></span><span class="ch ch-r"></span>
          <span class="dot"></span>
        </div>
        <div class="scope" id="scope"><i></i></div>
        <div class="hitmarker"><span></span><span></span><span></span><span></span></div>
        <div class="compass" id="compass"><div class="cwin"><div class="cstrip" id="cstrip"></div></div><i class="cmark"></i><b class="chead" id="chead">0</b></div>
        <div class="ammo">
          <div class="aslot cur" id="aslotCur">
            <div class="wname" id="wname">7.62 BOLT-ACTION</div>
            <div class="wic" id="wicCur"></div>
            <div class="nums"><span class="mag" id="ammoMag">5</span><span class="res" id="ammoRes">/ 45</span></div>
          </div>
          <div class="aslot alt" id="aslotAlt" hidden>
            <div class="wic" id="wicAlt"></div>
            <div class="nums"><span class="mag" id="altMag">0</span><span class="res" id="altRes">/ 0</span></div>
          </div>
        </div>
        <div class="health">
          <div class="hlabel" id="hpNum">100</div>
          <div class="hstack">
            <div class="sbar" id="shieldbar"><div class="sfill" id="shieldfill"></div></div>
            <div class="abar" id="armorbar" hidden><div class="afill" id="armorfill"></div></div>
            <div class="hbar"><div class="hfill" id="hpFill"></div></div>
          </div>
          <div class="slbl" id="shieldlbl">SHIELD 100%</div>
          <div class="runchip" id="runchip" hidden>RUN</div>
        </div>
        <div class="lstack" id="lstack">
          <div class="stats">
            <div class="stat kills">KILLS <b id="killCount">0</b></div>
            <div class="stat timer" id="survTime">00:00</div>
          </div>
          <div class="killfeed" id="killfeed"></div>
        </div>
        <div class="vitals">SECTOR 7 &mdash; OUTBREAK DISTRICT</div>
        <div class="bossbar hidden" id="bossbar">
          <div class="bossname" id="bossname">BRUTE ALPHA</div>
          <div class="bosshp"><div class="bossfill" id="bossfill"></div></div>
        </div>
        <div class="notify" id="notify"></div>
        <div class="mbanner" id="mbanner"></div>
        <div class="mobj" id="mobj"></div>
        <div class="mmark" id="mmark"><i></i><span>OBJECTIVE</span></div>
        <div class="driveprompt hidden" id="driveprompt">PRESS <b>E</b> — DRIVE</div>
        <div class="driveprompt rescue hidden" id="rescueprompt">PRESS <b>E</b> — RESCUE SURVIVOR</div>
        <div class="vignette" id="vignette"></div>
        <button class="qbtn" id="qbtn">GFX: AUTO</button>
        <button class="qbtn pausebtn" id="pausebtn">II</button>
      </div>`);
    this.root.appendChild(this.el.hud);

    // co-op squad panel (multiplayer item 11)
    this.el.coop = el(`
      <div class="coop hidden" id="coop">
        <div class="coop-bar" id="coopbar" hidden>
          <b>ROOM <span id="coopcode"></span></b><span id="coopping"></span>
        </div>
        <div class="coop-squad" id="coopsquad"></div>
      </div>`);
    this.root.appendChild(this.el.coop);

    // mobile controls
    if (this.isTouch) {
      this.el.touch = el(`
        <div class="touchlayer hidden" id="touch">
          <div class="joybase rest" id="joybase"><div class="joystick" id="joystick"></div></div>
          <div class="btn fire" id="btnFire">FIRE</div>
          <div class="btn fire fire2" id="btnFire2">FIRE</div>
          <div class="btn aim" id="btnAim">AIM</div>
          <div class="btn cam" id="btnCam">CAM</div>
          <div class="btn lock" id="btnLock">LOCK</div>
          <div class="btn shieldbtn" id="btnShield">SHIELD</div>
          <div class="btn reload" id="btnReload">R</div>
          <div class="btn sprint" id="btnSprint">RUN</div>
          <div class="btn crouch" id="btnCrouch"><svg viewBox="0 0 48 48" width="38" height="38" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="20" cy="10" r="4"/><path d="M20 14v7"/><path d="M20 21l-7 5-1 9"/><path d="M20 21l9 3 8-2"/><path d="M12 35h14"/><path d="M20 14l-8 4"/></svg></div>
          <div class="btn weapon" id="btnWeapon">SWAP</div>
          <div class="btn jump" id="btnJump"><svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="23" cy="11" r="3.8"/><path d="M18.4 10Q23 3.800 27.600 10"/><path d="M23 15l1 12"/><path d="M23.500 18L16.500 10.500M23.500 18l7-7.500"/><path d="M24 27l6.500 4-3 7M24 27l-6 5 3 7"/><path d="M14 44h20M19 41.500h10" stroke-width="1.800" opacity=".7"/></svg></div>
          <div class="btn melee" id="btnMelee"><svg viewBox="0 0 48 48" width="42" height="42" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="13" cy="15" r="3.600"/><path d="M8.800 14Q13 8 17.200 14"/><path d="M14.500 19L23 30"/><path d="M23 30L40 33.500L44 31.500"/><path d="M23 30L30 25L31 35"/><path d="M17 22L27 24L36 19"/><path d="M26 22L41 15" stroke-width="2"/><path d="M5 40H45" stroke-width="1.800" stroke-dasharray="4 3" opacity=".8"/><path d="M3 24H9M2 30H7M4 35H8" stroke-width="1.800" opacity=".8"/></svg></div>
          <div class="btn interact" id="btnInteract">USE</div>
          <div class="btn drive hidden" id="btnDrive">DRIVE</div>
          <div class="btn rev hidden" id="btnRev">REV</div>
        </div>`);
      this.root.appendChild(this.el.touch);
    }

    this.loadfill = document.getElementById('loadfill');
    this.loadstatus = document.getElementById('loadstatus');
    this.ammoMag = document.getElementById('ammoMag');
    this.ammoRes = document.getElementById('ammoRes');
    this.wnameEl = document.getElementById('wname');
    this._compassBuild();
    const altSlot = document.getElementById('aslotAlt');
    if (altSlot) {
      const sw = (e) => { e.preventDefault(); e.stopPropagation(); this.onSwitch && this.onSwitch(); };
      altSlot.addEventListener('touchstart', sw, { passive: false });
      altSlot.addEventListener('mousedown', sw);
    }
    this.hpNum = document.getElementById('hpNum');
    this.hpFill = document.getElementById('hpFill');
    this.runChipEl = document.getElementById('runchip');
    this.armorBarEl = document.getElementById('armorbar');
    this.armorFillEl = document.getElementById('armorfill');
    this.shieldBarEl = document.getElementById('shieldbar');
    this.shieldFillEl = document.getElementById('shieldfill');
    this.shieldLblEl = document.getElementById('shieldlbl');
    this.killCountEl = document.getElementById('killCount');
    this.survTimeEl = document.getElementById('survTime');
    this.notifyEl = document.getElementById('notify');
    this.bannerEl = document.getElementById('mbanner');
    this.objEl = document.getElementById('mobj');
    this.markEl = document.getElementById('mmark');
    this.driveEl = document.getElementById('driveprompt');
    this.rescueEl = document.getElementById('rescueprompt');
    this.vignetteEl = document.getElementById('vignette');
    this.hitmarkerEl = this.el.hud.querySelector('.hitmarker');
    this.bossEl = document.getElementById('bossbar');
    this.bossNameEl = document.getElementById('bossname');
    this.bossFillEl = document.getElementById('bossfill');

    // hints text
    const hints = document.getElementById('hints');
    hints.innerHTML = controlRows(this.isTouch);

    // quality button
    const qbtn = document.getElementById('qbtn');
    this.qLevels = ['AUTO', 'LOW', 'MED', 'HIGH'];
    this.qIdx = 0;
    qbtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.qIdx = (this.qIdx + 1) % this.qLevels.length;
      qbtn.textContent = `GFX: ${this.qLevels[this.qIdx]}`;
      this.menus.s.quality = this.qIdx; this.menus.persist();
      this.onQuality && this.onQuality(this.qIdx);
    });

    this._bindStart();
    this._bindTouch();
    this._notifyTimer = null;
  }

  _bindStart() {
    const deploy = () => {
      this.el.start.classList.add('hidden');
      this.el.hud.classList.remove('hidden');
      if (this.el.touch) this.el.touch.classList.remove('hidden');
      if (this.menus.s.quality) this.setQuality(this.menus.s.quality);
      this.onLoadoutPick && this.onLoadoutPick(this.menus.s.weapon);
      this.onStart && this.onStart();
      this._deployFlash();              // "entering the match" loading curtain
      // best effort: fullscreen + landscape lock (not every browser allows it)
      if (this.isTouch) {
        document.documentElement.requestFullscreen?.()
          .then(() => screen.orientation?.lock?.('landscape'))
          .catch(() => {});
      }
    };
    this.deploy = deploy;              // co-op room "START MATCH" uses the same path
    const dbtn = document.getElementById('deploybtn');
    dbtn.addEventListener('click', deploy);
    dbtn.addEventListener('touchend', (e) => { e.preventDefault(); deploy(); }, { passive: false });
    document.getElementById('pausebtn').addEventListener('click', (e) => {
      e.stopPropagation();
      this.onPauseBtn && this.onPauseBtn();
    });
    document.getElementById('redeploybtn').addEventListener('click', () => {
      this.el.death.classList.add('hidden');
      this.el.hud.classList.remove('hidden');
      if (this.el.touch) this.el.touch.classList.remove('hidden');
      this.onRedeploy && this.onRedeploy();
    });
    document.getElementById('deathmenu').addEventListener('click', () => {
      this.el.death.classList.add('hidden');
      this.el.hud.classList.add('hidden');
      if (this.el.touch) this.el.touch.classList.add('hidden');
      this.onMainMenu && this.onMainMenu();
    });
  }

  /** brief "entering the match" curtain with the selected game mode */
  _deployFlash() {
    const mode = this.menus.s.gamemode === 'soldier' ? 'SOLDIER COMBAT' : 'ZOMBIE MODE';
    const ov = document.createElement('div');
    ov.className = 'deploypv';
    ov.innerHTML = `<b>DEPLOYING</b><i>${mode}</i><span>GOOD LUCK OUT THERE</span>`;
    document.body.appendChild(ov);
    setTimeout(() => ov.classList.add('out'), 850);
    setTimeout(() => ov.remove(), 1750);
  }

  _bindTouch() {
    if (!this.el.touch) return;
    const fire = document.getElementById('btnFire');
    const aim = document.getElementById('btnAim');
    const reload = document.getElementById('btnReload');
    const sprint = document.getElementById('btnSprint');
    const crouchB = document.getElementById('btnCrouch');
    const weapon = document.getElementById('btnWeapon');
    const jumpB = document.getElementById('btnJump');
    const meleeB = document.getElementById('btnMelee');
    const interact = document.getElementById('btnInteract');
    const lock = document.getElementById('btnLock');
    const shieldB = document.getElementById('btnShield');
    const drive = document.getElementById('btnDrive');
    const rev = document.getElementById('btnRev');

    if (shieldB) {
      const go = (e) => { e.preventDefault(); e.stopPropagation(); this.onShield?.(); };
      shieldB.addEventListener('touchstart', go, { passive: false });
      shieldB.addEventListener('mousedown', go);
    }
    const press = (node, down, up) => {
      node.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); down(); }, { passive: false });
      node.addEventListener('touchend', (e) => { e.preventDefault(); e.stopPropagation(); up && up(); }, { passive: false });
    };
    const fireDown = () => { this.onFireHeld && this.onFireHeld(true); this.onFire && this.onFire(); };
    const fireUp = () => this.onFireHeld && this.onFireHeld(false);
    press(fire, fireDown, fireUp);
    const fire2 = document.getElementById('btnFire2');
    if (fire2) press(fire2, fireDown, fireUp);   // CoD-style second FIRE button, left thumb
    press(document.getElementById('btnCam'), () => this.onCamToggle && this.onCamToggle());
    // AIM: tap to scope in / tap again to scope out (a sniper scope on a phone can't be a hold-button: the thumbs are busy looking + firing)
    this._aim = false;
    press(aim, () => { this._aim = !this._aim; this.setAimBtn(this._aim); this.onAds && this.onAds(this._aim); });
    press(reload, () => this.onReload && this.onReload());
    press(sprint, () => {
      this.sprintToggle = !this.sprintToggle;
      sprint.classList.toggle('active', this.sprintToggle);
    });
    press(weapon, () => this.onSwitch && this.onSwitch());
    press(jumpB, () => this.onJump && this.onJump());
    press(meleeB, () => this.onSlide && this.onSlide());
    press(crouchB, () => this.onCrouch && this.onCrouch());
    // USE is also a HOLD input (plant relay): useHeld tracks the finger
    press(interact, () => { this.useHeld = true; this.onInteract && this.onInteract(); }, () => { this.useHeld = false; });
    interact.addEventListener('touchcancel', () => { this.useHeld = false; });
    press(lock, () => this.onLock && this.onLock());
    // truck pedals: hold to keep the throttle on
    press(drive, () => { this.driveFwd = true; drive.classList.add('active'); },
                 () => { this.driveFwd = false; drive.classList.remove('active'); });
    press(rev,   () => { this.driveBack = true; rev.classList.add('active'); },
                 () => { this.driveBack = false; rev.classList.remove('active'); });
  }

  /** crouch button highlight (driven from controls.onCrouchChange) */
  setCrouchActive(on) {
    const n = document.getElementById('btnCrouch');
    if (n) n.classList.toggle('active', !!on);
  }

  /** swap the touch layout between on-foot and driving the truck */
  setDriveMode(on) {
    if (this.ammoMag) {
      if (on) {                       // roof gun feeds itself — show it in the ammo HUD
        this.ammoMag.textContent = '∞';
        this.ammoMag.classList.remove('low');
        this.ammoRes.textContent = '';
        this.setWeapon('ROOF GUN — TAP FIRE');
      } else if (this.onDriveHudOff) {
        this.onDriveHudOff();         // main.js restores the held weapon readout
      }
    }
    if (!this.el.touch) return;
    const set = (id, vis) => {
      const n = document.getElementById(id);
      if (n) n.classList.toggle('hidden', !vis);
    };
    set('btnDrive', on); set('btnRev', on);
    ['btnAim', 'btnReload', 'btnLock', 'btnShield', 'btnWeapon', 'btnSprint', 'btnJump', 'btnMelee', 'btnCrouch'].forEach((id) => set(id, !on));
    this.driveFwd = false; this.driveBack = false;
    document.getElementById('btnDrive').classList.remove('active');
    document.getElementById('btnRev').classList.remove('active');
  }

  setJoystick(joy) {
    if (!this.el.touch) return;
    const base = document.getElementById('joybase');
    const stick = document.getElementById('joystick');
    if (joy.active) {
      base.classList.remove('rest');
      base.style.left = `${joy.ox - 60}px`;
      base.style.top = `${joy.oy - 60}px`;
      base.style.opacity = '0.9';
      stick.style.transform = `translate(${joy.x * 34}px, ${joy.y * 34}px)`;
    } else {
      // always visible: park the stick bottom-left when not touched
      base.classList.add('rest');
      base.style.left = ''; base.style.top = ''; base.style.opacity = '';
      stick.style.transform = 'translate(0px, 0px)';
    }
  }

  showStart() {
    this.el.loading.classList.add('hidden');
    this.el.start.classList.remove('hidden');
  }

  setProgress(p, msg) {
    this.loadfill.style.width = `${Math.round(p * 100)}%`;
    if (msg) this.loadstatus.textContent = msg;
  }

  setAmmo(mag, res) {
    this.ammoMag.textContent = mag;
    this.ammoRes.textContent = `/ ${res}`;
    this.ammoMag.classList.toggle('low', mag === 0);
  }

  setWeapon(name) {
    this.wnameEl.textContent = name;
  }

  /* ---- CoD-style compass bar (top centre): degrees, N/E/S/W and 45-degree marks ---- */
  _compassBuild() {
    const strip = document.getElementById('cstrip');
    if (!strip) return;
    const PX = 3;                                   // px per degree
    const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    let h = '';
    for (let rep = 0; rep < 3; rep++) {
      for (let d = 0; d < 360; d += 15) {
        const x = (rep * 360 + d) * PX;
        const nm = names[d];
        h += `<span class="${nm ? 'big' : ''}" style="left:${x}px">${nm || d}</span>`;
      }
    }
    strip.innerHTML = h;
    this._cPX = PX;
    this._cHead = -999;
    this.chead = document.getElementById('chead');
    this.cstrip = strip;
    this.compassEl = document.getElementById('compass');
  }

  /** heading in degrees clockwise from north (-Z) */
  setHeading(deg) {
    if (!this.cstrip) return;
    deg = ((deg % 360) + 360) % 360;
    if (Math.abs(deg - this._cHead) < 0.4) return;
    this._cHead = deg;
    const half = (this.compassEl.clientWidth || 280) / 2;
    this.cstrip.style.transform = `translateX(${half - (360 + deg) * this._cPX}px)`;
    this.chead.textContent = Math.round(deg) % 360;
  }

  /** bottom weapon strip: current slot + the next owned weapon (tap it to swap) */
  syncLoadout(weapon, game) {
    if (!this.wicCur0) {
      this.wicCur0 = document.getElementById('wicCur');
      this.wicAlt0 = document.getElementById('wicAlt');
      this.altSlot0 = document.getElementById('aslotAlt');
      this.curSlot0 = document.getElementById('aslotCur');
      this.altMag0 = document.getElementById('altMag');
      this.altRes0 = document.getElementById('altRes');
    }
    if (!weapon || game.mode !== 'walk') return;
    const cur = weapon.def;
    const curKind = weaponKind(cur);
    if (this._kCur !== curKind) { this._kCur = curKind; this.wicCur0.innerHTML = WEAPON_SVG[curKind]; }
    const mode = fireModeLabel(cur);
    if (this.curSlot0.dataset.mode !== mode) this.curSlot0.dataset.mode = mode;
    // next owned weapon
    let alt = -1;
    const L = weapon.defs.length;
    for (let n = 1; n < L; n++) {
      const idx = (weapon.cur + n) % L;
      if (game.gunOwned?.(idx)) { alt = idx; break; }
    }
    if (alt < 0) { if (!this.altSlot0.hidden) this.altSlot0.hidden = true; return; }
    if (this.altSlot0.hidden) this.altSlot0.hidden = false;
    const ad = weapon.defs[alt];
    const ak = weaponKind(ad);
    if (this._kAlt !== ak) { this._kAlt = ak; this.wicAlt0.innerHTML = WEAPON_SVG[ak]; }
    const st = ad._st || {};
    const m = `${st.mag ?? ad.magSize ?? 0}`, r = `/ ${st.reserve ?? ad.reserve ?? 0}`;
    if (this.altMag0.textContent !== m) this.altMag0.textContent = m;
    if (this.altRes0.textContent !== r) this.altRes0.textContent = r;
  }

  setHealth(hp) {
    const v = Math.max(0, Math.round(hp));
    this.hpNum.textContent = v;
    this.hpFill.style.width = `${v}%`;
    this.hpFill.classList.toggle('critical', v <= 30);
    this.vignetteEl.classList.toggle('low', v > 0 && v <= 30);
  }

  /** kevlar vest — hidden while there is no armor on the operator */
  setArmor(v) {
    if (!this.armorBarEl) return;
    const a = Math.max(0, Math.min(100, Math.round(v)));
    this.armorBarEl.hidden = a <= 0;
    this.armorFillEl.style.width = `${a}%`;
  }

  /** ADVANCED ENERGY SHIELD indicator — blue energy bar + % readout.
   *  state: 'on' | 'regen' (animated recharge) | 'down' (depleted). */
  setShield(pct, state = 'on') {
    if (!this.shieldBarEl) return;
    const v = Math.max(0, Math.min(100, Math.round(pct)));
    this.shieldFillEl.style.width = `${v}%`;
    this.shieldBarEl.classList.toggle('down', state === 'down');
    this.shieldBarEl.classList.toggle('regen', state === 'regen');
    this.shieldBarEl.classList.toggle('off', state === 'off');
    this.shieldLblEl.classList.toggle('down', state === 'down');
    this.shieldLblEl.classList.toggle('regen', state === 'regen');
    this.shieldLblEl.classList.toggle('off', state === 'off');
    this._shieldBtnText(v, state);
    this.shieldLblEl.textContent =
      state === 'down' ? 'SHIELD DOWN' : state === 'regen' ? `RECHARGING ${v}%`
        : state === 'off' ? `SHIELD ${v}% · OFF [T]` : `SHIELD ${v}% · ON`;
  }

  /** touch SHIELD button lit while the barrier is ON */
  setShieldBtn(on) {
    document.getElementById('btnShield')?.classList.toggle('active', !!on);
  }
  _shieldBtnText(v, state) {
    const b = document.getElementById('btnShield');
    if (b) b.textContent = state === 'down' ? 'DOWN' : state === 'regen' ? `${v}%` : `${v}%`;   // the shield icon is the button's background
  }

  /** brief bright flash on the shield bar when a hit is absorbed */
  shieldFlash() {
    if (!this.shieldBarEl) return;
    this.shieldBarEl.classList.remove('flash');
    void this.shieldBarEl.offsetWidth;      // restart the animation
    this.shieldBarEl.classList.add('flash');
    clearTimeout(this._shieldFlashT);
    this._shieldFlashT = setTimeout(() => this.shieldBarEl.classList.remove('flash'), 200);
  }

  /** RUN indicator chip: armed (toggle on) or actively sprinting.
   *  ms = controls.moveState; hidden while neither. */
  setRun(ms) {
    if (!this.runChipEl || !ms) return;
    const on = !!(ms.runArmed || ms.sprinting);
    this.runChipEl.hidden = !on;
    this.runChipEl.classList.toggle('active', !!ms.sprinting);
  }

  setStats(kills, seconds) {
    this.killCountEl.textContent = kills;
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    this.survTimeEl.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  /** Co-op squad panel: [{name, hp, alive, self, host}] — null hides it. */
  setCoopSquad(list) {
    const box = this.el.coop;
    if (!box) return;
    if (!list || !list.length) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    box.querySelector('#coopsquad').innerHTML = list.map((p) => `
      <div class="coop-row ${p.alive ? '' : 'down'} ${p.self ? 'me' : ''}">
        <b>${p.name.slice(0, 12)}</b>
        <i><u style="width:${Math.max(0, Math.min(100, p.hp))}%"></u></i>
        <span>${p.kills != null ? p.kills + ' K' : (p.alive ? p.hp : 'DOWN')}${p.host ? ' · HOST' : ''}</span>
      </div>`).join('');
    const bar = box.querySelector('#coopbar');
    if (this._coopMeta) {
      bar.hidden = false;
      box.querySelector('#coopcode').textContent = this._coopMeta.code || '';
      box.querySelector('#coopping').textContent =
        this._coopMeta.ping != null ? `${this._coopMeta.ping} MS` : 'LIVE';
    } else bar.hidden = true;
  }

  /** Room chip above the squad panel (code + RTT estimate). */
  setCoopBar(meta) { this._coopMeta = meta; }

  /** current district label (vitals line) */
  setDistrict(name) {
    if (this._district === name) return;
    this._district = name;
    const v = this.el.hud.querySelector('.vitals');
    if (v) v.textContent = `${name} — OUTBREAK ZONE`;
  }

  /** CoD-style kill feed line: YOU [gun] ZOMBIE */
  feed(gun, victim = 'ZOMBIE') {
    const box = document.getElementById('killfeed'); if (!box) return;
    const r = document.createElement('div');
    r.innerHTML = `<b>YOU</b><i>${gun || ''}</i><span>${victim}</span>`;
    box.prepend(r);
    while (box.children.length > 4) box.lastChild.remove();
    setTimeout(() => r.remove(), 4500);
  }

  notify(text) {
    this.notifyEl.textContent = text;
    this.notifyEl.classList.add('show');
    clearTimeout(this._notifyTimer);
    this._notifyTimer = setTimeout(() => this.notifyEl.classList.remove('show'), 1600);
  }

  /** cinematic mission banner: kind = mission | objective | warning | success */
  banner(kind, title, sub = '') {
    this._banners ||= [];
    this._banners.push({ kind, title, sub });
    // fast playthroughs queue banners faster than they play — keep the latest
    if (this._banners.length > 3) this._banners.splice(0, this._banners.length - 3);
    if (!this._bannerBusy) this._nextBanner();
  }

  _nextBanner() {
    const b = (this._banners || []).shift();
    if (!b) { this._bannerBusy = false; return; }
    this._bannerBusy = true;
    const el = this.bannerEl;
    el.className = `mbanner show ${b.kind}`;
    el.innerHTML = `<div class="t"></div><div class="s"></div>`;
    el.querySelector('.t').textContent = b.title;
    el.querySelector('.s').textContent = b.sub;
    clearTimeout(this._bannerTimer);
    this._bannerTimer = setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => this._nextBanner(), 260);
    }, 2400);
  }

  /** persistent objective line, e.g. "REACH THE RESCUE HOUSE · 84m" */
  setObjective(text, dist = null) {
    // missions call this every frame — only touch the DOM when the
    // visible text actually changes (rounded distance included)
    if (!text) {
      if (this._objShown) { this.objEl.classList.remove('show'); this._objShown = false; this._objText = ''; }
      return;
    }
    const t = dist != null ? `${text} · ${Math.round(dist)}m` : text;
    if (t === this._objText && this._objShown) return;
    this._objText = t;
    this._objShown = true;
    this.objEl.textContent = t;
    this.objEl.classList.add('show');
  }

  /** world-marker chip projected from 3D (null hides it) */
  setMarker(pos) {
    if (!pos || pos.behind) { this.markEl.classList.remove('show'); return; }
    this.markEl.classList.add('show');
    this.markEl.style.transform = `translate(${pos.x}px, ${pos.y}px)`;
  }

  showDrivePrompt(show, driving = false, label = null) {
    this.driveEl.classList.toggle('hidden', !show);
    if (show) {
      const verb = label || (driving ? 'EXIT' : 'DRIVE');
      if (verb.startsWith('HOLD ')) this.driveEl.innerHTML = `HOLD <b>${this.isTouch ? 'USE' : 'E'}</b> — ${verb.slice(5)}`;
      else this.driveEl.innerHTML = this.isTouch
        ? `TAP <b>USE</b> — ${verb}`
        : `PRESS <b>E</b> — ${verb}`;
    }
  }

  /** item 5: door prompt uses the same chip */
  showUsePrompt(show, label = null) {
    this.showDrivePrompt(show, false, label);
  }

  /** "PRESS E — RESCUE SURVIVOR" while standing next to the hostage */
  showRescuePrompt(show) {
    if (!this.rescueEl) return;
    this.rescueEl.classList.toggle('hidden', !show);
    if (show) {
      this.rescueEl.innerHTML = this.isTouch
        ? 'TAP <b>USE</b> — RESCUE SURVIVOR'
        : 'PRESS <b>E</b> — RESCUE SURVIVOR';
    }
  }

  /** vehicle hull chip (driving only): HMMWV/TRUCK + hp bar, null hides it */
  setVehHp(frac, label = 'HMMWV') {
    if (frac == null) {
      if (this._vehChip) this._vehChip.style.display = 'none';
      this._vehFrac = null;
      return;
    }
    if (!this._vehChip) {
      const c = document.createElement('div');
      c.style.cssText = 'position:fixed;right:calc(14px + env(safe-area-inset-right));top:calc(58px + env(safe-area-inset-top));'
        + 'z-index:28;display:none;flex-direction:column;gap:3px;align-items:flex-end;pointer-events:none';
      const t = document.createElement('div');
      t.style.cssText = 'font:700 10px/1 system-ui;letter-spacing:.14em;color:#cfe0cf;'
        + 'background:rgba(8,12,10,.72);border:1px solid rgba(150,180,150,.4);padding:4px 8px;border-radius:3px';
      const bar = document.createElement('div');
      bar.style.cssText = 'width:110px;height:5px;background:rgba(20,26,20,.8);border-radius:3px;overflow:hidden';
      const fill = document.createElement('div');
      fill.style.cssText = 'height:100%;width:100%;background:#7cc47f;border-radius:3px;transition:width .2s';
      bar.appendChild(fill);
      c.append(t, bar);
      document.body.appendChild(c);
      this._vehChip = c;
      this._vehT = t;
      this._vehF = fill;
    }
    const pct = Math.round(Math.max(0, Math.min(1, frac)) * 100);
    if (this._vehFrac === pct) return;
    this._vehFrac = pct;
    this._vehChip.style.display = 'flex';
    this._vehT.textContent = `${label} HULL ${pct}%`;
    this._vehF.style.width = pct + '%';
    this._vehF.style.background = pct > 55 ? '#7cc47f' : pct > 25 ? '#e8a13a' : '#e05340';
  }

  /** red wedge on a ring round the crosshair pointing at whatever hit us (angle: 0 = ahead, +PI/2 = right) */
  _dmgArrow(ang) {
    if (!this._ring) {
      this._ring = document.createElement('div');
      this._ring.className = 'dmgring';
      this.el.hud.appendChild(this._ring);
      this._arrows = [];
    }
    let a = this._arrows.find((x) => !x.busy);
    if (!a) {
      if (this._arrows.length >= 6) a = this._arrows[0];
      else {
        a = { el: document.createElement('i') };
        this._ring.appendChild(a.el);
        this._arrows.push(a);
      }
    }
    a.busy = true;
    a.el.style.transform = `rotate(${ang}rad) translateY(calc(var(--ring) * -1))`;
    a.el.classList.remove('on'); void a.el.offsetWidth; a.el.classList.add('on');
    clearTimeout(a.t);
    a.t = setTimeout(() => { a.busy = false; a.el.classList.remove('on'); }, 1500);
  }

  /** kill streak call-out, resets when 4 s pass without a kill */
  /** white knife-slash arc across the screen */
  slash() {
    const n = document.createElement('div');
    n.className = 'slashfx';
    this.root.appendChild(n);
    setTimeout(() => n.remove(), 360);
  }

  streak(n) {
    if (!this._streakEl) {
      this._streakEl = document.createElement('div');
      this._streakEl.className = 'streak';
      this.el.hud.appendChild(this._streakEl);
    }
    const names = ['', '', 'DOUBLE KILL', 'TRIPLE KILL', 'MULTI KILL', 'MEGA KILL', 'ULTRA KILL', 'RAMPAGE'];
    if (n < 2) { this._streakEl.classList.remove('show'); return; }
    this._streakEl.innerHTML = `<b>${names[Math.min(n, 7)]}</b><span>&times;${n}</span>`;
    this._streakEl.classList.remove('show'); void this._streakEl.offsetWidth; this._streakEl.classList.add('show');
    clearTimeout(this._streakT);
    this._streakT = setTimeout(() => this._streakEl.classList.remove('show'), 2200);
  }

  hurt(ang = null) {
    if (ang != null && isFinite(ang)) this._dmgArrow(ang);
    try { navigator.vibrate && navigator.vibrate([50, 30, 50]); } catch (e) {}
    this.vignetteEl.classList.add('flash');
    setTimeout(() => this.vignetteEl.classList.remove('flash'), 260);
  }

  flashCrosshair() {
    const ch = this.el.hud.querySelector('.crosshair');
    ch.classList.add('flash');
    setTimeout(() => ch.classList.remove('flash'), 120);
  }

  /** keep the touch AIM button in step with the weapon's real ADS state (death / vehicle / respawn reset it) */
  setAimBtn(v) {
    this._aim = !!v;
    document.getElementById('btnAim')?.classList.toggle('active', this._aim);
  }

  /** 0..1 how far into the sniper scope we are */
  setScope(a) {
    if (a === this._scopeA) return;
    this._scopeA = a;
    const s = document.getElementById('scope');
    if (s) s.style.opacity = a;
    this.el.hud.classList.toggle('scoped', a > 0.5);
  }

  hitMarker(kill = false, head = false) {
    try { navigator.vibrate && navigator.vibrate(kill ? 28 : 12); } catch (e) {}
    this.hitmarkerEl.classList.add('show');
    this.hitmarkerEl.classList.toggle('kill', kill);
    this.hitmarkerEl.classList.toggle('head', head);
    setTimeout(() => {
      this.hitmarkerEl.classList.remove('show');
      this.hitmarkerEl.classList.remove('kill');
      this.hitmarkerEl.classList.remove('head');
    }, kill ? 520 : 140);
  }

  /** BRUTE ALPHA boss bar — pass null to hide. */
  setBoss(b) {
    if (!this.bossEl) return;
    if (!b) { this.bossEl.classList.add('hidden'); return; }
    this.bossEl.classList.remove('hidden');
    if (b.name) this.bossNameEl.textContent = b.name;
    this.bossFillEl.style.width = `${Math.round(Math.min(1, Math.max(0, b.pct)) * 100)}%`;
  }

  showPause(kills = 0, seconds = 0) {
    this.menus.showPause(kills, seconds);
    this.el.pause.classList.remove('hidden');
  }

  resumeFromPause() {
    this.el.pause.classList.add('hidden');
    this.onResume && this.onResume();
  }

  restartFromPause() {
    this.el.pause.classList.add('hidden');
    this.el.hud.classList.remove('hidden');
    if (this.el.touch) this.el.touch.classList.remove('hidden');
    this.onRedeploy && this.onRedeploy();
  }

  /** set graphics tier from a menu (keeps the in-game GFX button in sync) */
  setQuality(idx) {
    this.qIdx = idx;
    document.getElementById('qbtn').textContent = `GFX: ${this.qLevels[idx]}`;
    this.onQuality && this.onQuality(idx);
  }

  die(kills, seconds, wave = 0) {
    const rec = this.menus.recordRun(kills, seconds);
    this.onRunEnd?.({ kills, survived: seconds, wave });   // cloud leaderboard
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    const bm = Math.floor(this.menus.s.bestTime / 60);
    const bs = Math.floor(this.menus.s.bestTime % 60);
    const stats = document.getElementById('deathstats');
    stats.innerHTML = `${wave ? `reached wave ${wave} &nbsp;&bull;&nbsp; ` : ''}${kills} zombies eliminated &nbsp;&bull;&nbsp; survived ${m}m ${s}s`
      + `<div class="bestline">best ${this.menus.s.bestKills} kills &bull; ${bm}m ${bs}s</div>`;
    this._shareText = `I survived ${m}m ${s}s${wave ? ` and reached wave ${wave}` : ''} with ${kills} kills in OVERGROWN Zombie Warzone. Beat that! ${location.origin}`;
    document.getElementById('newrec').classList.toggle('hidden', !(rec.newBestKills || rec.newBestTime));
    this.el.hud.classList.add('hidden');
    if (this.el.touch) this.el.touch.classList.add('hidden');
    this.el.death.classList.remove('hidden');
  }
}
