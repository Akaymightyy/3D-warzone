# PHASE 4 — Abandoned Warehouse USDZ evaluation (findings only, nothing integrated)

The user's task for this asset: investigate whether `Abandoned_Warehouse_Interior_Scene.usdz`
can become a usable GLB, and propose (not build) an indoor warzone. The original
file is untouched. Converted output lives in `converted/` and is versioned in the
repo for inspection only (committed 2026-12-27 at the owner's request so the
artifacts are not lost) — it is still NOT loaded, served or referenced by the
game; integration remains behind the licence + owner-approval gate.

## What the file actually is (verified, not guessed)

| Property | Value |
|---|---|
| container | USDZ (zip), 66 entries: 1 usdc + 52 textures (JPG/PNG) |
| scene | `/scene` (Sketchfab-style export), Y-up, centimetres (`metersPerUnit=0.01`) |
| meshes | 61 polygon meshes, `subdivisionScheme=none` (crease tags present but inactive) |
| triangles | **993,364** (8 barrel/icosphere clones at 69,740 tris each = 558K alone) |
| UVs | `primvars:st0` with values on 36/61 meshes; **25 meshes have NO UVs** (textures cannot map onto them) |
| materials | 31 UsdPreviewSurface graphs, specGloss-style diffuse+spec+gloss JPGs (needs metalRough conversion for three r170) |
| skeleton / animation | none — static scene |
| world size | 36.7 × 7.7 × 36.7 m hall (a real warehouse interior, great FPS arena scale) |
| licence | **unknown — must be checked at the download source.** Textures include `TexturesCom_*` files (Textures.com terms: attribution required, no standalone texture redistribution) and a graffiti PNG |

## Conversion (done, reproducible)

`scripts/usdz_to_glb.py` (Pixar `usd-core` + trimesh + fast-simplification,
sandbox tooling only — zero game dependencies):

| output | meshes | tris | size |
|---|---|---|---|
| `converted/warehouse_interior.glb` (full) | 61 | 993,364 | 21.5 MB |
| `converted/warehouse_interior_decimated.glb` (~92% quadric reduction, textures fall back to averaged albedo) | 61 | 253,094 | 4.7 MB |
| `converted/combat_robot.glb` / `_decimated.glb` | 154 / 152 | 122,006 / 9,677 | 4.0 MB / 0.4 MB |

`scripts/qc_usdz_glb.mjs` loads both decimated GLBs with the game's own
three r170 `GLTFLoader`: **ALL PASS** (warehouse: 45 draw meshes, 235K tris,
26 materials, 33×22×36 m bounds; robot: 152 meshes, 9.7K tris). Honest note:
the GLB bbox is taller than the USD stage bound (22 m vs 7.7 m) — a few parts
carry stray transforms; integration needs a scene-normalization pass first.

## Verdict

1. **Convertible to GLB: YES** — the pipeline works and is verified in-engine.
2. **Game-ready as-is: NO** — 25/61 meshes are untextured, decimated variants
   lose mapped textures (averaged colour instead), stray transforms exist, and
   there are no collision proxies, no nav data, no LODs.
3. **Licence: UNKNOWN** — do not integrate until the source licence is confirmed.

## If approved later, an indoor warzone needs (proposal, not started)

- 36 × 36 m hall: 4 entries (2 roll-up doors, 1 side door, 1 broken wall gap),
  upper catwalk along the east wall, pallet stacks + the 8 barrels as dynamic
  cover, office box in the NE corner.
- Zone wiring mirrors `zone-salvage.js` structure; collision = rect + circle
  proxies exported beside the GLB (walls/stacks only), nav walks the same
  `isWalkable` grid; bullets use the existing rect authority — no new physics.
- Lighting: the game is emissive/materials-lit; the interior works with the
  existing hemisphere+ambient rig plus the port-fire glow props.

## Decision gate

Waiting for the owner's approval on: (a) licence confirmation from the
download source, (b) which variant (full-texture needs a Blender cleanup pass
on the 25 untextured meshes; decimated is playable immediately), (c) which
zone/mode gets the hall.
