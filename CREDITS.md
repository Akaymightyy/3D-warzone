# Credits

3D models used in 3D Warzone.

## CC-BY-4.0 (attribution required)

- **Low-Poly FN IWS** by TastyTony (https://sketchfab.com/TastyTony), CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/).
  https://sketchfab.com/3d-models/low-poly-fn-iws-b0fc7d9d3ce2466f893c534360301bf9
  Changes: compressed, materials/textures adjusted, scaled.

- **Low-Poly Hera H6** by TastyTony (https://sketchfab.com/TastyTony), CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/).
  https://sketchfab.com/3d-models/low-poly-hera-h6-b1e761fac6aa4f8fae75406649461955
  Changes: compressed, materials/textures adjusted, scaled.

- **Low-Poly Pistollo 77** by TastyTony (https://sketchfab.com/TastyTony), CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/).
  https://sketchfab.com/3d-models/low-poly-pistollo-77-4b67649d0e78482b9492e0826bfdca40
  Changes: compressed, materials/textures adjusted, scaled.

- **Aether Spark Revolver** by Visthétique (https://sketchfab.com/visthetique), CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/).
  https://sketchfab.com/3d-models/aether-spark-revolver-5379b53d4db040e496b0c61d35bd6619
  Changes: compressed, materials/textures adjusted, scaled, turned 180°.

- **Low-Poly FN Arka** by TastyTony (https://sketchfab.com/TastyTony), CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/).
  https://sketchfab.com/3d-models/low-poly-fn-arka-ce7807632ab7411891015f94ae7da68d
  Changes: material pass, meshopt compression, scaled at runtime.

- **Low-Poly EF88 Austeyr** by TastyTony (https://sketchfab.com/TastyTony), CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/).
  https://sketchfab.com/3d-models/low-poly-ef88-austeyr-6147f38bf11242dd94c4643eeedd7df9
  Changes: material pass (gunmetal/roughness lift), meshopt compression, bind-box scale compensation, static-mesh conversion.

- **jeep** by mortalityrexotable (https://sketchfab.com/mortalityrexotable), CC-BY-4.0.
  https://sketchfab.com/3d-models/jeep-3216a810e6c94294a2c5207ea62e8d58
  Changes: textures converted to JPEG, meshopt-compressed, scaled/rotated at runtime.
- **Sandbags / Sandbag Wall - Low Poly** by wallstreetgoat (https://sketchfab.com/wallstreetgoat), CC-BY-4.0.
  https://sketchfab.com/3d-models/sandbags-sandbag-wall-low-poly-38f07ac2de9b484c952e72353c606b5d
  Changes: textures converted to JPEG, meshopt-compressed, scaled at runtime.
- **Lagos Danfo Bus** by Iam_thearchitect (https://sketchfab.com/arcoma330), CC-BY-4.0.
  https://sketchfab.com/3d-models/lagos-danfo-bus-41b71827dcc94339b627fb79d9a7adb7
  Changes: simplified, textures converted to JPEG, meshopt-compressed.

## Other models

Check the metadata of each file in `public/models/` for author and licence before redistributing.
The Ferrari was generated with Tripo.

## Ground PBR texture sets (`public/textures/pbr/`)

- **Asphalt022** (roads), **Gravel025** (dirt / gravel grounds) and **Concrete047A**
  (kerbs, sidewalks, concrete yards) by **ambientCG** (https://ambientcg.com) — CC0 1.0,
  no attribution required. Colour/NormalGL/Roughness 1K JPG sets converted to WebP
  (color maps graded to the game palette); used by `src/world/pbr.js` (`pbrReal`)
  and `src/world/photopbr.js` (road albedo with the preserved lane paint).

## Nature models (`public/models/nature/`)
Names match Poly Haven assets (CC0, https://polyhaven.com): rock_moss_set_01, shrub_02,
tree_stump_01, shrub_sorrel_01, dry_branches_medium_01.

## Sound effects (CC0 / public domain)
Zombie voices, creature growls/roars, gunshots and gun handling sounds come from CC0 packs on OpenGameArt
(zombie sound pack, 80 CC0 creature SFX, gunshots, War on Water SFX, gun reload click). No attribution required; thanks to the authors.

## Operator skins (uploaded by the owner — add author credit/licence if required)
- `public/models/skins/army_frank.glb` — "Frank – Army Man" (Mixamo-rigged)
- `public/models/skins/army_lowpoly.glb` — "Army Man Rigged Model"
- `public/models/skins/army_uniform.glb` — "Army Uniform"

## Animation clips: MotionSmith (supplied by the owner - confirm the licence before redistributing)
`assets-src/animation-packs/MotionSmith/` - pistol idle / aim / reload / draw, shotgun aim, knife slash, crouch walk (UE5 Manny skeleton).
Baked into `public/anims/<rig>.json` as `s_pistol_*` and `s_shotgun_aim` by `tools/bake/run.mjs`.
The crouch-walk clip was NOT shipped: retargeting it gave a seated-looking pose.

## Shipping containers (`public/models/shipping_containers.glb`)
"Shipping containers" by Mateusz Woliński (https://sketchfab.com/jeandiz), CC-BY-4.0.
https://sketchfab.com/3d-models/shipping-containers-cc3f7136710f4905905eae1d10ac50b7
Changes: textures resized to 1024 px WebP; re-oriented and scaled in code (`src/world/containers.js`).

## Black Dragon (wave boss) — `public/models/dragon.glb`
"Black Dragon with Idle Animation" by 3DHaupt (Sketchfab), licence **CC-BY-NC-4.0** — NON-COMMERCIAL use only.
Textures shrunk to 1024 px WebP and meshopt-compressed (13 MB -> 2 MB); only the original idle clip is used, the rest of the movement is code.

## Combat knife (melee viewmodel) — `public/models/knife.glb`
"Combat Knife" by hamzagost32 (Sketchfab), Sketchfab Standard licence. Check the licence before redistributing the raw file in a public repo.

## Container pack (`public/models/container_pack.glb`)
"Container Pack" by drcrazzie (https://sketchfab.com/drcrazzie), CC-BY-4.0 (https://creativecommons.org/licenses/by/4.0/).
Changes: converted from USDZ to glTF, four generic rusty 20 ft paint sets kept (branded set removed), reduced to ~1,000
triangles each, textures reduced to 512 px WebP.

## Salvage Yard port props (`public/models/port/`)
- **Wooden Crate 01** — Poly Haven (https://polyhaven.com/a/wooden_crate_01), CC0. Converted from .blend, simplified to ~1,000 triangles, textures 512 px WebP.
- **Portable Searchlight** — Poly Haven (https://polyhaven.com/a/portable_searchlight), CC0. Converted from .blend, simplified to ~1,300 triangles, textures 512 px WebP.
- **C4 Explosive** by _Vadim2020_ (https://sketchfab.com/Maha_Knox), CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/).
  https://sketchfab.com/3d-models/c4-explosive-617d754683114b6a8244ececbd03365e — simplified, textures 512 px WebP.

## Wet asphalt (`public/models/asphalt_wet.glb`)
"Asphalt Wet Flat - PBR Seamless" by -Arthur- (https://sketchfab.com/.arthur), CC-BY-4.0.
https://sketchfab.com/3d-models/asphalt-wet-flat-pbr-seamless-9d95f96c46a44854a1cbc0e5a0b10543
Changes: textures resized to 1024 px WebP; tiled over the Salvage Yard lanes in code (`src/world/wetground.js`).

## Launchers and frag grenade (`public/models/weapon_grenade_launcher.glb`, `weapon_launcher.glb`, `frag_grenade.glb`)
Downloaded by the project owner from free 3D-model sites; the original author names and exact licence terms were not recorded
in the files. **TODO (owner): add the author name, source link and licence for each model here, and remove the model if its
licence does not allow use in a public game.** The game copies are simplified (about 14k / 14k / 2.3k triangles), have
1024 px / 1024 px / 512 px WebP textures and are Meshopt-compressed.

## Wall and roof textures (CC0)

- Bricks100, Bricks106A, Concrete012, RoofingTiles012B from ambientCG (https://ambientcg.com), resized to WebP.
