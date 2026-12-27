/* Compare frank's pistol arm pose: NEW s_pistol_walk vs EXISTING s_pistol_idle
   vs EXISTING rifle s_walk — all rendered through the same seek/aimArms path.
   If the existing clips show the same arm look, the pose is the pistol-seat
   baseline (not a Stage A regression). */
import pw from './lib/pw.mjs';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
const { execSync } = await import('child_process');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shotDir = path.join(root, 'download');
fs.mkdirSync(shotDir, { recursive: true });
const log = (...a) => console.log('[cmp9]', ...a);

const b = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const p = await b.newPage({ viewport: { width: 460, height: 600 } });
p.on('pageerror', (e) => log('[pageerror]', String(e).slice(0, 200)));

const shots = [];
for (const [tag, url] of [
  ['walk_new', 'http://localhost:5199/tools/dbg/anim.html?op=frank&w=4&cls=pistol&clip=walk'],
  ['idle_old', 'http://localhost:5199/tools/dbg/anim.html?op=frank&w=4&cls=pistol&clip=idle'],
  ['walk_rifle_old', 'http://localhost:5199/tools/dbg/anim.html?op=frank&w=1&cls=rifle&clip=walk']
]) {
  await p.goto(url, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.status === 'ok', null, { timeout: 120000, polling: 200 });
  const info = await p.evaluate(() => window.info);
  await p.evaluate((t) => window.seek(t), (info.dur || 1) * 0.25);
  const f = path.join(shotDir, `tmp_cmp_${tag}.png`);
  await p.screenshot({ path: f });
  shots.push(f);
  log(tag, '->', info.clip, 'frame @25%');
}
await b.close();

const sheet = path.join(shotDir, 'qc_frank_pistol_compare.jpg');
execSync(`python3 -c "
import sys
from PIL import Image
fs=[Image.open(x) for x in sys.argv[1:4]]
w,h=fs[0].size
sheet=Image.new('RGB',(w*3+8,h+4),(20,20,20))
for i,f in enumerate(fs): sheet.paste(f,(i*(w+2)+2,2))
sheet.save(sys.argv[4],quality=88)" ${shots.join(' ')} ${JSON.stringify(sheet)}`, { stdio: 'ignore' });
for (const f of shots) fs.rmSync(f, { force: true });
log('sheet:', sheet);
