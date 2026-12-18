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

---

# Realtime Database (multiplayer + live presence) — item 9

The RTDB instance **already exists** on project `d-warzone`
(`https://d-warzone-default-rtdb.firebaseio.com`, US region) and its URL is
already in `src/backend/config.js`. Two steps remain — both in the console:

### 4. Publish the RTDB rules (one paste)

1. Console → **Build → Realtime Database → Rules**.
2. Replace everything with the contents of [`database.rules.json`](./database.rules.json).
3. **Publish**.

What the rules enforce (Spark plan, no Cloud Functions):

| Node | Who may write | Validation |
| --- | --- | --- |
| `admins/{uid}` | **nobody** (console only — see 4a) | readable by signed-in users |
| `banned/{uid}` | admins only | reason string ≤ 120 chars, readable by all |
| `presence/{uid}` | that uid only | boolean |
| `rooms/{code}/meta` | room host · host migration to an existing player · admins | state lobby/playing/ended, maxPlayers 2–4, bounded fields |
| `rooms/{code}/players/{uid}` | that uid · host (kick) · admins | hp 0–100, name ≤ 16, bounded ints |
| `rooms/{code}/state/{uid}` | that uid only | x/z ∈ ±256, y 0–64, yaw ±4, anim ≤ 12 chars |
| `rooms/{code}/events/{id}` | create by any player · delete by host (10 s cleanup) | typed events, bounded payloads |
| `rooms/{code}/zombies` | **host only** · admins | compact zombie states, hp 0–100 |
| `rooms/{code}/chat/{id}` | own message create · host/admin delete | ≤ 140 chars |
| `publicRooms/{code}` | host only | summary docs, `isPublic` forced true |

### 4a. Bootstrap your first admin (~1 minute, console only)

1. Console → **Authentication → Users** → copy your account's **UID**.
2. **Realtime Database →** create node `admins/<that uid>` with value `true`.
3. (Item 10) **Firestore →** create collection `admins`, doc id = that UID,
   field `admin: true`.

Until both exist, `/admin` shows **ACCESS DENIED** for everyone — that is the
feature working. Only console edits can promote an admin; players can never
make themselves one (rules forbid client writes to `admins`).

### 4b. App Check (optional, free, do later)

reCAPTCHA-v3 App Check can be switched on after the game ships; leave
**enforcement OFF** at first. When you enable it, rules gain
`request.auth.token.app_check_claims` checks — I will ship that change with
you when you flip it, so nothing breaks mid-way.

### What runs without the rules published

Nothing writes to the RTDB until you publish — `rtdb.js` degrades to no-ops
and the game plays exactly as before. The menu footer chip is unaffected;
multiplayer rooms and presence simply stay off.

---

# Multiplayer Phase A (item 11) — status & limits

**Verified with two real clients** (two browser tabs, `?mpmock=1` dev transport +
real RTDB wiring): create room (6-char code) → join by code → ready-up → host
START → **both clients deploy into the live match** → 10Hz state sync →
12 host-simulated zombies streamed and rendered on the client (applyNet) →
squad HUD (names, HP bars, room chip, RTT) → cross-tab chat → host migration
(host tab closed → oldest player claimed host via transaction) → disconnect
cleanup → all-dead → match end + `matches/{id}` persisted → 30s auto-reconnect
on reload (window expires gracefully).

To run the same test WITHOUT the mock: publish `database.rules.json` (step 4),
open the game in two devices/browsers, create + join, and play. The mock
transport (`?mpmock=1`) is dev-only and bypasses rules enforcement.

**Honest limits (Spark plan, no Cloud Functions):**
- Host-authoritative: the room host runs the zombie sim and resolves shots —
  not cheat-proof (a determined client can lie about hp/kills). Phase B
  (authoritative server) is the real fix.
- RTDB rules cannot read Firestore, so admins + bans are mirrored INTO the
  RTDB (`admins/{uid}`, `banned/{uid}`) — bootstrap the first admin by hand
  (step 4a); the admin dashboard keeps the mirrors in sync.
- Client self-writes its own hp (medkit rule) — host hover-damage writes hp
  too; rules prevent touching OTHERS' nodes (host excepted).
- Estimated data: ~60 KB/min/player in a live match (state 10Hz + zombies 8Hz
  + events), i.e. ~3.5 MB/h — comfortably inside the Spark RTDB allowance.

---

# Admin Dashboard (item 10) — /admin

A standalone dashboard now ships at **`/admin`** (built as a second entry
alongside the game; on Vercel it lives at `3d-warzone.vercel.app/admin`).
Same Firebase project, same accounts, game-styled dark UI, phone-friendly.

**Verified live:** login gate renders; a non-admin account gets
**ACCESS DENIED** with exact bootstrap instructions — the security feature
working as intended.

### Setup (console, ~2 minutes)

1. **Publish the Firestore rules** — replace all rules with
   [`firestore.rules`](./firestore.rules) → Publish. This adds `admins`,
   `bans`, `announcements`, `config`, `adminLogs`, `matches` plus the
   ban-blocked profile writes.
2. **Bootstrap your admin** — Firestore → collection `admins` → doc id =
   your UID (Authentication → Users) → field `admin: true`. Also create the
   RTDB mirror (step 4a) so multiplayer refuses banned players server-side.
3. Reload `/admin` → the five panels unlock:
   **OVERVIEW** (players / online / rooms / matches / runs + maintenance
   toggle + notice), **PLAYERS** (filter, ban, suspend 24h, unban, reset
   progress), **ANNOUNCEMENTS** (publish/hide/delete), **GAME CONFIG**
   (maintenance, notice, zombie/credit multipliers), **ADMIN LOG**
   (append-only audit of every action).

### Enforcement map

| Action | Server-side enforcement |
| --- | --- |
| Ban / suspend | `bans/{uid}` (rules: admin-only) + RTDB `banned/{uid}` mirror → game blocks cloud saves, `rtdb.js` stops presence, `mp.js` refuses create/join with the reason |
| Maintenance mode | `config/game.maintenance` → game's PLAY + co-op deploy blocked with a notice |
| Announcements | `announcements` (admin-only writes) → menu toast at boot |
| Config multipliers | `config/game` (public read) — client applies `zombieHpMult` / `creditsMult` when present |
| Admin promotion | impossible from clients — `admins` writes are console-only |
| Audit trail | every privileged action appends `adminLogs/{id}` (append-only by rules) |

The test account created during verification
(`wzadmin-test@outbreak.dev`) is harmless — it has no admin doc, so it sees
ACCESS DENIED like everyone else. Delete it in Authentication → Users if
you want a tidy list.

## 6) Coins wallet — admin ADD / DEDUCT

Every player's credits now live in the cloud as `players/{uid}.credits`
(the in-game ARMOURY / OPERATORS / BATTLE PASS currency). In-game earnings
push there automatically (throttled writes), and the cloud wallet is the
source of truth at launch and sign-in.

To give or take coins: **/admin → PLAYERS → COINS row** — type an amount,
press **+ ADD** or **− DEDUCT**. The row shows the player's current balance
and the write is clamped at 0 (no negative wallets). Every grant/deduct is
appended to **ADMIN LOG** (`coins.grant` / `coins.deduct`).

Notes:
- An online player picks up admin edits on next launch or account
  sign-in (last-write-wins: their own earnings during a running session
  can overwrite an edit made mid-session).
- No rules change needed — admins could already update `players/{uid}`.
