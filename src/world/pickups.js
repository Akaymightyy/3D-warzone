/**
 * Ammunition pickups — GLB ammo props scattered across the map.
 * Walk close to collect (auto within 1.7 m). Bobbing + spinning + amber
 * ground glow makes them read as pickups, not scenery. Collected pickups
 * respawn after a delay so ammo stays finite but the fight never dies.
 */
import * as THREE from 'three';
import { mergeStatic } from './merge.js';
import { CONFIG } from '../config.js';

function glowTexture(rgb = '255,190,90') {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const rad = g.createRadialGradient(64, 64, 6, 64, 64, 62);
  rad.addColorStop(0, `rgba(${rgb},0.9)`);
  rad.addColorStop(0.4, `rgba(${rgb},0.35)`);
  rad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = rad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  return t;
}

export class AmmoPickups {
  /** @param ctx { scene, game } @param loader GLTFLoader */
  constructor(ctx, loader) {
    this.scene = ctx.scene;
    this.game = ctx.game;
    this.audio = ctx.audio;
    this.items = [];
    this.time = 0;
    this._glowTex = glowTexture();
    this._greenTex = glowTexture('90,255,140');
  }

  async load(loader) {
    const [ammoGltf, magsGltf] = await Promise.all([
      new Promise((res, rej) => loader.load('/models/pickup_ammo.glb', res, undefined, rej)),
      new Promise((res, rej) => loader.load('/models/pickup_mags.glb', res, undefined, rej))
    ]);
    this.rawAmmo = ammoGltf.scene;
    this.rawMags = magsGltf.scene;
    mergeStatic(this.rawAmmo, [...this.rawAmmo.children]);
    mergeStatic(this.rawMags, [...this.rawMags.children]);
    this._place();
  }

  _place() {
    for (const p of CONFIG.ammoPickups.points) {
      const med = p.type === 'medkit';
      const src = p.type === 'mags' ? this.rawMags : this.rawAmmo;
      const obj = med ? this._medkit(p.size) : src.clone(true);
      if (!med) {
        // normalize footprint
        const box = new THREE.Box3().setFromObject(obj);
        const dims = new THREE.Vector3(); box.getSize(dims);
        const s = p.size / Math.max(dims.x, dims.y, dims.z);
        obj.scale.setScalar(s);
        const box2 = new THREE.Box3().setFromObject(obj);
        obj.position.y -= box2.min.y;
      }
      if (!med) obj.traverse((n) => {
        if (n.isMesh) {
          n.castShadow = false; n.receiveShadow = true;
          if (n.material) {
            n.material = n.material.clone();
            n.material.metalness = Math.min(n.material.metalness ?? 1, 0.4);
            n.material.roughness = Math.max(n.material.roughness ?? 1, 0.6);
            if (n.material.color) n.material.color.multiplyScalar(0.9);
          }
        }
      });

      const holder = new THREE.Group();
      holder.position.set(p.x, 0, p.z);
      holder.add(obj);
      obj.position.y = 0.14;                      // hover slightly

      // amber glow ring on the ground
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: med ? this._greenTex : this._glowTex, transparent: true, opacity: 0.85,
        blending: THREE.AdditiveBlending, depthWrite: false
      }));
      glow.scale.set(p.size * 3.2, p.size * 3.2, 1);
      glow.position.y = 0.08;
      holder.add(glow);

      this.scene.add(holder);

      this.items.push({
        holder, obj, glow, med, x: p.x, z: p.z,
        available: true, respawnAt: 0, phase: Math.random() * Math.PI * 2
      });
    }
  }

  /** white first-aid box with a red cross (2 shared materials, 3 meshes) */
  _medkit(size) {
    this._medMats = this._medMats || {
      box: new THREE.MeshStandardMaterial({ color: 0xe9e6dd, roughness: 0.6 }),
      red: new THREE.MeshStandardMaterial({ color: 0xc0261e, roughness: 0.5 })
    };
    const g = new THREE.Group();
    const w = size, h = size * 0.62, d = size * 0.7;
    const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this._medMats.box);
    box.position.y = h / 2;
    const c1 = new THREE.Mesh(new THREE.BoxGeometry(w * 0.56, 0.012, d * 0.17), this._medMats.red);
    const c2 = new THREE.Mesh(new THREE.BoxGeometry(w * 0.16, 0.012, d * 0.6), this._medMats.red);
    c1.position.y = c2.position.y = h + 0.004;
    g.add(box, c1, c2);
    return g;
  }

  reset() {
    for (const it of this.items) { it.available = true; it.holder.visible = true; }
  }

  update(dt, playerPos) {
    this.time += dt;
    for (const it of this.items) {
      if (!it.available) {
        if (this.time >= it.respawnAt) {
          it.available = true;
          it.holder.visible = true;
          it.glow.material.opacity = 0.85;
        }
        continue;
      }
      // bob + spin
      it.obj.rotation.y += dt * 1.6;
      it.obj.position.y = 0.14 + Math.sin(this.time * 2.2 + it.phase) * 0.045;
      const pulse = 0.7 + Math.sin(this.time * 3 + it.phase) * 0.15;
      it.glow.material.opacity = pulse;

      // collect
      const d = Math.hypot(playerPos.x - it.x, playerPos.z - it.z);
      if (d < 1.7 && !(it.med && this.game.health >= 100)) {
        it.available = false;
        it.holder.visible = false;
        it.respawnAt = this.time + CONFIG.ammoPickups.respawnDelay;
        if (it.med) this.game.heal(CONFIG.ammoPickups.healAmount);
        else this.game.addAmmo(CONFIG.ammoPickups.amount);
        this.audio.pickupBlip();
      }
    }
  }
}
