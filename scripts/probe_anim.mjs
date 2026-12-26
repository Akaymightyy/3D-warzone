// screenshot a baked clip at several times for a given operator/clip
// usage: node scripts/probe_anim.mjs <op> <clip> [cls] [wIdx]
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';
const [op, clip, cls, w] = process.argv.slice(2);
const url = `http://localhost:5199/tools/dbg/anim.html?op=${op}&clip=${clip || 'idle'}${cls ? '&cls=' + cls : ''}${w ? '&w=' + w : ''}`;
const b = await pw.chromium.launch();
const p = await b.newPage({ viewport: { width: 500, height: 640 } });
p.on('pageerror', (e) => console.log('ERR', e.message));
p.on('console', (m) => { if (m.type() === 'error') console.log('CON', m.text().slice(0, 160)); });
await p.goto(url);
try { await p.waitForFunction(() => window.status && window.status !== 'building', { timeout: 30000 }); }
catch { console.log('TIMEOUT status=', await p.evaluate(() => window.status)); await b.close(); process.exit(1); }
const st = await p.evaluate(() => ({ status: window.status, info: window.info }));
console.log(JSON.stringify(st));
if (st.status !== 'ok') { await b.close(); process.exit(2); }
const dur = st.info.dur;
const tag = `${op}_${clip}${cls ? '_' + cls : ''}`;
for (const f of [0.08, 0.25, 0.5, 0.75, 0.95]) {
  await p.evaluate((t) => window.seek(t * window.info.dur), f);
  await p.waitForTimeout(60);
  await p.screenshot({ path: `/tmp/animqc/${tag}_${Math.round(f * 100)}.png` });
}
console.log('frames saved', dur.toFixed(2), 's');
await b.close();
