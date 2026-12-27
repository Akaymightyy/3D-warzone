/**
 * Shared muzzle-flash effects, drawn in WORLD space at the real barrel tip:
 *   - crossed flame planes pointing down the barrel (looks right from any angle)
 *   - white-hot star flash
 *   - a few forward sparks
 *   - a short-lived grey smoke puff that drifts up
 * Used by enemy soldiers, allied soldiers, the third-person body and remote avatars.
 * (The first-person gun has its own flash sprite in the view-model scene; it only adds smoke from here.)
 * Everything is pooled: no allocation while shooting.
 */
import * as THREE from 'three';
import { flashTexture, dustTexture } from '../world/textures.js';

const V = THREE.Vector3;
const X = new V(1, 0, 0);

let _flame = null;
function flameTexture() {
  if (_flame) return _flame;
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const g = c.getContext('2d');
  const lg = g.createLinearGradient(0, 0, 128, 0);
  lg.addColorStop(0, 'rgba(255,255,240,1)');
  lg.addColorStop(0.3, 'rgba(255,214,120,0.96)');
  lg.addColorStop(0.7, 'rgba(255,140,40,0.55)');
  lg.addColorStop(1, 'rgba(255,90,20,0)');
  g.fillStyle = lg;
  g.beginPath();
  g.moveTo(0, 32);
  g.bezierCurveTo(26, 4, 84, 14, 128, 32);
  g.bezierCurveTo(84, 50, 26, 60, 0, 32);
  g.fill();
  _flame = new THREE.CanvasTexture(c);
  _flame.colorSpace = THREE.SRGBColorSpace;
  return _flame;
}

/**
 * World position of the barrel tip of a held gun object (its longest mesh, end farthest from `refPos`).
 * Cached per gun in gun.userData._body (same cache the AI uses).
 */
const _a = new V(), _b = new V(), _c = new V(), _sz = new V();
export function gunTip(gun, refPos, out) {
  if (!gun) return null;
  gun.updateWorldMatrix(true, true);
  let body = gun.userData._body;
  if (body === undefined) {
    let best = null, bl = 0;
    gun.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      o.geometry.boundingBox.getSize(_sz);
      const L = Math.max(_sz.x, _sz.y, _sz.z);
      if (L > bl) { bl = L; best = { mesh: o, axis: _sz.x >= _sz.y && _sz.x >= _sz.z ? 0 : _sz.y >= _sz.z ? 1 : 2 }; }
    });
    body = gun.userData._body = best;
  }
  if (!body) return null;
  const bb = body.mesh.geometry.boundingBox;
  bb.getCenter(_c);
  const A = body.axis === 0 ? 'x' : body.axis === 1 ? 'y' : 'z';
  _a.copy(_c); _a[A] = bb.min[A];
  _b.copy(_c); _b[A] = bb.max[A];
  _a.applyMatrix4(body.mesh.matrixWorld); _b.applyMatrix4(body.mesh.matrixWorld);
  const da = Math.hypot(_a.x - refPos.x, _a.z - refPos.z), db = Math.hypot(_b.x - refPos.x, _b.z - refPos.z);
  return out.copy(da > db ? _a : _b);
}

export class MuzzleFX {
  constructor(scene, quality = null) {
    this.scene = scene;
    this.quality = quality;
    this.group = new THREE.Group();
    this.group.name = 'muzzlefx';
    scene.add(this.group);

    // flames: two crossed planes per pooled flame
    const geo = new THREE.PlaneGeometry(1, 1); geo.translate(0.5, 0, 0);
    this.flames = [];
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: flameTexture(), transparent: true, opacity: 0, depthWrite: false,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
      const g = new THREE.Group();
      const p1 = new THREE.Mesh(geo, mat), p2 = new THREE.Mesh(geo, mat);
      p2.rotation.x = Math.PI / 2;
      g.add(p1, p2);
      p1.frustumCulled = p2.frustumCulled = false;
      g.visible = false;
      this.group.add(g);
      this.flames.push({ g, mat, life: 0, max: 0.06, len: 0.5, wid: 0.2 });
    }
    // star flash
    this.stars = [];
    for (let i = 0; i < 16; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTexture(), transparent: true, opacity: 0, depthWrite: false,
        blending: THREE.AdditiveBlending, fog: false }));
      s.visible = false; this.group.add(s);
      this.stars.push({ s, life: 0, max: 0.05, size: 0.3 });
    }
    // sparks
    this.sparks = [];
    for (let i = 0; i < 24; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTexture(), transparent: true, opacity: 0, depthWrite: false,
        blending: THREE.AdditiveBlending, fog: false, color: 0xffcc80 }));
      s.visible = false; this.group.add(s);
      this.sparks.push({ s, life: 0, max: 0.14, vel: new V() });
    }
    // smoke
    this.puffs = [];
    for (let i = 0; i < 28; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustTexture(), transparent: true, opacity: 0, depthWrite: false,
        color: 0xd8d8d8, fog: true }));
      s.visible = false; this.group.add(s);
      this.puffs.push({ s, life: 0, max: 0.7, vel: new V(), s0: 0.1, s1: 0.5 });
    }
    this._i = { f: 0, st: 0, sp: 0, pf: 0 };
    this._d = new V();
  }

  /** full flash at the barrel tip. dir = unit direction of fire, size ~1 for a rifle */
  fire(pos, dir, size = 1, smoke = true, gun = null, ref = null) {
    const d = this._d.copy(dir);
    if (d.lengthSq() < 1e-6) return;
    d.normalize();
    // flame
    const f = this.flames[this._i.f++ % this.flames.length];
    f.g.position.copy(pos).addScaledVector(d, -0.02);
    f.g.quaternion.setFromUnitVectors(X, d);
    f.g.rotateOnAxis(X, Math.random() * Math.PI);          // random roll so it never looks the same
    f.len = (0.42 + Math.random() * 0.3) * size; f.wid = f.len * 0.38;
    f.g.scale.set(f.len, f.wid, f.wid);
    f.life = f.max = 0.055; f.gun = gun; f.ref = ref;
    f.mat.opacity = 1; f.g.visible = true;
    // star
    const st = this.stars[this._i.st++ % this.stars.length];
    st.s.position.copy(pos).addScaledVector(d, 0.05);
    st.size = (0.24 + Math.random() * 0.14) * size;
    st.s.scale.set(st.size, st.size, 1);
    st.s.material.rotation = Math.random() * 6.28;
    st.gun = gun; st.ref = ref; st.life = st.max = 0.045; st.s.material.opacity = 1; st.s.visible = true;
    // sparks (a few, forward cone)
    const n = size > 1.2 ? 4 : 3;
    for (let i = 0; i < n; i++) {
      const sp = this.sparks[this._i.sp++ % this.sparks.length];
      sp.s.position.copy(pos);
      sp.vel.set((Math.random() - 0.5) * 1.6, (Math.random() - 0.3) * 1.4, (Math.random() - 0.5) * 1.6).addScaledVector(d, 7 + Math.random() * 6);
      sp.s.scale.set(0.035, 0.035, 1);
      sp.life = sp.max = 0.09 + Math.random() * 0.08; sp.s.material.opacity = 1; sp.s.visible = true;
    }
    if (smoke) this.smoke(pos, d);
  }

  /** just the smoke puff (used by the first-person gun, which draws its own flash) */
  smoke(pos, dir, soft = false) {
    if (this.quality && this.quality.current < 1) return;
    const p = this.puffs[this._i.pf++ % this.puffs.length];
    p.s.position.copy(pos).addScaledVector(dir, 0.12);
    p.vel.copy(dir).multiplyScalar(0.5 + Math.random() * 0.4);
    p.vel.x += (Math.random() - 0.5) * 0.25; p.vel.z += (Math.random() - 0.5) * 0.25; p.vel.y += 0.35 + Math.random() * 0.25;
    p.s0 = 0.08 + Math.random() * 0.05; p.s1 = 0.38 + Math.random() * 0.25;
    p.life = p.max = 0.55 + Math.random() * 0.35;
    p.s.scale.set(p.s0, p.s0, 1);
    p.soft = soft ? 0.5 : 1;
    if (soft) p.s1 *= 0.7;
    p.s.material.opacity = 0.42 * p.soft; p.s.visible = true;
  }

  _attached(o) { for (let i = 0; o && i < 24; i++) { if (o === this.scene) return true; o = o.parent; } return false; }

  update(dt) {
    const tip = this._tip || (this._tip = new V());
    for (const f of this.flames) {
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) { f.g.visible = false; continue; }
      f.mat.opacity = f.life / f.max;
      if (f.gun && !this._attached(f.gun)) f.gun = null;                 // body was rebuilt (weapon/operator swap): stop following
      if (f.gun && gunTip(f.gun, f.ref, tip)) f.g.position.copy(tip);   // stay glued to the barrel (animation moves it after the shot)
    }
    for (const s of this.stars) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) { s.s.visible = false; continue; }
      s.s.material.opacity = s.life / s.max;
      if (s.gun && !this._attached(s.gun)) s.gun = null;
      if (s.gun && gunTip(s.gun, s.ref, tip)) s.s.position.copy(tip);
    }
    for (const s of this.sparks) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) { s.s.visible = false; continue; }
      s.vel.y -= 9 * dt;
      s.s.position.addScaledVector(s.vel, dt);
      s.s.material.opacity = s.life / s.max;
    }
    for (const p of this.puffs) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) { p.s.visible = false; continue; }
      const k = 1 - p.life / p.max;
      p.s.position.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(1 - 1.8 * dt);
      const sc = p.s0 + (p.s1 - p.s0) * Math.sqrt(k);
      p.s.scale.set(sc, sc, 1);
      p.s.material.opacity = 0.42 * (p.soft || 1) * (1 - k) * (1 - k);
    }
  }
}
