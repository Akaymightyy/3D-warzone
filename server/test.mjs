// Two genuinely separate clients against a real local server.
// Part 1 (original): co-op room flow.  Part 2: DEATHMATCH — server-owned
// combat, respawn timing, spawn protection, kill limit, rematch, cheats.
//   RUN_SLOW=1 npm test   also runs the ~2.5 min timer-end + host-leave suite
import { Client } from 'colyseus.js';
import { spawn } from 'node:child_process';
const PORT = 2599;
const srv = spawn('node', ['index.js'], { env: { ...process.env, PORT }, stdio: 'inherit' });
await new Promise((r) => setTimeout(r, 1200));
const ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) process.exitCode = 1; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const url = `ws://localhost:${PORT}`;
try {
  const A = await new Client(url).create('warzone', { zone: 'granite', name: 'Host', uid: 'A', mode: 'coop' });
  const log = { A: [], B: [] };
  A.onMessage('*', (t, m) => log.A.push([t, m]));
  let welcomeA; A.onMessage('welcome', (m) => (welcomeA = m));
  await wait(200);
  // joiner asks for the host's room by id, deliberately with NO zone option
  const B = await new Client(url).joinById(A.roomId, { name: 'Guest', uid: 'B' });
  let welcomeB; B.onMessage('welcome', (m) => (welcomeB = m));
  B.onMessage('*', (t, m) => log.B.push([t, m]));
  await wait(300);
  ok(welcomeB?.zone === 'granite', 'joiner is told host zone = ' + welcomeB?.zone);
  ok(welcomeB?.players.length === 2, 'joiner sees 2 players');
  A.send('ready', { zone: 'granite' }); A.send('start'); await wait(200);
  ok(!log.A.some(([t]) => t === 'go'), 'no GO while guest not ready');
  B.send('ready', { zone: 'sector-7' }); await wait(200);
  ok(log.B.some(([t]) => t === 'zone_mismatch'), 'wrong-zone ready rejected');
  ok(!log.A.some(([t]) => t === 'go'), 'still no GO with wrong zone');
  B.send('ready', { zone: 'granite' }); await wait(300);
  ok(log.A.some(([t]) => t === 'go') && log.B.some(([t]) => t === 'go'), 'GO sent to both after both ready same zone');
  // movement: B runs, A must see B moving continuously with correct yaw
  let x = 0; const seen = [];
  A.onMessage('snap', (m) => m.p.B && seen.push(m.p.B));
  for (let i = 0; i < 20; i++) { x += 0.4; B.send('s', { x, y: 1.7, z: 3, r: 9.5, a: 'run', w: 'rifle' }); A.send('s', { x: 1, y: 1.7, z: 1, r: 0, a: 'idle' }); await wait(50); }
  await wait(150);
  const last = seen.at(-1);
  ok(seen.length > 10 && last.c === 1 && Math.abs(last.x - x) < 0.9, `B visible+moving on A (x=${last?.x?.toFixed(1)})`);
  ok(Math.abs(last.r) <= Math.PI + 1e-6 && Math.abs(last.r - (9.5 - 4 * Math.PI)) < 1e-6, 'yaw 9.5 wrapped to ' + last.r.toFixed(3));
  ok(last.a === 'run' && last.w === 'rifle', 'anim+weapon synced');
  // teleport/NaN safety
  B.send('s', { x: NaN, y: 1.7, z: 3, r: 0 }); B.send('s', { x: 9999, z: 3, y: 1.7, r: 0 }); await wait(150);
  ok(Number.isFinite(seen.at(-1).x) && Math.abs(seen.at(-1).x) <= 256, 'NaN/teleport clamped');
  // reconnect
  const tok = B.reconnectionToken; const rm = B.roomId; B.connection.close(4010);
  await wait(300);
  ok(!log.A.some(([t]) => t === 'left'), 'dropped guest not removed immediately');
  let latest; A.onMessage('snap', (m) => (latest = m));
  const B2 = await new Client(url).reconnect(tok); let rec = false; B2.onMessage('reconnected', () => (rec = true));
  await wait(300);
  B2.send('s', { x: x + 1, y: 1.7, z: 3, r: 0, a: 'walk' }); await wait(200);
  ok(seen.at(-1).c === 1, 'reconnected, same identity, no duplicate: ' + Object.keys(latest.p));
  // no duplicate on refresh with same uid
  const B3 = await new Client(url).joinById(A.roomId, { name: 'Guest', uid: 'B' });
  await wait(300);
  const snap = latest;
  ok(Object.keys(snap.p).length === 2, 'same uid rejoin => still 2 avatars');
  B3.leave(); A.leave();
  await wait(300);
} catch (e) { console.error(e); process.exitCode = 1; }

/* ============================ DEATHMATCH ============================ */
async function dmFast() {
  try {
    // host creates a DM room: kill limit 5 (spec minimum), 10 min timer
    const A = await new Client(url).create('warzone', { zone: 'sector-7', name: 'Ace', uid: 'A', mode: 'dm', killLimit: 5, timeLimit: 600 });
    const log = { A: [], B: [] };
    let wA; A.onMessage('welcome', (m) => (wA = m));
    A.onMessage('*', (t, m) => log.A.push([t, m]));
    await wait(200);
    ok(wA?.mode === 'dm' && wA?.phase === 'lobby' && wA?.killLimit === 5, `welcome announces dm/lobby/killLimit (mode=${wA?.mode} phase=${wA?.phase} kl=${wA?.killLimit})`);
    const B = await new Client(url).joinById(A.roomId, { name: 'Braun', uid: 'B' });
    let wB; B.onMessage('welcome', (m) => (wB = m));
    B.onMessage('*', (t, m) => log.B.push([t, m]));
    await wait(200);
    ok(wB?.mode === 'dm', 'joiner told the room is dm');
    // both ready -> host start -> countdown -> go
    A.send('ready', { zone: 'sector-7', spawns: [[0, -20], [10, -30], [-15, -25], [0, -60], [20, -50], [-30, -40]] });
    B.send('ready', { zone: 'sector-7' });
    await wait(200);
    A.send('start');
    await wait(400);
    ok(log.A.some(([t, m]) => t === 'count' && m?.t === 3), 'countdown broadcast to host');
    ok(log.B.some(([t]) => t === 'count'), 'countdown broadcast to joiner');
    await wait(3200);
    const goA = log.A.find(([t, m]) => t === 'go');
    ok(goA && goA[1]?.mode === 'dm' && Number.isFinite(goA[1]?.endsAt), 'go with mode dm + endsAt after ~3s countdown');
    ok(log.B.some(([t, m]) => t === 'go' && m?.mode === 'dm'), 'go reached joiner');
    // take positions (B 10 m south of A) and let the server record them
    A.send('s', { x: 0, y: 1.7, z: 0, r: 0, a: 'idle', w: '0' });
    B.send('s', { x: 0, y: 1.7, z: -10, r: Math.PI, a: 'idle', w: '1' });
    await wait(400);
    // A (AKM, weapon 1) shoots B, and IMMEDIATELY spams a second shot
    A.send('fire', { o: [0, 1.7, 0], d: [0, 0, -1], w: 1 });
    A.send('fire', { o: [0, 1.7, 0], d: [0, 0, -1], w: 1 });
    await wait(300);
    const dmgs = log.B.filter(([t]) => t === 'dmg');
    ok(dmgs.length === 1 && dmgs[0][1]?.id === 'B' && dmgs[0][1]?.by === 'A' && dmgs[0][1]?.d === 40 && dmgs[0][1]?.hp === 100 && dmgs[0][1]?.sh === 60 && dmgs[0][1]?.ab === 40,
      `one dmg event only — server's own damage, absorbed by the SHIELD first (hp 100, sh 60), spam rejected (${JSON.stringify(dmgs.map((d) => d[1]))})`);
    ok(log.A.some(([t, m]) => t === 'dmg' && m?.by === 'A'), 'shooter gets the dmg event (hit marker hook)');
    ok(log.B.some(([t, m]) => t === 'fire' && m?.id === 'A'), 'cosmetic fire relayed to the other client');
    // cheats after the rate window: unknown weapon / NaN ray
    A.send('fire', { o: [0, 1.7, 0], d: [0, 0, -1], w: 99 });
    A.send('fire', { o: [NaN, 1.7, 0], d: [0, 0, -1], w: 1 });
    await wait(300);
    ok(log.B.filter(([t]) => t === 'dmg').length === 1, 'unknown weapon and NaN ray ignored');
    // legal shot that ALSO carries a fake claimed damage field: the field is
    // ignored, the server's own damage is what lands
    await wait(150);
    A.send('fire', { o: [0, 1.7, 0], d: [0, 0, -1], w: 1, dmg: 999 });
    await wait(300);
    const d2 = log.B.filter(([t]) => t === 'dmg').at(-1)?.[1];
    ok(d2?.d === 40 && d2?.hp === 100 && d2?.sh === 20, `claimed dmg:999 ignored — server applies 40 (${JSON.stringify(d2)})`);
    // B shoots back: A takes damage too
    B.send('fire', { o: [0, 1.7, -10], d: [0, 0, 1], w: 1 });
    await wait(300);
    const dmgA = log.A.filter(([t, m]) => t === 'dmg' && m?.id === 'A').at(-1)?.[1];
    ok(dmgA && dmgA.d === 40 && dmgA.hp === 100 && dmgA.sh === 60, `A takes server damage when shot (${JSON.stringify(dmgA)})`);
    // shield break: shot 3 empties it (sh 20 -> 0, 20 spills into hp), then it is DOWN
    await wait(150);
    A.send('fire', { o: [0, 1.7, 0], d: [0, 0, -1], w: 1 });
    await wait(300);
    const d3 = log.B.filter(([t]) => t === 'dmg').at(-1)?.[1];
    ok(d3?.sh === 0 && d3?.hp === 80 && d3?.ab === 20, `shield collapses at 0, remainder spills to health (${JSON.stringify(d3)})`);
    let snapB; B.onMessage('snap', (m) => (snapB = m));
    await wait(300);
    ok(snapB?.p?.B?.sd === 1, 'snapshot flags the shield as DOWN');
    // depleted: normal health damage works
    A.send('fire', { o: [0, 1.7, 0], d: [0, 0, -1], w: 1 });
    await wait(300);
    const d4 = log.B.filter(([t]) => t === 'dmg').at(-1)?.[1];
    ok(d4?.hp === 40 && d4?.sh === 0 && d4?.ab === 0, `depleted shield: full damage hits health (${JSON.stringify(d4)})`);
    // kill B (legal gap since the last A shot)
    await wait(150);
    A.send('fire', { o: [0, 1.7, 0], d: [0, 0, -1], w: 1 });
    await wait(300);
    const died = log.B.find(([t, m]) => t === 'died');
    ok(died && died[1]?.id === 'B' && died[1]?.by === 'A', `kill broadcast died {id:B, by:A} (${JSON.stringify(died?.[1])})`);
    let lastSnapA; A.onMessage('snap', (m) => (lastSnapA = m));
    await wait(250);
    ok(lastSnapA?.p?.A?.k === 1 && lastSnapA?.p?.B?.d === 1 && lastSnapA?.p?.B?.al === 0,
      `snapshot carries kills k=${lastSnapA?.p?.A?.k} and deaths d=${lastSnapA?.p?.B?.d}, victim down`);
    // dead player cannot fire or move
    const aHpBefore = log.A.filter(([t, m]) => t === 'dmg' && m?.id === 'A').at(-1)?.[1]?.hp;
    B.send('fire', { o: [0, 1.7, -10], d: [0, 0, 1], w: 1 });
    B.send('s', { x: 50, y: 1.7, z: -10, r: 0, a: 'run' });
    await wait(300);
    ok(log.A.filter(([t, m]) => t === 'dmg' && m?.id === 'A').at(-1)?.[1]?.hp === aHpBefore && lastSnapA.p.B.x === 0,
      'dead player: fire ignored, position frozen');
    // respawn denied before 3 s
    B.send('respawn');
    await wait(200);
    ok(log.B.some(([t, m]) => t === 'respawn_deny'), 'respawn denied before 3 s');
    // after 3 s: accepted, spawn far from A, 2 s protection
    await wait(3100);
    B.send('respawn');
    await wait(300);
    const rsp = log.B.find(([t, m]) => t === 'respawn' && m?.id === 'B')?.[1];
    ok(rsp && Number.isFinite(rsp?.x), `respawn broadcast with spawn (${rsp?.x}, ${rsp?.z})`);
    ok(rsp && Math.hypot(rsp.x, rsp.z) > 20, 'spawn farthest from the living enemy');
    // spawn protection: immediate bolt shot does nothing
    const mark = log.B.length;
    A.send('fire', { o: [0, 1.7, 0], d: [0, 0, -1], w: 0 });
    await wait(300);
    ok(!log.B.slice(mark).some(([t]) => t === 'dmg'), 'shots during 2 s spawn protection do nothing');
    // after protection expires: bolt (140 dmg) kills in one shot -> kill #2
    await wait(2100);
    // fresh respawn = fresh shield: bolt (140) leaves sh 0 / hp 60, the 2nd bolt finishes it
    A.send('fire', { o: [0, 1.7, 0], d: [0, 0, -1], w: 0 });
    await wait(300);
    const dr = log.B.filter(([t]) => t === 'dmg').at(-1)?.[1];
    ok(dr?.sh === 0 && dr?.hp === 60, `respawn restores the shield: 140 = 100 shield + 40 health (${JSON.stringify(dr)})`);
    await wait(1600);
    A.send('fire', { o: [0, 1.7, 0], d: [0, 0, -1], w: 0 });
    await wait(300);
    ok(log.B.filter(([t]) => t === 'died').length === 2, 'after protection expires the kill lands again (k=2)');
    // grind the remaining kills to the kill limit (bolt = 1 shot per kill)
    while (log.B.filter(([t]) => t === 'died').length < 5) {
      await wait(3200);                                   // respawn unlock
      B.send('respawn');
      await wait(300);
      const r = log.B.filter(([t, m]) => t === 'respawn' && m?.id === 'B').at(-1)?.[1];
      await wait(2200);                                   // spawn protection window
      const dx = (r?.x ?? 0), dz = (r?.z ?? -10), dl = Math.hypot(dx, dz) || 1;
      A.send('fire', { o: [0, 1.7, 0], d: [dx / dl, 0, dz / dl], w: 0 });
      await wait(1700);                                   // bolt #1 breaks the shield...
      A.send('fire', { o: [0, 1.7, 0], d: [dx / dl, 0, dz / dl], w: 0 });   // ...bolt #2 kills
      await wait(300);
    }
    await wait(400);
    const meA = log.A.find(([t, m]) => t === 'match_end');
    ok(meA && meA[1]?.reason === 'kills' && meA[1]?.winner === 'A' && meA[1]?.board?.length === 2
      && meA[1]?.board?.[0]?.k === 5 && meA[1]?.board?.[0]?.id === 'A', `match_end: winner A, board (${JSON.stringify(meA?.[1]?.board)})`);
    ok(log.B.some(([t]) => t === 'match_end'), 'match_end reached joiner');
    // back to lobby, second match starts cleanly
    await wait(6800);
    ok(log.A.some(([t]) => t === 'lobby') && log.B.some(([t]) => t === 'lobby'), 'back to lobby after match end');
    log.A.length = 0; log.B.length = 0;
    A.send('ready', { zone: 'sector-7' }); B.send('ready', { zone: 'sector-7' });
    await wait(200); A.send('start');
    await wait(3600);
    ok(log.A.some(([t, m]) => t === 'go' && m?.mode === 'dm'), 'second match starts cleanly');
    let snap2; A.onMessage('snap', (m) => (snap2 = m));
    await wait(200);
    ok(snap2?.p?.A?.k === 0 && snap2?.p?.A?.hp === 100, `scores reset for the rematch (k=${snap2?.p?.A?.k} hp=${snap2?.p?.A?.hp})`);
    // kill B once more, then reconnect mid-match: row + score must survive
    await wait(150);
    A.send('fire', { o: [0, 1.7, 0], d: [0, 0, -1], w: 0 });
    await wait(300);
    let snapR; B.onMessage('snap', (m) => (snapR = m));
    await wait(300);
    ok(snapR?.p?.B?.sh === 0 && snapR?.p?.B?.sd === 1 && snapR?.p?.B?.hp === 60, `bolt breaks the shield: sh 0, down, hp 60 (${JSON.stringify(snapR?.p?.B)})`);
    await wait(3500);
    ok(snapR?.p?.B?.sh === 0, 'no recharge before the 5 s quiet delay');
    await wait(3000);                                         // past the delay, recharging at 20/s
    ok(snapR?.p?.B?.sh > 0 && snapR?.p?.B?.sh < 100 && snapR?.p?.B?.sd === 1, `recharge runs gradually, still flagged down (${snapR?.p?.B?.sh})`);
    A.send('fire', { o: [0, 1.7, 0], d: [0, 0, -1], w: 1 });  // damage mid-recharge (a DOWN shield absorbs nothing: hp 60 -> 20) restarts the delay
    await wait(400);
    const mid = snapR?.p?.B?.sh;
    await wait(1500);
    ok(snapR?.p?.B?.sh === mid, `damage during recharge restarts the delay (sh stayed ${mid})`);
    await wait(4500);
    await wait(5500);
    ok(snapR?.p?.B?.sh === 100 && snapR?.p?.B?.sd === 0 && snapR?.p?.B?.hp < 100, `recharge completes to 100 and the shield is back up, hp NOT restored (${snapR?.p?.B?.sh}/${snapR?.p?.B?.sd}/${snapR?.p?.B?.hp})`);
    for (let i = 0; i < 3 && log.B.filter(([t]) => t === 'died').length < 1; i++) {   // finish B off (shield + hp)
      A.send('fire', { o: [0, 1.7, 0], d: [0, 0, -1], w: 0 });
      await wait(1700);
    }
    ok(log.B.filter(([t]) => t === 'died').length === 1, 'match 2: B down (A k=1)');
    const tokB = B.reconnectionToken;
    B.connection.close(4010);
    await wait(300);
    const logB2 = [];
    const B2 = await new Client(url).reconnect(tokB);
    B2.onMessage('*', (t, m) => logB2.push([t, m]));
    await wait(300);
    B2.send('ready', { zone: 'sector-7' });
    await wait(400);
    const gotGo = logB2.some(([t, m]) => t === 'go' && m?.mode === 'dm');
    const sRow = logB2.filter(([t]) => t === 'snap').at(-1)?.[1]?.p;
    ok(gotGo && sRow && sRow?.A?.k === 1 && sRow?.B?.al === 0,
      `reconnect mid-match: resume go, same row, score kept (A k=${sRow?.A?.k}, B alive=${sRow?.B?.al})`);
    // and the dead reconnecting player can still respawn on schedule
    await wait(3000);
    B2.send('respawn');
    await wait(400);
    ok(logB2.some(([t, m]) => t === 'respawn' && m?.id === 'B'), 'reconnected dead player respawns (death timer survived the drop)');
    A.leave(); B2.leave();
    await wait(200);
  } catch (e) { console.error(e); process.exitCode = 1; }
}

/* slow suite (~2.5 min): timer end + host leaving must not kill the room */
async function dmSlow() {
  try {
    const A = await new Client(url).create('warzone', { zone: 'sector-7', name: 'H', uid: 'HA', mode: 'dm', killLimit: 50, timeLimit: 120 });
    const logB = [];
    await wait(200);
    const B = await new Client(url).joinById(A.roomId, { name: 'G', uid: 'HB' });
    B.onMessage('*', (t, m) => logB.push([t, m]));
    await wait(200);
    A.send('ready', { zone: 'sector-7' }); B.send('ready', { zone: 'sector-7' });
    await wait(200); A.send('start');
    await wait(3600);
    ok(logB.some(([t, m]) => t === 'go' && m?.mode === 'dm'), 'slow suite: match running');
    const goT = Date.now();
    // host leaves consented mid-match: room must survive, B is promoted
    A.leave();
    await wait(500);
    ok(logB.some(([t]) => t === 'host_changed'), 'host leaving does not kill the room (host_changed to B)');
    ok(logB.some(([t]) => t === 'snap'), 'match keeps running for the remaining player');
    // timer end at ~120 s
    console.log('waiting for the 120 s time limit...');
    await wait(Math.max(0, goT + 120000 - Date.now() + 1500));
    const me = logB.find(([t, m]) => t === 'match_end');
    ok(me && me[1]?.reason === 'time' && Array.isArray(me[1]?.board), `timer end works (${me?.[1]?.reason}, board ${me?.[1]?.board?.length})`);
    await wait(6800);
    ok(logB.some(([t]) => t === 'lobby'), 'timer-end match returns to lobby');
    B.leave();
    await wait(200);
  } catch (e) { console.error(e); process.exitCode = 1; }
}

await dmFast();
if (process.env.RUN_SLOW === '1') await dmSlow();
else console.log('(RUN_SLOW=1 to also run the ~2.5 min timer-end + host-leave suite)');
srv.kill(); process.exit(process.exitCode || 0);
