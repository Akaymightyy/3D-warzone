# 3D WARZONE — Firebase backend setup

The game ships with a full cloud layer (saved progress, zone ranks, co-op
multiplayer presence, and real accounts: **Google, Email/Password and Phone
sign-in**). It runs on your Firebase project **`d-warzone`** and is wired to
degrade gracefully: until you flip the switches below, the game plays exactly
as before in offline mode and the menu footer shows the reason
(e.g. `CREATE FIRESTORE DATABASE (see BACKEND_SETUP.md)`). The moment the
console steps are done, saves, ranks, accounts and co-op light up
automatically — no code changes needed.

## What you get once enabled

| Feature | Where |
| --- | --- |
| Cloud save (callsign, bests, campaign progress, settings) | `players/{uid}` — restores on any device that signs in |
| Zone ranks (global leaderboard by kills) | `scores` collection → main menu **RANKS** tab |
| Run history (kills, wave, survival time per run) | `scores` — one doc per finished run |
| Co-op presence (see other operators live in the world + join/leave alerts + `N ONLINE` chip) | `rooms/sector-7/players/{uid}` |
| Accounts: **Google**, **Email/Password** (+ password reset), **Phone (SMS)** | main menu **ACCOUNT** tab |
| Frictionless guests | anonymous provider — everyone plays instantly, upgrades later without losing progress |

## Setup — two console steps, ~3 minutes

### 1. Create the Firestore database

1. Open <https://console.firebase.google.com> → project **d-warzone**.
2. Left sidebar: **Build → Firestore Database → Create database**.
3. Pick **Production mode** (the rules below are safer) and a location
   (`europe-west` / `us-central` are fine), then **Enable**.
4. Open the **Rules** tab, replace the content with the contents of
   [`firestore.rules`](./firestore.rules) from this repo, and click **Publish**.

### 2. Enable sign-in providers

Same sidebar: **Build → Authentication → Get started**, then enable:

| Provider | Plan | Notes |
| --- | --- | --- |
| **Anonymous** | free | guests — the default "just play" identity |
| **Google** | free | the one-tap CONTINUE WITH GOOGLE button |
| **Email/Password** | free | SIGN IN / CREATE ACCOUNT + FORGOT PASSWORD |
| **Phone** | **needs billing (Blaze plan)** | SMS codes; works only after you add a billing account, and Google's SMS quota applies |

Players start as guests and every sign-in method **links to the guest profile
first**, so progress made before signing in is never lost. If a provider is
still off in the console, the ACCOUNT tab shows the exact fix instead of a
cryptic error.

### 3. Authorize your domains (needed for Google sign-in popups)

**Authentication → Settings → Authorized domains** — `localhost` is
pre-authorized; add every domain you deploy the game to (e.g.
`yourgame.netlify.app`, `your-site.web.app`). Without this, Google sign-in
fails with an "unauthorized domain" message. Email and Phone sign-ins work on
any domain.

### 4. Verify

Reload the game. The chip in the main-menu footer must turn green:

- `ONLINE` — connected, nobody else in the zone.
- `2 ONLINE` — another operator is in the zone; you will see their avatar
  (colored capsule + callsign tag) and join/leave alerts.

Open the menu → **ACCOUNT** to sign in with Google, email or phone →
**RANKS** for the global leaderboard. Progress (bests + campaign completions)
is written to `players/{uid}` and re-downloaded on any device you sign in
from.

## How the pieces work

- `src/backend/config.js` — Firebase project config (public web config; access
  is controlled by the rules file, not by the API key).
- `src/backend/index.js` — SDK boot, guest sign-in, Firestore probe and
  precise status reporting (drives the footer chip).
- `src/backend/auth.js` — account layer: Google (popup → full-page redirect
  fallback), email/password (sign in, create, reset), phone SMS with invisible
  reCAPTCHA, guest→account linking, friendly error messages.
- `src/backend/save.js` — profile load/save (throttled), run submission,
  leaderboard query.
- `src/backend/net.js` — co-op room: throttled transform broadcast (1/s while
  moving, 5 s heartbeat, 15 s stale timeout), join/leave events.
- `src/backend/avatars.js` — remote operator meshes with callsign tags and
  position interpolation.
- UI: **ACCOUNT** tab (sign-in + signed-in status), **SETTINGS → CALLSIGN**
  (14 chars, used for ranks + co-op), **RANKS** tab, footer chip.

## Troubleshooting

| Footer chip / ACCOUNT tab says | Meaning | Fix |
| --- | --- | --- |
| `CREATE FIRESTORE DATABASE` | Firestore not provisioned yet | Step 1 above |
| `ENABLE ANONYMOUS AUTH` | Guest provider off | Step 2 above |
| `PUBLISH FIRESTORE RULES` | DB exists but rules deny reads | Paste `firestore.rules`, publish |
| `BACKEND UNREACHABLE` | Network blocked / SDK CDN down | Check the device's connection |
| `OFFLINE MODE` | Device has no network | Game keeps local saves only |
| "That sign-in method is off…" | Provider not enabled | Step 2 above |
| "unauthorized domain" | Deploy domain missing | Step 3 above |
| "Phone sign-in needs billing (Blaze)" | Phone provider on Spark plan | Add billing to the project, or use Google/Email |
| "SMS quota used up" | Google's free daily SMS limit | Try tomorrow; prefer Google/Email sign-in |

Errors also print to the devtools console prefixed `[backend]` / `[auth]` /
`[net]`.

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
- Accounts never store credentials — Firebase holds them. The game stores only
  a callsign, an email/phone (if the player signed in that way) and gameplay
  stats under `players/{uid}`. Guests upgrade to a full account with
  **linkWithCredential**, so the guest profile, bests and campaign progress
  carry over automatically.
