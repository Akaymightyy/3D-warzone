# Weapons batch 2 (raw uploads, NOT used by the game yet)

Seven weapon models. Each file is one static mesh with one material and one texture (no skeleton, no animation clips),
so they can be held and fired with the game's existing procedural weapon system.
Not shipped: `assets-src` is excluded from the Vercel build (see `.vercelignore`).

| File here | Original upload name | Size | Model name inside the file |
|---|---|---|---|
| grenade.glb | vqpkq6im.glb | 5.5 MB | Grenade |
| blaster.glb | 1xawaw6i.glb | 5.5 MB | Blaster |
| lunar_eclipse_gun.glb | ibt3o62h.glb | 1.6 MB | Lunar Eclipse Gun |
| grenade_launcher.glb | rzw92don.glb | 5.5 MB | Grenade Launcher |
| axe.glb | us4ss.glb | 2.2 MB | Axe |
| launcher.glb | z32yz.glb | 4.0 MB | Launcher |
| revolver.glb | arzkrhrr.glb | 5.4 MB | Revolver |

`rzw92don__1_.glb` was uploaded twice (identical file, same checksum), so it is stored once as `grenade_launcher.glb`.

Before use: compress (textures to webp, meshopt), check scale/orientation and the grip points, and check licence/origin.
Files of 5 MB are far heavier than the game's guns (~0.3-1 MB), so they must be optimised first.
