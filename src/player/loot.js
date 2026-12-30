/**
 * LOOT — supply crates scattered over the map for SOLDIER COMBAT, plus the
 * BACKPACK panel (PACK button, top-left) that shows what you carry.
 *
 * Crates stand on walkable ground with a tall coloured light beam so you can
 * spot them from the sky and across the map: green = common, blue = rare,
 * gold = legendary. Walk into one to take it (auto-pickup, no menu). Crates do
 * not respawn. Single-player only.
 */
import * as THREE from 'three';
import * as MP from '../backend/mp.js';
import { CONFIG } from '../config.js';
import { isWalkable } from '../world/nav.js';

const TIERS = {
  common: { color: 0x58ff7a, css: '#58ff7a', n: 1 },
  rare: { color: 0x4ab4ff, css: '#4ab4ff', n: 2 },
  legend: { color: 0xffc43c, css: '#ffc43c', n: 2 }
};
const POOL = {
  common: [
    { label: 'AMMO +40', ammo: 40 }, { label: 'BASIC MEDKIT', kit: 'basic' }, { label: 'FRAG GRENADE', kit: 'gren' }, { label: 'SMOKE GRENADE', kit: 'smoke' }
  ],
  rare: [
    { label: 'ADVANCED MEDKIT', kit: 'advanced' }, { label: 'KEVLAR +50', armor: 50 }, { label: 'AMMO +90', ammo: 90 }, { label: 'FRAG GRENADE x2', kit: 'gren', n: 2 }, { label: 'INCENDIARY GRENADE', kit: 'fire' }
  ],
  legend: [
    { label: 'EMERGENCY MEDKIT', kit: 'emergency' }, { label: 'KEVLAR VEST +100', armor: 100 }, { label: 'AMMO +160', ammo: 160 }
  ]
};
const COUNT = 16, SPACING = 12;

export class Loot {
  constructor(ctx) {
    this.game = ctx.game; this.hud = ctx.hud; this.audio = ctx.audio; this.scene = ctx.scene;
    this.crates = [];
    this.active = false;
    this.t = 0;
    this._box = new THREE.BoxGeometry(0.75, 0.46, 0.52);
    this._lid = new THREE.BoxGeometry(0.79, 0.07, 0.56);
    this._beam = new THREE.CylinderGeometry(0.32, 0.32, 40, 10, 1, true);
    this._body = new THREE.MeshStandardMaterial({ color: 0x4a5237, roughness: 0.8 });
    this._mats = {};
    for (const k in TIERS) {
      this._mats[k] = {
        lid: new THREE.MeshBasicMaterial({ color: TIERS[k].color }),
        beam: new THREE.MeshBasicMaterial({ color: TIERS[k].color, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide, fog: false })
      };
    }
    this._buildPack();
  }

  start() {
    if (this.active || MP.inRoom()) return;
    this.clear();
    this.active = true;
    const b = CONFIG.world.bounds || { x0: -74, z0: -98, x1: 74, z1: 40 };
    const sp = this.game.playerPos;
    let tries = 0;
    while (this.crates.length < COUNT && tries++ < 600) {
      const x = b.x0 + 6 + Math.random() * (b.x1 - b.x0 - 12), z = b.z0 + 6 + Math.random() * (b.z1 - b.z0 - 12);
      if (!isWalkable(x, z) || !isWalkable(x + 1.2, z) || !isWalkable(x - 1.2, z) || !isWalkable(x, z + 1.2) || !isWalkable(x, z - 1.2)) continue;
      if (this.crates.some((c) => Math.hypot(c.x - x, c.z - z) < SPACING)) continue;
      const r = Math.random();
      this._spawn(x, z, r < 0.08 ? 'legend' : r < 0.38 ? 'rare' : 'common');
    }
  }

  _spawn(x, z, tier) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(this._box, this._body); body.position.y = 0.23;
    const lid = new THREE.Mesh(this._lid, this._mats[tier].lid); lid.position.y = 0.5;
    const beam = new THREE.Mesh(this._beam, this._mats[tier].beam); beam.position.y = 20;
    g.add(body, lid, beam);
    g.position.set(x, 0, z); g.rotation.y = Math.random() * Math.PI;
    this.scene.add(g);
    this.crates.push({ g, x, z, tier, beam, lid });
  }

  clear() {
    for (const c of this.crates) this.scene.remove(c.g);
    this.crates.length = 0;
    this.active = false;
  }
  stop() { this.clear(); }

  update(dt, pp) {
    this._packTick(dt);
    if (!this.active) return;
    this.t += dt;
    for (let i = this.crates.length - 1; i >= 0; i--) {
      const c = this.crates[i];
      
      c.lid.position.y = 0.5 + Math.sin(this.t * 2.4 + i) * 0.025;
      if (Math.hypot(pp.x - c.x, pp.z - c.z) < 1.7 && !this.game.dead && this.game.mode === 'walk' && !this.game.drop?.active) {
        this._take(c); this.scene.remove(c.g); this.crates.splice(i, 1);
      }
    }
  }

  _take(c) {
    const T = TIERS[c.tier], pool = POOL[c.tier], got = [];
    const picks = new Set();
    while (picks.size < Math.min(T.n, pool.length)) picks.add(Math.floor(Math.random() * pool.length));
    const g = this.game;
    for (const i of picks) {
      const it = pool[i];
      if (it.ammo) { g.addAmmo(it.ammo); got.push(it.label); }
      else if (it.armor) {
        g.armor = Math.min(100, (g.armor || 0) + it.armor);
        g.supplies?.setArmor?.(g.armor); this.hud.setArmor?.(g.armor); got.push(it.label);
      } else if (it.kit) {
        const n = g.supplies?.give?.(it.kit, it.n || 1) || 0;
        got.push(n ? it.label : it.label + ' (FULL)');
      }
    }
    this.hud.notify('LOOT — ' + got.join('  +  '));
    this.audio.pickupBlip?.();
  }

  /* ----------------------------------------------------------- backpack */
  _buildPack() {
    const btn = document.createElement('button');
    btn.className = 'packbtn'; btn.textContent = 'PACK';
    const panel = document.createElement('div');
    panel.className = 'packpanel'; panel.style.display = 'none';
    panel.innerHTML = '<div class="pk"><b>BACKPACK</b><u>×</u><div class="pkgrid"></div></div>';
    this.packBtn = btn; this.pack = panel; this.packGrid = panel.querySelector('.pkgrid');
    const host = document.getElementById('lstack') || document.body;
    host.appendChild(btn);
    (this.hud.el?.hud || document.body).appendChild(panel);
    const toggle = (e) => { e.preventDefault(); e.stopPropagation(); this._togglePack(); };
    btn.addEventListener('touchstart', toggle, { passive: false });
    btn.addEventListener('click', toggle);
    panel.addEventListener('touchstart', (e) => { e.stopPropagation(); if (e.target === panel || e.target.tagName === 'U') this._togglePack(false); }, { passive: true });
    panel.addEventListener('click', (e) => { e.stopPropagation(); if (e.target === panel || e.target.tagName === 'U') this._togglePack(false); });
    addEventListener('keydown', (e) => { if (e.code === 'KeyB' && !e.repeat && this.game.combatMode) this._togglePack(); });
  }
  _togglePack(force) {
    const open = force ?? this.pack.style.display === 'none';
    this.pack.style.display = open ? 'flex' : 'none';
    if (open) this._drawPack(true);
  }
  _packTick(dt) {
    const show = !!this.game.combatMode;
    if (this.packBtn.style.display !== (show ? '' : 'none')) this.packBtn.style.display = show ? '' : 'none';
    if (!show && this.pack.style.display !== 'none') this.pack.style.display = 'none';
    if (this.pack.style.display !== 'none') { this._pt = (this._pt || 0) - dt; if (this._pt <= 0) { this._pt = 0.4; this._drawPack(); } }
  }
  _drawPack() {
    const s = this.game.supplies?.snapshot?.(); if (!s) return;
    const w = this.game.weapon || window.__WZ__?.weapon;
    const cell = (name, val, sub, cls = '') => `<div class="pkc ${cls}"><em>${name}</em><strong>${val}</strong><span>${sub || ''}</span></div>`;
    const html =
      cell('BASIC MEDKIT', s.basic, '+30 HP', s.basic ? 'on' : '') +
      cell('ADV. MEDKIT', s.advanced, '+60 HP', s.advanced ? 'on' : '') +
      cell('EMERGENCY KIT', s.emergency, '+100 HP', s.emergency ? 'on' : '') +
      cell('FRAG GRENADE', s.gren, 'max 4', s.gren ? 'on' : '') +
      cell('SMOKE GRENADE', s.smoke, 'max 3', s.smoke ? 'on' : '') +
      cell('INCENDIARY', s.fire, 'max 3', s.fire ? 'on' : '') +
      cell('KEVLAR', Math.round(this.game.armor || s.armor || 0) + '%', 'soaks 60%', (this.game.armor || s.armor) ? 'on' : '') +
      cell('AMMO RESERVE', w?.reserve ?? '–', (w?.def?.name || '').toString().slice(0, 14), 'on') +
      cell('CREDITS', s.credits, '', '');
    if (this._last !== html) { this.packGrid.innerHTML = html; this._last = html; }
  }
}
