/**
 * WEAPON-CLASS ANIMATION PROFILES for the full-body soldier.
 *
 * The baked clip library (public/anims/<rig>.json) was authored around
 * rifles, so everything here REUSES those clips — nothing is faked:
 *
 *   rifle  (bolt-action, AKM, AR-15)  — native fit, two-hand foregrip carry
 *   smg    (MP5)                      — same clips, faster upper-body shot
 *   pistol (M9)                       — rifle clips + cupped support hand;
 *                                       NO pistol-specific idle/walk/shoot
 *                                       clips exist in the packs yet
 *   shotgun (pump)                    — rifle clips + slower shot; NO
 *                                       pump-rack clip exists yet (the
 *                                       rifle mag reload plays instead)
 *   rpg    (RPG-7)                    — rifle carry (tube is shouldered by
 *                                       fitLength 0.8), no upper-body shot
 *                                       (the launcher pose needs its own clip)
 *   knife  (melee, F key)             — no gun carried at all; the swipe is
 *                                       the first-person viewmodel sweep
 *                                       (weapon.js), the body keeps the
 *                                       rifle-free carry
 *
 * `missing` lists what a future animation pack must add to upgrade each
 * class beyond the reused rifle set (see ASSETS.md).
 */
const RX = [
  [/proc:pistol|m9|pistol/i, 'pistol'],
  [/proc:smg|mp5|smg/i, 'smg'],
  [/proc:shotgun|shotgun|pump/i, 'shotgun'],
  [/proc:rpg|rpg|rocket/i, 'rpg'],
  [/knife|melee/i, 'knife']
];

/** class key for a CONFIG.weapons entry (defaults to rifle) */
export function weaponClass(def) {
  if (!def) return 'rifle';
  const key = `${def.proc ? 'proc:' + def.proc : ''} ${def.file || ''} ${def.name || ''}`;
  for (const [rx, cls] of RX) if (rx.test(key)) return cls;
  return 'rifle';
}

/**
 * How poseWithGun() seats the weapon in the hands:
 *   support  'fore'  — support hand on the handguard (rifles, shotguns)
 *                      'cup'  — support hand cupped under the grip (pistols)
 *                      'none' — tube carry: right hand on the pistol grip,
 *                               left hand rides the tube further forward
 *                               (RPG-7; knife bodies carry no gun at all and
 *                               never reach poseWithGun — gunCarry false)
 *   upperShot      — the s_shoot upper-body layer is appropriate for this class
 *   shootTs        — upper-body shot playback speed (smg/pistol cycle faster,
 *                    heavy guns slower)
 *   reloadClip     — s_reload is a plausible reload for this class
 */
export const PROFILES = {
  rifle: { support: 'fore', upperShot: true, shootTs: 1.2, reloadClip: true, missing: [] },
  smg: { support: 'fore', upperShot: true, shootTs: 1.3, reloadClip: true,
    missing: ['MP5 low-ready carry clip (rifle carry reused — hands sit slightly wide on the short body)'] },
  pistol: { support: 'cup', upperShot: true, shootTs: 1.4, reloadClip: true,
    missing: ['pistol run / sprint carry clips (rifle clips reused — pistol WALK is baked from Motion Lab)'] },   // have (baked): idle, aim, reload, draw, one-handed shoot, walk (Motion Lab)
  shotgun: { support: 'fore', upperShot: true, shootTs: 0.85, reloadClip: true,
    missing: ['pump-action rack clip (rifle shot reused)', 'shell-by-shell shotgun reload clip (rifle mag reload reused)', 'shotgun walk / run carry clips'] },   // have (MotionSmith): shouldered aim (used as the standing carry)
  rpg: { support: 'none', upperShot: false, shootTs: 1, reloadClip: true,
    missing: ['RPG walk / run carry clips (rifle locomotion reused — the grip re-seater seats both hands on the tube)'] },   // have (Human Soldier Bazooka pack): shouldered aim, fire, reload (baked)
  knife: { support: 'none', gunCarry: false, upperShot: false, shootTs: 1, reloadClip: false,
    missing: ['knife draw / idle carry clip'] }   // have (MotionSmith): slash — plays on the body for melee (F key)
};

/** profile for a weapon def (always resolves; falls back to rifle) */
export function weaponProfile(def) {
  return PROFILES[weaponClass(def)] || PROFILES.rifle;
}
