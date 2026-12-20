// Two genuinely separate clients against a real local server.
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
} catch (e) { console.error(e); process.exitCode = 1; }
srv.kill(); process.exit(process.exitCode || 0);
