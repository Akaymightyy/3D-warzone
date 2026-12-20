import { Server, matchMaker } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import http from 'node:http';
import { WarzoneRoom } from './WarzoneRoom.js';

const port = Number(process.env.PORT) || 2567;
const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*'); // browser (Vercel site) -> this server
  res.setHeader('Access-Control-Allow-Headers', '*');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  if (req.url === '/rooms') { // public room list for the lobby
    matchMaker.query({ name: 'warzone' }).then((l) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(l.filter((r) => !r.private).map((r) => ({ id: r.roomId, n: r.clients, max: r.maxClients, ...(r.metadata || {}) }))));
    }).catch(() => { res.writeHead(500); res.end('[]'); });
    return;
  }
  if (req.url === '/' || req.url === '/health') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('warzone ok'); }
});
const gameServer = new Server({ transport: new WebSocketTransport({ server, pingInterval: 8000, pingMaxRetries: 4 }) });
gameServer.define('warzone', WarzoneRoom);
gameServer.listen(port).then(() => console.log(`[warzone] listening on :${port}`));
