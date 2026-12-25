// Server co-op damage/death tests: zdmg (host-authoritative, clamped), down, rate limits.
import { Client } from 'colyseus.js';
import { spawn } from 'node:child_process';
const PORT = 2601;
const srv = spawn('node', ['index.js'], { env: { ...process.env, PORT }, stdio: 'inherit' });
await new Promise((r) => setTimeout(r, 1500));
const ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) process.exitCode = 1; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const url = `ws://localhost:${PORT}`;
try {
  const A = await new Client(url).create('warzone', { zone: 'sector-7', name: 'Host', uid: 'A', mode: 'coop' });
  const B = await new Client(url).joinById(A.roomId, { name: 'Guest', uid: 'B' });
  const dmgLog = [];
  B.onMessage('dmg', (m) => dmgLog.push(m));
  let diedAt = 0, respawned = false;
  B.onMessage('died', () => (diedAt = Date.now()));
  B.onMessage('respawn', () => (respawned = true));
  A.send('ready', { zone: 'sector-7' }); B.send('ready', { zone: 'sector-7' }); A.send('start');
  await wait(300);

  // a non-host cannot damage anyone
  B.send('zdmg', { to: 'A', d: 50 });
  await wait(150);
  ok(!dmgLog.length, 'non-host zdmg rejected');

  // host zdmg: victim receives the exact amount, others get hp-only mirror
  A.send('zdmg', { to: 'B', d: 25 });
  await wait(120);
  ok(dmgLog.some((m) => m.id === 'B' && m.d === 25), 'victim receives zdmg amount');
  A.send('zdmg', { to: 'B', d: 999 });
  await wait(120);
  ok(dmgLog.at(-1)?.d === 60, 'zdmg clamped to 60 (got ' + dmgLog.at(-1)?.d + ')');

  // self-reported death -> died broadcast -> respawn path works
  B.send('down');
  await wait(120);
  ok(diedAt > 0, 'down broadcasts died');
  B.send('respawn');
  await wait(120);
  ok(respawned, 'respawn after down works');

  // chat flood: burst of 20 relays at most the initial bucket (8) + refill
  let chats = 0;
  A.onMessage('chat', () => chats++);
  for (let i = 0; i < 20; i++) B.send('chat', { t: 'x' + i });
  await wait(400);
  ok(chats <= 9, `chat flood rate-limited (${chats} of 20 relayed)`);

  console.log(process.exitCode ? 'test2 FAILED' : 'test2 all green');
} catch (e) {
  console.log('FAIL', e.message);
  process.exitCode = 1;
} finally {
  srv.kill();
  await wait(100);
  process.exit(process.exitCode || 0);
}
