# Animation source packs (NOT served by the game — source only)

Dropped here by the owner so any dev / AI agent can continue the animation work.

| Folder | What | Skeleton | License |
|---|---|---|---|
| `KinemIQ_CC0/` | 35 clips (idle, walk, run, sprint, crouch, zombie walk/idle/scratch, hit reactions, death, get-up, punches...) + `KinemIQ_Mannequin.fbx` | Quaternius Universal, 66 bones | CC0 |
| `HumanSoldier_FREE/Animations_Male/` | Military clips: Idle, MilitaryIdle, Walk/Run 8-direction, Rifle/AssaultRifle/Gun/Bazooka Aim, Shoot, Reload, Damage01/02, Death01-03, grenade. `[RM]` root-motion variants left out. | Unity-humanoid style, see `Models/HumanM_Model.fbx` | free pack, see original PDF |
| `maxdamage_zombie/` | low-poly zombie with clips Idle, Walk, Attack1, Death1 | 54 bones (root,pivot,pelvis,spine,shoulder.R...) | see license.txt |

Not usable on the web: `UE5MannyControlRig.ma` (Maya control rig, 28 MB, no animation clips) — left out.

Game characters and their rigs (inspected): zombie_a (own clips Idle/Walk/Run/Attack/FallingBack/FallingForward), zombie_b + zombie_c + army_frank (Mixamo names), business_male_01 + military_male_03 (Bip01), army_lowpoly (Root/Pelvis/Spine...), male-nurse/female-doctor (17 bones, Idle/Walk/Run).

## `_archives/` — original downloads, untouched (added 2026-12-26)
| Zip | Contents |
|---|---|
| `Guns.zip` | 15 Mixamo FBX (Rifle_Heavy/Light/Medium, Pistol_Heavy/Light/Medium, RifleFight, PistolFight x2, ShotgunFight, RPGLauncher, GunFu_JohnWick, Execution_01/02/Killed_03) |
| `Combat.zip` | 11 Mixamo FBX (KnifeFight, FightingIdle, Boxing, ShadowBoxing, SwordFight, SwordIdleLight/Medium, KnockOut_Winner/Loser, BigFrontKick, RoundHouseKick) |
| `Human_Soldier_Animations_FREE.zip` | Unity-style HumanSoldier pack, Female + Male folders + Blender files (the Male set is already extracted in `HumanSoldier_FREE/`) |

Unpack to a scratch dir (e.g. `unzip Guns.zip -d /tmp/guns`) — FBX are not committed twice. Inventory + integration plan: `ANIM_INVENTORY.md`.
