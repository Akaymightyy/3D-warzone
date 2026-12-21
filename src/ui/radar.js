/**
 * Small circular radar (top-left). "Up" is where you are looking, so a zombie
 * dot at the bottom is behind you. Red = chasing you, dim orange = wandering,
 * dots past the range stick to the rim. Redrawn ~12x/s (cheap 2D canvas).
 */
import * as THREE from 'three';

const RANGE = 45;        // metres to the rim
const SIZE = 92;         // css px
const DEAD = 3;

export class Radar {
  constructor({ hud, game, camera }) {
    this.game = game; this.camera = camera;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.c = document.createElement('canvas');
    this.c.className = 'radar';
    this.c.width = this.c.height = Math.round(SIZE * dpr);
    this.dpr = dpr;
    this.ctx = this.c.getContext('2d');
    hud.el.hud.appendChild(this.c);
    this.t = 0;
    this._d = new THREE.Vector3();
    this.pings = [];        // dm: brief enemy fire pings (red, fade ~1.2 s)
  }

  /** DEATHMATCH: an enemy fired — brief blip at their position (they only
   *  show on the radar while shooting, never passively) */
  ping(x, z) {
    const now = performance.now();
    this.pings.push({ x, z, t: now });
    if (this.pings.length > 10) this.pings.shift();
  }

  update(dt) {
    this.t += dt;
    if (this.t < 0.08) return;
    const dtt = this.t; this.t = 0;
    this._draw(dtt);
  }

  _draw() {
    const g = this.ctx, S = this.c.width, R = S / 2, k = this.dpr;
    g.clearRect(0, 0, S, S);

    // face
    g.save();
    g.beginPath(); g.arc(R, R, R - 1, 0, Math.PI * 2); g.clip();
    g.fillStyle = 'rgba(8,22,26,0.62)'; g.fillRect(0, 0, S, S);
    g.strokeStyle = 'rgba(120,190,190,0.18)'; g.lineWidth = 1 * k;
    for (const f of [0.34, 0.67]) { g.beginPath(); g.arc(R, R, (R - 2) * f, 0, Math.PI * 2); g.stroke(); }
    g.beginPath(); g.moveTo(R, 2); g.lineTo(R, S - 2); g.moveTo(2, R); g.lineTo(S - 2, R); g.stroke();

    // view cone (the camera's field of view, pointing up)
    const half = THREE.MathUtils.degToRad(this.camera.fov * this.camera.aspect * 0.5);
    const wedge = Math.min(1.0, half);
    g.fillStyle = 'rgba(90,200,190,0.10)';
    g.beginPath(); g.moveTo(R, R);
    g.arc(R, R, R - 2, -Math.PI / 2 - wedge, -Math.PI / 2 + wedge); g.closePath(); g.fill();

    // heading from the camera so it also works in the truck
    this.camera.getWorldDirection(this._d);
    const fx = this._d.x, fz = this._d.z;
    const fl = Math.hypot(fx, fz) || 1;
    const nfx = fx / fl, nfz = fz / fl;
    const rx = -nfz, rz = nfx;                    // right-hand vector on the ground
    const pp = this.game.playerPos;

    const now = performance.now() / 1000;
    for (const z of this.game.zombieTargets()) {
      if (z.state === DEAD) continue;
      const dx = z.pos.x - pp.x, dz = z.pos.z - pp.z;
      let u = dx * rx + dz * rz;                   // screen right
      let v = dx * nfx + dz * nfz;                 // screen up
      let d = Math.hypot(u, v);
      let edge = false;
      if (d > RANGE) { u *= RANGE / d; v *= RANGE / d; d = RANGE; edge = true; }
      const px = R + (u / RANGE) * (R - 5 * k);
      const py = R - (v / RANGE) * (R - 5 * k);
      const chase = z.state === 1 || z.state === 2;
      const near = d < 12;
      const pulse = near && chase ? 0.65 + 0.35 * Math.sin(now * 9) : 1;
      g.globalAlpha = (edge ? 0.45 : 1) * pulse;
      g.fillStyle = chase ? '#ff3b2a' : '#c98a3a';
      g.beginPath(); g.arc(px, py, (near ? 3.2 : 2.5) * k, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;

    // dm: enemy fire pings
    const pnow = performance.now();
    this.pings = this.pings.filter((p) => pnow - p.t < 1200);
    for (const p of this.pings) {
      const dx = p.x - pp.x, dz = p.z - pp.z;
      let u = dx * rx + dz * rz;
      let v = dx * nfx + dz * nfz;
      const d = Math.hypot(u, v);
      if (d > RANGE) { u *= RANGE / d; v *= RANGE / d; }
      const px = R + (u / RANGE) * (R - 5 * k);
      const py = R - (v / RANGE) * (R - 5 * k);
      g.globalAlpha = Math.max(0.15, 1 - (pnow - p.t) / 1200);
      g.fillStyle = '#ff5d3a';
      g.beginPath(); g.arc(px, py, 3 * k, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;

    // you
    g.fillStyle = '#e8f2f0';
    g.beginPath(); g.moveTo(R, R - 5 * k); g.lineTo(R + 3.6 * k, R + 4 * k); g.lineTo(R - 3.6 * k, R + 4 * k); g.closePath(); g.fill();
    g.restore();

    g.strokeStyle = 'rgba(120,190,190,0.55)'; g.lineWidth = 1.5 * k;
    g.beginPath(); g.arc(R, R, R - 1, 0, Math.PI * 2); g.stroke();
  }
}
