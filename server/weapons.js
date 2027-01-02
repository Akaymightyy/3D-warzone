// Server weapon table for DEATHMATCH — mirrors src/config.js (arsenal section).
// The client never sends a damage number; the server looks the weapon up by
// index and applies THIS table's damage. Keep in sync with CONFIG.weapons.
//
//   damage   — per pellet, body shot
//   interval — seconds between shots (client cooldown); fire is rejected
//              under 0.75x this (rate-of-fire anti-cheat)
//   range    — max metres a shot can travel (client wall-hit distance caps it)
//   headMult — headshot multiplier (head sphere around the eye position)
//   pellets  — shotgun spreads; each pellet is ray-tested with the same origin
//
// RPG-7 keeps damage 0: it is a projectile weapon (explosion vs props/zombies
// in co-op) and has no server-side player splash in deathmatch.
export const WEAPONS = [
  { name: '7.62 BOLT-ACTION', damage: 140, interval: 1.15, range: 400, headMult: 2.0, pellets: 1 },
  { name: 'AKM 7.62',         damage: 40,  interval: 0.105, range: 220, headMult: 1.8, pellets: 1 },
  { name: 'AR-15 5.56',       damage: 34,  interval: 0.092, range: 240, headMult: 1.8, pellets: 1 },
  { name: 'RPG-7',            damage: 0,   interval: 2.4,   range: 180, headMult: 1.0, pellets: 1 },
  { name: 'M9 PISTOL',        damage: 30,  interval: 0.17,  range: 90,  headMult: 1.7, pellets: 1 },
  { name: 'MP5 SMG',          damage: 22,  interval: 0.07,  range: 110, headMult: 1.6, pellets: 1 },
  { name: 'PUMP SHOTGUN',     damage: 26,  interval: 0.85,  range: 32,  headMult: 1.5, pellets: 9 },
  { name: 'EF88 AUSTEYR 5.56', damage: 36, interval: 0.088, range: 240, headMult: 1.8, pellets: 1 },
  { name: 'FN ARKA 5.56',     damage: 35,  interval: 0.09, range: 240, headMult: 1.8, pellets: 1 },
  { name: 'FN IWS 7.62', damage: 55, interval: 0.18, range: 300, headMult: 1.8, pellets: 1 },
  { name: 'HERA H6 MARKSMAN', damage: 95, interval: 0.6, range: 350, headMult: 1.8, pellets: 1 },
  { name: 'P77 CARBINE', damage: 24, interval: 0.08, range: 130, headMult: 1.8, pellets: 1 },
  { name: 'AETHER REVOLVER', damage: 75, interval: 0.45, range: 100, headMult: 1.8, pellets: 1 },
  { name: '40MM GL', damage: 0, interval: 1.6, range: 180, headMult: 1.0, pellets: 1 },
  { name: 'AT ROCKET', damage: 0, interval: 2.8, range: 180, headMult: 1.0, pellets: 1 }
];

export const weaponAt = (id) => WEAPONS[id | 0] || null;
