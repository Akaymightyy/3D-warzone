# Animation inventory — Guns / Combat / Human Soldier FREE (2026-12-26)

Method: every FBX loaded with `tools/bake/FBXLoaderPatched.js`, played with an AnimationMixer, sampled at 30 fps
(`tools/bake/seg.mjs`, `tools/bake/inv.mjs`), then judged from numbers (foot lift, hip travel, hip height, hand range,
hand gap) AND stick-figure contact sheets. Nothing below is "implemented" — it is what the files contain.

## 0. The big finding
**Every Guns/Combat FBX is ONE long clip** (14–72 s) with many actions concatenated (Mixamo "pack" export), NOT one clip per
file. All have the Mixamo skeleton (`mixamorig:*`, 67 bones, incl. `mixamorigReference`), frame 0 is a T-pose, and the
files ship a skinned character (1.3k–12.7k tris). The bake pipeline therefore needs a **time-range cut** (`[t0,t1]`) per
clip before anything can be baked — `tools/bake/run.mjs` has no such option yet (see plan, step 1).
Pose-discontinuity auto-segmentation found NO seams (clips are blended), so segment boundaries must be picked by eye/metrics.

## 1. Guns.zip (15 files)
| File | Len | What it actually is (measured) | New vs existing 36 clips? |
|---|---|---|---|
| Pistol_Light | 29 s | Standing, feet planted (foot lift ≤0.07·hip), hands quiet 5–25 s, hand bursts at 0–5 s and 25–29 s. Idle/hold loop + transitions. **No walk/run.** | idle already covered by `s_pistol_idle` (MotionSmith) |
| Pistol_Medium | 67 s | Standing, feet planted; long quiet holds + hand-action bursts at ~0–35 s and ~60 s (probably draw/aim/reload/holster blocks — **unverified, needs per-window look**) | possible alt reload/draw, unverified |
| Pistol_Heavy | 67 s | Same: planted feet, hand-action bursts almost everywhere (0–10, 20–30, 40–50, 55–65 s) | unverified |
| Rifle_Light | 72 s | Almost entirely static (hand range ≈0 for most windows), 3 action bursts (~0, 40, 60 s) | unverified |
| Rifle_Medium | 65 s | Planted feet, bursts at ~0, 35, 50–60 s | unverified |
| Rifle_Heavy | 69 s | Hip height drops to 0.88–0.95 from 20 s on (crouch/kneel blocks), footwork at 55–65 s | kneel/crouch rifle blocks possible, unverified |
| PistolFight, PistolFight_01 | 30 / 29 s | Continuous gun-fu/close-quarters pistol sequences (foot lift 0.07–0.13, big hand range). Whole-body choreography | not usable as a game state; "weapon-specific melee" candidate |
| RifleFight | 30 s | Same style with a deep lunge/crouch at ~10 s (hip 0.85) | melee candidate |
| ShotgunFight | 26 s | T-pose 0 s, then ready stance with both hands on the gun (hand gap ≈30–35 units) 4–23 s; **the left hand rises ~0.25 m and drops every ~1.5 s (side view 16.5–19 s: hand goes up to shoulder/head height, NOT a slide along the forend)**. That reads as strikes/gun-handling, **NOT a pump-action cycle** | **No verified pump. No reload.** |
| RPGLauncher | 27 s | 1–8 s: kneeling with the launcher; 9–20 s: standing, launcher shouldered (hand gap 15–17, very stable); 21–27 s: launcher lowered, stagger/stumble. No locomotion measured (hip travel only at the start blend) | kneel-aim (new), shoulder stance (dup of `s_rpg_aim`) |
| GunFu_JohnWick | 15 s | Scripted choreography | cinematic only |
| Execution_01, _02, _Killed_03 | 18 / 20 / 17 s | Two-character finisher (attacker / victim) — victim file `_Killed_03` pairs with `_01` | needs two actors; not now |

**No pistol walk/run/strafe exists in Guns.zip** (max foot lift in any Pistol_* window 0.08·hip, hip travel ≤0.3·hip over 5 s).
**No shotgun pump or reload verified.**

## 2. Combat.zip (11 files)
| File | Len | Finding |
|---|---|---|
| KnifeFight | 23 s | 1–5 s: guard with arms low (relaxed fighter idle — *could* serve as knife-carry idle, but no knife is in the file and this is **not a draw motion**); 6–10 s: guard raised; 11–21 s: slashes/stabs/footwork; 21–23 s: stagger. **No knife draw/sheath found.** |
| FightingIdle | 52 s | Fists-up idle with weight shifts (bobbing) — melee idle |
| Boxing / ShadowBoxing | 18 / 31 s | Punch combos |
| SwordFight / SwordIdleLight / SwordIdleMedium | 30 / 65 / 56 s | Sword set — game has no sword |
| BigFrontKick / RoundHouseKick | 11 / 11.5 s | Kicks (2–3 blended actions each) |
| KnockOut_Winner / _Loser | 20 / 20 s | Two-character pair |

## 3. Human_Soldier_Animations_FREE.zip
Same pack as `HumanSoldier_FREE/` already in the repo (Male) plus **Female** (identical clip names/timings → duplicate motion on a
different skeleton, skip), Blender files, models, textures, PDF. Already baked from it: idle, walk, run, 6 aim/shoot/reload,
hit×2, death×3, throw, strafe/back (L/R/B). **Not yet baked (all `human` source type → zero retarget risk):**
Gun_Aim02 (+_Shoot01), Gun_Reload01/02, DualGun_Aim01/_Shoot01/_Reload01, Idle01, ForwardLeft/ForwardRight/BackwardLeft/BackwardRight (walk + run, 8 files).

## 4. Existing library (36 clips × 6 baked rigs: RECRUIT, SGT. FRANK, RAIDER(business/military skins), STRIKER-9, WARDEN-X)
idle walk run sprint cidle cwalk aim shoot reload hit hit2 die die2 die3 throw climb roll jump air land
pistol_{idle,aim,reload,draw,shoot} shotgun_aim rpg_{aim,shoot,reload} knife_slash runl runr runb walkl walkr walkb.
Gaps the new packs could fill: shotgun pump/reload (none anywhere), pistol locomotion (none anywhere), knife draw/carry (none), RPG kneel.

## 5. Compatibility with the bake pipeline
* Skeleton = Mixamo → `tools/bake/retarget.js` already has a `mixamo` bone table (used for destination `army_frank`); using it as a SOURCE
  type for a file that carries its own bind pose follows the MotionSmith path in `run.mjs` (`own` = bind from the file itself). **Not yet run — first test needed.**
* Needs: (a) `[t0,t1]` window per clip, (b) strip the `mixamorigReference` / root container tracks (`run.mjs` already drops `Rig|Armature|RootNode`), (c) in-place check (hip XZ travel) and `plant` flag if hips drift.

## 6. Proposed integration plan (nothing done yet; each step = bake → test in game on all 5 rigs → push)
1. **Pipeline**: add optional window `[t0,t1]` + `mixamo` source type to `tools/bake/run.mjs`; bake ONE known-good clip (RPGLauncher kneel 1–8 s) onto RECRUIT, verify with the stick viewer + in-game.
2. **Zero-risk additions** (Human Soldier, already-proven path): Gun_Reload01/02, Gun_Aim02(+Shoot), diagonal walk/run (only if `animctl` is taught to use diagonals).
3. **Per-window visual sweep** of Pistol_Medium / Pistol_Heavy / Rifle_Heavy bursts → name what each burst is (draw / aim-raise / reload / holster / kneel); bake only verified ones as `s_pistol_*`, `s_rifle_kneel`…
4. **RPG**: kneel aim (1–8 s) as `s_rpg_kneel`, hooked to crouch+RPG.
5. **Knife**: only if a real draw/sheath window is found; otherwise keep MotionSmith `knife_slash` and consider KnifeFight 1–5 s as a *carry idle candidate* (unverified as such).
6. **Shotgun pump/reload**: NOT available in these files — needs a different source (Mixamo "Shotgun Pump"/"Reloading" or MotionSmith). Do not fake it.
7. Fight/execution/sword/boxing: park (no gameplay state, 2-actor, or no weapon in game).
8. Multiplayer: new clip names must go through `ActorAnim._name` + `animState()` unchanged; add only `s_<profile>_<state>` names so remote avatars pick them up with no protocol change.

Tools: `node tools/bake/seg.mjs <dir> <prefix>` (per-file timelines JSON), `tools/bake/inv.mjs` (clip list + stick sheets). Scratch FBX live in `assets-src/animation-packs/_scratch/` (git-ignored; unzip `_archives/*.zip` there).
