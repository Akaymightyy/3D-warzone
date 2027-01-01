# ENV ASSET AUDIT — AAA Environment Expansion & Ground Realism Overhaul
Stage A deliverable · 2027-01-01 · research only, no game files modified

---

## 1. ASSET INVENTORY (what arrived, what didn't)

### 1.1 Uploaded and verified on disk

| Asset | Status | Inspection result |
|---|---|---|
| `ModKit-v1.2 (1).zip` (34 MB) | OK | **CC0 1.0** (LICENSE file). 38 meshes, ~40.6k tris total, 4 formats. Modular kit: walls (straight/half/doorway/window/arch/corner/**damaged**/**reinforced**), floors/ceilings 4 m, pillar, **stairs**, railing, doorframe, parapet; 6 roof pieces; I-beam, support column, door leaf, floor hatch; 13 env props (crates incl. broken/stack, barrels incl. open/dented, pallet, pipe, vent, sign, **rubble pile**, **debris scatter**). Real-world scale verified: wall 4×3×0.2 m, stairs 4 m run → 3 m rise (floor height = 3 m), barrel Ø0.63×0.94 m. Y-up, ground contact y=0. Per-piece GLBs in `exports/GLTF/`. Geometry-shaded, 5 flat materials (M_Concrete, M_Steel, M_PaintedMetal, M_Wood, M_RustedIron), **no textures needed**. Full triangle manifest in `docs/asset_manifest.csv`. |
| `ModKit-v1.2-Industrial-Outpost (1).zip` (7.5 MB) | OK (FBX member corrupt, GLB/JSON/blend fine) | Composed 24×20 m, 4.85 m tall industrial outpost: `ModKit_Industrial_Outpost.glb` = 70 instances / 38 meshes / **42,086 tris** / 5 materials / no textures. `layout.json` = machine-readable placement of every piece (grid 4.0 m, exact location/rotation/scale per instance) → **we can rebuild the compound per-piece for exact climbability instead of a monolithic collision guess**. `preview.png` included. |
| `mint-6-models.zip` (16 MB) | OK | **CC0** (`READ ME.txt`, source URLs per model). 6 buildings, hi-poly + low-poly variants. All: 1 mesh / 1 material, embedded JPEG (diffuse + metallicRoughness + normal), correctly wired as `metallicRoughnessTexture` (three.js handles natively). Authored ~2 units → **must be scaled to real dims at load**. Hi-poly ≈ 19k tris each; low-poly variants 1,194–1,200 tris (factories) / 5,000 tris (hospital), palette textures. |
| `abandoned-hospital-building.glb` + `-low-poly` | OK | 19,388 tris hi / 5,000 tris low. 1.80×1.83×1.76 units. Duplicate of mint-zip member. |
| `abandoned-school-building.glb` | OK | 19,830 tris, 1.92×1.21×1.74 units. |
| `abandoned-warehouse-building.glb` | OK | 18,862 tris, 1.89×1.67×1.91 units. |
| `industrial-factory-building.glb` + `-low-poly` | OK | 18,996 tris hi / 1,198 tris low. 1.91×1.34×0.96 units. |
| `low-poly-factory-building.glb` + `-low-poly` (from zip) | OK | 19,974 tris hi / 1,200 tris low. **New** — was never uploaded separately before. |
| `modern-factory-building.glb` + `-low-poly` (from zip) | OK | 18,728 tris hi / 1,194 tris low. **New** — was never uploaded separately before. |
| `Grass1.fbx` | OK | 88 tris, flat card 0.20×0.21 m, 1 "Leaves" material, no UVs, no texture. |
| `Grass2.fbx` | OK | 184 tris, crossed planes 0.16×0.23×0.21 m. |
| `Grass3.fbx` | OK | 172 tris, crossed planes 0.21×0.33×0.25 m. |
| `Bush1/2/3.fbx` | OK | 86 / 214 / 104 tris; 2 materials each ("Leaves" + "Tree" trunk); 1.0–1.5 m tall; no UVs. |
| `lowpoly-oak-tree.glb` (9.3 MB) | OK | 29,981 tris, 3 embedded images, **true real-world scale: 12 m crown, ground contact y=0**. Heavy file → needs texture re-compress before shipping. |
| `mediterranean-vegetation.glb` (15.9 MB) | OK | 29,256 tris, 3 embedded images, authored 0.5×0.28×0.49 m → **scrub-cluster miniature, needs explicit upscale** (e.g. ×10 → 5 m wide, 2.8 m tall clump). Needs texture re-compress. |
| `Asphalt022_1K-JPG.zip`, `Gravel025_1K-JPG.zip`, `Concrete047A_1K-JPG.zip` | OK — **already integrated on main** | Commit `10af489` shipped `public/textures/pbr/asphalt022_{bc,n,r}.webp`, `gravel025_*`, `concrete047a_*` and wired them into `ground.js` (roads), `photopbr.js` (road albedo canvas), sidewalks/kerbs/yards. Ground realism Stage C is therefore **partially done already**. |
| `lunar-mandarin-tray.glb` | RECEIVED, **EXCLUDED** | Per instruction: battlefield-inappropriate. Will not be imported. |

### 1.2 Mentioned in the prompt but NOT found in upload

| Requested | Verdict |
|---|---|
| `abandoned-factory-building.glb` | **Never arrived** (no file by that name). We are covered regardless: the mint zip supplies `industrial-factory-building.glb`, `modern-factory-building.glb` and `low-poly-factory-building.glb`, plus the standalone `abandoned-warehouse/school/hospital` GLBs. If you have a *separate* "abandoned factory" model you want instead, drop it and I'll fold it in. |
| `Grass1-3.fbx`, `Bush1-3.fbx` | Arrived ✓ |
| `ModKit-v1.2.zip` / `ModKit-v1.2-Industrial-Outpost…zip` | Arrived as the `(1)`-suffixed copies ✓ |

### 1.3 Licensing summary
ModKit v1.2 + Industrial Outpost: **CC0 1.0** (explicit LICENSE file). Mint 6-models pack: **CC0** per READ ME (mint.gg free models). Asphalt022/Gravel025/Concrete047A already shipped under their ambientCG-style license earlier. No attribution required anywhere; CREDITS.md will still list sources.

---

## 2. EXISTING SYSTEM AUDIT (what we must not break)

### 2.1 Zone anatomy
8 zones (`src/world/zones.js`): sector-7 (default CONFIG), ashford, ironcast, granite, foundry, salvage, caldera, breakwater. All ≈148×138 m (breakwater 166×168). Each zone file exports pure-data `LAYOUT` + `KEYS` + optional `RELAY_SITES` + `build<Zone>Extras(scene, shootables, obstacles)`. World is built **once per page load**; boot order is a hard contract:

```
buildWorld (ground/buildings/veg/GLB batch/containers/nature)
→ buildStructures + structureProps  (buildStructures calls resetHeights())
→ zone extras  (must re-register anything lost to the heights reset — breakwater pattern)
→ createHouses (ashford/salvage/breakwater)
→ mergeStatic (1 draw call per material-signature per 32 m cell)
→ censusStaticShadowCasters
```

**Anything added after mergeStatic stays unbatched** → new statics must join before it, or be part of the awaited GLB batch in `world/index.js`.

### 2.2 Ground (Stage C overlap)
Flat y=0 world. `ground.js` paints: gravel025 base terrain; asphalt022 roads (canvas `roadAlbedo()` + photo normal/rough); concrete047a sidewalks (2.6 m, auto-split at intersections) + kerbs + corner pads + crosswalks; per-zone `groundTheme` (military→gravel, urban/industrial→concrete, district fallback) + `groundSlab`. Manholes/drains = 2 InstancedMesh calls. Wet overlay system exists. Z-fight scheme: `y = 0.0005 + (ri%40)*0.00018` + polygonOffset.

**Gap remaining after 10af489**: damaged-road patches (cracked/broken asphalt), dirt paths around buildings, natural material transitions between rects, mixed dirt-gravel-concrete industrial yards. The photo PBR itself is done — this is composition work on the existing system, NOT a texture import.

### 2.3 Vegetation
`vegetation.js` (deterministic, `mulberry(505)` — **shared RNG is layout-critical; never add draws**): ivy cards per building (1 draw call), grass tufts 900×tier (3 crossed leaning cards, 1 draw call), procedural bushes (lumpy icosahedron). Trees are GLB via `CONFIG.trees` → `world/index.js` `make(file,{size})` + fitToSize + shootables + obstacle circle r=0.5. Only 2 species today: maple, quiver_tree. `nature.js` places 5 more GLB kinds (cliff/hedge/snag/sorrel/windfall) with seeded LCG + road/obstacle avoidance. Foundry kills trees (`trees: []`); zones dial `ivyScale`.

### 2.4 Buildings / collision contract
Buildings are procedural boxes (`buildings.js`, optional `arch` visual upgrade via `archbuildings.js`) or the parametric kit (`structures.js`: tower/hall/hangar/bunker/watchtower/catwalk). **No GLB-building path exists yet.** New structures must register the full contract:
1. meshes → `shootables` (`userData.shootable=true`, castShadow/receiveShadow);
2. `obstacles.push({rect:[x0,z0,x1,z1]})` (+`{y0,y1}` for walk-under/over, `{x,z,r}` circles, `low:true` for shoot-over cover) — **the rect test is the authority for AI + bullets** (ballistics.js:210);
3. `addSurface()` per walkable deck + `addRamp()`+`addStairLink()` per flight (heights.js; AI routes via `nearestStair`, steps up ≤0.55);
4. built before `mergeStatic`.

### 2.5 GLB pipeline + performance
GLTFLoader + Meshopt everywhere; shipped models live in `public/models/**` (largest today 8.2 MB mlrs, trees 364–484 K); `fitToSize`/`fitToWH` normalizers; lazy per-zone fire-and-forget loads exist (breakwater) but unbatched — prefer the awaited batch. `merge.js` static batching; shadow budget prunes small/far casters on phones; one 1024² sun; photo PBR webps 3–532 KB; grass/ivy already single-draw. **Do NOT load hundreds of separate meshes; instancing/merging is the house style.**

---

## 3. INTEGRATION PLAN (Stage B → G)

### Stage A2 — asset intake (no gameplay code touched)
1. Copy sources to `assets-src/uploads-2027-01/` (ModKit GLTF pieces, outpost GLB+layout.json, mint buildings, converted grass/bush GLBs). Commit as-is (not shipped).
2. Convert FBX grass/bush → GLB via a small node script (FBXLoader→GLTFExporter), fixing the FBX material trap: `opacity 0` + `transparent=true` on all "Leaves"/"Tree" materials → opaque `MeshStandardMaterial` with tuned flat colors + per-vertex tint later. Bake the ×100 cm scale. No UVs exist → materials stay untextured (consistent with existing card-based vegetation).
3. Compress for shipping (`public/models/…`, Meshopt house style):
   - mint buildings: meshopt-compress, embedded JPEGs → resize ≤1024 (albedo) / 512 (normal/orm) webp-style; target ≤1 MB per building.
   - oak tree: textures ≤1024/512, target ≤2 MB; mediterranean scrub: same, target ≤1.5 MB.
   - ModKit: pieces are tiny (24–308 KB) — group into a few packed GLBs (walls, roofs, props) to cut loader round-trips; outpost GLB compressed as one.
   - Tooling: `@gltf-transform/cli` as devDependency (not shipped to game).
4. `vite.config.js` NOT_IN_USE_YET list updated when each file gets wired (offline precache contract).

### Stage C — ground realism (extend, don't replace)
New module `src/world/grounddetail.js` (builds before mergeStatic; pure additive):
- **Damaged road patches**: quads over existing road rects with the asphalt022 set + darker crack/patch overlay texture (canvas-generated, seeded), slight y-offset + polygonOffset (house z-fight scheme). Ragged edges → irregular quad polygons, not squares.
- **Dirt paths**: gravel025/dirt blend strips leading from sidewalks to building entrances and compound gates; irregular outlines; manhole-free.
- **Material transitions**: border strips (0.4–0.8 m) between rect materials with alpha-dithered edge texture so concrete→gravel doesn't cut hard.
- **Industrial mixed yards**: per-zone `groundTheme` extension — caldera/foundry get patchwork (concrete slabs + gravel gaps + dirt stains) via a seeded tiling overlay, keeping the existing rect system untouched.
- Preserve: road network, nav rects, spawn logic, heights registry (everything stays at y≈0).

### Stage D — vegetation
New module `src/world/envveg.js` (own RNGs, seeded per zone id — never touches vegetation.js's mulberry(505)):
- **Grass**: convert Grass1-3 → InstancedMesh, 3 species × ~300 instances × tier multiplier, placed on sidewalk bands / dirt paths / around compound walls with road-and-obstacle avoidance (nature.js pattern). 3 draw calls total, castShadow off, receiveShadow off.
- **Bushes**: Bush1-3 converted GLBs merged into one static geometry per zone (or 3 InstancedMeshes), hand-clustered around buildings/roadsides + a few in `CONFIG.bushes`-style spots. Register small obstacle circles only for the ≥1 m ones near walkways.
- **Trees**: oak tree joins `CONFIG.trees` species pool (scaled to 9–12 m, 1 draw call each, ≤10 per zone, obstacle circle r=0.5, shootable) — placed in residential zones (ashford, sector-7, granite), salvage edges, breakwater backdrop.
- **Mediterranean scrub**: mediterranean-vegetation GLB upscaled to 3.5–5 m clumps, 2–4 per zone in breakwater/salvage/ashford vacant lots ("overgrown abandoned compounds" requirement), obstacle circles, shootable.
- Keep foundry's `trees: []` for itself (dead industrial) but allow grass/bush scatter there — "overgrown abandoned" contrast. Nothing within 1.2 m of doorways, spawn rects, road centres, or cover positions.

### Stage E — buildings & outposts
New module `src/world/modkit.js` + zone-level GLB buildings:
1. **Mint buildings** (`glbbuilding.js` path in buildings flow): load via the awaited batch, recenter bbox, scale to target dims (factory ≈ 22×8×15 m per model proportions; hospital ≈ 24×22×22; school ≈ 22×14×19; warehouse ≈ 20×17×20 — exact per bbox aspect), place 1–2 per suitable zone on footprints that **do not collide with nav.walk roads/spawns/relay sites** (checked against CONFIG rects at plan time), then register: shootables + perimeter obstacle rects (+y0/y1 for overhangs) + broken-window/door archkit dressing where the mesh has door gaps. These are single-shell meshes → solid cover blocks, no walkable interiors (their meshes have no interior modelling).
2. **ModKit compounds** (the real upgrade): `modkit.js` builders composed from packed kit GLBs — `buildOutpost(x,z,rot)` (walls w/ damaged+reinforced mix, corner towers, gate gap, interior floor slabs at y=0 and y=3, stairs with **addSurface+addRamp+addStairLink** → climbable second floor, railing y-ranged obstacles, roof pieces, crates/barrels/pallets as props with cover rects). 1 full compound in ironcast (military base — flagship), 1 damaged variant in foundry, 1 small guard-post variant in caldera or salvage. Also rebuild the Industrial Outpost from `layout.json` instances (exact per-piece) → full collision fidelity, placed in ironcast next to the existing base.
3. All pieces pre-merged via mergeStatic batching (per material signature) — ModKit adds ~40k tris total, negligible.

### Stage F — environmental storytelling (controlled)
- Rubble piles + debris scatter (ModKit props) clustered at damaged walls, road craters, compound breaches — grouped clusters, never uniform scatter.
- Barrel clusters (open/dented) at industrial zones + fuel-point stories; crate stacks inside compounds as cover.
- Existing systems leveraged: burntCars, sandbagWalls, barricade, roadblocks get ModKit prop companions where the zone data allows.
- Every composition placed from a per-zone placement table (data in the zone file, reviewed against spawn/relay/road rects before commit).

### Stage G — verification (evidence before claims)
Per affected zone + phone viewport 892×412:
1. Visual probes (screenshot matrix) — transitions, compounds, vegetation density, no floating/overlapping surfaces, no texture tiling artifacts.
2. Perf probe — draw calls, triangle count, fps at tier 0/1, memory; compare against pre-change baseline (`window.__WZ__` + renderer.info).
3. Gameplay probes — deploy → move/shoot/AI pathing over/around new compounds (stair link reachable, bullets stop at compound walls, zombies route through gates), spawn/relay/HMMWV spots still valid, deathmatch spawn recompute unaffected.
4. Commit per stage with probe evidence lines in the message; rebase fresh main before every push.

### Explicit non-goals / protections
- No changes to: weapon systems, animations, multiplayer, zone selection, storm, zombies logic, loot.
- Road geometry, nav rects, zone bounds, spawn points, relay sites: **read-only** (ground work is additive overlay only).
- Existing procedural buildings, structures kit, houses, containers: untouched (mint/modkit placements avoid their footprints).
- Lunar mandarin tray: excluded.
- If a planned placement would collide with existing gameplay geometry, the placement moves — geometry is never moved to fit.

---

## 4. RISKS / COULD-NOT-VERIFY (honesty list)
- Mint buildings' actual visual quality/UV layout inside the game renderer not yet verified (offline inspection only) — probe screenshots in Stage E before commit; `metallicFactor:1.0` + packed ORM may make concrete look metallic → clamp metalness at runtime if probes show it.
- Grass/bush FBX have **no UVs and flat materials** — they will be vertex-tinted flat-shaded clumps, consistent with the existing stylized card vegetation; they will not look photoreal. If they read badly in probes, fallback = keep existing procedural tufts and use FBX species only as scatter accents (decision made at Stage D probe).
- `mediterranean-vegetation.glb` intent (what the 0.5-unit miniature represents aesthetically) is assumed "scrub cluster" — verified visually in Stage D probe before mass placement.
- Outpost zip's `ModKit_Industrial_Outpost.fbx` member has a corrupt deflate chunk — irrelevant (we use the GLB + layout.json).
- Oak/medveg embedded textures not yet inspected for resolution — re-encode step will confirm; if textures are already ≤1K, they pass through.
- Poly/texture budget claims above are static analysis; Stage G probes produce the real numbers.

---

## 5. STAGE G — FINAL INTEGRATION REPORT (2027-01-01)

### Shipped (commits 650bf7c → 5e46dec)
| Stage | What landed | Evidence |
|---|---|---|
| A2 intake | 6 FBX grass/bush → GLB (opacity-trap fixed, cm→m baked, ground-aligned); ModKit packed to `walls/struct/props.glb` (node names preserved, `--no-join`); mint buildings + oak + scrub meshopt/webp compressed (16.9 MB → 4.4 MB); CC0 sources parked in `assets-src/uploads-2027-01/` | files in `public/models/{veg,modkit,buildings,nature}` |
| C ground | `grounddetail.js`: cracked tar patches (urban/residential roads), mud + tire stains (military/industrial aprons), dirt aprons at building fronts, organic transition fringes, concrete pads; 3 draw calls, alphaTest cutouts, seeded, spawn/HMMWV/relay/spawn-point blockers; road-rect gating (`roadIsPainted`) + theme gating so decals never float on the wrong surface | macro screenshots (patch/fringe/apron/pad), zone matrix 0 page errors, draw calls 12→14 |
| D vegetation | `envveg.js`: 3 grass species InstancedMesh (tier-scaled 45/75/100%, instance tints), bush clumps at building corners + roadsides (obstacle circles), road/yard placement with door/obstacle/vehicle avoidance, own seeded LCG; QA registry `window.__ENVVEG__` | 289 grass @tier1, 16 bushes sector-7; screenshots; **oak + medscrub tested as opaque foliage cubes → parked (defaults 0), files kept** |
| E buildings | `glbbuildings.js`: mint shells as solid cover blocks (metalness clamp, AABB rect registration, batch-loaded via `files.push`). `modkit.js`: 49-piece compound — walled yard, climbable 3 m deck (addSurface), real stairs (addRamp + addStairLink, restored after resetHeights via `restoreCompoundHeights()`), railings, crate/barrel/rubble cover. Placements from `pick_glb_spots.mjs` (roads/lanes/buildings/spawn/relay/HMMWV/zombie-safe). **Fixed the meshopt interleaved-clone geometry bug** (containers.js:16 pattern) in both bakers | foundry compound grid-mapped: deck x[-70,-62]×z[-60,-48]@3.12, ramp 4 m run @0.75/m; deck + factory + school + hospital + warehouse screenshots; ironcast/salvage/caldera same code path, boots 0 errors |
| F storytelling | Compound props (rubble at breaches, barrels at gates, crate cover inside, debris scatter) + existing burntCars/sandbag/barricade dressing | compound screenshots |

### Verification (Stage G)
- **Zone matrix** (640×360, swiftshader, tier 0): sector-7 / ashford / ironcast / foundry / caldera boot → deploy → walk, **0 page errors**, calls 12, heap ≤ 117 MB. Salvage: world build ✓ (0 errors), deploy-loop OOM = sandbox 4 GB swiftshader limit (pre-existing, hits unmodified zones too).
- **sector-7 full deploy with all content**: walk mode in 5 s, calls 12, geoms 422, texs 208, heap 111 MB.
- **Skipped / honest notes**: (1) oak.glb + medscrub.glb integrated but DISABLED — their foliage has no alpha anywhere, reads as a solid green cube in-engine; files parked for future re-authoring. (2) `abandoned-factory-building.glb` never arrived — coverage via the three mint factory variants. (3) Lunar mandarin tray excluded per instruction. (4) Deploy-loop probes on heavy zones OOM in this 4 GB sandbox — not a game regression (same crash predates any env change); verified via menu-time renders instead.
