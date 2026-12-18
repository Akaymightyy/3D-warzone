# 3D WARZONE: OUTBREAK — Zombie Apocalypse FPS (Three.js)

An AAA-style, post-apocalyptic **zombie outbreak warzone** for first-person
survival combat, in the visual spirit of *The Last of Us* meets *Warface/Tarkov*:
ivy-choked buildings, abandoned vehicles, sandbag checkpoints, sagging power
lines, fire-lit wreckage — all under an overcast storm sky, now overrun by
animated zombies across five districts (City Core, Military Zone, Industrial
Docks, Residential, Danger Zone).

Everything is self-contained: textures are procedurally generated at runtime,
audio is synthesized with WebAudio, and all 24 GLB props (10 environment,
4 zombies, 4 weapons, 2 pickups, truck, FP arms) are bundled in `public/models/`.

---

## Quick start

```bash
npm install
npm run dev        # dev server on http://localhost:3000
npm run build      # production build to dist/
npm run preview    # serve the production build
```

Requires Node 18+. Click **TAP TO DEPLOY** and survive.

---

## Cloud backend — accounts, cloud saves, zone ranks & co-op multiplayer

The game ships with a Firebase backend (project `d-warzone`) for **accounts**
(Google, Email/Password + reset, Phone SMS, frictionless guests), **cloud
saves**, a global **RANKS** leaderboard and **co-op multiplayer presence** (see
other operators live in the zone, with callsign tags and join/leave alerts).
Guests upgrade to a real account without losing progress. It degrades
gracefully: until the console steps are done, the game plays fully offline and
the menu says exactly what to do. ~3 minutes — see
**[BACKEND_SETUP.md](./BACKEND_SETUP.md)**, rules in
[`firestore.rules`](./firestore.rules).

| Layer | Files |
|---|---|
| Init, guest auth, status chip | `src/backend/index.js`, `src/backend/config.js` |
| Accounts: Google / Email / Phone / guest linking | `src/backend/auth.js` |
| Cloud saves + leaderboard | `src/backend/save.js` |
| Co-op presence & remote operators | `src/backend/net.js`, `src/backend/avatars.js` |
| UI (ACCOUNT tab, CALLSIGN, RANKS tab, ONLINE chip) | `src/ui/menus.js`, `src/ui/menus.css` |

---

## Controls

| Action | Desktop | Mobile |
|---|---|---|
| Move | `W A S D` | left virtual joystick (always visible) |
| Look | mouse | drag right half of screen |
| Sprint | `Shift` | RUN button |
| Fire | Left click (hold = auto) | FIRE button |
| Aim (ADS) | Right click (hold) | AIM button |
| Reload | `R` | R button |
| Switch weapon | `1 2 3 4` | SWAP button |
| Lock-on toggle | `Q` / LOCK button | LOCK button |
| Enter / exit truck | `E` near the truck | USE button |
| Drive / reverse | `W` / `S` | DRIVE / REVERSE pedals |
| Medkit | `H` | MED button |
| Pause | `Esc` | ⏸ button |

---

## Campaign (SECTOR 7)

Data-driven missions with objective banners, world beacons and a screen-space
marker. Sequential unlocks; rewards land in **Warzone Credits** for the armoury.
Clearing the whole campaign pays a **+500 bonus** and pins a gold strip in the
CAMPAIGN pane.

| # | Operation | Flow | Reward |
|---|---|---|---|
| M01 | **THE RESCUE OPERATION** | reach the rescue house → clear 4 house guards → rescue the survivor → escort to extraction | 150 |
| M02 | **SUPPLY RUN** | reach the military depot → recover 3 supply crates → survive a 5-zombie ambush → haul to the safe zone | 200 |
| M03 | **THE LOST SQUAD** | find the squad's last known position at the burnt jeep → purge 4 infected scavengers → recover 2 gear caches → escort the survivor from the wreck | 250 |
| M04 | **NIGHTFALL** | reach the docks switchyard → purge 6 infected → hold the yard to restore power (progress %, drains if you leave) → escape an 8-zombie horde | 300 |

Objective types: `goto` (beacon), `kill` (counted, can spawn its own party),
`collect` (pooled military crates with glowing pickup markers), `escort`
(follower NPC, `survivorAt` reveal), `hold` (stay-in-zone timer),
`goto + needsUse` (interaction-gated rescue).
New missions = new entries in `MISSIONS` (`src/missions/missions.js`) — no game rewrite.

**M01 hostage rescue**: the hostage is the rigged `male-nurse.glb` hiding
INSIDE the two-room safehouse (real door gaps, interior, partial roof).
It idles frightened (shiver + cower), turns to face nearby zombies, and is
freed with the **RESCUE SURVIVOR** USE button / `E` — then follows you out
through the doors (waypoint routing with 2-hop lookahead + anti-wedge
sidestep), sprinting when zombies close in, feet vertex-grounded like the
zombies. M03's escort survivor is the rigged `female-doctor.glb`.

---

## Feature tour

**Zombie apocalypse (5 variants, all from your GLB assets)**
- `zombie_a.glb` — fully rigged, 10 clips: idle / walk / run / **attack** /
  **death (falling back & forward)** via `AnimationMixer`
- `zombie_b.glb`, `zombie_c.glb` — rigged walkers (c gets a rotten-green tint)
- `zombie_hunter.glb` — static crawler that **sleeps until you're within 8 m**,
  then burst-crawls and lunges (procedural)
- `super_human.glb` — **THE BRUTE**: static slab of muscle, lazy-loaded
  (never blocks boot), 2.15 m, ~385 HP, 4.5 m/s charge, 1.7x damage lunges,
  red marker so you can spot it coming; joins waves from wave 3 (2 from wave 6)
  and hunts the M01 escort
- Wander → detect (22 m) → chase (varied speeds 2.0–3.4) → attack → death
- Gunshots attract every zombie within 45 m; corpses linger ~12 s, then sink
- Spawn points spread across the whole street; pool size scales with quality tier
- Campaign spawn slots reuse corpse slots, so back-to-back missions never lose spawns
- Zombies collide with the world, each other, and the truck — no clipping

**Arsenal (weapon switching, `1-4` / SWAP)**
1. **7.62 bolt-action** — one-shot kills, animated bolt cycle
2. **AKM** — full-auto 600 RPM
3. **AR-15** — full-auto, lighter recoil
4. **RPG-7** — pooled rocket projectiles, AoE explosion (6.5 m) that clears hordes
- All guns: FP-arms viewmodel, ADS zoom, sway/bob, recoil, muzzle flash,
  tracers, sparks, dust, bullet decals, reload, synthesized SFX
- Zombie hit detection uses an analytic ray-capsule test (cheap on mobile)

**Lock-on targeting**
- LOCK button / `Q`: snaps aim assist to the nearest target in view;
  aim direction tracks the locked zombie until you toggle off

**Drivable zombie pickup truck + roof gun**
- `zombie_pickup_truck.glb` parked near spawn — battle-worn grime pass
- `E` to enter, arcade drive (accel / brake / reverse / steering), chase camera
- Mobile gets dedicated **DRIVE / REVERSE** pedals while driving
- **Roof turret**: while driving, fire a mounted machine gun (tap-fire on mobile,
  ∞ ammo HUD, "ROOF GUN — TAP FIRE" label) — ray-casts skip the truck body so it
  never blocks its own shots
- **Roadkill**: hit zombies above 3.5 m/s to flatten them; slow pushes shove them
- The truck is a solid obstacle — zombies grind against it, player collides when
  on foot; `E` again to exit

**Warzone Credits, medkits & armoury**
- Kills and missions earn credits; spend them in the armoury (medkits, supplies)
- MED button uses a medkit for **+HEALTH**; loadout pane shows per-weapon stats

**Survival HUD**
- Health bar (+ damage vignette + grunt), ammunition, weapon name
- Persistent objective chip with live distance + world-space marker diamond
- Zombie kill counter + survival timer; **K.I.A. screen** with stats + REDEPLOY
- Radar sweep, cinematic banner queue (mission / objective / warning / success)
- Mobile buttons: FIRE / AIM / R / RUN / SWAP / USE / LOCK / MED / DRIVE / REVERSE

**Apocalypse dressing**
- Fire effects at the wreckage (flickering sprites + point lights on HIGH tier)
- Two burnt-out car husks, three abandoned military jeeps, far-end military
  roadblock, smoke columns, scorched-ground decals, embers
- Darker storm mood: denser fog, dimmer sun, lower exposure

**Mobile optimization**
- 3 adaptive quality tiers (LOW/MED/HIGH) + AUTO: shadow size, pixel ratio,
  zombie cap (8/12/16), smoke budget, grass/ivy density
- Distance LOD: zombies beyond 42 m think at 4 Hz; no zombie shadows
- All effects pooled (tracers, sparks, dust, decals, rockets, blood) — zero
  per-shot allocation; no per-frame allocations in hot paths
- PWA: installable, service-worker asset caching (`sw.template.js`)

---

## Project structure

```
warzone-fps/
├── package.json            three ^0.170, vite ^5.4
├── vite.config.js          host 0.0.0.0, base './'
├── index.html
├── public/models/          24 GLB assets (see feature tour)
└── src/
    ├── config.js           ← every placement / mood / weapon / AI number
    ├── main.js             boot, game state, wiring, loop, adaptive quality
    ├── core/renderer.js    renderer factory + quality tiers
    ├── core/audio.js       WebAudio synth: guns, explosions, groans, engine, fanfare
    ├── missions/missions.js  campaign: MISSIONS data + objectives manager
    ├── world/              sky, lighting, ground, buildings, vegetation,
    │                       vehicles, props, powerlines, smoke, effects,
    │                       pickups, textures, wreckfx, merge, index
    ├── player/zombies.js   zombie AI: spawn/wander/chase/attack/death
    ├── player/weapon.js    4-weapon arsenal + FP arms + rockets
    ├── player/truck.js     drivable pickup truck + roof turret
    ├── player/lockon.js    lock-on aim assist
    ├── player/supplies.js  credits, medkits, armoury shop
    ├── player/controls.js  FP controller (desktop + touch), death/respawn
    ├── player/animations.js / arms.js
    └── ui/                 hud.js (HUD, banners, touch UI), menus.js (main
                            menu, campaign, loadout), radar.js, wave.js, menus.css
```

---

## Integration guide

**1. Copy `src/` + `public/models/`** into your Vite project, add `"three"`.

**2. Rebuild the world inside your scene:**

```js
const world = await buildWorld({ scene, quality }, onProgress, loader);
// world.shootables / world.obstacles feed the weapon + AI + truck
```

**3. Zombie system** — needs a small game-state object:

```js
const game = {
  playerPos, obstacles, mode,
  zombieTargets: () => zombies.filter(z => z.active && z.state !== 3),
  zombieDamage: (z, dmg, pt) => zombieMgr.damage(z, dmg, pt),
  onGunshot: () => zombieMgr.alert(playerPos),
  onZombieKilled: () => kills++,
  damagePlayer: (dmg) => { /* your health logic */ },
  bloodTexture, truckCollider
};
const zombieMgr = new ZombieManager({ scene, quality, audio, game }, loader, onProgress);
await zombieMgr.load();
// per frame: zombieMgr.update(dt, playerPos, playerAlive)
```

**4. Campaign** — instantiate the missions manager and drive it per frame:

```js
const missions = new Missions({ scene, game, hud, zombieMgr, camera, audio, nav, onDone });
// per frame: missions.update(dt); on kill: missions.onKill()
// mission defs live in MISSIONS — objectives are data, not code
```

**5. Tune everything from `src/config.js`** — zombie caps/speeds/damage,
weapon stats, pickup points, truck physics, districts, fire/roadblock
placement, mood.

**6. Mobile-first defaults are already set** — tier caps zombie counts and
disables zombie shadows; tier switching is automatic via smoothed FPS.

`window.__WZ__` exposes every subsystem for console debugging:
`{ scene, camera, renderer, quality, world, weapon, controls, zombies, truck, pickups, effects, game, THREE, lockon, nav }`.

---

# Performance report (item 8)

Measured in-browser (`renderer.info`) on the deployed-quality tier, static
world fully batched by `merge.js`:

| Zone | Draw calls | Triangles | Geometries | Textures |
| --- | --- | --- | --- | --- |
| SECTOR 7 — Market Street | 12 | 36,491 | 375 | 175 |
| ASHFORD — Residential | 12 | 36,491 | 330 | 120 |

Both districts render in ~12 draw calls (sky, static batch, ground,
characters, effects) — the entire static world merges into a handful of
buffers, so phone GPUs submit per-screen, not per-prop.

Already in place and verified:
- **Static batching** (`src/world/merge.js`) — every non-dynamic mesh is
  merged per material at boot; that is where the 12-call figure comes from.
- **Zombie LOD** — far zombies (> 42 m) think at 4 Hz and animate only.
- **AI throttling** — hearing/detect checks are distance-gated; pooled
  zombies are recycled, never reallocated mid-run.
- **No per-frame allocations** — hot paths use scratch vectors (`_v1`,
  `_box`), pooled objects and cached clips.
- **Loading screen with progress** — per-asset GLB progress drives the boot
  bar; Ashford shows "walking the abandoned streets..." while the zone
  applies.

Textures are generated canvases (1024px or less) plus the shared GLB set;
one shadow-casting light per scene, zombie shadows off on mobile tiers.
