/**
 * SOLDIER ROSTER — playable soldier catalogue for SOLDIER COMBAT mode.
 *
 * Six distinct military specialists (all realistic uniform bodies — no
 * cartoon models): each entry re-dresses one of the two fully-rigged field
 * bodies (RAIDER / SGT. FRANK) with a uniform tint so every soldier reads
 * differently in the field while reusing the baked animation rigs that are
 * already shipped in public/anims/*.json (idle/walk/run/aim/shoot/reload/
 * crouch/death). No new downloads, no duplicated assets.
 *
 * State (owned/equipped) persists locally and mirrors to the cloud profile
 * (`soldier` field) the same way operators do. Selection affects:
 *   - the player's third-person body + first-person arms,
 *   - remote avatars in co-op rooms (p.sld on the room record),
 *   - the fallback colour used for enemy squads (enemies tint dark red).
 */
import * as THREE from 'three';

export const SOLDIERS = [
  {
    id: 'assault', name: 'SGT. DANE', callsign: 'ANVIL', rank: 'CORPORAL',
    tag: 'MODERN ASSAULT', price: 0, base: 'military',
    tint: 0x8a9070,                                   // standard olive drab
    desc: 'Line infantry workhorse. Balanced kit, fast reloads, dependable in any firefight.'
  },
  {
    id: 'recon', name: 'CPL. VIPER', callsign: 'VIPER', rank: 'LANCE CORPORAL',
    tag: 'TACTICAL RECON', price: 1800, base: 'military',
    tint: 0x5c6b52,                                   // deep forest green
    desc: 'Forward observer. Moves quiet between positions and calls contact before you see it.'
  },
  {
    id: 'desert', name: 'PFC. SAHARA', callsign: 'DUNE', rank: 'PRIVATE FIRST CLASS',
    tag: 'DESERT WARFARE', price: 1500, base: 'military',
    tint: 0xc9a96a,                                   // three-desert sand
    desc: 'Hot-zone specialist. Heat-trained marksman who holds long angles without flinching.'
  },
  {
    id: 'ghost', name: 'SGT. VOSS', callsign: 'GHOST', rank: 'SERGEANT',
    tag: 'SPECIAL FORCES', price: 2500, base: 'frank',
    tint: 0x4a4d52,                                   // charcoal black kit
    desc: 'Special forces operator. Deniable, precise, first through the breach and last to leave.'
  },
  {
    id: 'urban', name: 'MSG. KANE', callsign: 'CIPHER', rank: 'MASTER SERGEANT',
    tag: 'URBAN WARFARE', price: 3000, base: 'frank',
    tint: 0x71767d,                                   // metropolitan grey
    desc: 'City combat veteran. Breach-and-clear expert who owns every doorway and rooftop.'
  },
  {
    id: 'heavy', name: 'SSG. BRICK', callsign: 'BULWARK', rank: 'STAFF SERGEANT',
    tag: 'HEAVY COMBAT', price: 3500, base: 'military',
    tint: 0x555b62, scale: 1.06,                      // gunmetal + heavy frame
    desc: 'Heavy weapons berth. Carries the squad: soaks fire, returns it twice as hard.'
  }
];

export const SOLDIER_BY_ID = Object.fromEntries(SOLDIERS.map((s) => [s.id, s]));

const LS_KEY = 'wz.soldiers.v1';
export const SOLDIER_EVENT = 'wz-soldier';

export function loadSoldierState() {
  let st = { owned: ['assault'], equipped: 'assault' };
  try { st = { ...st, ...JSON.parse(localStorage.getItem(LS_KEY)) }; } catch { /* first run */ }
  if (!SOLDIER_BY_ID[st.equipped]) st.equipped = 'assault';
  st.owned = st.owned.filter((id) => SOLDIER_BY_ID[id]);
  if (!st.owned.includes('assault')) st.owned.push('assault');
  return st;
}

export function saveSoldierState(st) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(st)); } catch { /* private mode */ }
  dispatchEvent(new CustomEvent(SOLDIER_EVENT));
}

/** the equipped soldier def (or the free default) */
export function equippedSoldier() {
  return SOLDIER_BY_ID[loadSoldierState().equipped] || SOLDIERS[0];
}

/* ---- which menu drives the field body: the OPERATORS pane or the SOLDIERS roster ----
 * Both menus can "equip" a body, so the LAST one touched wins (stored as wz.bodysrc.v1).
 * Never touched yet: an operator the player picked (anything but the free RECRUIT) wins
 * while the roster is still on its default soldier — that is what they expect to see. */
const SRC_KEY = 'wz.bodysrc.v1';
const OP_KEY_RAW = 'wz.operators.v1';
function equippedOperatorId() {
  try { return JSON.parse(localStorage.getItem(OP_KEY_RAW))?.equipped || 'recruit'; } catch { return 'recruit'; }
}
export function bodySource() {
  let v = null;
  try { v = localStorage.getItem(SRC_KEY); } catch { /* private mode */ }
  if (v === 'op' || v === 'soldier') return v;
  return equippedOperatorId() !== 'recruit' && loadSoldierState().equipped === 'assault' ? 'op' : 'soldier';
}
export function setBodySource(v) {
  try { localStorage.setItem(SRC_KEY, v === 'op' ? 'op' : 'soldier'); } catch { /* private mode */ }
}
/** the roster soldier that dresses the field body, or null when an operator skin is in charge */
export function fieldSoldier() {
  return bodySource() === 'op' ? null : equippedSoldier();
}
/** roster id to broadcast to other players ('' = show my operator skin instead) */
export function fieldSoldierId() {
  return fieldSoldier()?.id || '';
}

/**
 * Which field body the LOCAL PLAYER should wear right now: the equipped
 * operator's own skin when the OPERATORS pane was used last, else the equipped
 * soldier's base body. Third-person body, first-person arms and remote
 * avatars all resolve through this.
 */
export function bodyOpId() {
  return bodySource() === 'op' ? equippedOperatorId() : equippedSoldier().base;
}

/** first-person arm skin key (soldier ids carry their own uniform colour) */
export function armSkinId() {
  return bodySource() === 'op' ? equippedOperatorId() : loadSoldierState().equipped;
}

/**
 * Re-dress a cloned soldier body into `def`'s uniform. Materials are cloned
 * first — SkeletonUtils clones share materials, and tinting the cached
 * prototype would repaint every soldier built from it.
 * `tint` is a multiplier (keeps shading detail), `scale` adds body bulk.
 */
export function tintBody(root, def) {
  if (!def) return root;
  const tint = new THREE.Color(def.tint || 0xffffff);
  const dye = (m) => {
    const c = m.clone();
    c.color?.multiply(tint);      // multiply: keeps the shading detail, just re-dyes the cloth
    return c;
  };
  root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    // keep the material's shape: an ARRAY on a mesh without geometry groups
    // would render nothing at all
    o.material = Array.isArray(o.material) ? o.material.map(dye) : dye(o.material);
  });
  if (def.scale && root.scale) root.scale.multiplyScalar(def.scale);   // bulk for the heavy berth
  return root;
}

/** first-person arm colours for the roster (arms.js ARM_SKINS-compatible) */
export const SOLDIER_ARM_SKINS = {
  assault: { color: 0x8a9070 },
  recon:   { color: 0x5c6b52 },
  desert:  { color: 0xc9a96a },
  ghost:   { color: 0x4a4d52 },
  urban:   { color: 0x71767d },
  heavy:   { color: 0x555b62 }
};
