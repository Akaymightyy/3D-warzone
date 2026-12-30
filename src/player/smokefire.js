/**
 * FIELD EFFECTS — what the SMOKE and INCENDIARY grenades leave behind.
 *
 * SMOKE: a cloud of soft sprites (~4 m radius, ~18 s). Hostile soldiers cannot
 *   SEE through it: game.smokeBlocks(ax,az,bx,bz) is consulted by hostiles.js
 *   (spotting + aimed-fire line of sight). They keep shooting at the last
 *   spot they saw you, which is the whole point of popping smoke.
 * FIRE: a burning patch (~3.4 m radius, ~9 s). Ticks damage on zombies, enemy
 *   soldiers and the player standing in it. No dynamic lights (they force
 *   shader recompiles) — flames are additive sprites + a ground glow.
 *
 * Purely local visuals; damage routes through the same game.hitHostile /
 * game.zombieDamage hooks the frag blast uses (co-op aware).
 */
import * as THREE from 'three';

const SMOKE_R = 4.2, SMOKE_LIFE = 18, SMOKE_FADE = 5, SMOKE_PUFFS = 24, SMOKE_MAX = 3;
const FIRE_R = 3.4, FIRE_LIFE = 9, FIRE_TICK = 0.4, FIRE_FLAMES = 16, FIRE_MAX = 3;
const FIRE_DMG = 14, FIRE_DMG_PLAYER = 5;

function radialTex(stops, size = 64) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [t, col] of stops) grad.addColorStop(t, col);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createFieldEffects({ game, root, audio }) {
  const smokeTex = radialTex([[0, 'rgba(255,255,255,0.95)'], [0.45, 'rgba(255,255,255,0.55)'], [1, 'rgba(255,255,255,0)']]);
  const flameTex = radialTex([[0, 'rgba(255,240,170,1)'], [0.3, 'rgba(255,150,40,0.85)'], [0.7, 'rgba(210,50,10,0.35)'], [1, 'rgba(120,20,0,0)']]);
  const glowTex = radialTex([[0, 'rgba(255,140,40,0.75)'], [0.6, 'rgba(200,60,10,0.3)'], [1, 'rgba(120,20,0,0)']], 96);

  const smokes = [];
  const fires = [];

  /* ------------------------------------------------------------ smoke */
  function spawnSmoke(point) {
    if (smokes.length >= SMOKE_MAX) dispose(smokes.shift());
    const group = new THREE.Group();
    group.position.set(point.x, 0, point.z);
    const puffs = [];
    for (let i = 0; i < SMOKE_PUFFS; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * SMOKE_R * 0.8;
      const mat = new THREE.SpriteMaterial({
        map: smokeTex, transparent: true, depthWrite: false, opacity: 0,
        color: new THREE.Color().setHSL(0.58, 0.05, 0.46 + Math.random() * 0.12)
      });
      const sp = new THREE.Sprite(mat);
      const base = 4.2 + Math.random() * 2.8;
      sp.position.set(Math.cos(a) * r, 0.4 + Math.random() * 2.6, Math.sin(a) * r);
      sp.scale.setScalar(base * 0.3);
      group.add(sp);
      puffs.push({ sp, base, a, r, y: sp.position.y, spin: (Math.random() - 0.5) * 0.25, delay: Math.random() * 0.5 });
    }
    root.add(group);
    smokes.push({ x: point.x, z: point.z, t: 0, group, puffs, dens: 0 });
    audio?._noiseBurst?.({ dur: 1.6, freq: 3200, q: 0.5, gain: 0.35, type: 'highpass', decay: 2.2 });
    game.hostiles?.alert?.(point, 25);   // the pop is heard, not seen through
  }

  function updateSmoke(s, dt) {
    s.t += dt;
    const grow = Math.min(1, s.t / 2.2);                       // billows out for ~2 s
    const fade = s.t > SMOKE_LIFE - SMOKE_FADE ? Math.max(0, (SMOKE_LIFE - s.t) / SMOKE_FADE) : 1;
    s.dens = grow * fade;
    for (const p of s.puffs) {
      const k = Math.max(0, Math.min(1, (s.t - p.delay) / 1.8));
      const e = 1 - (1 - k) * (1 - k);
      p.sp.position.x = Math.cos(p.a + s.t * p.spin) * p.r * (0.35 + 0.65 * e);
      p.sp.position.z = Math.sin(p.a + s.t * p.spin) * p.r * (0.35 + 0.65 * e);
      p.sp.position.y = p.y + s.t * 0.06 + e * 0.4;
      p.sp.scale.setScalar(p.base * (0.3 + 0.7 * e));
      p.sp.material.opacity = 0.62 * e * fade;
      p.sp.material.rotation += p.spin * dt;
    }
  }

  /** true when a thick smoke cloud sits on the segment a→b (XZ plane) */
  function smokeBlocks(ax, az, bx, bz) {
    if (!smokes.length) return false;
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz;
    if (len2 < 9) return false;                          // point blank: he sees you through the haze
    for (const s of smokes) {
      if (s.dens < 0.55) continue;
      const t = Math.max(0, Math.min(1, ((s.x - ax) * dx + (s.z - az) * dz) / len2));
      const cx = ax + dx * t - s.x, cz = az + dz * t - s.z;
      const r = SMOKE_R * 0.85;
      if (cx * cx + cz * cz < r * r) return true;
    }
    return false;
  }

  /* ------------------------------------------------------------- fire */
  function spawnFire(point) {
    if (fires.length >= FIRE_MAX) dispose(fires.shift());
    const group = new THREE.Group();
    group.position.set(point.x, 0, point.z);
    const glowMat = new THREE.SpriteMaterial({
      map: glowTex, transparent: true, depthWrite: false, opacity: 0,
      blending: THREE.AdditiveBlending
    });
    const glow = new THREE.Sprite(glowMat);
    glow.position.y = 0.25;
    glow.scale.setScalar(FIRE_R * 2.6);
    group.add(glow);
    const flames = [];
    for (let i = 0; i < FIRE_FLAMES; i++) {
      const mat = new THREE.SpriteMaterial({
        map: flameTex, transparent: true, depthWrite: false, opacity: 0,
        blending: THREE.AdditiveBlending
      });
      const sp = new THREE.Sprite(mat);
      group.add(sp);
      flames.push({ sp, a: Math.random() * Math.PI * 2, r: Math.sqrt(Math.random()) * FIRE_R * 0.85, ph: Math.random() * 6.28, sz: 1.1 + Math.random() * 1.1 });
    }
    // a few dark soot puffs drifting up
    const soot = [];
    for (let i = 0; i < 5; i++) {
      const mat = new THREE.SpriteMaterial({ map: smokeTex, transparent: true, depthWrite: false, opacity: 0, color: 0x2a2623 });
      const sp = new THREE.Sprite(mat);
      group.add(sp);
      soot.push({ sp, ph: Math.random() * 6.28, a: Math.random() * 6.28 });
    }
    root.add(group);
    fires.push({ x: point.x, z: point.z, y: point.y, t: 0, tick: 0.15, group, glow, flames, soot });
    audio?._noiseBurst?.({ dur: 0.55, freq: 380, q: 0.7, gain: 0.5, type: 'lowpass', decay: 5 });
    game.hostiles?.alert?.(point, 30);
    game.zombieMgr?.alert?.(point);
  }

  function updateFire(f, dt) {
    f.t += dt;
    const on = Math.min(1, f.t / 0.5);
    const off = f.t > FIRE_LIFE - 1.8 ? Math.max(0, (FIRE_LIFE - f.t) / 1.8) : 1;
    const k = on * off;
    f.glow.material.opacity = 0.85 * k * (0.85 + 0.15 * Math.sin(f.t * 17));
    for (const fl of f.flames) {
      const w = f.t * 7 + fl.ph;
      const fl1 = 0.75 + 0.25 * Math.sin(w) * Math.sin(w * 1.7 + 1);
      fl.sp.position.set(Math.cos(fl.a) * fl.r, 0.35 + fl.sz * 0.45 * fl1, Math.sin(fl.a) * fl.r);
      fl.sp.scale.set(fl.sz * 0.9 * fl1, fl.sz * 1.7 * fl1, 1);
      fl.sp.material.opacity = k * (0.7 + 0.3 * Math.sin(w * 2.1));
    }
    for (const s of f.soot) {
      const u = ((f.t * 0.35 + s.ph) % 2.4) / 2.4;
      s.sp.position.set(Math.cos(s.a) * 1.2 + u * 0.8, 1.2 + u * 4.2, Math.sin(s.a) * 1.2);
      s.sp.scale.setScalar(1.6 + u * 3.2);
      s.sp.material.opacity = 0.35 * k * Math.sin(u * Math.PI);
    }
    // damage ticks
    f.tick -= dt;
    if (f.tick > 0 || off <= 0.2) return;
    f.tick = FIRE_TICK;
    for (const z of game.zombieTargets?.() || []) {
      if (z.pos.y > f.y + 3.2) continue;
      if (Math.hypot(z.pos.x - f.x, z.pos.z - f.z) < FIRE_R) game.zombieDamage(z, FIRE_DMG, z.pos.clone().setY(1));
    }
    for (const h of game.hostileTargets?.() || []) {
      if (Math.hypot(h.pos.x - f.x, h.pos.z - f.z) < FIRE_R) game.hitHostile(h, FIRE_DMG, h.pos.clone().setY(1));
    }
    const p = game.playerPos;
    if (p && !game.dead && Math.hypot(p.x - f.x, p.z - f.z) < FIRE_R && p.y < f.y + 2.6) {
      game.damagePlayer(FIRE_DMG_PLAYER, { x: f.x, z: f.z }, 'fire');
    }
  }

  /* ------------------------------------------------------------ shared */
  function dispose(e) {
    if (!e) return;
    root.remove(e.group);
    e.group.traverse((o) => { if (o.material) o.material.dispose(); });
  }

  function update(dt) {
    for (let i = smokes.length - 1; i >= 0; i--) {
      const s = smokes[i];
      updateSmoke(s, dt);
      if (s.t >= SMOKE_LIFE) { dispose(s); smokes.splice(i, 1); }
    }
    for (let i = fires.length - 1; i >= 0; i--) {
      const f = fires[i];
      updateFire(f, dt);
      if (f.t >= FIRE_LIFE) { dispose(f); fires.splice(i, 1); }
    }
  }

  function reset() {
    while (smokes.length) dispose(smokes.pop());
    while (fires.length) dispose(fires.pop());
  }

  return {
    spawnSmoke, spawnFire, smokeBlocks, update, reset,
    get smokes() { return smokes; }, get fires() { return fires; }
  };
}
