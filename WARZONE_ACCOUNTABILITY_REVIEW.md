# WARZONE_ACCOUNTABILITY_REVIEW.md
**Final accountability + next-stage plan — 2026-12-27**

This review audits the seven Warzone phases against the **actual Git history** and
**source code**, reruns the **full verification suite today**, fixes the outstanding
repo issues, and proposes the next stage. Nothing beyond these audit/fix commits was
changed; every proposed upgrade waits for owner approval.

---

## PART 1 — Verified completion report (evidence, not claims)

Remote history (`main` @ `b023d86`) contains the phase commits; each was re-audited at
source level and its dedicated QC probe was **re-run today** in the sandbox
(Vite dev server + Playwright + chromium/SwiftShader, fixed-timestep logic driving).

| Phase | Commit | Claim verified in source | Probe run today | Result |
|---|---|---|---|---|
| P1 Bullet-collision reliability + vehicle colliders | `8864396` | `src/player/ballistics.js` — one ray authority: rect slab prefilter + exact-mesh raycast + capsule targets; `truck.js`/`hmmwv.js`/`vehicle-dyn.js` register world colliders; player & AI share `rectDistance()` | `qc_player_cover.mjs` | **9/9 PASS** (walls stop bullets, roof rays clear, vehicle colliders registered, LOS parity) |
| P2 NPC gunfire distance/pan + near-miss suppression | `84e4c9f` | `audio.gunshotAt(dist,pan)` w/ earshot cutoff; `hostiles.suppress(x,z)` — flinch ×3 → forced cover, zero damage | `qc_suppress.mjs` | **10/10 PASS** (attenuation, pan sign, 140 m silence, suppression→cover state 3, hp untouched) |
| P3 Squad formation + separation | `0af8b76` | `soldiers.js _followSlot()` wedge (flankers/rear/wide pair, mirrored fallback), mutual separation, no standing on player | `qc_formation.mjs` | **8/8 PASS** (slots ≥1.6 m apart, pairwise ≥0.9 m, no follower <1.0 m of player, wedge behind facing, keep-up) |
| P4 Warehouse/robot USDZ evaluation + converter | `aa5fd95` | `scripts/usdz_to_glb.py` (usd-core+trimesh), `WAREHOUSE_EVALUATION.md` documents 993K-tris source, licence UNKNOWN + approval gate | `qc_usdz_glb.mjs` | **5/5 PASS** (decimated GLBs parse in three r170: warehouse 45 meshes/235K tris/33×22×36 m; robot 152 meshes/9.7K tris) |
| P5 Multiplayer reliability | **no dedicated phase commit** — built earlier (`4f5996d` reconnect keep-alive ~32 s, `2daed0a`/`662d65a` DM, `d5983c2` rate limits, `b2db3b1` server-shield sync) | `server/WarzoneRoom.js`, `server/index.js`, `src/net2/*` | `server/test.mjs` (two live Colyseus clients) | **41/41 PASS** (server-owned dmg w/ spam+NaN rejection, respawn timers, spawn protection, kill-limit, rematch, mid-match reconnect keeping score, dead-player respawn after drop) |
| P6 NPC footsteps + screams | `3310d5f` | `audio.footstep(run,dist,pan)` / `zombieScreamAt(dist,pan)`, wired in `soldiers.walkStep`, far steps allocate **no** audio nodes | `qc_audio6.mjs` | **7/7 PASS** (3 m step = nodes, 300 m silent, scream 6 m/200 m, pan+distance sane) |
| P7 Performance + leak QA | `b023d86` | README documents verification suite honestly; pools/draw-call bounds asserted | `qc_perf.mjs` | **12/12 PASS** (12 draw calls at QC preset, geometry 373→373 after 20-kill churn, textures 194→194, heap flat 97.4 MB) |
| Radar: hostiles/robots/squad | `c058f79` | `src/ui/radar.js` — red hostile diamonds w/ fire-pulse, amber robot diamonds, green/blue squad dots | covered by formation/suppress probes (radar draws in-page) | PASS (no console errors) |

**Baseline game audit (existing features, today):** `qc_zombie.js` **10/10 PASS** —
boot (7-gun arsenal: 7.62 bolt / AKM / AR-15 / RPG-7 / M9 / MP5 / pump shotgun),
zombie spawner + chase/attack damage, HP/kill scoring, corpse recycle, ammo pickup
respawn, weapon switch/mag/reload, truck enter→accelerate→roadkill→exit, death &
respawn, no fatal console errors. Zombies, maps (6 zones incl. Salvage Yard), weapons,
controls, Firebase, admin, PWA: all present in `src/` and untouched by this review.

**Totals today: 102/102 automated checks PASS (61 client + 41 server).**
Environment caveats, stated honestly: sandbox renders ~1 fps (SwiftShader) so probes
drive game logic with fixed timesteps; Firebase/Google warnings filtered as
sandbox-offline artifacts; the probes verify *logic*, not frame pacing on real phones.

## PART 2 — Outstanding problems (status after this review)

| # | Problem | Status | Detail |
|---|---|---|---|
| 1 | Non-portable Playwright imports (`/home/z/.npm-global/...` + `/opt/npm-tools/...` + bare `from 'playwright'` in 54 files; `/@fs/home/z/...` GLTFLoader URL; hardcoded screenshot paths) | **FIXED** (this review) | New `scripts/lib/pw.mjs` resolves local `node_modules` → `npm root -g` with a clear error if absent; all 54 probes rewritten; `qc_usdz_glb.mjs` now uses `/@id/three/...`; screenshots resolved from `import.meta.url`. **The fixed probes were executed today — all still pass.** |
| 2 | Untracked generated GLBs (`assets-src/uploads-2026-12/converted/` — 4 files, 31 MB) | **FIXED** (this review) | Committed as inspection artifacts (converter outputs referenced by `WAREHOUSE_EVALUATION.md`). Still **not used by the game** — integration remains behind the approval gate. |
| 3 | `WARZONE_TOOLS_REPORT.md` missing from the repository | **FIXED** (this review) | Written and committed; 16 tools verified against live repo metadata (GitHub API + READMEs) on 2026-12-27. |
| 4 | **Phase 5 never had its own phase commit** | OPEN (documented) | Multiplayer reliability work exists from earlier commits and passes 41 checks today, but the seven-phase run skipped a dedicated P5 pass (e.g. client-side reconnect UX under bad networks is untested; only server-side suites exist). |
| 5 | `skills/` — 737 sandbox-internal files tracked in the public repo | OPEN (recommended cleanup, needs owner OK) | Accidentally committed in earlier sessions; harmless to the build (excluded from Vite output) but bloats the repo. Removing = one commit, reversible. **Awaiting approval — not done silently.** |
| 6 | Animation source archives (45 MB) + raw USDZ (43 MB) tracked | OPEN (accepted weight) | Repo pack ≈ 293 MB. Acceptable; flagging for awareness. |
| 7 | Converted warehouse GLB carries stray transforms (bbox 22 m tall vs 7.7 m hall); robot decimated bbox ~9.5 m | OPEN (pre-integration work) | Both need a scene-normalization pass before any zone integration (already noted in `WAREHOUSE_EVALUATION.md`). |
| 8 | Warehouse **licence unknown** (Textures.com-sourced textures inside the USDZ) | OPEN (blocker for integration) | Must be resolved at the download source before the asset can ship. |
| 9 | Client-side multiplayer (browser netcode) has no automated probe | OPEN (roadmap) | `src/net2/*` is exercised only by manual play; a headless two-client browser probe is possible later. |

## PART 3 — Tool ranking (summary; full report in WARZONE_TOOLS_REPORT.md)

1. **Motion Lab** — free/MIT, video→rig mocap with **GLB + Three.js examples** — the single best fit for the animation backlog. (Researched, not yet run.)
2. **MCP for Blender** — free/GPL, AI-driven Blender automation; accelerates retarget/pose-fix/export in our existing `tools/bake/` pipeline. Needs owner-side Blender+MCP setup.
3. **Chatterbox** — free/MIT (retired upstream, frozen weights) — offline radio chatter/voice lines as committed WAV files; no runtime API.
4. **ComfyUI** — free/GPL, offline texture/menu-art generation; needs a 4–8 GB GPU.
5. **Gait Motion** — free/MIT, procedural gait BVH for zombie/locomotion variety.
6. **Conceptual Smooth Rigging** — reference-only (no license file).
7. **HunyuanVideo-Foley** — SFX layers; heavy GPU + custom license.
8. **Godogen** — readable workflow recipes; runnable parts need paid APIs/GPU.
9. Scenario plugin, Aseprite MCP, HY-World-2.0, Claude-Code-Game-Studios, OpenGame — not worth it now (paid/research/rewrite-risk).
10. godot-ai, LLMUnity, Unity ML-Agents — engine-incompatible (Godot/Unity; standing no-migration rule).

**16 researched / 0 tested.** Adoption requires one successful run + a passing QC probe.

## PART 4 — Next-stage roadmap (awaiting approval — nothing below has started)

Stage order follows the owner's priority list. Each stage = small commits, QC probes
extended, README updated honestly, push after each stage.

**STAGE A — Soldier animation coverage (priority 1)**
- Audit the baked-clip roster per rig (`public/anims/*.json`: army_frank, army_lowpoly, business_male_01, military_male_03, robot_soldier, scifi_soldier) against the required set: idle/walk/run/sprint/crouch/crouch-walk/jump/land/slide/vault/turn/hit/die + per-weapon holds.
- Produce missing clips via Motion Lab GLB → `tools/bake/` retarget → bake; commit as new `public/anims` clips (originals untouched).
- **Files:** `tools/bake/*` (retarget/bake), `public/anims/*.json`, `src/player/actoranim.js`, `src/player/animlib.js`, `src/player/animations.js`, `src/player/locomotion.js`, `src/player/soldiers.js`, `src/player/hostiles.js`.
- **QC:** extend `qc_anim_unit*.mjs` to assert every state has a clip + a blend transition.

**STAGE B — Weapon-specific animations (priority 2)**
- Per-weapon draw/idle/fire/reload variants; shotgun pump cycle + shell-by-shell reload; RPG carry/aim/fire/reload; knife draw/slash/stab; pistol/AR differentiated recoil+swap timings. Upper-body mocap adapted where clean; pump/shell cycles hand-authored in Blender.
- **Files:** `src/player/weapon.js` (state machine hooks), `src/player/weaponProfiles.js`, `src/player/procguns.js` (procedural grip/bolt), `src/player/arms.js`, `src/player/fpbody.js`, new baked arm clips.
- **QC:** new `qc_weapon_anims.mjs` — every weapon plays its own fire/reload clip, no shared fallback.

**STAGE C — Zombie movement & combat reactions (priority 3)**
- Death variants (fall-forward/back), hit-react staggering, crawl, turn-in-place, climb-up; reaction to suppression near-misses (flinch).
- **Files:** `public/anims/*` (zombie rigs), `src/player/zombies.js`, `src/player/actoranim.js`, `src/core/audio.js` (staged screams).
- **QC:** extend `qc_zombie.js` + `qc_audio6.mjs` (reaction wiring, no broken transitions).

**STAGE D — Combat environments (priority 4)**
- Resolve warehouse licence (owner: check download source) → scene-normalize converted GLB → build an indoor zone (warehouse arena) with real colliders/shootables; evaluate the 5 vehicle GLBs (report exists) for approved integration as props/drivable.
- **Files:** `src/world/zone-*.js` (new zone), `src/world/collide.js`, `src/world/merge.js`, `src/world/structures.js`, `src/player/ballistics.js` (shootables list), `src/world/vehicles.js`, `src/missions/*`.
- **QC:** `qc_perf.mjs` budget re-run per zone; new zone-load probe; draw-call cap.

**STAGE E — NPC combat intelligence (priority 5)**
- Squad-level coordinator (shared fire-plan, reposition chains, combined suppression + flank timing), AI grenade usage in DM+campaign, radio chatter lines (Chatterbox WAVs, offline) triggered by AI events.
- **Files:** `src/player/hostiles.js` (planner), `src/player/soldiers.js`, `src/player/grenades.js`, `src/core/audio.js` (file buffers + events), new `public/audio/*.wav`.
- **QC:** new `qc_squad_brain.mjs` (deterministic scenarios); server suite re-run (no netcode changes).

**STAGE F — Sound design + visual/perf polish (priorities 6–7)**
- Distance-layered gun sound sets, reverb zones (indoor/outdoor crossfade), zombie horde bed; mobile-first visual pass: quality-tier rebalance, texture-budget guard (already ~270 MB), shadow-frustum tuning, draw-call regression gate in `qc_perf.mjs`.
- **Files:** `src/core/audio.js`, `src/core/renderer.js`, `src/world/lighting.js`, `src/world/textures.js`, `src/world/sky.js`, `src/ui/hud.js`.
- **QC:** extended `qc_perf.mjs` + `qc_audio6.mjs`; manual phone-tier run by owner.

**Hardware/cost note:** Stages A–C need only a GPU-less PC (Blender bake is CPU-friendly) — or nothing beyond this sandbox. Chatterbox (E) needs a ~4–6 GB-VRAM GPU or owner-approved free host. Nothing paid is proposed anywhere; any paid option (Scenario credits, Aseprite) is deliberately excluded.

**Blocking questions for the owner (Stage D/E):**
1. Warehouse USDZ — can you confirm the download-source licence?
2. Do you have (or can approve) a local GPU ≥6 GB for Chatterbox voice generation?
3. Approve `skills/` repo cleanup commit (737 sandbox files, reversible)?

**This review ends here. No stage starts until the owner approves.**
