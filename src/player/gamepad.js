/**
 * GAMEPAD — Xbox 360 / Xbox One / any "standard"-mapping pad on desktop.
 *
 * In game:   left stick move (also drives vehicles) · right stick look
 *            RT fire · LT aim · A jump (exit vehicle) · B crouch / slide (tap while sprinting)
 *            X reload · Y next weapon · LB lock-on · RB grenade · L3 sprint · R3 knife
 *            D-pad up interact / enter vehicle · left prev weapon · right next weapon · down camera (1st/3rd)
 *            START pause / resume
 * In menus:  D-pad or left stick moves a highlight between the buttons you can see,
 *            A presses it, B goes back / closes, START resumes.
 *
 * Digital actions are fed through the same key events the keyboard uses, so the
 * rules (cooldowns, crouch/slide logic, vehicle exit, …) stay in one place.
 */

const DEAD = 0.17;
const LOOK_YAW = 3.5, LOOK_PITCH = 2.5;      // rad/s at full deflection
const BTN = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

const KEY_ACTIONS = {            // button -> key code the keyboard handlers already understand
  [BTN.B]: 'ControlLeft', [BTN.X]: 'KeyR', [BTN.LB]: 'KeyQ', [BTN.RB]: 'KeyG', [BTN.R3]: 'KeyF',
  [BTN.UP]: 'KeyE', [BTN.DOWN]: 'KeyV', [BTN.BACK]: 'KeyT'
};

function radial(x, y) {          // circular dead zone, rescaled so the edge of the zone is 0
  const m = Math.hypot(x, y);
  if (m < DEAD) return [0, 0, 0];
  const k = Math.min(1, (m - DEAD) / (1 - DEAD)) / m;
  return [x * k, y * k, Math.min(1, (m - DEAD) / (1 - DEAD))];
}

const STYLE = `
.pad-focus { outline: 2px solid var(--acc, #ff9a2e) !important; outline-offset: 3px !important;
  box-shadow: 0 0 14px rgba(255,154,46,.55) !important; position: relative; z-index: 2; }
body.pad-ingame, body.pad-ingame * { cursor: none !important; }
`;

export class GamepadInput {
  constructor({ controls, game, hud }) {
    this.controls = controls; this.game = game; this.hud = hud;
    this.prev = [];                 // button pressed state last frame
    this.fireDown = false; this.adsDown = false;
    this.navT = 0; this.navDir = null; this.cur = null;
    this.lastHealth = null; this.rumbleT = 0;
    this.active = false;            // a pad has been used this session
    this.invertY = localStorage.getItem('wz.pad.invertY') === '1';
    this.lookScale = parseFloat(localStorage.getItem('wz.pad.sens') || '1') || 1;

    const st = document.createElement('style');
    st.textContent = STYLE;
    document.head.appendChild(st);
    addEventListener('gamepadconnected', (e) => {
      this.active = true;
      this.hud?.notify?.('CONTROLLER CONNECTED');
      if (e.gamepad && e.gamepad.mapping !== 'standard') console.warn('[pad] non-standard mapping:', e.gamepad.id);
    });
    addEventListener('gamepaddisconnected', () => {
      this.hud?.notify?.('CONTROLLER DISCONNECTED');
      this._release();
    });
    // moving the mouse brings the cursor back
    addEventListener('mousemove', () => document.body.classList.remove('pad-ingame'), { passive: true });
  }

  _pad() {
    const list = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of list) if (p && p.connected && p.buttons.length >= 10 && p.axes.length >= 4) return p;
    return null;
  }

  _key(code, type = 'keydown') {
    dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true }));
    if (type === 'keydown') dispatchEvent(new KeyboardEvent('keyup', { code, key: code, bubbles: true }));   // a tap: never leave the key "held"
  }

  _release() {
    const c = this.controls;
    c.pad.x = 0; c.pad.y = 0; c.pad.sprint = false;
    if (this.fireDown) { c.onFireHeld?.(false); this.fireDown = false; }
    if (this.adsDown) { c.onAds?.(false); this.adsDown = false; }
    this.prev = [];
  }

  /** called once per frame, before the game update */
  update(dt) {
    const p = this._pad();
    if (!p) { if (this.active) this._release(); return; }
    const b = (i) => p.buttons[i]?.pressed || (p.buttons[i]?.value ?? 0) > 0.5;
    const down = (i) => b(i) && !this.prev[i];
    const now = [];
    for (let i = 0; i < 16; i++) now[i] = b(i);
    const any = now.some(Boolean) || Math.hypot(p.axes[0], p.axes[1]) > 0.4 || Math.hypot(p.axes[2], p.axes[3]) > 0.4;
    if (any) this.active = true;

    const { game, controls: c, hud } = this;
    const inMenu = !hud.el.start.classList.contains('hidden');
    const playing = c.enabled && !game.paused && !game.dead && !inMenu;

    if (down(BTN.START)) {
      if (game.paused) hud.resumeFromPause?.();
      else if (playing) { document.exitPointerLock?.(); hud.onPauseBtn?.(); }
    }

    if (playing) {
      this._play(p, dt, down, now);
      if (any) document.body.classList.add('pad-ingame');
    } else {
      this._release();
      this._menu(p, dt, down);
      if (this.cur) this.cur.classList.add('pad-focus');
    }
    if (playing && this.cur) { this.cur.classList.remove('pad-focus'); this.cur = null; }

    // buzz when hurt
    const hp = game.health;
    if (this.lastHealth != null && hp < this.lastHealth - 0.5 && playing) this._rumble(p, 0.9, 0.5, 220);
    this.lastHealth = hp;
    this.prev = now;
  }

  _rumble(p, strong, weak, ms) {
    const a = p.vibrationActuator;
    if (!a || !a.playEffect) return;
    if (performance.now() < this.rumbleT) return;
    this.rumbleT = performance.now() + ms;
    a.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {});
  }

  _play(p, dt, down, now) {
    const { controls: c, game } = this;
    const [lx, ly] = radial(p.axes[0], p.axes[1]);
    c.pad.x = lx; c.pad.y = ly;
    const moving = Math.hypot(lx, ly) > 0.15;

    // look: response curve gives fine control near the centre, full speed at the edge
    const [rx, ry, rm] = radial(p.axes[2], p.axes[3]);
    if (rm > 0) {
      const g = Math.pow(rm, 1.7) / rm * this.lookScale;
      c._lookDelta(rx * g * LOOK_YAW * dt, ry * g * LOOK_PITCH * dt * (this.invertY ? -1 : 1));
    }

    // triggers: RT fire, LT aim (hold)
    const rt = (p.buttons[BTN.RT]?.value ?? 0) > 0.35 || p.buttons[BTN.RT]?.pressed;
    const lt = (p.buttons[BTN.LT]?.value ?? 0) > 0.35 || p.buttons[BTN.LT]?.pressed;
    if (rt && !this.fireDown) { this.fireDown = true; c.onFire?.(); c.onFireHeld?.(true); }
    if (!rt && this.fireDown) { this.fireDown = false; c.onFireHeld?.(false); }
    if (lt !== this.adsDown) { this.adsDown = lt; c.onAds?.(lt); }

    // L3 = sprint until the stick is let go
    if (down(BTN.L3)) c.pad.sprint = !c.pad.sprint;
    if (!moving) c.pad.sprint = false;

    // A: jump, or leave the vehicle when driving
    if (down(BTN.A)) this._key(game.mode === 'drive' ? 'KeyE' : 'Space');
    for (const [btn, code] of Object.entries(KEY_ACTIONS)) {
      if (down(+btn)) this._key(code);
    }
    if (down(BTN.Y)) this.hud.onSwitch?.();
    if (down(BTN.LEFT)) this.game.weapon?.cycleWeapon?.(-1);
    if (down(BTN.RIGHT)) this.game.weapon?.cycleWeapon?.(1);
  }

  // ------------------------------------------------------------ menu navigation
  /** every visible thing you can press, topmost only (not hidden behind an overlay) */
  _targets() {
    const out = [];
    const vw = innerWidth, vh = innerHeight;
    for (const el of document.body.querySelectorAll('*')) {
      if (el.closest('.pad-ignore')) continue;
      const tag = el.tagName;
      let ok = tag === 'BUTTON' || tag === 'A' || tag === 'INPUT' || tag === 'SELECT' || el.getAttribute('role') === 'button';
      if (!ok) {
        if (tag === 'DIV' || tag === 'SPAN' || tag === 'LI' || tag === 'LABEL') {
          if (getComputedStyle(el).cursor !== 'pointer') continue;
          const par = el.parentElement;
          if (par && par !== document.body && getComputedStyle(par).cursor === 'pointer') continue;   // keep the outer one
          ok = true;
        }
      }
      if (!ok || el.disabled || el.hidden) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 6 || r.height < 6 || r.bottom < 0 || r.right < 0 || r.top > vh || r.left > vw) continue;
      const cx = Math.min(vw - 1, Math.max(0, r.left + r.width / 2)), cy = Math.min(vh - 1, Math.max(0, r.top + r.height / 2));
      const hit = document.elementFromPoint(cx, cy);
      if (!hit || !(hit === el || el.contains(hit) || hit.contains(el))) continue;       // covered by something else
      if (getComputedStyle(el).visibility === 'hidden') continue;
      out.push({ el, x: r.left + r.width / 2, y: r.top + r.height / 2 });
    }
    return out;
  }

  _menu(p, dt, down) {
    // direction: d-pad (edge) or left stick (repeat)
    let dx = 0, dy = 0;
    if (down(BTN.LEFT)) dx = -1; else if (down(BTN.RIGHT)) dx = 1;
    if (down(BTN.UP)) dy = -1; else if (down(BTN.DOWN)) dy = 1;
    const sx = p.axes[0], sy = p.axes[1];
    this.navT -= dt;
    if (!dx && !dy && Math.hypot(sx, sy) > 0.6 && this.navT <= 0) {
      if (Math.abs(sx) > Math.abs(sy)) dx = Math.sign(sx); else dy = Math.sign(sy);
      this.navT = 0.22;
    }
    if (Math.hypot(sx, sy) < 0.4) this.navT = 0;

    const cur = this.cur;
    const needTargets = dx || dy || down(BTN.A) || down(BTN.B) || !cur || !cur.isConnected;
    if (!needTargets) return;
    const targets = this._targets();
    if (!targets.length) { this.cur = null; return; }

    let curT = targets.find((t) => t.el === this.cur);
    if (!curT) {                                           // first focus: the big primary button if there is one
      curT = targets.find((t) => /play|deploy|resume|redeploy|start|continue/i.test(t.el.textContent || '') && t.el.tagName !== 'INPUT')
        || targets[0];
      if (this.cur) this.cur.classList.remove('pad-focus');
      this.cur = curT.el;
      curT.el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      return;
    }

    if (dx || dy) {
      const el = curT.el;
      if (el.tagName === 'INPUT' && el.type === 'range' && dx) {          // sliders: left/right changes the value
        const step = parseFloat(el.step) || 1;
        el.value = String(Math.min(+el.max, Math.max(+el.min, +el.value + dx * step * (el.max - el.min > 20 ? 5 : 1))));
        el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
        return;
      }
      let best = null, bs = 1e9;
      for (const t of targets) {
        if (t === curT) continue;
        const vx = t.x - curT.x, vy = t.y - curT.y;
        const along = vx * dx + vy * dy;
        if (along <= 4) continue;
        const across = Math.abs(dx ? vy : vx);
        const s = along + across * 2.4;
        if (s < bs) { bs = s; best = t; }
      }
      if (best) {
        curT.el.classList.remove('pad-focus');
        this.cur = best.el;
        best.el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      }
      return;
    }

    if (down(BTN.A)) {
      const el = curT.el;
      if (el.tagName === 'INPUT' && (el.type === 'text' || el.type === 'search' || el.type === 'password' || el.type === 'email')) el.focus();
      else if (el.tagName === 'INPUT' && el.type === 'range') { /* slider: use left/right */ }
      else el.click();
      return;
    }
    if (down(BTN.B)) {                                      // back / close: press whatever looks like it
      const back = targets.find((t) => /^\s*(back|close|cancel|done|×|✕|x|<)\s*$/i.test((t.el.textContent || '').trim()));
      if (back) back.el.click();
    }
  }
}
