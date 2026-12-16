/**
 * HUD: loading screen, deploy overlay, crosshair, hit marker, ammo,
 * mobile buttons (fire / aim / reload / sprint), quality selector.
 */
export class HUD {
  constructor(root) {
    this.root = root;
    this.isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
    this.sprintToggle = false;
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
          <div class="lsub">W A R Z O N E</div>
          <div class="bar"><div class="fill" id="loadfill"></div></div>
          <div class="lstatus" id="loadstatus">initializing renderer...</div>
        </div>
      </div>`);
    this.root.appendChild(this.el.loading);

    // start / deploy
    this.el.start = el(`
      <div class="ov overlay hidden" id="start">
        <div class="startbox">
          <div class="stitle">OVERGROWN</div>
          <div class="ssub">combat zone &mdash; sector 7</div>
          <div class="hints" id="hints"></div>
          <div class="deploy" id="deploybtn">TAP TO DEPLOY</div>
        </div>
      </div>`);
    this.root.appendChild(this.el.start);

    // pause
    this.el.pause = el(`
      <div class="ov overlay hidden" id="pause">
        <div class="startbox">
          <div class="stitle small">PAUSED</div>
          <div class="deploy" id="resumebtn">CLICK TO RESUME</div>
        </div>
      </div>`);
    this.root.appendChild(this.el.pause);

    // crosshair + hitmarker
    this.el.hud = el(`
      <div class="hudlayer hidden ${this.isTouch ? 'touch' : ''}" id="hud">
        <div class="crosshair">
          <span class="ch ch-u"></span><span class="ch ch-d"></span>
          <span class="ch ch-l"></span><span class="ch ch-r"></span>
          <span class="dot"></span>
        </div>
        <div class="scope"><div class="reticle"></div></div>
        <div class="hitmarker"><span></span><span></span><span></span><span></span></div>
        <div class="ammo">
          <div class="mag" id="ammoMag">5</div>
          <div class="res" id="ammoRes">/ 45</div>
          <div class="wname">7.62 BOLT-ACTION</div>
        </div>
        <div class="vitals">SECTOR 7 &mdash; OVERGROWN DISTRICT</div>
        <button class="qbtn" id="qbtn">GFX: AUTO</button>
      </div>`);
    this.root.appendChild(this.el.hud);

    // mobile controls
    if (this.isTouch) {
      this.el.touch = el(`
        <div class="touchlayer hidden" id="touch">
          <div class="joybase" id="joybase"><div class="joystick" id="joystick"></div></div>
          <div class="btn fire" id="btnFire">FIRE</div>
          <div class="btn aim" id="btnAim">AIM</div>
          <div class="btn reload" id="btnReload">R</div>
          <div class="btn sprint" id="btnSprint">RUN</div>
        </div>`);
      this.root.appendChild(this.el.touch);
    }

    this.loadfill = document.getElementById('loadfill');
    this.loadstatus = document.getElementById('loadstatus');
    this.ammoMag = document.getElementById('ammoMag');
    this.ammoRes = document.getElementById('ammoRes');
    this.hitmarkerEl = this.el.hud.querySelector('.hitmarker');

    // hints text
    const hints = document.getElementById('hints');
    hints.innerHTML = this.isTouch
      ? `LEFT STICK move &nbsp;&bull;&nbsp; RIGHT SIDE look<br>FIRE / AIM / R buttons &nbsp;&bull;&nbsp; RUN to sprint`
      : `WASD move &nbsp;&bull;&nbsp; MOUSE look<br>LMB fire &nbsp;&bull;&nbsp; RMB aim &nbsp;&bull;&nbsp; R reload &nbsp;&bull;&nbsp; SHIFT sprint`;

    // quality button
    const qbtn = document.getElementById('qbtn');
    this.qLevels = ['AUTO', 'LOW', 'MED', 'HIGH'];
    this.qIdx = 0;
    qbtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.qIdx = (this.qIdx + 1) % this.qLevels.length;
      qbtn.textContent = `GFX: ${this.qLevels[this.qIdx]}`;
      this.onQuality && this.onQuality(this.qIdx);
    });

    this._bindStart();
    this._bindTouch();
  }

  _bindStart() {
    const deploy = () => {
      this.el.start.classList.add('hidden');
      this.el.hud.classList.remove('hidden');
      if (this.el.touch) this.el.touch.classList.remove('hidden');
      this.onStart && this.onStart();
    };
    this.el.start.addEventListener('click', deploy);
    this.el.start.addEventListener('touchend', (e) => { e.preventDefault(); deploy(); }, { passive: false });
    this.el.pause.addEventListener('click', () => {
      this.el.pause.classList.add('hidden');
      this.onResume && this.onResume();
    });
  }

  _bindTouch() {
    if (!this.el.touch) return;
    const fire = document.getElementById('btnFire');
    const aim = document.getElementById('btnAim');
    const reload = document.getElementById('btnReload');
    const sprint = document.getElementById('btnSprint');

    const press = (node, down, up) => {
      node.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); down(); }, { passive: false });
      node.addEventListener('touchend', (e) => { e.preventDefault(); e.stopPropagation(); up && up(); }, { passive: false });
    };
    press(fire, () => this.onFire && this.onFire());
    // tap to toggle the scope, so the right thumb stays free to look and fire
    press(aim, () => {
      this.aimOn = !this.aimOn;
      aim.classList.toggle('active', this.aimOn);
      this.onAds && this.onAds(this.aimOn);
    });
    press(reload, () => this.onReload && this.onReload());
    press(sprint, () => {
      this.sprintToggle = !this.sprintToggle;
      sprint.classList.toggle('active', this.sprintToggle);
    });
  }

  setJoystick(joy) {
    if (!this.el.touch) return;
    const base = document.getElementById('joybase');
    const stick = document.getElementById('joystick');
    if (joy.active) {
      base.style.left = `${joy.ox - 60}px`;
      base.style.top = `${joy.oy - 60}px`;
      base.style.opacity = '0.8';
      stick.style.transform = `translate(${joy.x * 34}px, ${joy.y * 34}px)`;
    } else {
      base.style.opacity = '0';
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

  setScope(on) {
    this.el.hud.classList.toggle('scoped', on);
  }

  flashCrosshair() {
    const ch = this.el.hud.querySelector('.crosshair');
    ch.classList.add('flash');
    setTimeout(() => ch.classList.remove('flash'), 120);
  }

  hitMarker() {
    this.hitmarkerEl.classList.add('show');
    setTimeout(() => this.hitmarkerEl.classList.remove('show'), 140);
  }

  showPause() {
    this.el.pause.classList.remove('hidden');
  }
}
