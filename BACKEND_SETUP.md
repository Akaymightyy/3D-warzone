# 3D WARZONE — Firebase backend setup

The game ships with a full cloud layer (saved progress, zone ranks, co-op
multiplayer presence). It runs on your Firebase project **`d-warzone`** and is
wired to degrade gracefully: until you flip the switches below, the game plays
exactly as before in offline mode and the menu footer shows the reason
(e.g. `CREATE FIRESTORE DATABASE (see BACKEND_SETUP.md)`). The moment the two
console steps are done, saves, ranks and co-op light up automatically — no code
changes needed.

## What you get once enabled

| Feature | Where |
| --- | --- |
| Cloud save (callsign, bests, campaign progress, settings) | `players/{uid}` — restores on any device that signs in |
| Zone ranks (global leaderboard by kills) | `scores` collection → main menu **RANKS** tab |
| Run history (kills, wave, survival time per run) | `scores` — one doc per finished run |
| Co-op presence (see other operators live in the world + join/leave alerts + `N ONLINE` chip) | `rooms/sector-7/players/{uid}` |
| Anonymous accounts (no login screen, no personal data) | Firebase Auth anonymous provider |

## Setup — two console steps, ~3 minutes

### 1. Create the Firestore database

1. Open <https://console.firebase.google.com> → project **d-warzone**.
2. Left sidebar: **Build → Firestore Database → Create database**.
3. Pick **Production mode** (the rules below are safer) and a location
   (`europe-west` / `us-central` are fine), then **Enable**.
4. Open the **Rules** tab, replace the content with the contents of
   [`firestore.rules`](./firestore.rules) from this repo, and click **Publish**.

### 2. Enable Anonymous Authentication

1. Same sidebar: **Build → Authentication → Get started**.
2. Enable the **Anonymous** provider → **Save**.

### 3. Verify

Reload the game. The chip in the main-menu footer must turn green:

- `ONLINE` — connected, nobody else in the zone.
- `2 ONLINE` — another operator is in the zone; you will see their avatar
  (colored capsule + callsign tag) and join/leave alerts.

Open the menu → **RANKS** to see the global leaderboard; finish a run (die) and
your entry lands there. Progress (bests + campaign completions) is written to
`players/{uid}` and re-downloaded on any device.

## How the pieces work

- `src/backend/config.js` — Firebase project config (public web config; access
  is controlled by the rules file, not by the API key).
- `src/backend/index.js` — SDK boot, anonymous sign-in, Firestore probe and
  precise status reporting (drives the footer chip).
- `src/backend/save.js` — profile load/save (throttled), run submission,
  leaderboard query.
- `src/backend/net.js` — co-op room: throttled transform broadcast (1/s while
  moving, 5 s heartbeat, 15 s stale timeout), join/leave events.
- `src/backend/avatars.js` — remote operator meshes with callsign tags and
  position interpolation.
- UI: **SETTINGS → CALLSIGN** (14 chars, used for ranks + co-op), **RANKS**
  tab, footer chip.

## Troubleshooting

| Footer chip says | Meaning | Fix |
| --- | --- | --- |
| `CREATE FIRESTORE DATABASE` | Firestore not provisioned yet | Step 1 above |
| `ENABLE ANONYMOUS AUTH` | Auth provider off | Step 2 above |
| `PUBLISH FIRESTORE RULES` | DB exists but rules deny reads | Paste `firestore.rules`, publish |
| `BACKEND UNREACHABLE` | Network blocked / SDK CDN down | Check the device's connection |
| `OFFLINE MODE` | Device has no network | Game keeps local saves only |

Errors also print to the devtools console prefixed `[backend]` / `[net]`.

## Data model

```
players/{uid}                    // profile: name, bestKills, bestTime,
                                 // missionsDone[], weapon, sound, quality, updatedAt
scores/{autoId}                  // name, uid, kills, survived, wave, createdAt
rooms/sector-7/players/{uid}     // name, x, z, ry, mode, wave, hp, kills, at
meta/ping                        // read probe (never written by clients)
```

## Notes on cost & scale

- Everything above fits comfortably in Firestore's **free Spark tier**:
  writes are throttled in code (~1/s per operator while moving; runs append one
  doc per death).
- Presence is Firestore-based, so co-op sync cadence is ~1 s with client-side
  interpolation — solid for a casual co-op lobby. For twitch-grade realtime
  (10–20 Hz), enable **Realtime Database** later and move `src/backend/net.js`
  to `onDisconnect` + `update()` — the avatar layer (`avatars.js`) and the UI
  need no changes.
- Player accounts are anonymous; only a callsign and gameplay stats are stored,
  never credentials. Want per-account profiles instead of device-anonymous?
  Enable Email/Google sign-in and swap `signInAnonymously` in
  `src/backend/index.js`.
