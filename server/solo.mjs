import { Client } from 'colyseus.js';
const url = process.env.URL || 'ws://localhost:2567';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const c = new Client(url);
const a = await c.create('warzone', { zone: 'sector-7', name: 'HOST', uid: 'solo-a', isPublic: true });
a.onMessage('*', () => {});
const id = a.roomId, token = a.reconnectionToken;
a.connection.transport.ws.terminate?.() || a.connection.transport.ws.close(4999);   // abrupt drop, nobody else in the room
await sleep(1500);
const list = await (await fetch(url.replace('ws', 'http') + '/rooms')).json();
console.log(list.some((r) => r.id === id) ? 'PASS room survives while the only player is away' : 'FAIL room was destroyed');
const b = new Client(url);
let ok = false;
try { const r2 = await b.reconnect(token); r2.onMessage('*', () => {}); ok = r2.roomId === id; } catch (e) { console.log('reconnect error', e.message); }
console.log(ok ? 'PASS sole host reconnected into the same room' : 'FAIL could not reconnect');
const g = await new Client(url).joinById(id, { name: 'GUEST', uid: 'solo-b' }); g.onMessage('*', () => {});
console.log('PASS second player can join after the host returned');
process.exit(0);
