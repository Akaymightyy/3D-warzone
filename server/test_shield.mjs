// ENERGY SHIELD (manual) — deathmatch server authority: OFF by default, ON absorbs first,
// upkeep drain, collapse -> down until full, 5 s delay + 20/s recharge, hit interrupts, respawn resets.
import { Client } from 'colyseus.js';
import { spawn } from 'node:child_process';
const PORT = 2611;
const srv = spawn('node', ['index.js'], { env: { ...process.env, PORT }, stdio: 'inherit' });
await new Promise((r) => setTimeout(r, 1500));
const ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) process.exitCode = 1; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const url = `ws://localhost:${PORT}`;
try {
  const A = await new Client(url).create('warzone', { zone: 'sector-7', name: 'Ace', uid: 'A', mode: 'dm', killLimit: 20, timeLimit: 600 });
  const B = await new Client(url).joinById(A.roomId, { name: 'Braun', uid: 'B' });
  const logB = []; B.onMessage('*', (t, m) => logB.push([t, m]));
  let snap; B.onMessage('snap', (m) => (snap = m));
  A.onMessage('*', () => {});
  A.send('ready', { zone: 'sector-7', spawns: [[0, -20], [10, -30]] }); B.send('ready', { zone: 'sector-7' });
  await wait(200); A.send('start'); await wait(3800);
  A.send('s', { x: 0, y: 1.7, z: 0, r: 0, a: 'idle', w: '1' });
  B.send('s', { x: 0, y: 1.7, z: -10, r: Math.PI, a: 'idle', w: '1' });
  await wait(400);
  const me = () => snap?.p?.B;
  const lastDmg = () => logB.filter(([t]) => t === 'dmg').at(-1)?.[1];
  const shoot = async (w = 1) => { A.send('fire', { o: [0, 1.7, 0], d: [0, 0, -1], w }); await wait(300); };   // w1 AKM 40, w5 MP5 22

  ok(me()?.sh === 100 && me()?.so === 0, `shield starts at 100% and OFF (${me()?.sh}/${me()?.so})`);
  await shoot();
  ok(lastDmg()?.hp === 60 && lastDmg()?.ab === 0, `OFF: the shot hits HEALTH (${JSON.stringify(lastDmg())})`);

  B.send('shield', { on: true }); await wait(250);
  ok(me()?.so === 1, 'toggle ON reaches the snapshot');
  await shoot();
  ok(lastDmg()?.hp === 60 && lastDmg()?.ab === 40 && lastDmg()?.sh >= 57 && lastDmg()?.sh <= 60, `ON: shield takes the hit, hp untouched (${JSON.stringify(lastDmg())})`);
  const s0 = me().sh; await wait(2200);
  ok(me().sh < s0 && me().sh >= s0 - 7, `ON: slow upkeep drain, no recharge (${s0} -> ${me().sh})`);
  await shoot(); await shoot(5);                          // drain to ~13, then MP5 22 -> collapse with a small spill
  const d = lastDmg();
  ok(d?.sh === 0 && d?.ab > 0 && d?.ab < 22 && d?.hp < 60 && d?.hp > 0, `collapse at 0, remainder spills to health (${JSON.stringify(d)})`);
  await wait(300);
  ok(me()?.sd === 1 && me()?.so === 0, 'collapse switches it OFF and flags DOWN');
  B.send('shield', { on: true }); await wait(250);
  ok(me()?.so === 0, 'cannot switch ON while down');
  const hpBefore = me().hp;
  A.send('fire', { o: [0, 1.7, 0], d: [0, 0, -1], w: 5 }); await wait(300);
  ok(me().hp < hpBefore, 'depleted: normal health damage works');
  await wait(3800);
  ok(me().sh === 0, 'no recharge inside the 5 s quiet delay');
  await wait(3200);
  ok(me().sh > 0 && me().sh < 100, `recharge starts after the delay, gradual (${me().sh})`);
  A.send('fire', { o: [0, 1.7, 0], d: [0, 0, -1], w: 5 }); await wait(300);   // hit mid-recharge
  const mid = me().sh; await wait(1500);
  ok(me().sh === mid, `hit during recharge restarts the delay (stayed ${mid})`);
  await wait(11000);
  ok(me().sh === 100 && me().sd === 0 && me().so === 0, `recharged to 100, ready but still OFF (${me().sh}/${me().sd}/${me().so})`);
  B.send('shield', { on: true }); await wait(250);
  ok(me().so === 1, 'can switch ON again once recharged');
} catch (e) { console.error(e); process.exitCode = 1; }
srv.kill();
process.exit(process.exitCode || 0);
