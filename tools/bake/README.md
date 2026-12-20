# Animation bake pipeline
Retargets the CC0 KinemIQ pack + Human Soldier FREE pack (sources in `assets-src/animation-packs/`) onto the game's rigs.

    npx vite --port 5199 &          # from the repo root (serves the FBX + GLB files)
    node tools/bake/run.mjs         # all rigs  (or: node tools/bake/run.mjs zombie_c)

Needs Playwright (headless Chromium). Output: `public/anims/<rig>.json` (20 fps rotation tracks + hips height, in place).
Runtime: `src/player/animlib.js` (clips) + `src/player/animctl.js` (state machines).

* `retarget.js` – bone name tables per rig type, world-delta retarget for torso/head, aim-retarget for limbs (A-pose vs T-pose safe).
* Add a rig: add its GLB to `RIGS` in run.mjs and a name table in `retarget.js` (`table()` + `rigType()`).
* Add a clip: add a line to `SET` in run.mjs (`z_*` clips go to zombie rigs, `s_*` to soldier rigs).
* `army_lowpoly` is NOT baked yet: its thigh/hip bones report a 136 deg facing, needs a manual frame fix.
* FBXLoaderPatched.js = three r170 FBXLoader + null guard (Human Soldier pack crashes the stock loader).
