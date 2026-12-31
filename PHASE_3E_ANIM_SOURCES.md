# PHASE 3E — Animation source acquisition (RESEARCH ONLY)

Date: 2026-12-31 · Repo HEAD at research time: `649d55f` · Remote main in sync (no drift).
Rules honored: nothing downloaded into production, nothing baked, no asset replaced, no force-push. Read-only research + this report.

---

## 1. pistol_walk contradiction — RESOLVED

The Phase 3E audit said "pistol walk missing"; Phase 3D said it shipped. Both read different sources of truth:

| Claim | Source | Status |
|---|---|---|
| "pistol locomotion (none anywhere)" | `assets-src/animation-packs/ANIM_INVENTORY.md` §4 | **Stale** — written 2026-12-26, BEFORE Stage A. True then for the *source packs* it inventories (Guns.zip / Combat.zip / Human Soldier), false for the shipped game today. |
| "pistol walk + real diagonals on every rig" | commit `cb27b8b` (Phase 3D) | **Correct** — `4d6b1f5` (Stage A) baked `s_pistol_walk` from MotionLab Mira Walk onto frank+lowpoly; 3D added military/business/scifi/robot. |
| "pistol walk missing" (latest 3E report) | Phase 3E audit | **Wrong** — the audit trusted the stale inventory doc instead of the manifests. |

**Ground truth (verified today, numbers read from the files):** every one of the six soldier manifests in `public/anims/` carries `s_pistol_walk` at **0.83 s / 18 frames** (MotionLab Mira Walk, 96 fps source), plus real diagonals `s_walkfl/fr` **0.80 s / 17 f** and `s_runfl/fr` **0.60 s / 13 f** — all six rigs, no 0-frame stubs, `missing[]` arrays contain bone-track warnings only (lowpoly: `s3`; robot/scifi: `s2,s3,clavL,toeL,clavR,toeR`), never a clip name. 44 clips per soldier rig.

Stale text to fix *in the approved implementation step* (not now): `ANIM_INVENTORY.md` §4 gap line, and the `actoranim.js` L96–98 comment "rigs whose bake lacks s_pistol_walk" (harmless at runtime — `has()` falls through per rig).

---

## 2. What the runtime actually does in each gap today (code, not guess)

Read from `src/player/actoranim.js`:

- **Pistol run/sprint** — `CLASS_ALIAS.pistol` maps `sprint, run, runl/r/b → s_pistol_walk` (L46). No pistol run/sprint clip exists; sprint plays the walk faster.
- **Shotgun walk/run/reload** — only `s_shotgun_aim` (3.97 s / 80 f) is baked. Walk/run play the *shared rifle* locomotion; reload plays the shared rifle `s_reload` (1.70 s / 35 f); the per-frame hand re-grip (`armIKW`) re-seats hands on the shotgun. No class-specific shotgun locomotion or reload.
- **Tactical slide** — no dedicated clip. `s_roll` exists (KinemIQ `Dodge_roll`, CC0) under the roll state.
- **Equip/unequip** — only `s_pistol_draw` (pistol). Rifle/shotgun/RPG spawn already equipped; no holster/unequip/shoulder clips anywhere.

---

## 3. Skeleton compatibility — every candidate source already has a proven retarget path

`tools/bake/retarget.js` source tables and the clips that already prove them:

| Source skeleton | Retarget table | Proven by (already baked on all 6 rigs) |
|---|---|---|
| Mixamo 65-bone (`mixamorig*`) | `mixamo` / `mixamown` | documented path (Guns.zip inventory §5); `army_frank` is a Mixamo-name dest |
| Human Soldier (Unity humanoid) | `human` | 24+ clips: idle/walk/run/aim/shoot/reload/hit/die/throw/rpg_*/pistol_shoot/diagonals |
| Quaternius Universal (KinemIQ_CC0, UAL) | `quat` | idle, crouch walk, sprint, roll, jump set, climb, all z_* zombie clips |
| UE5 Manny (MotionSmith) | `quat` / `quatn` | s_pistol_idle/aim/reload/draw, s_shotgun_aim, s_knife_slash |
| MotionLab human (Mira/Ash/Volt/Ninja) | `motionlab` | s_pistol_walk (loop-dot 0.9999, byte-verified strip) |
| Rokoko free FBX | ships **Mixamo skeleton** (stated on their gun-pack page) → same `mixamo` path | not yet used — zero new tooling needed |

Six bakeable rigs (`run.mjs RIGS`): RECRUIT `army_lowpoly`, FRANK `army_frank`, `military_male_03`, `business_male_01`, STRIKER-9 `scifi_soldier` (autoRig), WARDEN-X `robot_soldier` (autoRig). TROOPER `army_uniform` stays unbakeable (broken skin weights — pre-existing finding, unchanged).

**Compatibility verdict: no new retarget code is needed for any source below. Every candidate lands on all six rigs through an already-proven table.**

---

## 4. Source-by-source comparison

### A. Mixamo (mixamo.com) — free, Adobe account needed to download
- **License:** royalty-free for personal/commercial/non-profit per Adobe Mixamo FAQ (https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html). No reselling the raw assets, no bulk-download/ML use. Embedding in our game = fine.
- **Evidence of catalog:** the Noverwyn docs mirror 187 Mixamo `weapon` clips with exact names + durations (https://docs.noverwyn.com/docs/references/animations/weapon).
- **Fills our gaps:** pistol run — "Pistol Run — Running With A Pistol" 0.5 s / "Running With Aimed Pistol" 0.7 s (+ run arcs L/R, backward, strafe L/R, walk arcs if wanted); **equip/unequip** — "Rifle Pull Out" 2.0 s, "Rifle Put Away" 2.3 s, "Grab Rifle From Back" 2.9 s, "Put Back Rifle Behind Shoulder" 4.0 s, "Drawing Gun From Lower Back" 2.0 s, "Grabbing Pistol" 2.5 s, "Pistol Aim To Holster Idle" 7.1 s; also rifle reload variants (walk/run/crouch/prone), kneel transitions.
- **Does NOT have:** pistol sprint, shotgun walk/run, shotgun pump/reload (absent from the 187-clip weapon list), tactical slide.
- **Shotgun wildcard:** "Gunplay With Remington Shotgun" 2.6 s — a handling sequence that *may* contain operating/pump strokes. **Unverified** — needs download + frame inspection before any claim.
- **Previews:** live on mixamo.com itself. **Constraint:** downloads require a manual Adobe login — the agent cannot fetch them; owner downloads, agent bakes.

### B. Motion Lab upstream (patch.gg/blendi/motion-lab) — MIT *code*, caveat on generated *data*
- **License:** upstream `LICENSE` = MIT, Copyright (c) 2026 blendi (verified from the cloned repo). Upstream `NOTICES.md` states MIT covers "original Motion Lab source and documentation"; the animation data comes from AI-generated video (Kling 4.5 / Seedance 2.6 via fal) and says "Check the applicable generation and asset terms for reuse." The owner already vendored + baked Mira Walk under this regime (Stage A) — flagging the nuance for the record before more MotionLab bakes.
- **Verified clip lists (exported from the upstream repo today, `node export.cjs game <name>`):**
  - `Mira.glb`: Kick, Combo, Spin, Idle, Walk, Run, Back, Left, Right, Dodge, Anvil
  - `Ash.glb`: Kick, Combo, Spin, Idle, Walk, Run, Back, Left, Right, Dodge, **Slip**
  - `Volt.glb`: Kick, Combo, Spin, Idle, Walk, Run, Back, Left, Right, Dodge, Cyclone
  - `Ninja.glb`: the above + Lotus, Twist, Bank, **Dive**, RiseIdle, RiseRun, Dawn, Seal, **Vault**, **RunDive**, Storm
- **Fills our gaps:** **tactical slide/dive candidates — Ninja RunDive (dive from a run), Dive, Vault, Ash Slip**; a cleaner generic Run. **No weapon poses, no sprint.**
- **Previews:** in-browser 3D performance viewer on the patch.gg page. **Retarget:** existing `motionlab` table, proven path (same rig as the shipped `s_pistol_walk`).

### C. KinemIQ_CC0 (already in repo: `assets-src/animation-packs/KinemIQ_CC0/`)
- **License:** CC0 1.0 public domain (README.txt in the folder). Skeleton = Quaternius Universal, 66 bones → `quat` table, proven.
- **Fills our gaps:** nothing new mandatory — Run_sprint (already `s_sprint`), Dodge_roll (already `s_roll`). Could be re-timed as a slide base but it is a roll, not a slide. Unarmed only.

### D. Quaternius Universal Animation Library 1 & 2 (quaternius.com / itch.io)
- **License:** CC0 (author's standard). 120+ (UAL) and 130+ (UAL2) clips on the universal humanoid rig → same skeleton family as KinemIQ → `quat` table direct.
- **Fills our gaps:** unarmed locomotion/combat variety only; not weapon poses. Full per-clip list NOT verified (itch.io page Cloudflare-blocked during research; opengameart mirror timed out) — needs a manual pass before relying on any specific clip.
- **Links:** https://quaternius.com · https://quaternius.itch.io/universal-animation-library · https://quaternius.itch.io/universal-animation-library-2 · Godot store listing confirms "120+ animations, universal humanoid rig".

### E. Human Soldier Animations FREE — Kevin Iglesias (already in repo)
- **License:** Standard Unity Asset Store EULA (https://assetstore.unity.com/packages/3d/animations/human-soldier-animations-free-340690). Embedding in the game = permitted; **redistributing the source FBX = not permitted.** Owner-supplied vendoring stands.
- **Unbaked clips already on disk** (ANIM_INVENTORY §3, zero retarget risk via `human`): Gun_Reload01/02, Gun_Aim02 (+Shoot), DualGun Aim/Shoot/Reload, Idle01, 8 diagonal walk/run files.
- **Does NOT have:** equip/unequip/holster, shotgun anything, pistol locomotion.

### F. Rokoko free mocap (rokoko.com/free-resources)
- **License:** free assets usable in any project **including commercial**; the *original FBX files must not be re-distributed in asset packs* (their terms). 
- **Relevant packs:** 11 free gun animations (https://www.rokoko.com/resources/rokoko-mocap-11-free-gun-animations) + 10 free fight/weapon clips, part of the 263-clip free collection.
- **Format:** FBX, 30 fps, **Mixamo skeleton** → lands directly in the proven `mixamo` retarget path.
- **NOT verified:** the exact clip names/contents of the gun pack (account-gated in Motion Library). Could plausibly cover shotgun handling/reload — to be checked with a free account before any claim.
- **Previews:** rokoko.com pages + Rokoko Studio.

### G. MotionSmith (owner-supplied, `assets-src/animation-packs/MotionSmith/`)
- **License:** UNCONFIRMED — CREDITS.md says "supplied by the owner — confirm the licence before redistributing". UE5 Manny skeleton → `quat`/`quatn` proven.
- **Has:** pistol idle/aim/reload/draw, shotgun aim, knife slash, crouch-walk (crouch-walk NOT shipped — retarget gave a seated pose, pre-existing finding).
- **Value now:** none new — it is the source of the existing pistol/shotgun_aim clips. If the owner can source MORE MotionSmith takes (shotgun walk/pump/reload), that would slot straight into `run.mjs` like the others.

### H. Quaternius "Animated Guns Pack" — CC0 but NOT suitable
- https://quaternius.com/packs/animatedguns.html — 6 animated **gun models** (P90, revolver, pistol, shotgun, sniper): first-person viewmodel animations on the weapon mesh, not full-body character motion. Not usable for our third-person states.

### I. Sketchfab / itch first-person shotgun packs — NOT suitable
- "Animated Shotgun" (Sketchfab, Take/Idle/Shoot/ReloadStart/Reload/ReloadEnd/Watch/Hide), "Smooth Shotgun Animations" (itch) etc. — all first-person arm/viewmodel animations. Wrong rig type for third-person full-body states; licenses mixed per model. Ruled out.

### J. Paid fallbacks (only with explicit approval)
- **ActorCore (Reallusion)** tactical/weapon motion packs — per-clip purchase, game-embedding license; the only credible *genuine full-body shotgun pump/reload/locomotion* source found.
- UE Marketplace "Pump Shotgun Character Animation Pack" (UE-focused, needs conversion).
- Both cost money → a purchase decision, not a research step.

---

## 5. Gap-by-gap recommendation (genuine sources only)

| # | Gap | Recommendation | Backup |
|---|---|---|---|
| 1 | Pistol run | **Mixamo "Running With Aimed Pistol" (0.7 s)** + optional run-arc/backward/strafe variants. Mixamo skeleton → proven table, best stance match. | none needed |
| 1b | Pistol sprint | **No genuine free source exists** (Mixamo tops out at run; MotionLab/HumanSoldier/UAL have no weapon poses). Honest options: keep today's behavior (walk at sprint speed), or reuse the new pistol run with time-scaling in `animctl` — motion data stays genuine, only playback speed changes. | paid ActorCore |
| 2 | Shotgun walk/run | **No genuine free full-body source found** (Mixamo has no shotgun locomotion; MotionSmith has aim only). Keep current shared-rifle + re-grip fallback, OR approve an ActorCore purchase. | paid ActorCore |
| 3 | Shotgun pump | **Only free candidate: Mixamo "Gunplay With Remington Shotgun" (2.6 s)** — contents UNVERIFIED; download + frame-inspect first, bake only if a real pump stroke is visible. If it fails: paid or leave. | paid ActorCore |
| 4 | Shotgun reload | **No free full-body source confirmed.** Check Rokoko's 11 free gun clips (Mixamo skeleton, commercial OK) with a free account — names account-gated. Else paid or leave. | paid ActorCore |
| 5 | Tactical slide | **MotionLab Ninja "RunDive" / "Dive" / "Vault" + Ash "Slip"** (MIT-code/upstream-caveat, existing `motionlab` table, in-browser preview at patch.gg). Export + visually confirm one reads as a slide/dive before any bake. | KinemIQ Dodge_roll re-time (weak) |
| 6 | Equip/unequip | **Mixamo set:** Rifle Pull Out 2.0 s / Rifle Put Away 2.3 s / Grab Rifle From Back 2.9 s / Put Back Behind Shoulder 4.0 s / Drawing Gun From Lower Back 2.0 s / Grabbing Pistol 2.5 s / Pistol Aim To Holster 7.1 s. Pistol already has `s_pistol_draw`; this fills rifle/shotgun draw+holster. | HumanSoldier has none |

## 6. Proposed acquisition order — NOTHING runs before approval

1. **Owner (10 min):** download the listed Mixamo clips in the web UI → drop FBX into `assets-src/animation-packs/_incoming/` (git-ignored, EULA-safe).
2. **Agent:** add `mixamown` SET lines in `tools/bake/run.mjs`, bake each clip onto all six rigs, QC stick-sheets (`tools/bake/inv.mjs`) + in-game per rig, one commit per clip group.
3. **Agent:** MotionLab upstream export (Ninja/Ash), frame-inspect Dive/RunDive/Slip/Vault, bake the one that reads as a tactical slide, QC, commit.
4. **Owner:** create a free Rokoko account, confirm the 11 gun-clip names/contents (shotgun handling?) → drop FBX.
5. **Decision point:** shotgun pump/reload after steps 1+4 inspection — bake what verified, report the rest; paid ActorCore only if you approve spend.

## 7. Honesty list — what could NOT be verified from here

- Mixamo downloads (Adobe login required) — catalog names/durations came from the Noverwyn mirror of Mixamo's weapon list, not mixamo.com directly.
- Rokoko free-gun-pack clip names (account-gated).
- "Gunplay With Remington Shotgun" actual contents.
- MotionLab Dive/RunDive/Slip visual quality — exported GLBs inspected as clip lists/names only, not rendered (research-only mandate).
- Quaternius UAL full per-clip list (Cloudflare-blocked).
- All numbers above are animation/file facts; no performance or gameplay claims are made or implied.

**STOP — awaiting approval. No source will be downloaded, baked or committed until then.**
