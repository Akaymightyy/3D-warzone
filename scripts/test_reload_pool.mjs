// Focused isolation test: ActorAnim.reload() variant pool on the live module
// (light bake page — no game boot, no WebGL).
import pw from './lib/pw.mjs';

const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('pageerror:', String(e).slice(0, 200)));
await page.goto('http://localhost:5199/tools/bake/index.html');
await page.waitForFunction(() => window.ready, null, { timeout: 60000 });
const out = await page.evaluate(async () => {
  const { ActorAnim } = await import('/src/player/actoranim.js');
  const THREE = (await import('/src/player/actoranim.js'), window.api.THREE);
  const res = {};
  for (const rig of ['military_male_03', 'army_frank', 'scifi_soldier']) {
    const a = new ActorAnim(new THREE.Group(), rig, 's');
    await a.ready;
    a.setClass('pistol');
    const info = {
      cls: a.cls,
      clipKeys: Object.keys(a.clips).filter((k) => /reload/.test(k)),
      nameR2: a._name('reload2'), nameR3: a._name('reload3'),
      hasR: a.has('reload'), hasR2: a.has('reload2'), hasR3: a.has('reload3'),
      picks: []
    };
    for (let i = 0; i < 12; i++) { a.reload(); info.picks.push(a.curName); a.cur?.stop(); a.cur = null; a.curName = ''; a._finT = 0; }
    res[rig] = info;
  }
  return res;
});
console.log(JSON.stringify(out, null, 1));
await browser.close();
