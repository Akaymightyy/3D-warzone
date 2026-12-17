/**
 * Remote operator avatars for co-op multiplayer (three.js side of net.js).
 * Cheap rig: capsule body + head + weapon block + canvas name-tag sprite.
 * Positions interpolate toward the last Firestore snapshot to hide the
 * ~1s sync cadence.
 */
import * as THREE from 'three';

const TINTS = [0xd97b29, 0x4f9d8b, 0xa9553b, 0x7f6fb0, 0x8fae3d, 0xc9b458];

function hashHue(uid) {
  let h = 0;
  for (let i = 0; i < uid.length; i++) h = (h * 31 + uid.charCodeAt(i)) >>> 0;
  return h;
}

function nameSprite(name, tint) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(10,14,12,0.72)';
  g.beginPath();
  g.roundRect(8, 12, 240, 40, 8);
  g.fill();
  g.strokeStyle = '#' + tint.toString(16).padStart(6, '0');
  g.lineWidth = 3;
  g.stroke();
  g.font = 'bold 26px monospace';
  g.fillStyle = '#e8e4da';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(name.slice(0, 14).toUpperCase(), 128, 33);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: true }));
  spr.scale.set(2.2, 0.55, 1);
  return spr;
}

export class RemoteAvatars {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'coop-avatars';
    scene.add(this.group);
    this.map = new Map();   // uid -> { root, target, tag }
  }

  /** Replace the tracked operator set (fresh list from net.onRemoteUpdate). */
  sync(list) {
    const seen = new Set();
    for (const p of list) {
      seen.add(p.uid);
      let a = this.map.get(p.uid);
      if (!a) {
        a = this._build(p);
        this.map.set(p.uid, a);
        this.group.add(a.root);
      }
      a.data = p;
      a.root.userData.missing = 0;
    }
    for (const [uid, a] of this.map) {
      if (!seen.has(uid)) {
        this._dispose(a);
        this.map.delete(uid);
      }
    }
  }

  _build(p) {
    const tint = TINTS[hashHue(p.uid) % TINTS.length];
    const root = new THREE.Group();
    const mat = new THREE.MeshLambertMaterial({ color: tint });
    const dark = new THREE.MeshLambertMaterial({ color: 0x2a2e28 });

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.7, 4, 8), mat);
    body.position.y = 1.0;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), dark);
    head.position.y = 1.72;
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.85), dark);
    gun.position.set(0.24, 1.28, -0.35);
    root.add(body, head, gun);

    const tag = nameSprite(p.name || 'OPERATOR', tint);
    tag.position.y = 2.25;
    root.add(tag);

    root.position.set(p.x, 0, p.z);
    root.rotation.y = p.ry;
    return { root, tag, tint, data: p, target: new THREE.Vector3(p.x, 0, p.z) };
  }

  _dispose(a) {
    a.root.traverse((o) => {
      o.geometry?.dispose?.();
      if (o.material?.map?.isTexture) o.material.map.dispose();
      o.material?.dispose?.();
    });
    this.group.remove(a.root);
  }

  /** dt-lerped position/rotation + name refresh. */
  tick(dt, camera) {
    for (const a of this.map.values()) {
      const p = a.data;
      if (!p) continue;
      a.target.set(p.x, 0, p.z);
      if (a.root.position.distanceTo(a.target) > 18) a.root.position.copy(a.target);
      else a.root.position.lerp(a.target, Math.min(1, dt * 4));
      // shortest-arc yaw
      let d = p.ry - a.root.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      a.root.rotation.y += d * Math.min(1, dt * 4);
      if (a._lastName !== p.name) {
        a._lastName = p.name;
        a.root.remove(a.tag);
        const tag = nameSprite(p.name || 'OPERATOR', a.tint);
        tag.position.y = 2.25;
        a.root.add(tag);
        a.tag = tag;
      }
    }
  }
}
