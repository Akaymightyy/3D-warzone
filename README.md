# Overgrown Warzone — Zombie Apocalypse FPS (Three.js)

An AAA-style, post-apocalyptic **zombie outbreak warzone** for first-person
survival combat, in the visual spirit of *The Last of Us* meets *Warface/Tarkov*:
ivy-choked buildings, abandoned vehicles, sandbag checkpoints, sagging power
lines, fire-lit wreckage — all under an overcast storm sky, now overrun by
animated zombies.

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

## Controls

| Action | Desktop | Mobile |
|---|---|---|
| Move | `W A S D` | left virtual joystick |
| Look | mouse | drag right half of screen |
| Sprint | `Shift` | RUN button |
| Fire | Left click (hold = auto) | FIRE button |
| Aim (ADS) | Right click (hold) | AIM button |
| Reload | `R` | R button |
| Switch weapon | `1 2 3 4` | SWAP button |
| Enter / exit truck | `E` near the truck | USE button |
| Pause | `Esc` | — |

---

## Feature tour

**Zombie apocalypse (4 variants, all from your GLB assets)**
- `zombie_a.glb` — fully rigged, 10 clips: idle / walk / run / **attack** /
  **death (falling back & forward)** via `AnimationMixer`
- `zombie_b.glb`, `zombie_c.glb` — rigged walkers (c gets a rotten-green tint)
- `zombie_hunter.glb` — static crawler that **sleeps until you're within 8 m**,
  then burst-crawls and lunges (procedural)
- Wander → detect (22 m) → chase (varied speeds 2.0–3.4) → attack → death
- Gunshots attract every zombie within 45 m; corpses linger ~12 s, then sink
- Spawn points spread across the whole street; pool size scales with quality tier
- Zombies collide with the world, each other, and the truck — no clipping

**Arsenal (weapon switching, `1-4` / SWAP)**
1. **7.62 bolt-action** — one-shot kills, animated bolt cycle
2. **AKM** — full-auto 600 RPM
3. **AR-15** — full-auto, lighter recoil
4. **RPG-7** — pooled rocket projectiles, AoE explosion (6.5 m) that clears hordes
- All guns: FP-arms viewmodel, ADS zoom, sway/bob, recoil, muzzle flash,
  tracers, sparks, dust, bullet decals, reload, synthesized SFX
- Zombie hit detection uses an analytic ray-capsule test (cheap on mobile)

**Ammunition pickups**
- `pickup_ammo.glb` / `pickup_mags.glb` at 8 map locations
- Bobbing + spinning + amber ground glow so they read as pickups
- Walk within 1.7 m to collect: **+30 AMMO** toast + blip
- 30 s respawn delay per pickup — ammo stays finite

**Drivable zombie pickup truck**
- `zombie_pickup_truck.glb` parked near spawn — battle-worn grime pass
- `E` to enter, arcade drive (accel / brake / reverse / steering), chase camera
- **Roadkill**: hit zombies above 3.5 m/s to flatten them; slow pushes shove them
- The truck is a solid obstacle — zombies grind against it, player collides when
  on foot; `E` again to exit

**Survival HUD**
- Health bar (+ damage vignette + grunt), ammunition, weapon name
- Zombie kill counter + survival timer; **K.I.A. screen** with stats + REDEPLOY
- Mobile buttons: FIRE / AIM / R / RUN / SWAP / USE

**Apocalypse dressing**
- Fire effects at the wreckage (flickering sprites + point lights on HIGH tier)
- Two burnt-out car husks, a far-end military roadblock, smoke columns
- Darker storm mood: denser fog, dimmer sun, lower exposure

**Mobile optimization**
- 3 adaptive quality tiers (LOW/MED/HIGH) + AUTO: shadow size, pixel ratio,
  zombie cap (8/12/16), smoke budget, grass/ivy density
- Distance LOD: zombies beyond 42 m think at 4 Hz; no zombie shadows
- All effects pooled (tracers, sparks, dust, decals, rockets, blood) — zero
  per-shot allocation; no per-frame allocations in hot paths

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
    ├── core/audio.js       WebAudio synth: guns, explosions, groans, engine
    ├── world/              sky, lighting, ground, buildings, vegetation,
    │                       vehicles, props, powerlines, smoke, effects,
    │                       pickups, textures, index
    ├── player/zombies.js   zombie AI: spawn/wander/chase/attack/death
    ├── player/weapon.js    4-weapon arsenal + FP arms + rockets
    ├── player/truck.js     drivable pickup truck
    ├── player/controls.js  FP controller (desktop + touch), death/respawn
    └── ui/hud.js           survival HUD, notifications, KIA screen, touch UI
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

**4. Tune everything from `src/config.js`** — zombie caps/speeds/damage,
weapon stats, pickup points, truck physics, fire/roadblock placement, mood.

**5. Mobile-first defaults are already set** — tier caps zombie counts and
disables zombie shadows; tier switching is automatic via smoothed FPS.

`window.__WZ__` exposes every subsystem for console debugging:
`{ scene, camera, renderer, quality, world, weapon, controls, zombies, truck, pickups, effects, game }`.
