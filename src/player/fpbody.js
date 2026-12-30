/**
 * First-person arms from the equipped operator's own model (see buildFpArms in ui/opview.js).
 * The classic glove arms keep driving the viewmodel animation; this layer hides their mesh and puts the
 * soldier's real arms on the same wrists. Falls back to the classic arms whenever it can't build
 * (no arm bones, third person, vehicle, scope) so the view never ends up handless.
 * Opt out with localStorage wz.fparms = 'classic'.
 */
import * as THREE from 'three';
import { buildFpArms, loadOpState, OP_EVENT } from '../ui/opview.js';
import { bodyOpId, SOLDIER_EVENT } from '../ui/soldierdefs.js';

const V = THREE.Vector3;
const FP_SCALE = 1.2;   // viewmodel arms are drawn a bit large so they reach the gun like the classic ones
const _a = new V(), _b = new V(), _c = new V(), _d = new V(), _e = new V(), _f = new V(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

export class FpBody {
  constructor(view) {
    this.view = view; this.yawFix = null; this.fp = null; this.id = ''; this.loading = false; this.failed = new Set();
    try { this.enabled = localStorage.getItem('wz.fparms') !== 'classic'; } catch { this.enabled = true; }
    addEventListener(OP_EVENT, () => { this.id = ''; });   // re-dress on the next frame
    addEventListener(SOLDIER_EVENT, () => { this.id = ''; });   // soldier roster change re-dresses too
  }

  async _load(id, weapon) {
    this.loading = true; this.id = id;
    try {
      const fp = id && !this.failed.has(id) ? await buildFpArms(id) : null;
      if (this.fp) { this.fp.root.parent?.remove(this.fp.root); this.fp = null; }
      if (fp) {
        // the viewmodel is drawn in its own pass (weapon.viewScene, camera at the origin looking -Z) so the
        // arms live there too: same FOV, same lights, never poke into walls
        fp.root.traverse((o) => { o.layers.set(0); });
        (weapon.viewScene || this.view).add(fp.root); this.fp = fp; this.yawFix = null; fp.root.scale.setScalar(FP_SCALE);
      } else this.failed.add(id);
    } catch (e) { console.warn('fpbody', e); this.failed.add(id); }
    this.loading = false;
  }

  /** call every frame after weapon.update() and the camera are final */
  update(camera, controls, weapon, hideAll) {
    const arms = weapon.arms;
    const op = bodyOpId();     // equipped soldier's field body (operator skins fall back through it)
    if (this.enabled && op !== this.id && !this.loading) this._load(op, weapon);
    const active = this.enabled && this.fp && !hideAll && arms && weapon.gun && weapon.gun.visible;
    if (this.fp) this.fp.root.visible = !!active;
    if (arms) {
      arms.right.mesh.visible = !active;
      arms.left.mesh.visible = !active;
      // (pistol now carries a cupped support hand — the glove arm poses it,
      //  so the operator's left arm reaches the same wrist; only the knife
      //  still removes the support hand)
    }
    if (!active) return;
    const fp = this.fp;
    weapon.gun.updateWorldMatrix(true, true);
    // shoulders just below and a touch behind the eye (view space: x right, y up, -z forward)
    _b.set(0, -0.3, -0.12);
    if (this.yawFix === null) {   // face -Z: pick the yaw that puts the right shoulder on +x
      fp.place(_b, 0);
      this.yawFix = wpos(fp.B.rUp).x >= wpos(fp.B.lUp).x ? 0 : Math.PI;
    }
    fp.place(_b, this.yawFix);
    const wR = arms.right.hand.getWorldPosition(_c), wL = arms.left.hand.getWorldPosition(_d);
    _e.set(0.35, -1, 0.5); _f.set(-0.35, -1, 0.5);   // elbows hang down and out
    arms.right.hand.getWorldQuaternion(_q); _q2.copy(_q);
    arms.left.hand.getWorldQuaternion(_q);
    const one = !!weapon._knifeOn;   // knife: the support arm just hangs down, out of view
    if (one) { wL.set(-0.25, -0.8, -0.05); }
    fp.reach(wR, wL, _e, _f, _q2, one ? null : _q);
  }
}
const wpos = (o) => o.getWorldPosition(new V());
