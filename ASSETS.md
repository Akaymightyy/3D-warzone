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

# Animation clip inventory (baked pack, tools/bake)

Baked rigs in `public/anims/<rig>.json` (36 clips each): **army_lowpoly** (RECRUIT,
baked from the `_Pelvis_NN` rig — the game stands this rotated export up with
`fix` and `buildSoldier` re-bases the sole onto the body origin), **army_frank**,
**military_male_03**, **business_male_01**, **scifi_soldier** and **robot_soldier**
(both auto-rigged at runtime, baked on the `autorig` retarget table added to
`tools/bake/retarget.js`). Zombie rigs unchanged: zombie_a/b/c (11 clips).

| Weapon class | Native clips now | Still missing (needs a new clip pack) |
|---|---|---|
| Rifle (bolt-action, AKM, AR-15) | idle / walk / run / sprint / strafe / crouch / aim / shoot / reload — native fit | nothing |
| SMG (MP5) | rifle carry + upper-body shot at 1.3x | MP5 low-ready carry clip (hands sit slightly wide on the short body) |
| Pistol (M9) | idle / aim / reload / draw / **one-handed shoot** (Human Soldier Gun pack) | pistol walk / run carry clips (rifle clips reused) |
| Shotgun (pump) | rifle carry + shouldered aim (standing carry) + slower upper-body shot | pump-action rack clip, shell-by-shell reload clip (rifle mag reload plays instead) |
| RPG-7 | **shouldered aim (idle + ADS), full-body fire, reload** (Human Soldier Bazooka pack) | RPG walk / run carry clips (rifle clips reused); remote fire stays cosmetic-only while moving |
| Knife (F-key melee) | body-level **slash** clip on melee (MotionSmith) | knife draw / idle carry clip |

`army_uniform` (TROOPER) is NOT baked: the file carries stray ~20k-unit
transforms that explode the auto-rig skin weights (verified frame-by-frame on
the bake rig). It keeps the static rigid-bob fallback. Baking it needs a
cleaned export of the file.

Field-soldier rigs have NO finger bones (22 Biped bones, none digital), so
finger-level grip cannot be animated on them — hands are seated on the weapon
with two-bone IK (opview.js `solveArm`) and wrist alignment; real finger grip
requires a rig with finger joints or a new hands-authored clip. The
first-person arm viewmodel (arms.js) has its own procedural finger curls and is
unaffected.

Runtime blending: arms-owning one-shots (reload / knife slash / pistol draw /
grenade throw / hit flinch / death) drive the hands through the clip while the
hand-IK weight (`ActorAnim.armIKW`) ramps to 0, then the hands glide back onto
the weapon grips (opview.js `refresh(w)` slerp).
