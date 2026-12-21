/**
 * First-person controller: pointer-lock mouse look + WASD on desktop,
 * virtual joystick (left) + drag look (right) on touch. Circle-based
 * collision against world obstacles, head bob, sprint.
 * Vertical: foot height tracks the heights registry (staircases, floors,
 * rooftops are physically climbable); falls get real gravity.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { isWalkable, resolveRect } from '../world/nav.js';
import { groundAt, gateCheck } from '../world/heights.js';

const LOOK_SENS_MOUSE = 0.0021;
const LOOK_SENS_TOUCH = 0.0052;
const PITCH_MAX = 1.45;

export class FPControls {
  constructor(camera, dom, obstacles, hud) {
    this.camera = camera;
    this.dom = dom;
    this.obstacles = obstacles;
    this.hud = hud;
    this.isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;

    this.yaw = CONFIG.spawn.yaw;
    this.pitch = CONFIG.spawn.pitch;
    this.position = new THREE.Vector3(
      CONFIG.spawn.position[0], CONFIG.world.eyeHeight, CONFIG.spawn.position[1]
    );
    this.velocity = new THREE.Vector3();
    this.keys = {};
    this.enabled = false;
    this.bobPhase = 0;
    this.groundY = 0;              // foot height (stairs/floors/roofs)
    this.vy = 0;                   // fall speed
    this.sprintMult = 1;           // operator perk multiplier (RAIDER +8%)
    this.idleT = Math.random() * 10;   // idle breathing phase (de-synced)
    this.moveState = { moving: false, sprinting: false, bobPhase: 0, sliding: false };
    this.slideT = 0; this.slideCd = 0; this.slideLow = 0; this.slideDir = { x: 0, z: 0 }; this._in = { ix: 0, iz: 0 };

    // touch state
    this.joy = { active: false, id: -1, ox: 0, oy: 0, x: 0, y: 0 };
    this.look = { id: -1, lx: 0, ly: 0 };
    this.sensScale = 1;

    camera.rotation.order = 'YXZ';
    this._bind();
  }

  _bind() {
    // ---------------- keyboard
    window.addEventListener('keydown', (e) => {
      this.keys[e.code] = true;
      if (e.code === 'KeyR' && this.onReload) this.onReload();
      if (e.code === 'Space') { this.jump(); e.preventDefault(); }
      if (e.code === 'KeyF' && this.onMelee) this.onMelee();
      if (e.code === 'KeyC' || e.code === 'ControlLeft') this.slide();
      if (e.code === 'KeyE' && this.onInteract) this.onInteract();
      if (e.code === 'KeyQ' && this.onLock) this.onLock();
      if (/^Digit[1-9]$/.test(e.code) && this.onWeaponKey) {
        this.onWeaponKey(parseInt(e.code.slice(5), 10) - 1);
      }
    });
    window.addEventListener('keyup', (e) => { this.keys[e.code] = false; });

    // ---------------- mouse
    this.dom.addEventListener('mousedown', (e) => {
      if (!this.enabled || this.isTouch) return;
      if (document.pointerLockElement !== this.dom) {
        this.dom.requestPointerLock?.();
        return;
      }
      if (e.button === 0 && this.onFire) this.onFire();
      if (e.button === 0 && this.onFireHeld) this.onFireHeld(true);
      if (e.button === 2 && this.onAds) this.onAds(true);
    });
    this.dom.addEventListener('mouseup', (e) => {
      if (e.button === 0 && this.onFireHeld) this.onFireHeld(false);
      if (e.button === 2 && this.onAds) this.onAds(false);
    });
    this.dom.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (!this.enabled || this.isTouch) return;
      if (document.pointerLockElement === this.dom) {
        this._lookDelta(e.movementX * LOOK_SENS_MOUSE, e.movementY * LOOK_SENS_MOUSE);
      }
    });
    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.dom;
      if (!locked && this.enabled && !this.isTouch && this.onPause) this.onPause();
    });

    // ---------------- touch
    if (this.isTouch) {
      this.dom.addEventListener('touchstart', (e) => {
        if (!this.enabled) return;
        for (const t of e.changedTouches) {
          if (t.clientX < window.innerWidth * 0.45 && !this.joy.active) {
            this.joy.active = true;
            this.joy.id = t.identifier;
            this.joy.ox = t.clientX; this.joy.oy = t.clientY;
            this.joy.x = 0; this.joy.y = 0;
          } else if (this.look.id === -1) {
            this.look.id = t.identifier;
            this.look.lx = t.clientX; this.look.ly = t.clientY;
          }
        }
      }, { passive: true });
      this.dom.addEventListener('touchmove', (e) => {
        if (!this.enabled) return;
        for (const t of e.changedTouches) {
          if (t.identifier === this.joy.id) {
            const dx = t.clientX - this.joy.ox;
            const dy = t.clientY - this.joy.oy;
            const max = 58;
            const len = Math.hypot(dx, dy) || 1;
            const k = Math.min(1, len / max);
            this.joy.x = (dx / len) * k;
            this.joy.y = (dy / len) * k;
          } else if (t.identifier === this.look.id) {
            this._lookDelta((t.clientX - this.look.lx) * LOOK_SENS_TOUCH,
              (t.clientY - this.look.ly) * LOOK_SENS_TOUCH);
            this.look.lx = t.clientX; this.look.ly = t.clientY;
          }
        }
      }, { passive: true });
      const endTouch = (e) => {
        for (const t of e.changedTouches) {
          if (t.identifier === this.joy.id) {
            this.joy.active = false; this.joy.id = -1;
            this.joy.x = 0; this.joy.y = 0;
            this.hud.setJoystick(this.joy);
          } else if (t.identifier === this.look.id) {
            this.look.id = -1;
          }
        }
      };
      this.dom.addEventListener('touchend', endTouch);
      this.dom.addEventListener('touchcancel', endTouch);
    }
  }

  _lookDelta(dx, dy) {
    dx *= this.sensScale; dy *= this.sensScale;   // slower look while zoomed
    this.yaw -= dx;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy, -PITCH_MAX, PITCH_MAX);
  }

  /** recoil kick from the weapon */
  kick(pitchDelta, yawDelta) {
    this.pitch = Math.min(PITCH_MAX, this.pitch + pitchDelta);
    this.yaw += yawDelta;
  }

  lock() {
    if (this.isTouch) { this.enabled = true; return; }
    this.dom.requestPointerLock?.();
    this.enabled = true;
  }

  /** knocked out — freeze input, show the death screen */
  kill() {
    this.enabled = false;
    document.exitPointerLock?.();
  }

  /** back from the dead: reset to spawn */
  respawn() {
    this.jumping = false; this.slideT = 0; this.slideCd = 0; this.slideLow = 0;
    this.position.set(
      CONFIG.spawn.position[0], CONFIG.world.eyeHeight, CONFIG.spawn.position[1]
    );
    this.yaw = CONFIG.spawn.yaw;
    this.pitch = CONFIG.spawn.pitch;
    this.velocity.set(0, 0, 0);
    this.groundY = 0;
    this.vy = 0;
    this.camera.position.set(this.position.x, this.position.y, this.position.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
    this.enabled = true;
    if (!this.isTouch) this.dom.requestPointerLock?.();
  }

  get sliding() { return this.slideT > 0; }

  /** CoD tactical slide: a fast low skid in the current move direction (forward if standing still).
   *  The eye drops ~1 m, so rounds aimed at standing height pass overhead. Shooting stays allowed. */
  slide() {
    if (!this.enabled || this.jumping || this.vy !== 0 || this.slideT > 0 || this.slideCd > 0) return false;
    const { ix, iz } = this._in, sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    let dx = -sin, dz = -cos;                                   // forward by default
    if (Math.hypot(ix, iz) > 0.15) { dx = -sin * -iz + cos * ix; dz = -cos * -iz + -sin * ix; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; }
    this.slideDir.x = dx; this.slideDir.z = dz;
    this.slideDur = 0.85; this.slideT = this.slideDur; this.slideCd = 1.5;
    this.onSlide && this.onSlide();
    return true;
  }

  /** hop (~0.85 m). Ground only. */
  jump() {
    if (!this.enabled || this.jumping || this.vy !== 0) return;
    this.slideT = 0;                           // jump cancels a slide (slide-hop)
    this.jumping = true;
    this.vy = 6.4;
    this.onJump && this.onJump();
  }

  update(dt) {
    if (!this.enabled) return;
    const W = CONFIG.world;

    // ---- input vector
    let ix = 0, iz = 0;
    if (this.keys['KeyW'] || this.keys['ArrowUp']) iz -= 1;
    if (this.keys['KeyS'] || this.keys['ArrowDown']) iz += 1;
    if (this.keys['KeyA'] || this.keys['ArrowLeft']) ix -= 1;
    if (this.keys['KeyD'] || this.keys['ArrowRight']) ix += 1;
    if (this.joy.active) { ix += this.joy.x; iz += this.joy.y; }
    const il = Math.hypot(ix, iz);
    if (il > 1) { ix /= il; iz /= il; }
    this._in.ix = ix; this._in.iz = iz;
    this.slideCd = Math.max(0, this.slideCd - dt);

    const sprinting = (this.keys['ShiftLeft'] || this.keys['ShiftRight'] || this.hud.sprintToggle) && il > 0.15;
    const speed = (sprinting ? W.sprintSpeed : W.walkSpeed) * (this.sprintMult || 1);

    // ---- move in yaw space
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    // forward (-Z local) rotated by yaw
    const fx = -sin, fz = -cos;
    const rx = cos, rz = -sin;
    const vx = (fx * -iz + rx * ix) * speed;
    const vz = (fz * -iz + rz * ix) * speed;

    if (this.slideT > 0) {                                     // slide: momentum burst that bleeds off, input ignored
      this.slideT = Math.max(0, this.slideT - dt);
      const u = 1 - this.slideT / this.slideDur, sp = 10.2 * (1 - u * u) + 1.6;
      this.velocity.x = this.slideDir.x * sp; this.velocity.z = this.slideDir.z * sp;
    } else {
      const k = 1 - Math.exp(-12 * dt);
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, vx, k);
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, vz, k);
    }

    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;

    // ---- collisions: walkable district network + obstacle circles/rects
    // rects with a y-range only block the floor(s) they stand on
    const mx = this.position.x, mz = this.position.z;
    if (!isWalkable(mx, this.position.z)) this.position.x -= this.velocity.x * dt;
    if (!isWalkable(this.position.x, mz)) this.position.z -= this.velocity.z * dt;
    for (const o of this.obstacles) {
      if (o.rect) {
        if (o.truckOnly || !gateCheck(o, this.groundY)) continue;
        const r = resolveRect(this.position.x, this.position.z, 0.35, o.rect);
        if (r) { this.position.x = r[0]; this.position.z = r[1]; }
        continue;
      }
      const dx = this.position.x - o.x;
      const dz = this.position.z - o.z;
      const d2 = dx * dx + dz * dz;
      const r = o.r + 0.35;
      if (d2 < r * r && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        this.position.x = o.x + (dx / d) * r;
        this.position.z = o.z + (dz / d) * r;
      }
    }

    // ---- vertical: track the surface under the feet (stairs, floors,
    // roofs). Up to 0.55 m is a step (stairs climb smoothly); deeper drops
    // fall with gravity so rooftops are real ledges.
    const gy = groundAt(this.position.x, this.position.z, this.groundY);
    if (this.jumping) {                         // airborne from a jump: plain ballistic arc
      this.vy -= 24 * dt;
      this.groundY += this.vy * dt;
      if (this.vy <= 0 && this.groundY <= gy) { this.groundY = gy; this.vy = 0; this.jumping = false; this.onLand && this.onLand(); }
    } else if (gy >= this.groundY - 0.55) {
      this.groundY = gy;
      this.vy = 0;
    } else {
      this.vy -= 24 * dt;
      this.groundY += this.vy * dt;
      if (this.groundY <= gy) { this.groundY = gy; this.vy = 0; }
    }
    // eye drops while sliding (this IS the hitbox: enemy rounds are tested against position)
    const lowTarget = this.slideT > 0 ? 1 : 0;
    this.slideLow += (lowTarget - this.slideLow) * (1 - Math.exp(-(lowTarget ? 16 : 8) * dt));
    const drop = 0.95 * this.slideLow;
    this.position.y = this.groundY + W.eyeHeight - drop;

    // ---- head bob
    const moving = il > 0.08;
    if (moving) this.bobPhase += dt * (sprinting ? 11 : 7.6);
    const bob = moving ? Math.abs(Math.sin(this.bobPhase)) * (sprinting ? 0.055 : 0.032) : 0;

    // ---- subtle idle life: slow breathing dip + micro sway, plus a hint
    // of lateral weight-shift while walking. Cosmetic only.
    this.idleT += dt;
    const breath = Math.sin(this.idleT * 1.35) * 0.0045 * (moving ? 0.3 : 1);
    const idleRoll = Math.sin(this.idleT * 0.9) * 0.0022 * (moving ? 0.4 : 1);
    const walkSwayX = moving ? Math.cos(this.bobPhase * 0.5) * 0.012 : 0;

    this.camera.position.set(
      this.position.x + walkSwayX,
      this.groundY + W.eyeHeight - drop + (this.slideT > 0 ? 0 : bob) + breath,
      this.position.z
    );
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = (moving ? Math.sin(this.bobPhase) * 0.006 : 0) + idleRoll + this.slideLow * 0.07;

    this.moveState.moving = moving;
    this.moveState.sprinting = sprinting && this.slideT <= 0;
    this.moveState.sliding = this.slideT > 0;
    this.moveState.bobPhase = this.bobPhase;
  }
}
