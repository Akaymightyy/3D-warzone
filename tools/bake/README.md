# Animation bake pipeline
Retargets the CC0 KinemIQ pack + Human Soldier FREE pack (sources in `assets-src/animation-packs/`) onto the game's rigs.

    npx vite --port 5199 &          # from the repo root (serves the FBX + GLB files)
    node tools/bake/run.mjs         # all rigs  (or: node tools/bake/run.mjs zombie_c)

Needs Playwright (headless Chromium). Output: `public/anims/<rig>.json` (20 fps rotation tracks + hips height, in place).
Runtime: `src/player/animlib.js` (clips) + `src/player/animctl.js` (state machines).

* `retarget.js` – bone name tables per rig type, world-delta retarget for torso/head, aim-retarget for limbs (A-pose vs T-pose safe).
* Add a rig: add its GLB to `RIGS` in run.mjs and a name table in `retarget.js` (`table()` + `rigType()`).
* Add a clip: add a line to `SET` in run.mjs (`z_*` clips go to zombie rigs, `s_*` to soldier rigs).
* **Motion Lab clips (MIT, patch.gg/blendi/motion-lab):** `add_mlab.mjs` bakes ONE
  new clip from `assets-src/animation-packs/MotionLab/MotionLab_Mira_walk.glb`
  (source table `motionlab` in retarget.js) and MERGES it into the existing rig
  JSONs — it never overwrites an existing clip entry (hard-fails instead).
  Usage: `node tools/bake/add_mlab.mjs s_pistol_walk army_frank army_lowpoly`.
* `army_lowpoly` (RECRUIT) bakes on the `lowpoly` table — the old "136 deg thigh
  facing" report was actually the rotated export: the file ships lying on its
  back and the game stands it up with `OPERATORS.recruit.fix`; buildSoldier
  re-bases the sole onto the body origin so the baked hips tracks land right.
* `scifi_soldier` / `robot_soldier` bake on the new `autorig` table (the runtime
  autoRig names: Bip01/Pelvis/Spine/'L Thigh'...). `army_uniform` (TROOPER)
  can NOT be baked: stray ~20k-unit transforms explode the auto-rig skin
  weights — needs a cleaned file export first.
* FBXLoaderPatched.js = three r170 FBXLoader + null guard (Human Soldier pack crashes the stock loader).
