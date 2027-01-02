/**
 * Campaign playthrough QA (WARDEN Act 1).
 *
 *   node tools/qa/campaign-playthrough.mjs [m01,m02,...] [--desktop] [--shots=DIR]
 *
 * Boots the real game headless, opens CAMPAIGN from the home menu, presses the
 * mission button, then drives each objective through the game's own APIs:
 * kills go through zombies.damage() (=> game.onZombieKilled => missions.onKill),
 * rescues through game.tryInteract(), escorts let the survivor walk by itself.
 * Player TELEPORTS between objective points (walking a 100 m map headless is
 * not the thing under test) — objectives, radio, banners, rewards, persistence
 * and replay are.
 *
 * Needs a dev server (default http://localhost:5199) and playwright
 * (PW_PATH=/path/to/playwright/index.js). Rendering is stubbed for speed.
 */
const PW = process.env.PW_PATH || '/opt/npm-tools/node_modules/playwright/index.js';
const pw = (await import(PW)).default;
const BASE = process.env.BASE || 'http://localhost:5199';
const args = process.argv.slice(2);
const flag = (n) => args.find((a) => a.startsWith(`--${n}`));
const desktop = !!flag('desktop');
const pace = +((flag('pace') || '').split('=')[1] || 6);   // seconds a player 'spends' on each objective before acting
const shotDir = (flag('shots') || '').split('=')[1] || '';
const list = (args.find((a) => /^m\d\d/.test(a)) || 'm01,m02,m03,m04,m05,m06').split(',');
const ZONE = { m01: 'sector-7', m02: 'sector-7', m03: 'sector-7', m04: 'sector-7', m05: 'ashford', m06: 'ashford' };
const viewport = desktop ? { width: 1366, height: 768 } : { width: 892, height: 412 };

const browser = await pw.chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport, hasTouch: !desktop, isMobile: !desktop });
const results = [];
const allErrors = [];
const NOISE = /ERR_TUNNEL|ERR_CONNECTION|firestore|firebase|Failed to load resource|WebSocket|net::|manifest|service ?worker/i;

/* installed in every page: radio/banner/overlap poller */
const INIT = () => {
  const p = new URLSearchParams(location.search);
  let s = {}; try { s = JSON.parse(localStorage.getItem('wz_menu_v1')) || {}; } catch { /* */ }
  s.zone = p.get('zone') || s.zone || 'sector-7'; s.gamemode = 'zombie'; s.cdiff = 'regular';
  localStorage.setItem('wz_menu_v1', JSON.stringify(s));
  localStorage.setItem('wz.cam', 'fps');
  window.__QA__ = { radio: [], banners: [], overlaps: [], shots: [] };
  const rect = (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  const hit = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 2 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 2;
  let last = '', lastB = '';
  setInterval(() => {
    const W = window.__WZ__; const m = W?.game?.missions; const t = Math.round(performance.now());
    const el = document.getElementById('wzComms') || document.getElementById('wzRadio');
    if (el) {
      const legacy = el.id === 'wzRadio';
      const on = legacy ? el.style.display === 'block' : el.classList.contains('on');
      const who = legacy ? el.firstChild?.textContent : el.dataset.speaker;
      const text = legacy ? el.lastChild?.textContent : el.dataset.line;
      const key = on ? `${who}|${text}` : '';
      if (key !== last) {
        last = key;
        if (on) {
          if (m?.active?.id) window.__QA__.cur = m.active.id;
          const rec = { t, who, text, mission: m?.active?.id || window.__QA__.cur || null, obj: m?.cur?.id || null, idx: m?.idx ?? -1 };
          window.__QA__.radio.push(rec);
          // overlap vs the things a player needs during combat
          const box = rect(el); const hits = [];
          const chk = (name, e) => { if (!e) return; const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.05) return; const r = rect(e); if (r.w < 8 || r.h < 8) return; if (hit(box, r)) hits.push(name); };
          const vw = innerWidth, vh = innerHeight;
          if (hit(box, { x: vw / 2 - 24, y: vh / 2 - 24, w: 48, h: 48 })) hits.push('crosshair');
          for (const [n, s] of [['radar', '.radar'], ['ammo', '.ammo'], ['health', '.health'], ['pause', '#pausebtn'], ['compass', '#compass'], ['killfeed', '#killfeed'], ['prompt', '#rescueprompt']]) chk(n, document.querySelector(s));
          document.querySelectorAll('#touch *').forEach((e) => { if (getComputedStyle(e).pointerEvents !== 'none') chk('touch:' + (e.id || e.className || e.tagName), e); });
          if (box.x < -1 || box.y < -1 || box.x + box.w > vw + 1 || box.y + box.h > vh + 1) hits.push('offscreen');
          rec.box = box; rec.hits = [...new Set(hits)];
          if (rec.hits.length) window.__QA__.overlaps.push({ who, text: (text || '').slice(0, 40), hits: rec.hits });
        }
      }
    }
    const b = document.getElementById('mbanner');
    if (b) { const k = b.classList.contains('show') ? b.textContent : ''; if (k !== lastB) { lastB = k; if (k) window.__QA__.banners.push({ t, text: k, mission: m?.active?.id || null, obj: m?.cur?.id || null }); } }
  }, 60);
};
await ctx.addInitScript(INIT);

async function boot(zone) {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => allErrors.push(`[pageerror ${zone}] ${e}`));
  page.on('console', (m) => { if (m.type() === 'error' && !NOISE.test(m.text())) allErrors.push(`[console ${zone}] ${m.text().slice(0, 200)}`); });
  await page.goto(`${BASE}/?zone=${zone}`);
  await page.waitForFunction(() => window.__WZ__?.game?.missions && document.getElementById('start') && !document.getElementById('loading')?.offsetParent, null, { timeout: 90000 }).catch(() => {});
  await page.waitForTimeout(2500);
  await page.evaluate(() => {
    const W = window.__WZ__;
    W.renderer.render = () => {};                      // speed: logic only
    if (W.postFX?.render) W.postFX.render = () => {};
    const Q = window.__QA__; Q.pay = [];
    const sup = W.game.supplies; if (sup?.earn) { const o = sup.earn.bind(sup); sup.earn = (n) => { Q.pay.push(['earn', n]); return o(n); }; }
    const mn = W.hud.menus; if (mn.addCredits) { const o = mn.addCredits.bind(mn); mn.addCredits = (n) => { Q.pay.push(['kill', n]); return o(n); }; }
    W.game.godQA = true;
  });
  return page;
}

async function openMission(page, id) {
  // real UI path: home -> CAMPAIGN card -> mission button
  await page.evaluate(() => { const W = window.__WZ__; if (document.getElementById('start').classList.contains('hidden')) W.hud.onMainMenu?.(); });
  await page.waitForTimeout(500);
  await page.click('[data-tab="campaign"]', { force: true });
  await page.waitForTimeout(400);
  const enabled = await page.evaluate((id) => { const b = document.querySelector(`[data-mission="${id}"]`); return !!b && !b.disabled; }, id);
  if (!enabled) return { ok: false, why: 'mission button missing/locked in campaign menu' };
  if (shotDir) await page.screenshot({ path: `${shotDir}/${id}_0_menu.png` });
  await page.click(`[data-mission="${id}"]`, { force: true });
  // briefing screen (if present) needs its DEPLOY press
  await page.waitForTimeout(600);
  const brief = await page.evaluate(() => { const e = document.getElementById('wzBrief'); return e && !e.classList.contains('hidden') ? { text: e.innerText.slice(0, 400), deploy: !!e.querySelector('[data-brief-deploy]') } : null; });
  if (brief) {
    if (shotDir) await page.screenshot({ path: `${shotDir}/${id}_1_briefing.png` });
    await page.waitForTimeout(1800);
    if (shotDir) await page.screenshot({ path: `${shotDir}/${id}_1b_briefing.png` });
    await page.click('[data-brief-deploy]', { force: true });
    await page.waitForTimeout(800);
  }
  return { ok: true, brief };
}

const STEP = (act) => {
  const W = window.__WZ__, g = W.game, m = g.missions, c = W.controls, Q = window.__QA__;
  if (g.dead) return { dead: true };
  g.health = g.maxHealth || 100; W.hud.setHealth?.(g.health);
  const tp = (x, z) => { c.skydive = null; c.position.set(x, 1.75, z); c.groundY = 0; c.vy = 0; };
  if (!m.active) return { idle: true };
  const o = m.cur; if (!o) return { wait: true };
  const P = g.playerPos;
  const out = { mission: m.active.id, obj: o.id, type: o.type, idx: m.idx };
  if (!act) { out.act = 'pace'; return out; }
  const killAll = () => { let n = 0; for (const z of W.zombies.zombies) if (z.active && z.state !== 3 && !z.boss) { W.zombies.damage(z, 1e6, new W.THREE.Vector3(z.pos.x, 1, z.pos.z)); n++; } return n; };
  if (o.type === 'goto' || o.type === 'escort') {
    if (o.needsUse) {
      const H = W.CONFIG.rescueHouse;
      if (!m.rescueAvail && H?.seedName && Q.doorFor !== m.active.id) {
        // Ashford safehouse has a real front door: stand outside it and press USE, like a player
        const dx = Math.sign(H.doorFront[0] - H.x) || 0, dz = Math.sign(H.doorFront[1] - H.z) || 0;
        tp(H.doorFront[0] + dx * 1.3, H.doorFront[1] + dz * 1.3); W.game.tryInteract(); Q.doorFor = m.active.id; out.act = 'open-door';
      }
      else if (!m.rescueAvail) { tp(o.pos[0] - 1.2, o.pos[1] + 0.6); out.act = 'tp-rescue'; }
      else { W.game.tryInteract(); out.act = 'USE'; }
    } else if (o.type === 'goto') { tp(o.pos[0], o.pos[1]); out.act = 'tp'; }
    else {
      // escort: walk the survivor's own door route first (safehouse), then
      // head for extraction, never getting more than ~5.5 m ahead of them
      const sv = m.survivorPos; const d = Math.hypot(P.x - sv.x, P.z - sv.z);
      const H = W.CONFIG.rescueHouse;
      const inHouse = H && sv.x > H.x - H.w / 2 - 1 && sv.x < H.x + H.w / 2 + 1 && sv.z > H.z - H.d / 2 - 1 && sv.z < H.z + H.d / 2 + 1;
      const plan = (ax, az, bx, bz) => {
        const X0 = -110, Z0 = -110, N = 220;
        if (!Q.grid) {
          Q.grid = new Uint8Array(N * N);
          for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
            const x = X0 + i + 0.5, z = Z0 + j + 0.5; let b = 0;
            for (const ob of c.obstacles) {
              if (ob.rect) { const [a, b2, cc, e] = ob.rect; if (x > a - 0.8 && x < cc + 0.8 && z > b2 - 0.8 && z < e + 0.8) { b = 1; break; } }
              else if (Math.hypot(x - ob.x, z - ob.z) < ob.r + 0.8) { b = 1; break; }
            }
            Q.grid[i * N + j] = b;
          }
        }
        const G = Q.grid, cell = (x, z) => [Math.floor(x - X0), Math.floor(z - Z0)], ok = (i, j) => i >= 0 && j >= 0 && i < N && j < N && !G[i * N + j];
        const near = (i, j) => { if (ok(i, j)) return [i, j]; for (let r = 1; r < 12; r++) for (let di = -r; di <= r; di++) for (let dj = -r; dj <= r; dj++) if (ok(i + di, j + dj)) return [i + di, j + dj]; return [i, j]; };
        const [si, sj] = near(...cell(ax, az)), [gi, gj] = near(...cell(bx, bz));
        const dist = new Float32Array(N * N).fill(1e9), prev = new Int32Array(N * N).fill(-1), heap = [];
        const push = (k, f) => { heap.push([f, k]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
        const pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let i = 0; for (;;) { let a = 2 * i + 1, b3 = a + 1, m2 = i; if (a < heap.length && heap[a][0] < heap[m2][0]) m2 = a; if (b3 < heap.length && heap[b3][0] < heap[m2][0]) m2 = b3; if (m2 === i) break; [heap[m2], heap[i]] = [heap[i], heap[m2]]; i = m2; } } return t; };
        const h = (i, j) => Math.hypot(i - gi, j - gj); dist[si * N + sj] = 0; push(si * N + sj, h(si, sj));
        while (heap.length) {
          const [, k] = pop(); const i = (k / N) | 0, j = k % N; if (i === gi && j === gj) break;
          for (const [di, dj] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]) {
            const ni = i + di, nj = j + dj; if (!ok(ni, nj)) continue; if (di && dj && (!ok(i + di, j) || !ok(i, j + dj))) continue;
            const nd = dist[k] + Math.hypot(di, dj); if (nd < dist[ni * N + nj]) { dist[ni * N + nj] = nd; prev[ni * N + nj] = k; push(ni * N + nj, nd + h(ni, nj)); }
          }
        }
        const pts = []; let k = gi * N + gj; if (prev[k] < 0 && !(gi === si && gj === sj)) return [[bx, bz]];
        while (k >= 0) { pts.push([X0 + ((k / N) | 0) + 0.5, Z0 + (k % N) + 0.5]); k = prev[k]; }
        pts.reverse();
        // line-of-sight smoothing
        const los = (a, b) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5); for (let t = 0; t <= n; t++) { const x = a[0] + (b[0] - a[0]) * t / n, z = a[1] + (b[1] - a[1]) * t / n; const [i, j] = cell(x, z); if (!ok(i, j)) return false; } return true; };
        const out = [pts[0]]; let a = 0; while (a < pts.length - 1) { let b = pts.length - 1; while (b > a + 1 && !los(pts[a], pts[b])) b--; out.push(pts[b]); a = b; }
        out.push([bx, bz]); return out;
      };
      Q.route ||= null;
      if (!Q.route || Q.routeFor !== m.active.id) { Q.routeFor = m.active.id; const head = inHouse ? [H.doors[0], H.doors[1], H.doors[2]].map((q) => q.slice()) : []; const from = head.length ? head[head.length - 1] : [sv.x, sv.z]; Q.route = head.concat(plan(from[0], from[1], o.pos[0], o.pos[1])); }
      const tgt = Q.route.length ? Q.route[0] : o.pos;
      const dd = Math.hypot(tgt[0] - P.x, tgt[1] - P.z) || 1;
      if (m.hostage.state !== 'follow') { tp(sv.x + 1.5, sv.z); out.act = 'to-survivor'; }
      else if (d < 3.4) {
        const s2 = Math.min(0.9, dd); tp(P.x + (tgt[0] - P.x) / dd * s2, P.z + (tgt[1] - P.z) / dd * s2);
        if (Q.route.length && Math.hypot(tgt[0] - P.x, tgt[1] - P.z) < 0.9) Q.route.shift();
        out.act = 'lead';
      } else {
        out.act = 'wait-survivor';
        // a human notices a stalled escort and steps back into its line of sight; count that as a 'recovery'
        Q.sv ||= []; Q.sv.push([sv.x, sv.z]); if (Q.sv.length > 14) Q.sv.shift();
        const still = Q.sv.length === 14 && Math.hypot(Q.sv[0][0] - sv.x, Q.sv[0][1] - sv.z) < 0.4;
        if (still) {
          Q.recoveries = (Q.recoveries || 0) + 1; Q.sv = [];
          if (H?.doorFront && inHouse) { const ox = Math.sign(H.doorFront[0] - H.x), oz = Math.sign(H.doorFront[1] - H.z); tp(H.doorFront[0] + ox * 2, H.doorFront[1] + oz * 2); Q.route = [[H.doorFront[0] + ox * 4, H.doorFront[1] + oz * 4]].concat(plan(H.doorFront[0] + ox * 4, H.doorFront[1] + oz * 4, o.pos[0], o.pos[1])); }
          else { tp(sv.x + 2.5, sv.z + 0.5); Q.route = plan(sv.x + 2.5, sv.z, o.pos[0], o.pos[1]); }
          out.act = 'RECOVER';
        }
      }
      out.surv = [+sv.x.toFixed(1), +sv.z.toFixed(1)]; out.d = +d.toFixed(1); out.route = Q.route.length; out.rec = Q.recoveries;
    }
  } else if (o.type === 'kill') { out.killed = killAll(); out.act = 'kill'; }
  else if (o.type === 'collect') { const cr = m.cratePool.find((q) => q.userData.on); if (cr) tp(cr.position.x, cr.position.z); out.act = 'crate'; }
  else if (o.type === 'hold') { tp(o.pos[0], o.pos[1]); killAll(); out.act = 'hold'; }
  else out.act = 'unsupported:' + o.type;
  return out;
};

async function playMission(page, id) {
  const rec = { id, steps: [], problems: [] };
  const t0 = Date.now();
  const before = await page.evaluate(() => ({ done: [...window.__WZ__.game.missions.done], pay: window.__QA__.pay.length }));
  const op = await openMission(page, id);
  if (!op.ok) { rec.problems.push(op.why); return rec; }
  rec.brief = op.brief;
  const st0 = await page.evaluate(() => { const W = window.__WZ__; return { active: W.game.missions.active?.id, menuHidden: document.getElementById('start').classList.contains('hidden'), hudShown: !document.getElementById('hud').classList.contains('hidden'), paused: W.game.paused }; });
  rec.start = st0;
  rec.reward = await page.evaluate(() => window.__WZ__.game.missions.active?.reward ?? null);
  if (st0.active !== id) rec.problems.push(`mission did not start (active=${st0.active})`);
  if (!st0.menuHidden) rec.problems.push('menu still visible after DEPLOY (game frozen behind it)');
  if (!st0.hudShown) rec.problems.push('HUD hidden after DEPLOY');
  let lastObj = '', stuck = 0, shotN = 0, objT = 0;
  const limit = Date.now() + 200000;
  while (Date.now() < limit) {
    const s = await page.evaluate(STEP, Date.now() - objT >= pace * 1000);
    if (s.dead) { rec.problems.push('player died'); break; }
    if (s.idle) break;
    const key = `${s.obj}`;
    if (key !== lastObj) {
      lastObj = key; stuck = 0; objT = Date.now(); rec.steps.push({ obj: s.obj, type: s.type, at: Date.now() - t0 });
      if (shotDir && shotN < 6) { await page.waitForTimeout(1200); await page.screenshot({ path: `${shotDir}/${id}_2_${s.obj}.png` }); shotN++; }
    } else stuck++;
    if (stuck > 240 + pace * 4) {
      const info = await page.evaluate(() => { const W = window.__WZ__, m = W.game.missions, P = W.game.playerPos, S = m.survivorPos; const w = (dx) => W.nav.isWalkable(S.x + dx, S.z); return { surv: [+S.x.toFixed(2), +S.z.toFixed(2)], player: [+P.x.toFixed(2), +P.z.toFixed(2)], segBlocked: m._segBlocked(S.x, S.z, P.x, P.z), lastDoor: m._lastDoor, wiggle: m._wiggleT, inWallNow: m._inWall(S.x, S.z), walkE: [w(0.3), w(0.6), w(1.0), w(1.6), w(2.6)], walkW: [w(-0.3), w(-0.6)], anim: m.hostage?.state, wallProbe: [19.8,20.1,20.4,20.7,21,21.3,21.6].map((x) => [x, m._inWall(x, S.z), W.nav.isWalkable(x, S.z)].join(':')), walls: JSON.stringify(W.CONFIG.rescueHouse?.walls) }; });
      console.log('  STUCK INFO', JSON.stringify(info));
    }
    if (stuck > 240 + pace * 4) { rec.problems.push(`stuck on objective "${s.obj}" (${s.type}) ${JSON.stringify(s)}`); break; }
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(800);
  await page.waitForFunction(() => { const e = document.getElementById('wzComms') || document.getElementById('wzRadio'); if (!e) return true; return e.id === 'wzRadio' ? e.style.display !== 'block' : !e.classList.contains('on'); }, null, { timeout: 45000, polling: 300 }).catch(() => rec.problems.push('radio never went quiet after completion'));
  await page.waitForTimeout(600);
  const fin = await page.evaluate((id) => {
    const W = window.__WZ__, m = W.game.missions, Q = window.__QA__;
    let ls = {}; try { ls = JSON.parse(localStorage.getItem('wz_menu_v1')) || {}; } catch { /* */ }
    return { active: m.active?.id || null, done: m.done.has(id), persisted: (ls.missionsDone || []).includes(id), pay: Q.pay.slice(), radio: Q.radio.filter((r) => r.mission === id), banners: Q.banners.filter((b) => b.mission === id) };
  }, id);
  rec.fin = fin;
  if (fin.active) rec.problems.push('mission still active at end');
  if (!fin.done) rec.problems.push('mission not marked done');
  if (!fin.persisted) rec.problems.push('completion not saved to localStorage');
  const earned = fin.pay.slice(before.pay).filter((p) => p[0] === 'earn').map((p) => p[1]);
  if (rec.reward != null && !earned.includes(rec.reward)) rec.problems.push(`reward ${rec.reward} not paid (earn calls: ${JSON.stringify(earned)})`);
  rec.wallMs = Date.now() - t0;
  return rec;
}

const rewards = {};
let page = null, zoneNow = '';
for (const id of list) {
  const z = ZONE[id] || 'sector-7';
  if (z !== zoneNow) { if (page) await page.close(); page = await boot(z); zoneNow = z; }
  const payBefore = await page.evaluate(() => window.__QA__.pay.length);
  const r = await playMission(page, id);
  const pays = (r.fin?.pay || []).slice(payBefore);
  r.pays = pays; results.push(r);
  console.log(`\n=== ${id} ${r.problems.length ? 'PROBLEMS' : 'OK'} (${(r.wallMs / 1000).toFixed(0)}s) objs: ${r.steps.map((s) => s.obj).join(' > ')}`);
  for (const p of r.problems) console.log('  !', p);
  console.log('  payments:', JSON.stringify(pays.filter((p) => p[0] === 'earn')), ' kill-payouts:', pays.filter((p) => p[0] === 'kill').length);
  const rr = (r.fin?.radio || []);
  for (const l of rr) console.log(`  radio [${l.obj ?? '-'}] ${l.who}: ${l.text}${l.hits?.length ? '   <<OVERLAP ' + l.hits.join(',') + '>>' : ''}`);
  // replay check on the first mission of the run
}
// replay: play the first mission again from the campaign menu
if (list.length && page) {
  const id = list[list.length - 1];
  const payBefore = await page.evaluate(() => window.__QA__.pay.length);
  const op = await openMission(page, id);
  const s = await page.evaluate(() => ({ active: window.__WZ__.game.missions.active?.id, menuHidden: document.getElementById('start').classList.contains('hidden'), radio: window.__QA__.radio.length }));
  console.log(`\nREPLAY ${id}: ${JSON.stringify({ ok: op.ok, ...s })}`);
  if (!op.ok || s.active !== id) results.push({ id: id + '-replay', problems: ['replay did not start'] });
}
const ov = page ? await page.evaluate(() => window.__QA__.overlaps) : [];
console.log('\nOVERLAPS:', ov.length ? JSON.stringify(ov) : 'none');
console.log('CONSOLE/PAGE ERRORS:', allErrors.length ? JSON.stringify(allErrors.slice(0, 12), null, 1) : 'none');
const bad = results.filter((r) => r.problems.length).length + (ov.length ? 1 : 0) + (allErrors.length ? 1 : 0);
console.log(`\nSUMMARY: ${results.length} runs, ${bad ? bad + ' with issues' : 'all clean'}`);
await browser.close();
process.exit(bad ? 1 : 0);
