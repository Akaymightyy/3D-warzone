# 3D WARZONE: OUTBREAK — Post-Apocalyptic FPS (Three.js)

An AAA-style, post-apocalyptic **warzone FPS** for first-person combat, in the
visual spirit of *The Last of Us* meets *Warface/Tarkov*: ivy-choked buildings,
abandoned vehicles, sandbag checkpoints, sagging power lines, fire-lit
wreckage — all under an overcast storm sky. Six districts, animated zombies,
killbot squads, trained hostile soldiers you fight like real operators, a
drivable convoy, an Apache, an MLRS battery and a dragon boss.

Runs as a **Vite SPA on Vercel** with a **Colyseus multiplayer server on
Render** and a **Firebase backend** (accounts, cloud saves, leaderboards).

---

## Quick start

```bash
npm install
npm run dev        # dev server on http://localhost:3000
npm run build      # production build to dist/ (writes the offline PWA cache)
npm run preview    # serve the production build
npm run qc         # zombie + combat QC (Playwright)
```

Requires Node 18+. Click **TAP TO DEPLOY** and survive.

---

## What is in the game (all verified in-engine)

**7-weapon arsenal** — 7.62 bolt-action (animated bolt cycle), AKM, AR-15,
RPG-7 (pooled rockets), M9 pistol, MP5 SMG, pump shotgun (pellet spread).
FP-arms viewmodel, ADS, sway/bob, recoil, muzzle flash, tracers, sparks, dust,
bullet decals, reload, per-weapon handling. Hit detection is analytic
ray-vs-capsule (cheap on mobile) with 2x headshot multipliers.

**One ballistics authority** (`src/player/ballistics.js`) — every AI bullet is
a real 3D ray resolved once: obstacle-rect walls + exact solid-mesh geometry
(cars, trucks, buses, jeeps, containers, sandbags) block it, torso/head
capsules catch it only when the line is clear, the tracer ends exactly where
the round dies and the impact FX spawn on the cover that ate it. Enemy
accuracy falls off with range; sprinting/sliding makes you a hard target.
The player's own hitscan, rockets and the co-op fire wall-cap share the same
blocker logic — what stops their bullets stops yours.

**Radar / minimap** — CoD-style rounded square, camera-heading projection:
zombies as orange/red dots (pulsing when chasing), hostile soldiers as red
diamonds that pulse white-hot for 1.2 s after they fire, allied soldiers as
green dots, deathmatch fire pings. Redrawn ~12x/s on a 2D canvas.

**Enemy soldiers with tactical AI** (`src/player/hostiles.js`) — dark-uniform
squads with 5 combat roles (rifleman, assault, support gunner, flanker,
marksman). Vision cone + range + line-of-sight detection (never omniscient),
gunshot/injury alerting with squad radio sharing, patrol loops with pauses and
head scans, hunt sweeps toward the player's sector, advance to firing
positions, cover seeking behind real obstacles, suppression fire on the last
known spot, magazine management with visible reloads, trained flankers,
per-rank hp/damage/speed difficulty tiers, GET-READY grace before first
contact. Death removes them from the radar immediately. **Near-miss
suppression**: your rounds slamming into cover beside an enemy — or cracking
past his ear — flinch him, and sustained pressure breaks him off the firing
line into cover (no damage dealt — suppression ≠ wounding).

**Friendly squad** (`src/player/soldiers.js`) — follow with a real wedge
formation (each recruit owns a slot behind your facing: flankers, rear
centre, wide pair), mutual body separation so nobody overlaps or stands on
you, engage hostiles, duck under robot bolts, take cover under fire.

**Game modes** — Zombie Survival waves (5 zombie variants + hunters + brutes
+ dragon boss), SOLDIER COMBAT (hostile military squads + killbots), and 11
campaign missions across Sector 7 / Ashford / Ironcast with 11 objective types
(goto, kill, collect, escort, hold, killbots, boss, drive, board, capture,
support). Granite and Foundry/Salvage are free-roam combat zones.

**Six zones** — SECTOR 7 (city base), ASHFORD (residential), IRONCAST (military
base with the drivable HMMWV convoy), GRANITE (burnt skyline), FOUNDRY (sodium
yard), SALVAGE YARD (wet asphalt, burning container stacks, planted C4). Every
zone registers its own solid geometry into the shared collision/ballistics
world.

**Vehicles** — drivable zombie pickup truck with a roof turret (ray-casts skip
its own hull) and roadkill physics; two drivable HMMWVs on Ironcast (460 HP,
claw/crash damage, soldier passengers); Apache patrol gunship (mission
support + extraction flights); capturable M270 MLRS battery that fires
artillery salvos. All drivables are world colliders — walkers slide around
them, soldiers take cover behind them.

**Multiplayer** — co-op zombie survival through Colyseus rooms (host-relayed
zombie state, remote operators with callsigns, hostile squad mirroring) plus a
**server-authoritative Deathmatch**: clients only send aim rays, the server
does lag-compensated hit verification against a 150 ms position history, head
spheres and crouch-aware capsules, fire-rate gating, spawn protection, lobby →
countdown → run → end flow, token-bucket rate limits and reconnection with
seat takeover. Firebase legacy rooms remain available as a fallback path.

**Backend** — Firebase accounts (Google / Email / Phone / guest with linking),
12 s-throttled cloud saves, global RANKS leaderboard, admin panel
(`admin.html`, gated by an `admins/{uid}` doc). Degrades gracefully to fully
offline play.

**Progression** — Warzone Credits economy, armoury, operator skins (rigged +
auto-rigged), battle pass tiers, daily challenges, rank XP.

**Sound** — small CC0 sample set (`public/sfx/`, 43 files) blended with
WebAudio synth fallbacks: per-weapon gunshots, reloads, bolt cycles, dry fire,
impacts, footsteps, zombie groans/screams, robot servos, explosions, engine +
rotor loops, storm ambience. **Everything an NPC does is audible-positioned**:
their gunshots, footsteps and screams attenuate with distance, darken through
a lowpass and stereo-pan toward the source; past earshot they are honest
silences. Grenades and rockets alert squads and the horde at the blast site.

**Asset pipeline extras** — USDZ inspection + conversion tooling
(`scripts/inspect_usdz.py`, `scripts/usdz_to_glb.py`) with an in-engine
gltf-loader QC (`scripts/qc_usdz_glb.mjs`); see
`assets-src/uploads-2026-12/WAREHOUSE_EVALUATION.md` for the evaluated
warehouse/robot conversions (not integrated — licence + approval gate).

---

## Controls

| Action | Desktop | Mobile |
|---|---|---|
| Move | `W A S D` | left virtual joystick |
| Look | mouse | drag right half of screen |
| Sprint | `Shift` | RUN button |
| Crouch / slide | `C` / slide while sprinting | dedicated buttons |
| Fire | Left click (hold = auto) | FIRE button |
| Aim (ADS) | Right click (hold) | AIM button |
| Reload | `R` | R button |
| Switch weapon | `1-7` / wheel | SWAP button |
| Lock-on toggle | `Q` | LOCK button |
| Energy shield | `T` | SHIELD button |
| Grenade / melee / medkit | `G` / `V` / `H` | NADE / MELEE / MED buttons |
| Enter / exit vehicle | `E` near it | USE button |
| Drive / reverse | `W` / `S` | DRIVE / REVERSE pedals |
| Gamepad | supported (Xbox layout) | supported |
| Pause | `Esc` | ⏸ button |

---

## Campaign (SECTOR 7 → ASHFORD → IRONCAST)

Data-driven missions with objective banners, world beacons and screen-space
markers. Sequential unlocks; rewards pay **Warzone Credits**. Clearing the
campaign pays a **+500 bonus**. Mission definitions are data in
`src/missions/missions.js` — new missions need no game rewrite.

| # | Operation | Zone | Flow |
|---|---|---|---|
| M01 | THE RESCUE OPERATION | sector-7 | reach the safehouse → clear guards → rescue the hostage → escort to extraction |
| M02 | SUPPLY RUN | sector-7 | depot → 3 supply crates → 5-zombie ambush → haul to the safe zone |
| M03 | THE LOST SQUAD | sector-7 | burnt jeep LKP → purge scavengers → 2 gear caches → escort |
| M04 | NIGHTFALL | sector-7 | docks switchyard → purge → hold to restore power → horde escape |
| M05-M06 | Ashford operations | ashford | house-clearing + survivor escort chains |
| M07-M11 | Ironcast operations | ironcast | robot purge, HMMWV boarding runs, Apache support, MLRS capture |

The M01 hostage is the rigged `male-nurse.glb` hiding inside the two-room
safehouse (real door gaps, interior, partial roof); M03's escort is
`female-doctor.glb`. Followers route through door gaps with waypoint lookahead
and sprint when enemies close in.

---

## Project structure

```
├── package.json            three ^0.170, vite ^5.4, colyseus.js, firebase
├── vite.config.js          host 0.0.0.0, base './', PWA precache writer
├── index.html / admin.html / viewer.html
├── server/                 Colyseus room (WarzoneRoom.js) + zone spawn data
├── public/models/          GLB world + character assets (game only ships /public)
├── public/anims/           baked rig clip packs (9 rigs)
├── assets-src/             raw source uploads + archives (not served)
└── src/
    ├── config.js           every placement / mood / weapon / AI number
    ├── main.js             boot, game state, wiring, loop, adaptive quality
    ├── core/               renderer factory + audio (samples + synth)
    ├── player/             weapon, ballistics, zombies, hostiles, soldiers,
    │                       robots, dragon, truck, hmmwv, shield, grenades,
    │                       controls, actoranim, locomotion
    ├── world/              6 zones, buildings, houses, containers, structures,
    │                       props, nature, vehicles, lighting, merge (batching)
    ├── missions/           campaign data + objectives manager
    ├── net2/               Colyseus client (co-op + deathmatch)
    ├── backend/            Firebase auth / saves / leaderboard / avatars
    └── ui/                 hud, radar, menus, lobby, operators, cod-icons
```

---

## Performance profile

Measured in-browser (`renderer.info`), static world batched by `merge.js`:

| Zone | Draw calls | Triangles | Geometries |
| --- | --- | --- | --- |
| SECTOR 7 — Market Street | ~12 | ~36,500 | ~375 |

- **Static batching** — every non-dynamic mesh merges per material at boot.
- **AI LOD** — far zombies think at 4 Hz; soldier skeletons update at half
  rate past 55 m while their brains stay full-rate.
- **Pooled everything** — tracers, sparks, dust, decals, rockets, blood,
  robot bolts: zero per-shot allocation. Verified by `scripts/qc_perf.mjs`:
  20 hostile kills + 40 shots + 3 explosions leave the geometry/texture pools
  exactly at baseline (no leak).
- **One shadow light** per scene, tight frustum following the player; zombie
  shadows off on mobile tiers.
- **Adaptive quality** — 3 tiers + AUTO (shadow size, pixel ratio, caps,
  smoke budget, vegetation density), switched by smoothed FPS.
- **PWA** — installable; the build writes a hashed precache manifest so
  phones can play offline.

## Verification suite

Deterministic QC probes (Playwright against the dev server; the sandbox
renders ~1 fps, so the probes drive game logic with fixed timesteps):

| probe | verifies |
| --- | --- |
| `scripts/qc_zombie.js` | waves, melee damage, pickups, truck, 7 guns, death/respawn (10 checks) |
| `scripts/qc_player_cover.mjs` | rect walls stop player bullets, vehicle world colliders, LOS parity |
| `scripts/qc_suppress.mjs` | NPC gunfire distance+pan wiring, near-miss suppression → cover, no damage |
| `scripts/qc_formation.mjs` | squad wedge slots, pairwise separation, no follower on the player |
| `scripts/qc_audio6.mjs` | NPC footsteps + screams attenuate/pan, silent past earshot |
| `scripts/qc_perf.mjs` | draw calls, pool bounds, spawn/kill/prune churn leak check |
| `scripts/qc_usdz_glb.mjs` | converted GLBs parse in the game's three r170 loader |
| `server/test.mjs` (`npm test` in `server/`) | 41-check two-client co-op + deathmatch suite: server-owned damage (spam/cheats rejected), respawn timing, spawn protection, kill limit, rematch, reconnect with score preserved |

---

## Integration notes

`window.__WZ__` exposes every subsystem for console debugging:
`{ scene, camera, renderer, quality, world, audio, weapon, controls, zombies,
truck, effects, game, hud, THREE, lockon, nav, ballistics }`.

World + collision + ballistics wire together like this:

```js
const world = await buildWorld({ scene, quality }, onProgress, loader);
game.shootables = world.shootables;     // solid meshes bullets stop at
game.obstacles = world.obstacles;       // walk circles + building rects
game.ballistics = new Ballistics(game); // the one AI-ray authority
```

See `BACKEND_SETUP.md` for the Firebase console steps and
`server/` for the Colyseus deployment (Render). Licence/attribution notes for
every third-party asset live in `CREDITS.md` and `assets-src/uploads-2026-12/README.md`.
