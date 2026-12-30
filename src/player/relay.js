/**
 * RELAY — plant / defend / disarm objective for zones with CONFIG.relaySites
 * (Caldera Works). SOLDIER COMBAT, single-player only.
 *
 *   idle      walk into site A or B, HOLD USE (E on keyboard) to plant
 *   armed     fuse runs; hostiles are sent to the device and disarm it by
 *             standing next to it; kill them to stop the disarm
 *   cooldown  short pause, then the next relay can be planted anywhere
 *
 * Success (fuse reaches 0): breach blast at the device, credits + XP.
 * Failure (a hostile finishes the disarm): device removed, no reward.
 *
 * Hostile steering reuses the soldiers' existing "threat position"
 * investigation logic, so hostiles.js is untouched.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import * as MP from '../backend/mp.js';

const PLANT_T = 3.2;      // seconds of holding USE inside a site
const FUSE = 45;          // seconds from plant to detonation
const DEFUSE_T = 6;       // seconds a hostile must stand at the device
const DEFUSE_R = 2.6;     // metres
const COOLDOWN = 10;
const REWARD = { credits: 400, xp: 150 };
const DEAD = 5;           // hostiles STATE.DEAD

export class Relay {
  /** @param ctx { game, hud, audio, scene, getWeapon } */
  constructor(ctx) {
    this.game = ctx.game; this.hud = ctx.hud; this.audio = ctx.audio;
    this.scene = ctx.scene; this.getWeapon = ctx.getWeapon; this.camera = ctx.camera;
    this.active = false;
    this.state = 'idle';
    this.sites = [];
    this.site = null;            // site the live device belongs to
    this.pos = new THREE.Vector3();
    this.progress = 0;           // 0..1 plant progress
    this.fuse = 0;
    this.defuse = 0;             // 0..1 hostile disarm progress
    this.cool = 0;
    this.planted = 0;            // relays that detonated this match
    this.promptLabel = null;     // read by main.js to show the USE chip
    this._beep = 0; this._steer = 0; this._t = 0;

    // HUD: strip under the storm/drop bar + a progress bar under the crosshair
    this.bar = document.createElement('div');
    this.bar.className = 'relaybar';
    this.bar.innerHTML = '<b></b><i></i>';
    this.bar.style.display = 'none';
    this.hud.el.hud.appendChild(this.bar);
    this.prog = document.createElement('div');
    this.prog.className = 'relayprog';
    this.prog.innerHTML = '<span><u></u></span><em></em>';
    this.prog.style.display = 'none';
    this.hud.el.hud.appendChild(this.prog);

    // device: small case + pulsing lens + ground ring showing the disarm radius
    this.dev = new THREE.Group();
    const caseM = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.22, 0.4),
      new THREE.MeshStandardMaterial({ color: 0x23282d, roughness: 0.7, metalness: 0.2 }));
    caseM.position.y = 0.11;
    const key = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.03, 0.2),
      new THREE.MeshBasicMaterial({ color: 0x3a4650 }));
    key.position.set(-0.1, 0.235, 0.02);
    this.lensMat = new THREE.MeshBasicMaterial({ color: 0xff3a22 });
    const lens = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8), this.lensMat);
    lens.position.set(0.2, 0.26, 0);
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.5, 6),
      new THREE.MeshBasicMaterial({ color: 0x9aa3ab }));
    ant.position.set(0.26, 0.47, -0.12);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: 0xff3a22, transparent: true, opacity: 0.35, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(DEFUSE_R - 0.12, DEFUSE_R, 40), this.ringMat);
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04;
    this.dev.add(caseM, key, lens, ant, ring);
    this.dev.visible = false;
    this.scene.add(this.dev);
  }

  start() {
    this.sites = CONFIG.relaySites || [];
    if (this.active || MP.inRoom() || !this.sites.length) return;
    this.active = true;
    this.planted = 0;
    this._reset();
    this.hud.notify('OBJECTIVE — PLANT THE RELAY AT SITE A OR B');
  }

  stop() {
    if (!this.active && this.dev.visible === false) return;
    this.active = false;
    this._reset();
    this.bar.style.display = 'none';
    this.prog.style.display = 'none';
    this.promptLabel = null;
  }

  _reset() {
    this.state = 'idle'; this.site = null;
    this.progress = 0; this.fuse = 0; this.defuse = 0; this.cool = 0;
    this.dev.visible = false;
  }

  _held() {
    return !!(this.game.controls?.keys?.KeyE || this.hud.useHeld);
  }

  _siteAt(p) {
    for (const s of this.sites) if (Math.hypot(p.x - s.x, p.z - s.z) <= s.r) return s;
    return null;
  }

  _alive() {
    return (this.game.hostiles?.squads || []).filter((s) => s.state !== DEAD && s.hp > 0);
  }

  _plant(site) {
    const p = this.game.playerPos;
    this.site = site;
    // set the case down a few metres in front of the player so it is in view
    const d = this.camera.getWorldDirection(new THREE.Vector3()); d.y = 0;
    if (d.lengthSq() < 1e-4) d.set(0, 0, -1);
    d.normalize();
    let x = p.x + d.x * 3.2, z = p.z + d.z * 3.2;
    if (Math.hypot(x - site.x, z - site.z) > site.r) { x = p.x; z = p.z; }   // never outside the site
    this.pos.set(x, 0, z);
    this.dev.position.copy(this.pos);
    this.dev.visible = true;
    this.state = 'armed';
    this.fuse = FUSE; this.defuse = 0; this.progress = 0;
    this._beep = 0; this._steer = 0;
    this.audio.pickupBlip?.();
    this.hud.banner('warning', `RELAY PLANTED — SITE ${site.id}`, `DEFEND IT FOR ${FUSE}s — KEEP HOSTILES AWAY`);
    this.game.hostiles?.alert?.(this.pos, 70);   // the plant is heard
  }

  _fail() {
    this.hud.banner('warning', 'RELAY DISARMED', `SITE ${this.site.id} LOST — NO REWARD`);
    this.audio.shieldDown?.();
    this.dev.visible = false;
    this.state = 'cooldown'; this.cool = COOLDOWN; this.defuse = 0;
  }

  _detonate() {
    const w = this.getWeapon?.();
    const at = this.pos.clone().setY(0.4);
    if (w) w.explodeAt(at, 160, 7);
    this.dev.visible = false;
    this.planted++;
    this.game.supplies?.earn?.(REWARD.credits);
    this.hud.menus?.addXp?.(REWARD.xp);
    this.audio.fanfare?.();
    this.hud.banner('warning', `SITE ${this.site.id} BREACHED`, `+${REWARD.credits} CREDITS — RELAYS PLANTED ${this.planted}`);
    this.state = 'cooldown'; this.cool = COOLDOWN;
  }

  _setBar(title, sub, cls = '') {
    this.bar.style.display = '';
    this.bar.className = `relaybar ${cls}`;
    this.bar.firstChild.textContent = title;
    this.bar.lastChild.textContent = sub;
  }

  update(dt) {
    this.promptLabel = null;
    if (!this.active) return;
    const g = this.game;
    if (!g.combatMode || g.dead) { this.stop(); return; }
    if (g.drop?.active) { this.bar.style.display = 'none'; return; }   // still in the air
    this._t += dt;

    if (this.state === 'idle') {
      const near = g.mode === 'walk' ? this._siteAt(g.playerPos) : null;
      if (near) {
        this.promptLabel = `HOLD PLANT RELAY (${near.id})`;
        if (this._held()) this.progress = Math.min(1, this.progress + dt / PLANT_T);
        else this.progress = Math.max(0, this.progress - dt * 2.5);
        if (this.progress >= 1) { this._plant(near); return; }
      } else this.progress = Math.max(0, this.progress - dt * 4);
      this._showProg(this.progress > 0.01, 'PLANTING', this.progress);
      this._setBar('OBJECTIVE', this.planted ? `PLANT ANOTHER RELAY — ${this.planted} DONE` : 'PLANT THE RELAY AT SITE A OR B');
      return;
    }

    if (this.state === 'cooldown') {
      this.cool -= dt;
      this._showProg(false);
      this._setBar('NEXT RELAY', `READY IN ${Math.max(0, Math.ceil(this.cool))}s`);
      if (this.cool <= 0) { this.state = 'idle'; this.hud.notify('PLANT THE NEXT RELAY AT SITE A OR B'); }
      return;
    }

    // ---- armed
    this.fuse -= dt;
    const hs = this._alive();
    // steer the nearest defenders to the device (existing threat/investigate logic)
    this._steer -= dt;
    if (this._steer <= 0) {
      this._steer = 1.2;
      hs.map((s) => [s, Math.hypot(s.pos.x - this.pos.x, s.pos.z - this.pos.z)])
        .filter(([, d]) => d < 90).sort((a, b) => a[1] - b[1]).slice(0, 3)
        .forEach(([s]) => {
          (s.threat ||= new THREE.Vector3()).set(this.pos.x, 0, this.pos.z);
          s.alertT = Math.max(s.alertT || 0, 4);
          if (s.state === 0) s.state = 1;
        });
    }
    // disarm progress: any hostile standing at the device
    const at = hs.some((s) => Math.hypot(s.pos.x - this.pos.x, s.pos.z - this.pos.z) < DEFUSE_R);
    this.defuse = at ? Math.min(1, this.defuse + dt / DEFUSE_T) : Math.max(0, this.defuse - dt * 0.6);
    if (this.defuse >= 1) { this._fail(); return; }
    if (this.fuse <= 0) { this._detonate(); return; }

    // beeps accelerate toward the end; lens + ring pulse with them
    const gap = Math.max(0.18, this.fuse / FUSE * 1.0);
    this._beep -= dt;
    if (this._beep <= 0) { this._beep = gap; this.audio._click?.(1850, 0.05, 0.2); }
    const pulse = 0.5 + 0.5 * Math.sin(this._t * (6 + (1 - this.fuse / FUSE) * 14));
    this.lensMat.color.setRGB(1, 0.15 + 0.5 * pulse, 0.1);
    this.ringMat.opacity = 0.2 + 0.25 * pulse + this.defuse * 0.3;

    const secs = Math.max(0, Math.ceil(this.fuse));
    const mm = Math.floor(secs / 60), ss = String(secs % 60).padStart(2, '0');
    const dist = Math.round(Math.hypot(g.playerPos.x - this.pos.x, g.playerPos.z - this.pos.z));
    this._setBar(`RELAY ARMED — SITE ${this.site.id}   ${mm}:${ss}`,
      this.defuse > 0.02 ? `ENEMY DISARMING ${Math.round(this.defuse * 100)}% — STOP THEM` : `DEFEND THE DEVICE — ${dist} m`,
      this.defuse > 0.02 ? 'danger' : 'armed');
    this._showProg(this.defuse > 0.02, 'ENEMY DISARMING', this.defuse, true);
  }

  _showProg(show, label = '', v = 0, danger = false) {
    this.prog.style.display = show ? '' : 'none';
    if (!show) return;
    this.prog.classList.toggle('danger', danger);
    this.prog.lastChild.textContent = label;
    this.prog.querySelector('u').style.width = `${Math.round(v * 100)}%`;
  }
}
