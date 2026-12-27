# Motion Lab animation pack (strip)

Source: **Motion Lab** by @blendi — https://patch.gg/blendi/motion-lab
(git: `git clone https://git.patch.gg/blendi/motion-lab.git`, v1.0.0, commit 7fc0425, Dec 2026).
License: **MIT** (upstream `LICENSE`, Copyright (c) 2026 blendi). Free — no paid tools, no credits.

## What is vendored here

`MotionLab_Mira_walk.glb` (~6 MB) — the **Mira** character GLB stripped to
skeleton + skin + mesh (morph/corrective targets removed) + the **Walk**
animation only. Made with `scripts/strip_mlab.cjs` from the full 43.6 MB
`Mira.glb` that Motion Lab's exporter produces:

```
git clone https://git.patch.gg/blendi/motion-lab.git /tmp/motion-lab
cd /tmp/motion-lab && node export.cjs game Mira /tmp/ml_export
node scripts/strip_mlab.cjs /tmp/ml_export/Mira.glb assets-src/animation-packs/MotionLab/MotionLab_Mira_walk.glb
```

The stripped file is **bake-verified byte-identical** to the full GLB
(`scripts/verify_mlab_strip.mjs` — both rigs bake the exact same clip data),
so the 43.6 MB original is NOT committed (see `.gitignore`).

## Bake pipeline integration

* `tools/bake/retarget.js` has the `motionlab` source bone table
  (Hips/Spine/Spine1/Spine2/Neck/Head, LeftShoulder/LeftArm/LeftForeArm/LeftHand,
  LeftUpLeg/LeftLeg/LeftFoot/LeftToeBase — full 22-key retarget coverage).
* Additive bakes: `node tools/bake/add_mlab.mjs s_pistol_walk army_frank army_lowpoly`
  (needs `npx vite --port 5199`). Never overwrites existing clips — it hard-fails instead.
* Motion Lab Walk facts (measured): 0.833 s @ 96 fps source sampling, loop
  continuity |dot| = 1.0000 on every joint, ~1.0 m forward root displacement per
  cycle (dropped by the in-place retarget), authored speed 1.2 m/s.
