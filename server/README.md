# Warzone Colyseus server

Separate Node server (Vercel can't run WebSockets, so this is hosted elsewhere). Free options: Render, Railway, Fly.io.

## Run locally
```
cd server && npm i && npm start     # ws://localhost:2567
npm test                             # two real clients: same zone, ready gate, movement, reconnect
```

## Deploy (Render, free)
New Web Service -> repo `Akaymightyy/3D-warzone` -> Root Directory `server` -> Build `npm i` -> Start `npm start`.
You get `https://xxx.onrender.com`; the game uses `wss://xxx.onrender.com`. (Free tier sleeps after idle; first connect takes ~30 s.)
Optional env: `ZONE_IDS=sector-7,granite,...` (allowed zones; defaults in WarzoneRoom.js — keep in sync with `src/world/zones.js`). If you set this on Render, include `caldera,breakwater` or those rooms fall back to the first zone.

## How it fixes the multiplayer bugs
- **Same zone:** host's `zone` is stored on the room; every joiner gets `welcome {zone}`, must load it and send `ready {zone}`. Wrong zone => `zone_mismatch`. `go` fires only when the host pressed start AND every player is ready on that zone.
- **Vanishing / wrong rotation:** yaw wrapped to [-PI, PI] server-side (old Firebase path clamped it to ±4); NaN/out-of-range/teleport values clamped, never dropped, so a mover never freezes or disappears.
- **One snapshot** for all players at 20 Hz (pos, yaw, anim, weapon, hp, alive, kills) -> `RemoteAvatars.sync` (it lerps).
- **Identity:** uid-keyed; same uid rejoining takes over the old socket (no duplicate avatar). Dropped players keep their slot 30 s and reconnect with their token. Host leaves => oldest player becomes host.
- PvP damage is server-decided (`hit`), host-relayed AI data via `host`.

Client adapter: `src/net2/colyseus-client.js` (not wired in; see header comment).
