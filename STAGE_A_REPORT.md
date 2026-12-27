# STAGE A — first Motion Lab animation end-to-end (s_pistol_walk)

**Scope (owner-approved):** audit → identify gaps → test Motion Lab with ONE
soldier animation → retarget/bake via the current pipeline → verify IN WARZONE →
animation QC + full regression suite. Constraints honoured: no existing clip
overwritten, animation system untouched, weapon mechanics/multiplayer untouched,
soldier appearance and rig preserved, no paid tools, commit only after
verification. **Remaining clips wait for owner approval.**

---

## 1. Clip audit (army_frank + army_lowpoly, source-level)

Both rigs carry **43 identical clip keys** (`s_idle` … `s_walkfr`), every one
with real motion data — except **4 dead stubs on army_frank**:
`s_walkfl / s_walkfr / s_runfl / s_runfr` (dur = 0 s, 2 frames, zero motion;
army_lowpoly has real diagonals). army_frank is `mixamo` (21–22 bones), army_lowpoly
is `lowpoly` (20–21 bones, `missing:["s3"]` = benign bone-map note, no spine2).

## 2. Missing animations + incorrect rifle fallbacks (runtime-verified)

`ActorAnim._name()` prefers `s_<class>_<state>` when baked, else the shared
rifle clip plays. Confirmed against `weaponProfiles.js` + local pack inventory:

| Class | Falls back to rifle clips for | Already has (baked) |
|---|---|---|
| pistol | walk, run, sprint, strafes, diagonals, cwalk | idle, aim, reload, draw, shoot |
| shotgun | walk, run, sprint, strafes, cwalk, shoot, reload | aim (shouldered carry via CLASS_ALIAS) |
| rpg | walk, run, sprint, strafes, cwalk | aim, shoot, reload, kneel |
| knife | idle, walk, run, sprint, strafes, cwalk | slash (melee) |
| smg | intentional rifle sharing | — |

None of the missing clips exist in ANY local pack (KinemIQ CC0, Human Soldier
FREE, MotionSmith, Guns/Combat Mixamo long clips — measured inventory in
`assets-src/animation-packs/ANIM_INVENTORY.md`).

**Latent bug found (documented, not touched):** army_frank/military/business/
scifi/robot rigs carry 0-duration diagonal stubs — `locomotion()` picks them
(`has()` is true) and would play a frozen strafe pose on W+D/W+A. The default
RECRUIT body has real diagonals, and the diagonal QC only exercises RECRUIT,
so this never surfaced. Fixing means overwriting those stubs — deferred for
owner approval.

## 3. Motion Lab test (free, MIT, no paid tools)

* Repo: `patch.gg/blendi/motion-lab` (git endpoint `git.patch.gg`), v1.0.0,
  MIT (`LICENSE`, Copyright (c) 2026 blendi). Cloned locally (1.5 GB archive,
  `node serve.cjs`, no network/API keys needed to run).
* `node export.cjs game Mira` → standard glTF 2.0 `Mira.glb` (43.6 MB):
  **11 embedded animations**, 22-bone human skeleton
  (`Hips/Spine/Spine1/Spine2/Neck/Head/LeftArm…RightToeBase`) — full coverage
  of all 22 retarget keys.
* Chosen take: **Walk** — 0.833 s, loop continuity |dot| = 1.0000 on every
  joint, ~1.0 m forward root displacement per cycle (the in-place retarget
  drops it), authored speed 1.2 m/s.

## 4. Retarget + bake (current pipeline, additive only)

* `tools/bake/retarget.js`: added the `motionlab` source bone table (additive;
  no existing table touched).
* New `tools/bake/add_mlab.mjs`: bakes ONE clip and MERGES it into the rig
  JSONs; **hard-fails on any existing-key collision** and asserts every
  pre-existing clip is byte-identical after merge.
* Result: `s_pistol_walk` added to **army_frank** (18 frames, 22 bones,
  `mixamorigHips_01`) and **army_lowpoly** (18 frames, 21 bones, `_Pelvis_02`).
  Structural diff: 43 → 44 clips, **0 changed, 0 removed, 1 added** per rig;
  all top-level meta untouched. Loop continuity of the baked output 0.9999.
* Source in repo: `MotionLab_Mira_walk.glb` (6.3 MB strip: skeleton + skin +
  mesh without 54 corrective morph targets + Walk only) — **verified
  byte-identical bake** vs the full 43.6 MB original
  (`scripts/verify_mlab_strip.mjs`); the full original is not committed
  (`.gitignore`), provenance + regeneration in the pack README.

## 5. In-Warzone verification (not just Blender)

* Body-level (`tools/dbg/anim.html` = real `buildSoldier` + `ActorAnim`):
  **13/13 PASS** (`scripts/qc_pistol_walk.mjs`) — class-aware walk resolves to
  `s_pistol_walk` on both rigs, legs alternate (recruit 19.6 cm / frank
  17.0 cm stride lift range), hips bob ~5 cm, right hand re-seated on the
  pistol (spread ≤ 5.2 cm), no-class body keeps `s_walk`, pistol idle and all
  pre-existing states still resolve. Contact sheets:
  `download/qc_pistol_walk_recruit.jpg`, `download/qc_pistol_walk_frank.jpg`.
  frank's arm/gun seat compared against the EXISTING `s_pistol_idle`
  (`download/qc_frank_pistol_compare.jpg`) — identical seat, so the arm look
  is the pre-existing pistol baseline, not a Stage A change.
* Live game (port 3000): deploy with M9 → draw one-shot drains to
  `s_pistol_idle`; keyboard walk (5.4 m/s = run band) falls back to shared
  `s_run` (correct — pistol RUN is a later approved item); a synced PEER
  (recruit, pistol) walking at 1.5 m/s on the real avatars.js netcode path
  plays **`s_pistol_walk`**, and stops back to `s_pistol_idle` — **3/3 PASS**
  (`scripts/qc_ingame_pistol_peer.mjs`).

## 6. Animation QC + full regression suite

Runner: `scripts/run_stage_a_suite.mjs` (resumable, per-probe timeouts). New
probes: `qc_pistol_walk.mjs` 13/13, `qc_ingame_pistol_peer.mjs` 3/3,
`qc_ingame_pistol_walk.mjs` (local-body checks 4/4 + run-band check; superseded
by the peer probe for the walk assertion).

| Probe | Result | Note |
|---|---|---|
| qc_anim_unit | **21/21 PASS** | sections 1–5 (SECT gating); sections 6–9 are unawaited when run alone (pre-existing probe bug; covered by unit2) |
| qc_anim_unit2 | **10/10 PASS** | RPG class, upper layer, ADS, death, reset |
| qc_anim_sm | **14/14 PASS** (ran) | stalled at melee-recovery tail — same stall reproduced on pre-change HEAD (probe pacing under today's CPU) |
| qc_anim_mp | **PASS** | multiplayer anim sync |
| qc_diagonal | **6/6 PASS** | diagonals + reload variants |
| qc_soldier_combat | **30/30 PASS** | |
| qc_kneel_v2 | **PASS** | RPG kneel |
| qc_zombie (baseline) | **10/10 PASS** | |
| qc_player_cover | **PASS** | ballistics |
| qc_suppress | **PASS** | |
| qc_formation | **PASS** | |
| qc_usdz_glb | **PASS** | |
| qc_audio6 | **PASS** | |
| qc_crouch | **12/13** | check 6 = upper-layer timing flake; identical 12/13 + same check reproduced on pre-change HEAD |
| qc_run_dodge | **10/13** | 3 dodge-mechanic checks fail — identical 10/13 + same checks on pre-change HEAD (pre-existing) |
| qc_perf | **10/12** | texture-pool churn 188→212/221 — byte-identical numbers on pre-change HEAD (pre-existing) |
| qc_shield / _b / _c | **5/15, 2/5, 5/9** | regen-timing + player-death env failures — identical on pre-change HEAD |
| qc_radar_cover_ai | **PASS** (B3 pixel check fails identically on HEAD) | |
| qc_dragon_lock | **5/8 stable** | LOCK/bracket UI checks fail identically on both HEAD samples (one HEAD outlier 7/8 was flake) |
| qc_salvage, qc_diag | **PASS, PASS** | |
| `npm run build` | **GREEN** | |

Every non-passing check was baselined against **pre-change HEAD** (git stash →
run → pop) and reproduced identically — none is caused by Stage A.

## 7. Constraint compliance

* No existing clip overwritten (structural diff + in-script assertions).
* Animation system untouched (`actoranim.js` / `animlib.js` unchanged).
* Weapon mechanics + multiplayer untouched (`weapon.js` / net2 / server
  unchanged; `weaponProfiles.js` comment updated to document the new clip).
* Soldier appearance and rig untouched (contact sheets + seat comparison).
* No paid tools or credits (Motion Lab = MIT, free, offline).
* Committed only after verification; remaining clips await approval.
