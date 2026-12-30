/**
 * Procedural low-poly firearms (pistol / SMG / pump shotgun).
 * Built from primitives so they cost no download; muzzle points to -Z, Y is up,
 * the longest axis is Z (weapon.js normalises length and centres the model).
 */
import * as THREE from 'three';

const MAT = {
  steel: new THREE.MeshStandardMaterial({ color: 0x2b2f33, metalness: 0.7, roughness: 0.42 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x15171a, metalness: 0.5, roughness: 0.55 }),
  poly: new THREE.MeshStandardMaterial({ color: 0x1d1f21, metalness: 0.15, roughness: 0.8 }),
  wood: new THREE.MeshStandardMaterial({ color: 0x5a3b22, metalness: 0.05, roughness: 0.75 }),
  brass: new THREE.MeshStandardMaterial({ color: 0x9a7a2e, metalness: 0.8, roughness: 0.35 })
};

function box(g, m, w, h, d, x, y, z, rx = 0) {
  const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), MAT[m]);
  o.position.set(x, y, z); o.rotation.x = rx; g.add(o); return o;
}
function tube(g, m, r, len, x, y, z, seg = 10) {
  const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), MAT[m]);
  o.rotation.x = Math.PI / 2; o.position.set(x, y, z); g.add(o); return o;
}

function pistol() {
  const g = new THREE.Group();
  box(g, 'steel', 0.034, 0.042, 0.19, 0, 0.05, -0.02);            // slide
  box(g, 'dark', 0.036, 0.008, 0.19, 0, 0.074, -0.02);            // top rib
  box(g, 'poly', 0.03, 0.026, 0.17, 0, 0.012, -0.01);             // frame
  tube(g, 'dark', 0.007, 0.03, 0, 0.052, -0.125);                 // barrel tip
  box(g, 'poly', 0.03, 0.095, 0.052, 0, -0.045, 0.062, -0.22);    // grip, raked back
  box(g, 'dark', 0.026, 0.006, 0.05, 0, -0.095, 0.082);           // mag base
  box(g, 'dark', 0.01, 0.004, 0.05, 0, -0.003, 0.02);             // trigger guard bottom
  box(g, 'dark', 0.01, 0.026, 0.004, 0, 0.008, 0.045);            // guard rear
  box(g, 'dark', 0.01, 0.026, 0.004, 0, 0.008, -0.004);           // guard front
  box(g, 'dark', 0.006, 0.01, 0.012, 0, 0.082, 0.065);            // rear sight
  box(g, 'dark', 0.004, 0.01, 0.01, 0, 0.082, -0.105);            // front sight
  return g;
}

function smg() {
  const g = new THREE.Group();
  box(g, 'steel', 0.062, 0.085, 0.42, 0, 0.0, 0.0);               // receiver
  box(g, 'dark', 0.064, 0.014, 0.42, 0, 0.049, 0.0);              // top cover
  box(g, 'poly', 0.07, 0.07, 0.2, 0, -0.005, -0.28);              // handguard
  tube(g, 'dark', 0.012, 0.16, 0, 0.004, -0.48);                  // barrel
  tube(g, 'dark', 0.019, 0.05, 0, 0.004, -0.57);                  // flash hider
  box(g, 'poly', 0.04, 0.13, 0.06, 0, -0.1, 0.12, -0.32);         // pistol grip
  box(g, 'dark', 0.036, 0.19, 0.055, 0, -0.14, -0.06, 0.18);      // curved mag (angled fwd)
  box(g, 'dark', 0.02, 0.012, 0.06, 0, -0.062, 0.03);             // trigger guard
  box(g, 'dark', 0.01, 0.04, 0.01, 0, 0.075, -0.13);              // front sight post
  box(g, 'dark', 0.03, 0.025, 0.02, 0, 0.065, 0.16);              // rear sight
  box(g, 'poly', 0.022, 0.022, 0.2, 0, 0.0, 0.31);                // stock strut
  box(g, 'poly', 0.03, 0.09, 0.04, 0, -0.01, 0.42);               // buttplate
  return g;
}

function shotgun() {
  const g = new THREE.Group();
  tube(g, 'steel', 0.016, 0.62, 0, 0.02, -0.34);                  // barrel
  tube(g, 'dark', 0.013, 0.52, 0, -0.022, -0.29);                 // magazine tube
  box(g, 'steel', 0.052, 0.07, 0.24, 0, 0.0, 0.02);               // receiver
  box(g, 'wood', 0.056, 0.05, 0.2, 0, -0.012, -0.22);             // pump forend
  box(g, 'dark', 0.02, 0.008, 0.07, 0, 0.038, -0.04);             // ejection port detail
  box(g, 'wood', 0.044, 0.075, 0.34, 0, -0.012, 0.3, 0.07);       // stock
  box(g, 'dark', 0.046, 0.1, 0.02, 0, -0.012, 0.485, 0.07);       // recoil pad
  box(g, 'poly', 0.03, 0.07, 0.04, 0, -0.065, 0.16, -0.3);        // pistol grip area
  box(g, 'dark', 0.012, 0.018, 0.012, 0, 0.045, -0.62);           // bead sight
  box(g, 'dark', 0.02, 0.006, 0.06, 0, -0.04, 0.0);               // trigger guard
  return g;
}

const MAKERS = { pistol, smg, shotgun };

/** hand contact points in LOCAL model space (pre-normalization) — read by
 *  grips.js via weapon.js so the FP hands land on the real parts. */
const ANCHORS = {
  pistol: {
    grip: [0, -0.05, 0.068],     // middle of the raked grip
    mag:  [0, -0.09, 0.082],     // mag base
    slide:[0, 0.052, -0.02]      // slide top
  },
  smg: {
    grip: [0, -0.105, 0.115],    // pistol grip
    fore: [0, -0.04, -0.28],     // handguard underside
    mag:  [0, -0.14, -0.06]      // curved mag well
  },
  shotgun: {
    grip: [0, -0.058, 0.155],    // pistol-grip area
    pump: [0, -0.012, -0.22],    // pump forend
    port: [0.034, 0.016, 0.02]   // loading port (right of receiver)
  }
};

export function buildGun(kind) {
  const g = MAKERS[kind]();
  const wrap = new THREE.Group();
  wrap.add(g);
  wrap.name = `proc_${kind}`;
  wrap.userData.anchors = ANCHORS[kind];
  return wrap;
}
