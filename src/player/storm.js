/**
 * STORM — shrinking safe zone for SOLDIER COMBAT (battle-royale pressure).
 *
 * A purple gas wall starts outside the whole map and closes in over five phases.
 * Standing outside the safe circle hurts (more every phase). The wall is a
 * translucent cylinder you can see from far away; inside it the camera shows no
 * gas, outside the screen goes purple and the fog thickens.
 *
 *   zone   = { x, z, r }    the circle that is safe RIGHT NOW (shrinks during a "closing" step)
 *   target = { x, z, r }    where it is closing to (drawn on the minimap as a white ring)
 *
 * Single-player only: co-op rooms do not run it (every client would need the
 * same zone and the same damage rules).
 */
import * as THREE from 'three';
import * as MP from '../backend/mp.js';

const START = { x: 0, z: -29, r: 108 };           // covers the whole 148 x 138 m map
// wait = quiet time before the next closing, shrink = seconds it takes to close, dps = gas damage per second
const PHASES = [
  { wait: 80, shrink: 45, r: 70, dps: 1.5 },
  { wait: 50, shrink: 40, r: 48, dps: 2.5 },
  { wait: 40, shrink: 35, r: 30, dps: 4 },
  { wait: 30, shrink: 30, r: 16, dps: 6 },
  { wait: 20, shrink: 25, r: 6, dps: 9 }
];
const TICK = 0.5;                                  // gas damage lands twice a second

const WALL_VS = `
varying vec3 vP; varying vec3 vW;
void main(){ vP = position; vW = (modelMatrix * vec4(position,1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const WALL_FS = `
uniform float uT; varying vec3 vP; varying vec3 vW;
void main(){
  float h = clamp(vP.y / 70.0, 0.0, 1.0);
  float ang = atan(vP.z, vP.x);
  float bands = 0.5 + 0.5 * sin(ang * 26.0 + vP.y * 0.22 - uT * 1.6);
  float wisps = 0.5 + 0.5 * sin(ang * 9.0 - vP.y * 0.12 + uT * 0.9);
  float a = (0.30 + 0.30 * bands * wisps) * (1.0 - h * 0.55);
  // far wall = a faint haze (it used to paint the whole sky purple from the middle of the map);
  // it only turns solid as you walk up to it
  a *= mix(1.0, 0.16, smoothstep(14.0, 70.0, distance(vW, cameraPosition)));
  gl_FragColor = vec4(vec3(0.55, 0.20, 0.95) * (0.8 + 0.5 * bands), a);
}`;

export class Storm {
  /** @param ctx { game, hud, audio, scene, camera } */
  constructor(ctx) {
    this.game = ctx.game; this.hud = ctx.hud; this.audio = ctx.audio;
    this.scene = ctx.scene; this.camera = ctx.camera;
    this.active = false;
    this.zone = { ...START };
    this.target = { ...START };
    this.phase = -1;                 // index of the phase being waited for / closed
    this.state = 'wait';             // 'wait' | 'close' | 'done'
    this.t = 0;
    this.outside = 0;                // 0..1 smoothed "gas on screen"
    this._tick = 0;
    this._from = { ...START };
    this._t = 0;

    // the wall: open-ended unit cylinder scaled to the zone radius
    this.wall = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 70, 72, 1, true),
      new THREE.ShaderMaterial({
        uniforms: { uT: { value: 0 } }, vertexShader: WALL_VS, fragmentShader: WALL_FS,
        transparent: true, depthWrite: false, side: THREE.DoubleSide
      })
    );
    this.wall.position.y = 35;
    this.wall.renderOrder = 4;
    this.wall.frustumCulled = false;
    this.wall.visible = false;
    this.scene.add(this.wall);

    // screen tint + HUD strip
    this.fx = document.createElement('div');
    this.fx.className = 'stormfx';
    this.hud.el.hud.appendChild(this.fx);
    this.bar = document.createElement('div');
    this.bar.className = 'stormbar';
    this.bar.innerHTML = '<b></b><i></i>';
    this.bar.style.display = 'none';
    this.hud.el.hud.appendChild(this.bar);
    this._fog0 = null;
  }

  start() {
    if (this.active || MP.inRoom()) return;
    this.active = true;
    this.zone = { ...START }; this.target = { ...START };
    this.phase = 0; this.state = 'wait';
    this.t = PHASES[0].wait + 25;         // the 25 s GET READY plus the first quiet spell
    this.outside = 0; this._tick = 0;
    this.wall.visible = true;
    this.bar.style.display = '';
    this._pickTarget();
    this.hud.notify('STORM WARNING — A SAFE ZONE WILL SHRINK. STAY INSIDE THE CIRCLE.');
    const sc = this.scene; if (sc.fog && this._fog0 == null) this._fog0 = { c: sc.fog.color.clone(), d: sc.fog.density };
  }

  stop() {
    if (!this.active && !this.wall.visible) return;
    this.active = false;
    this.wall.visible = false;
    this.bar.style.display = 'none';
    this.fx.style.opacity = '0';
    this._restoreFog();
  }

  _restoreFog() {
    const f = this.scene.fog;
    if (f && this._fog0) { f.color.copy(this._fog0.c); f.density = this._fog0.d; }
  }

  /** the next circle sits fully inside the current one */
  _pickTarget() {
    const p = PHASES[this.phase];
    const maxOff = Math.max(0, this.zone.r - p.r - 2);
    const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * maxOff * 0.9;
    this.target = { x: this.zone.x + Math.cos(a) * d, z: this.zone.z + Math.sin(a) * d, r: p.r };
  }

  /** metres from the player to the safe edge (negative = inside) */
  distToEdge() {
    const pp = this.game.playerPos;
    return Math.hypot(pp.x - this.zone.x, pp.z - this.zone.z) - this.zone.r;
  }

  update(dt) {
    if (!this.active) { if (this.outside > 0.01) { this.outside = Math.max(0, this.outside - dt * 2); this.fx.style.opacity = String(this.outside); this._restoreFog(); } return; }
    if (!this.game.combatMode) { this.stop(); return; }
    if (this.game.dead) { this.stop(); return; }
    const P = PHASES[this.phase];

    if (this.state === 'wait') {
      this.t -= dt;
      if (this.t <= 0) {
        this.state = 'close'; this._t = 0; this._from = { ...this.zone };
        this.hud.notify('THE STORM IS CLOSING IN — MOVE TO THE CIRCLE');
        this.audio.alarm?.();
      } else if (this.t < 10.05 && this.t + dt >= 10.05) {
        this.hud.notify('STORM CLOSES IN 10 SECONDS');
      }
    } else if (this.state === 'close') {
      this._t += dt;
      const k = Math.min(1, this._t / P.shrink);
      this.zone.x = this._from.x + (this.target.x - this._from.x) * k;
      this.zone.z = this._from.z + (this.target.z - this._from.z) * k;
      this.zone.r = this._from.r + (this.target.r - this._from.r) * k;
      if (k >= 1) {
        if (this.phase + 1 < PHASES.length) {
          this.phase++; this.state = 'wait'; this.t = PHASES[this.phase].wait; this._pickTarget();
          this.hud.notify('SAFE ZONE HOLDING — NEXT STORM IN ' + this.t + 's');
        } else { this.state = 'done'; }
      }
    }

    // wall follows the zone (a tiny ring below the floor would z-fight, so keep it a hair wider than the data)
    const r = Math.max(0.5, this.zone.r);
    this.wall.position.x = this.zone.x; this.wall.position.z = this.zone.z;
    this.wall.scale.set(r, 1, r);
    this.wall.material.uniforms.uT.value += dt;

    // outside the circle: gas damage + screen tint
    const out = this.distToEdge() > 0 && this.game.mode !== 'drive';
    const dps = P.dps;
    this.outside += ((out ? 1 : 0) - this.outside) * Math.min(1, dt * 3);
    this.fx.style.opacity = this.outside.toFixed(3);
    const f = this.scene.fog;
    if (f && this._fog0) {
      f.density = this._fog0.d * (1 + this.outside * 3.2);
      f.color.copy(this._fog0.c).lerp(_gas, this.outside * 0.75);
    }
    if (out && !this.game.paused) {
      this._tick -= dt;
      if (this._tick <= 0) { this._tick = TICK; this.game.damagePlayer(dps * TICK, null, 'gas'); }
    } else this._tick = Math.min(this._tick, TICK);

    this._hud(out);
  }

  _hud(out) {
    const P = PHASES[this.phase];
    const b = this.bar.firstChild, s = this.bar.lastChild;
    const mmss = (v) => { v = Math.max(0, Math.ceil(v)); return Math.floor(v / 60) + ':' + String(v % 60).padStart(2, '0'); };
    const d = this.distToEdge();
    let head, sub;
    if (this.state === 'wait') head = 'SAFE ZONE SHRINKS IN ' + mmss(this.t);
    else if (this.state === 'close') head = 'STORM CLOSING ' + mmss(P.shrink - this._t);
    else head = 'FINAL ZONE';
    if (out) sub = 'STORM -' + P.dps + ' HP/s · ' + Math.round(d) + ' m TO CIRCLE';
    else sub = 'SAFE · ' + Math.round(-d) + ' m TO THE EDGE';
    b.textContent = head; s.textContent = sub;
    this.bar.style.visibility = this.game.drop?.active ? 'hidden' : '';   // the drop readout owns that spot while you fall
    this.bar.classList.toggle('out', out);
    this.bar.classList.toggle('closing', this.state === 'close');
  }
}
const _gas = new THREE.Color(0x5a2a8c);
