// find the chromium flags that give a working WebGL context on this build
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';
const combos = [
  ['--no-sandbox', '--use-gl=swiftshader'],
  ['--no-sandbox', '--use-angle=swiftshader'],
  ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-gl=angle'],
];
for (const args of combos) {
  const b = await pw.chromium.launch({ args });
  const p = await b.newPage();
  let ok = false, err = '';
  try {
    await p.goto('about:blank');
    ok = await p.evaluate(() => {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      return !!gl;
    });
  } catch (e) { err = String(e).slice(0, 80); }
  console.log(JSON.stringify(args), '->', ok ? 'WEBGL OK' : 'FAIL ' + err);
  await b.close();
}
