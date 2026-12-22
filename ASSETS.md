# New models (uploaded, not used by the game yet)

| File | Size | What it is |
|---|---|---|
| `public/models/skins/business_male_01.glb` | 0.8 MB | Rigged man in a suit (Biped skeleton, 80 bones, no animation clips) |
| `public/models/skins/military_male_03.glb` | 1.7 MB | Rigged soldier (same Biped skeleton, no clips) |
| `public/models/skins/scifi_soldier.glb` | 1.7 MB | Sci-fi soldier. One static mesh, **no skeleton** |
| `public/models/skins/robot_soldier.glb` | 2.4 MB | Robot soldier. One static mesh, **no skeleton** |
| `public/models/vehicles/apache_ah64d.glb` | 2.3 MB | AH-64D Apache helicopter (11 meshes) |
| `public/models/vehicles/hmmwv.glb` | 2.0 MB | U.S. Army HMMWV (11 meshes) |
| `public/models/vehicles/mlrs_m270.glb` | 8.2 MB | M270 MLRS rocket launcher (8 meshes). Heavy: compress before use |

They are listed in `NOT_IN_USE_YET` in `vite.config.js`, so they are not part of the
offline download. Remove an entry from that list when the model goes into the game.

# Animation clips still missing (honest list, weapon profiles)

The baked pack (`public/anims/<rig>.json`, source: CC0 KinemIQ / Human Soldier) is
rifle-centric. `src/player/weaponProfiles.js` reuses it across weapon classes and
records exactly what a future pack must add — nothing is faked:

| Weapon class | Reused today | Missing (needs a new clip pack) |
|---|---|---|
| Rifle (bolt-action, AKM, AR-15) | idle / walk / run / sprint / strafe / crouch / aim / shoot / reload — native fit | nothing |
| SMG (MP5) | rifle carry + upper-body shot at 1.3x | MP5 low-ready carry clip (hands sit slightly wide on the short body) |
| Pistol (M9) | rifle carry + cupped support hand + upper-body shot at 1.4x | pistol idle/walk/run carry, one-handed shoot clip |
| Shotgun (pump) | rifle carry + slower upper-body shot | pump-action rack clip, shell-by-shell reload clip (rifle mag reload plays instead) |
| RPG-7 | low-ready one-arm carry (fitLength 0.8) | shouldered aim + fire clip (remote fires stay cosmetic-only while moving), reload clip |
| Knife (F-key melee) | no body clip — the swipe is the first-person viewmodel sweep | knife draw/carry clip, body-level slash clip |

Field-soldier rigs (army_frank, military_male_03, business_male_01) have NO finger
bones (22 Biped bones, none digital), so finger-level grip cannot be animated on
them — hands are seated on the weapon with two-bone IK (opview.js `solveArm`) and
wrist alignment; real finger grip requires a rig with finger joints or a new
hands-authored clip. The first-person arm viewmodel (arms.js) has its own
procedural finger curls and is unaffected.
