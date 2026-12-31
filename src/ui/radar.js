/**
 * Small circular radar (top-left). "Up" is where you are looking, so a zombie
 * dot at the bottom is behind you. Red = chasing you, dim orange = wandering,
 * dots past the range stick to the rim. Redrawn ~12x/s (cheap 2D canvas).
 *
 * Contacts: zombies (round dots, orange/red), hostile soldiers (red diamonds,
 * pulse bright white-red the moment they fire), allied soldiers (green dots),
 * DM enemy-fire pings. All reuse the same camera-heading projection.
 */
import * as THREE from 'three';

const RANGE = 45;        // metres to the rim
const SIZE = 112;        // css px (CoD-style rounded-square minimap)
const DEAD = 3;
const FIRE_PULSE_MS = 1200;   // a soldier who fired this recently blinks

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
    const rr = 10 * k;
    g.beginPath(); g.roundRect(1, 1, S - 2, S - 2, rr); g.clip();
    g.fillStyle = 'rgba(10,14,16,0.72)'; g.fillRect(0, 0, S, S);
    g.strokeStyle = 'rgba(255,255,255,0.10)'; g.lineWidth = 1 * k;
    for (const f of [0.5]) { g.strokeRect(R - (R - 2) * f, R - (R - 2) * f, (R - 2) * f * 2, (R - 2) * f * 2); }
    g.beginPath(); g.moveTo(R, 2); g.lineTo(R, S - 2); g.moveTo(2, R); g.lineTo(S - 2, R); g.stroke();

    // view cone (the camera's field of view, pointing up)
    const half = THREE.MathUtils.degToRad(this.camera.fov * this.camera.aspect * 0.5);
    const wedge = Math.min(1.0, half);
    g.fillStyle = 'rgba(255,255,255,0.11)';
    g.beginPath(); g.moveTo(R, R);
    g.arc(R, R, R - 2, -Math.PI / 2 - wedge, -Math.PI / 2 + wedge); g.closePath(); g.fill();

    // heading from the camera so it also works in the truck
    this.camera.getWorldDirection(this._d);
    const fx = this._d.x, fz = this._d.z;
    const fl = Math.hypot(fx, fz) || 1;
    const nfx = fx / fl, nfz = fz / fl;
    const rx = -nfz, rz = nfx;                    // right-hand vector on the ground
    const pp = this.game.playerPos;

    // STORM: purple gas outside the safe circle, white ring = where the next circle is closing to
    const st = this.game.storm;
    if (st?.active) {
      const sc = (R - 5 * k) / RANGE;
      const ring = (z) => { const dx = z.x - pp.x, dz = z.z - pp.z; return [R + (dx * rx + dz * rz) * sc, R - (dx * nfx + dz * nfz) * sc, z.r * sc]; };
      const [zx, zy, zr] = ring(st.zone);
      g.save();
      g.beginPath(); g.rect(0, 0, S, S); g.arc(zx, zy, Math.max(0.5, zr), 0, Math.PI * 2);
      g.fillStyle = 'rgba(140,50,230,0.38)'; g.fill('evenodd');
      g.strokeStyle = 'rgba(190,120,255,0.95)'; g.lineWidth = 1.6 * k;
      g.beginPath(); g.arc(zx, zy, Math.max(0.5, zr), 0, Math.PI * 2); g.stroke();
      if (st.state !== 'done') {
        const [tx, ty, tr] = ring(st.target);
        g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 1.2 * k; g.setLineDash([4 * k, 3 * k]);
        g.beginPath(); g.arc(tx, ty, Math.max(0.5, tr), 0, Math.PI * 2); g.stroke();
      }
      g.restore();
    }

    // OBJECTIVE SITES (relay zones): yellow ring + letter, pinned to the rim with a chevron when out of range;
    // pulses red while a relay is armed there
    const rs = this.game.relay;
    if (rs?.sites?.length) {
      const sc = (R - 5 * k) / RANGE;
      const nowT = performance.now() / 1000;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      for (const s of rs.sites) {
        const dx = s.x - pp.x, dz = s.z - pp.z;
        let u = dx * rx + dz * rz, v = dx * nfx + dz * nfz;
        const mx = Math.max(Math.abs(u), Math.abs(v));
        const edge = mx > RANGE * 0.92;
        if (edge) { const f = RANGE * 0.92 / mx; u *= f; v *= f; }
        const px = R + u * sc, py = R - v * sc;
        const live = rs.state === 'armed' && rs.site === s;
        const spent = rs.state === 'cooldown' && rs.site === s;
        const col = live ? (Math.sin(nowT * 8) > 0 ? '#ff3b2a' : '#ff9a8a') : spent ? '#8a8f94' : '#ffc828';
        g.globalAlpha = edge ? 0.9 : 1;
        g.strokeStyle = col; g.fillStyle = col;
        if (!edge) { g.lineWidth = 1.4 * k; g.beginPath(); g.arc(px, py, Math.max(4.5 * k, s.r * sc), 0, Math.PI * 2); g.stroke(); }
        g.font = `bold ${(edge ? 8.5 : 9) * k}px sans-serif`;
        if (edge) {                                  // chevron pointing at the site + the letter
          const ang = Math.atan2(-(v), u);           // screen-space direction (y down)
          g.save(); g.translate(px, py); g.rotate(ang);
          g.beginPath(); g.moveTo(5 * k, 0); g.lineTo(-3 * k, -4 * k); g.lineTo(-3 * k, 4 * k); g.closePath(); g.fill();
          g.restore();
          g.fillText(s.id, px - Math.cos(ang) * 8 * k, py - Math.sin(ang) * 8 * k);
        } else g.fillText(s.id, px, py + 0.5 * k);
      }
      g.globalAlpha = 1;
    }

    // loot crates: small coloured squares (green common / blue rare / gold legendary)
    const lc = this.game.loot?.crates;
    if (lc?.length) {
      const sc = (R - 5 * k) / RANGE;
      for (const c of lc) {
        const dx = c.x - pp.x, dz = c.z - pp.z;
        const u = (dx * rx + dz * rz) * sc, v = (dx * nfx + dz * nfz) * sc;
        if (Math.abs(u) > R - 7 * k || Math.abs(v) > R - 7 * k) continue;
        g.fillStyle = c.tier === 'legend' ? '#ffc43c' : c.tier === 'rare' ? '#4ab4ff' : '#58ff7a';
        g.fillRect(R + u - 2 * k, R - v - 2 * k, 4 * k, 4 * k);
      }
    }

    const now = performance.now() / 1000;
    const nowMs = performance.now();
    for (const z of this.game.zombieTargets()) {
      if (z.state === DEAD) continue;
      const dx = z.pos.x - pp.x, dz = z.pos.z - pp.z;
      let u = dx * rx + dz * rz;                   // screen right
      let v = dx * nfx + dz * nfz;                 // screen up
      let d = Math.hypot(u, v);
      let edge = false;
      const mx = Math.max(Math.abs(u), Math.abs(v));
      if (mx > RANGE) { u *= RANGE / mx; v *= RANGE / mx; edge = true; }
      const px = R + (u / RANGE) * (R - 5 * k);
      const py = R - (v / RANGE) * (R - 5 * k);
      const chase = z.state === 1 || z.state === 2;
      const near = d < 12;
      const pulse = near && chase ? 0.65 + 0.35 * Math.sin(now * 9) : 1;
      g.globalAlpha = (edge ? 0.45 : 1) * pulse;
      g.fillStyle = chase ? '#ff3b2a' : '#c98a3a';
      g.beginPath(); g.arc(px, py, (near ? 3.2 : 2.5) * k, 0, Math.PI * 2); g.fill();
    }

    // hostile soldiers (SOLDIER COMBAT): red diamonds, bigger when close,
    // bright pulse for ~1.2 s after they fire. Dead / despawned drop out.
    const hs = this.game.hostiles?.squads;
    if (hs) {
      for (const s of hs) {
        if (s.state === 5) continue;               // Hostiles STATE.DEAD
        const dx = s.pos.x - pp.x, dz = s.pos.z - pp.z;
        let u = dx * rx + dz * rz;
        let v = dx * nfx + dz * nfz;
        let d = Math.hypot(u, v);
        let edge = false;
        if (d > RANGE) { u *= RANGE / d; v *= RANGE / d; d = RANGE; edge = true; }
        const px = R + (u / RANGE) * (R - 5 * k);
        const py = R - (v / RANGE) * (R - 5 * k);
        const near = d < 14;
        const r = (near ? 3.4 : 2.6) * k;
        const firing = s._fireT && (nowMs - s._fireT < FIRE_PULSE_MS);
        const pulse = firing ? 0.55 + 0.45 * Math.sin(now * 14) : 1;
        g.globalAlpha = (edge ? 0.5 : 1) * pulse;
        g.fillStyle = firing ? '#ff2213' : '#e03325';
        g.beginPath();
        g.moveTo(px, py - r * 1.25); g.lineTo(px + r, py); g.lineTo(px, py + r * 1.25); g.lineTo(px - r, py);
        g.closePath(); g.fill();
        if (firing) {                              // white-hot centre while shooting
          g.fillStyle = '#ffd9c8';
          g.beginPath(); g.arc(px, py, r * 0.38, 0, Math.PI * 2); g.fill();
        }
      }
    }

    // allied soldiers: green dots — never read as hostiles
    const as = this.game.soldiers?.soldiers;
    if (as) {
      for (const a of as) {
        if (a.state === 5) continue;               // Soldiers STATE.DEAD
        const dx = a.pos.x - pp.x, dz = a.pos.z - pp.z;
        let u = dx * rx + dz * rz;
        let v = dx * nfx + dz * nfz;
        const d = Math.hypot(u, v);
        const px = R + (u / RANGE) * (R - 5 * k);
        const py = R - (v / RANGE) * (R - 5 * k);
        g.globalAlpha = d > RANGE ? 0.5 : 1;
        g.fillStyle = '#3ddc6a';
        g.beginPath(); g.arc(px, py, 2.4 * k, 0, Math.PI * 2); g.fill();
      }
    }
    g.globalAlpha = 1;

    // enemy soldiers (red squares, bright when they have spotted you), robots (amber diamonds), your squad (blue)
    const blip = (e, kind, hot) => {
      const dx = e.pos.x - pp.x, dz = e.pos.z - pp.z;
      let u = dx * rx + dz * rz, v = dx * nfx + dz * nfz;
      const d = Math.hypot(u, v), mx = Math.max(Math.abs(u), Math.abs(v));
      let edge = false;
      if (mx > RANGE) { u *= RANGE / mx; v *= RANGE / mx; edge = true; }
      const px = R + (u / RANGE) * (R - 5 * k), py = R - (v / RANGE) * (R - 5 * k);
      const s = (d < 14 ? 3.6 : 3) * k;
      g.globalAlpha = (edge ? 0.5 : 1) * (hot && d < 25 ? 0.7 + 0.3 * Math.sin(now * 10) : 1);
      if (kind === 'ally') { g.fillStyle = '#4aa8ff'; g.beginPath(); g.arc(px, py, 2.6 * k, 0, Math.PI * 2); g.fill(); return; }
      g.fillStyle = kind === 'robot' ? '#ffb000' : (hot ? '#ff2a2a' : '#c43a3a');
      g.beginPath();
      if (kind === 'robot') { g.moveTo(px, py - s * 1.2); g.lineTo(px + s * 1.2, py); g.lineTo(px, py + s * 1.2); g.lineTo(px - s * 1.2, py); g.closePath(); }
      else g.rect(px - s, py - s, s * 2, s * 2);
      g.fill();
    };
    for (const h of this.game.hostileTargets?.() || []) blip(h, 'hostile', h.state !== 0);
    for (const r of this.game.robotTargets?.() || []) blip(r, 'robot', false);
    for (const a of this.game.soldiers?.soldiers || []) if (a.state !== DEAD && a.pos) blip(a, 'ally', false);
    g.globalAlpha = 1;


    // dm: enemy fire pings
    const pnow = performance.now();
    this.pings = this.pings.filter((p) => pnow - p.t < 1200);
    for (const p of this.pings) {
      const dx = p.x - pp.x, dz = p.z - pp.z;
      let u = dx * rx + dz * rz;
      let v = dx * nfx + dz * nfz;
      const mx = Math.max(Math.abs(u), Math.abs(v));
      if (mx > RANGE) { u *= RANGE / mx; v *= RANGE / mx; }
      const px = R + (u / RANGE) * (R - 5 * k);
      const py = R - (v / RANGE) * (R - 5 * k);
      g.globalAlpha = Math.max(0.15, 1 - (pnow - p.t) / 1200);
      g.fillStyle = '#ff5d3a';
      g.beginPath(); g.arc(px, py, 3 * k, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;

    // you
    g.fillStyle = '#ffc43c';
    g.beginPath(); g.moveTo(R, R - 5 * k); g.lineTo(R + 3.6 * k, R + 4 * k); g.lineTo(R - 3.6 * k, R + 4 * k); g.closePath(); g.fill();
    g.restore();

    g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 2 * k;
    g.beginPath(); g.roundRect(1, 1, S - 2, S - 2, 10 * k); g.stroke();
  }
}
