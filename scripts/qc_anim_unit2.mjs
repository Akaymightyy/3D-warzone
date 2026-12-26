/* QC section 2 against the lightweight dbg page (no world boot, no game loop):
   RPG class clips, upper-body shot layer, held-aim layer, death + reset. */
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';
const log = (...a) => console.log('[animunit2]', ...a);
const b = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const p = await b.newPage({ viewport: { width: 500, height: 640 } });
p.on('pageerror', (e) => log('[pageerror]', String(e).slice(0, 200)));
await p.goto('http://localhost:5199/tools/dbg/anim.html?op=military&clip=idle');
await p.waitForFunction(() => window.status && window.status !== 'building', { timeout: 60000, polling: 200 });
const st = await p.evaluate(() => ({ status: window.status, info: window.info }));
log(JSON.stringify(st));
if (st.status !== 'ok') { await b.close(); process.exit(2); }
const results = [];
const ok = (name, pass, detail = '') => { results.push({ name, pass }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };
const tick = (dt, n) => p.evaluate((a) => window.__tick(a[0], a[1]), [dt, n]);
const ev = (fn) => p.evaluate(fn);

// 6. RPG class clips (Bazooka bake)
await ev(() => { window.__A.setClass('rpg'); window.__A.locomotion(0); });
let r = await tick(0.016, 6);
ok('RPG shouldered idle (alias)', r.cur === 's_rpg_aim', r.cur);
await ev(() => { window.__A.shoot(); });
r = await tick(0.016, 10);
ok('RPG full-body fire', r.cur === 's_rpg_shoot', r.cur);
for (let i = 0; i < 400 && r.busy; i++) r = await tick(0.05, 4);
await ev(() => { window.__A.reload(); });
r = await tick(0.016, 14);
ok('RPG reload clip', r.cur === 's_rpg_reload', r.cur);
for (let i = 0; i < 400 && r.busy; i++) r = await tick(0.05, 4);
await ev(() => { window.__A.setClass(''); window.__A.locomotion(0); });
r = await tick(0.016, 6);
ok('class reset back to shared idle', r.cur === 's_idle', r.cur);

// 7. upper-body shot layer over locomotion (shoot while running)
await ev(() => { window.__A.locomotion(4.5, { vf: 4.5, vr: 0 }); window.__A.shootMove(1.2); });
r = await tick(0.016, 8);
ok('upper shot layer active while running', r.upper && r.cur === 's_run', `cur=${r.cur} upper=${r.upper}`);
r = await tick(0.016, 60);
ok('upper shot layer self-releases', !r.upper, `upper=${r.upper} cur=${r.cur}`);
await ev(() => { window.__A.stopUpper(); window.__A.locomotion(0); });

// 8. held aim over movement (aimHold upper layer)
await ev(() => { window.__A.locomotion(2.0, { vf: 2, vr: 0 }); window.__A.aimHold(true); });
r = await tick(0.016, 8);
ok('moving ADS: aim layer over walk legs', r.upper && r.cur === 's_walk', `cur=${r.cur} upper=${r.upper}`);
await ev(() => { window.__A.aimHold(false); });
r = await tick(0.016, 6);
ok('aim layer released', !r.upper, `upper=${r.upper}`);
await ev(() => { window.__A.locomotion(0); });

// 9. death + reset
await ev(() => { window.__A.die(); });
r = await tick(0.016, 20);
ok('death clip (s_die family)', /^s_die/.test(r.cur), r.cur);
await ev(() => { window.__A.reset(); window.__A.locomotion(0); });
r = await tick(0.016, 6);
ok('reset stands back up', r.cur === 's_idle' && !r.busy && r.ikw === 1, `cur=${r.cur} ikw=${r.ikw}`);

const pass = results.filter((x) => x.pass).length;
log(`DONE ${pass}/${results.length}`);
await b.close();
process.exit(pass === results.length ? 0 : 1);
