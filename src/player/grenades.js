/**
 * GRENADES — pooled throwables (G key / NADE touch button): FRAG, SMOKE, INCENDIARY.
 * Type cycles with Y (desktop) or a long-press on the NADE button (touch).
 * Arc physics with one bounce, 2.2 s fuse, blast reuses the weapon's
 * explosion FX + co-op-aware zombie damage routing (game.zombieDamage).
 * The grenade COUNT lives in the supplies wallet — bought in the ARMOURY.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { THROWABLES } from './supplies.js';
import { createFieldEffects } from './smokefire.js';

const MAX = 4;
const FUSE = 2.2;
const SPEED = 13;
const UP_KICK = 3.6;
const GRAVITY = 12;
const BOUNCE_DAMP = 0.42;
const TYPES = ['gren', 'smoke', 'fire'];
const LABEL = { gren: 'NADE', smoke: 'SMOKE', fire: 'FIRE' };
const FUSE_BY = { gren: FUSE, smoke: 1.5, fire: 1.5 };
const BODY = { gren: 0x465233, smoke: 0x9aa1a6, fire: 0x9a2f1e };
const MODEL_TINT = { gren: 0xffffff, smoke: 0xb8c0c6, fire: 0xd0705a };   // multiplies the textured frag model
const LONG_PRESS_MS = 450;

export function createGrenades({ game, camera, controls, audio, hud, weapon, supplies }) {
  const root = camera.parent;          // same space the rockets live in
  const fx = createFieldEffects({ game, root, audio });
  game.smokeBlocks = fx.smokeBlocks;   // read by hostiles.js (sight + aimed fire)
  let type = 'gren';

  // pool: small olive sphere + darker band
  const pool = [];
  for (let i = 0; i < MAX; i++) {
    const g = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 8, 6),
      new THREE.MeshStandardMaterial({ color: 0x465233, roughness: 0.65, metalness: 0.25 })
    );
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(0.09, 0.016, 6, 12),
      new THREE.MeshStandardMaterial({ color: 0x2c331f, roughness: 0.7 })
    );
    band.rotation.x = Math.PI / 2;
    g.add(band);
    g.visible = false;
    root.add(g);
    pool.push({
      obj: g, vel: new THREE.Vector3(), fuse: 0,
      bounces: 0, active: false
    });
  }

  // textured frag-grenade model (2.3k tris) replaces the placeholder ball once loaded; the ball stays
  // as the fallback if the file is missing (offline first run, etc.)
  const gloader = new GLTFLoader();
  gloader.setMeshoptDecoder(MeshoptDecoder);
  gloader.load('/models/frag_grenade.glb', (gltf) => {
    for (const p of pool) {
      const m = gltf.scene.clone(true);
      const mats = [];
      m.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); mats.push(o.material); o.castShadow = false; } });
      m.scale.setScalar(1.9);
      m.position.y = -0.087;               // model origin sits at its base
      p.obj.material.visible = false;      // hide the ball + its band, keep the mesh as the carrier
      p.obj.children.forEach((c) => { c.visible = false; });
      p.obj.add(m);
      p.tint = mats;
    }
  }, undefined, () => { /* keep the ball */ });

  // touch button (desktop throws with G)
  let btn = null;
  const fireBtn = document.getElementById('btnFire');
  if (fireBtn) {
    btn = document.createElement('div');
    btn.className = 'btn gren';
    btn.textContent = 'NADE 0';
    fireBtn.parentElement.appendChild(btn);
    // tap = throw the selected type, hold = switch type (frag > smoke > fire)
    let pressT = null, longDone = false;
    const down = (e) => {
      e.preventDefault(); e.stopPropagation();
      longDone = false;
      clearTimeout(pressT);
      pressT = setTimeout(() => { longDone = true; cycle(); }, LONG_PRESS_MS);
    };
    const up = (e) => {
      e.preventDefault(); e.stopPropagation();
      if (pressT == null) return;
      clearTimeout(pressT); pressT = null;
      if (!longDone) tryThrow();
    };
    btn.addEventListener('touchstart', down, { passive: false });
    btn.addEventListener('touchend', up, { passive: false });
    btn.addEventListener('touchcancel', () => { clearTimeout(pressT); pressT = null; });
    btn.addEventListener('mousedown', down);
    btn.addEventListener('mouseup', up);
    btn.addEventListener('mouseleave', () => { clearTimeout(pressT); pressT = null; });
  }

  const refresh = () => {
    const n = supplies?.throwCount?.(type) ?? 0;
    const text = `${LABEL[type]} ${n}`;
    if (btn && btn.textContent !== text) btn.textContent = text;
  };
  function cycle() {
    type = TYPES[(TYPES.indexOf(type) + 1) % TYPES.length];
    refresh();
    hud.notify(`THROWABLE: ${THROWABLES[type].name}`);
    audio.pickupBlip?.();
  }
  supplies.onGren = refresh;
  refresh();

  const raycaster = new THREE.Raycaster();
  raycaster.far = 3;   // short sweep per physics step

  function tryThrow() {
    if (!game || game.dead || game.paused || game.mode === 'drive') return;
    if (hud.el.start && !hud.el.start.classList.contains('hidden')) return;   // menu open
    if (!supplies?.useThrowable(type)) { hud.notify(`NO ${THROWABLES[type].name}S — BUY IN THE STORE`); return; }
    const g = pool.find((x) => !x.active) || pool[0];
    g.type = type;
    if (g.tint) g.tint.forEach((m) => m.color.setHex(MODEL_TINT[type])); else g.obj.material.color.setHex(BODY[type]);
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    const start = camera.localToWorld(new THREE.Vector3(0.18, -0.12, -0.3));
    g.obj.position.copy(start);
    g.vel.copy(dir).multiplyScalar(SPEED);
    g.vel.y += UP_KICK;
    g.fuse = FUSE_BY[type];
    g.bounces = 0;
    g.active = true;
    g.obj.visible = true;
    audio.dryClick();           // pin-off click
    game._lastNadeAt = performance.now();   // the body plays the baked throw clip (tps.js)
  }

  function detonate(g) {
    g.active = false;
    g.obj.visible = false;
    const p = g.obj.position.clone();
    if (g.type === 'smoke') { fx.spawnSmoke(p); return; }
    if (g.type === 'fire') { fx.spawnFire(p); return; }
    weapon.explodeAt(p, 180, 5.2);
    game.onGunshot?.();          // the blast wakes the horde
  }

  function update(dt) {
    fx.update(dt);
    for (const g of pool) {
      if (!g.active) continue;
      g.fuse -= dt;
      if (g.fuse <= 0) { detonate(g); continue; }

      const prev = g.obj.position.clone();
      g.vel.y -= GRAVITY * dt;
      g.obj.position.addScaledVector(g.vel, dt);
      g.obj.rotation.x += dt * 9;
      g.obj.rotation.z += dt * 7;

      // ground/wall check: sweep the step against solid world geometry
      const step = g.obj.position.distanceTo(prev);
      raycaster.set(prev, g.obj.position.clone().sub(prev).normalize());
      raycaster.far = Math.max(step, 0.15);
      const hits = raycaster.intersectObjects(weapon._solidTargets(), false);
      if (hits.length && g.bounces < 2) {
        const n = hits[0].face
          ? hits[0].face.normal.clone().transformDirection(hits[0].object.matrixWorld)
          : new THREE.Vector3(0, 1, 0);
        g.obj.position.copy(hits[0].point).addScaledVector(n, 0.1);
        g.vel.reflect(n).multiplyScalar(BOUNCE_DAMP);
        g.bounces++;
        audio.hitThud();
      } else if (hits.length) {
        detonate(g);          // third contact: pop where it lies
        continue;
      }
      if (g.obj.position.y < 0.09) {   // road level safety net
        g.obj.position.y = 0.09;
        if (Math.abs(g.vel.y) > 1.5 && g.bounces < 2) {
          g.vel.y = Math.abs(g.vel.y) * BOUNCE_DAMP;
          g.bounces++;
          g.vel.x *= BOUNCE_DAMP; g.vel.z *= BOUNCE_DAMP;
          audio.hitThud();
        } else if (g.fuse < (FUSE_BY[g.type] || FUSE) - 0.35) {
          g.vel.set(0, 0, 0);   // resting
        }
      }
    }
  }

  function reset() {
    for (const g of pool) { g.active = false; g.obj.visible = false; }
    fx.reset();
    refresh();
  }

  addEventListener('keydown', (e) => {
    if ((e.code !== 'KeyG' && e.code !== 'KeyY') || e.repeat) return;
    if (e.target?.tagName === 'INPUT' || e.target?.tagName === 'TEXTAREA') return;
    if (e.code === 'KeyY') cycle(); else tryThrow();
  });

  return { update, throwOne: tryThrow, cycle, reset, refresh, fx, max: MAX, _pool: pool, get type() { return type; } };
}
