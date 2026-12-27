// STAGE A regression runner: runs the animation QC set + full existing suite
// sequentially with per-probe timeouts; resumable via scripts/qc_results.json.
// usage: node scripts/run_stage_a_suite.mjs [--only name1,name2] [--timeout 300]
import fs from 'fs';
import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RES = path.join(root, 'scripts', 'qc_results.json');
const results = fs.existsSync(RES) ? JSON.parse(fs.readFileSync(RES, 'utf8')) : {};

const args = process.argv.slice(2);
const onlyIdx = args.indexOf('--only');
const only = onlyIdx >= 0 ? args[onlyIdx + 1].split(',') : null;
const tIdx = args.indexOf('--timeout');
const T = (tIdx >= 0 ? +args[tIdx + 1] : 300) * 1000;

// [script, needsServer5199?, needsXvfb?] — the full Stage A verification set
const SUITE = [
  ['qc_anim_unit.mjs', false, false],      // deterministic ActorAnim states (3000)
  ['qc_anim_unit2.mjs', true, false],      // RPG class/upper layer/death (5199)
  ['qc_anim_sm.mjs', false, false],        // live soldier state machine (3000)
  ['qc_anim_mp.mjs', false, false],        // multiplayer anim sync (3000)
  ['qc_diagonal.mjs', false, false],       // diagonals + reload variants (3000)
  ['qc_crouch.js', false, true, true],     // crouch states (3000, headed, Colyseus)
  ['qc_run_dodge.mjs', false, false],      // run/dodge (3000)
  ['qc_soldier_combat.mjs', false, false], // soldier combat (3000)
  ['qc_kneel_v2.mjs', false, false],       // RPG kneel (3000)
  ['qc_pistol_walk.mjs', true, false],     // NEW Stage A probe (5199)
  ['qc_zombie.js', false, true],           // baseline (3000, headed)
  ['qc_player_cover.mjs', false, false],   // ballistics (3000)
  ['qc_suppress.mjs', false, false],       // suppression (3000)
  ['qc_formation.mjs', false, false],      // squad formation (3000)
  ['qc_usdz_glb.mjs', false, false],       // USDZ GLBs (3000)
  ['qc_audio6.mjs', false, false],         // audio (3000)
  ['qc_perf.mjs', false, false],           // perf/leak (3000)
  ['qc_shield.mjs', false, false],         // shield (3000)
  ['qc_shield_b.mjs', false, false],       // shield b (3000)
  ['qc_shield_c.mjs', false, false],       // shield c (3000)
  ['qc_radar_cover_ai.mjs', false, false], // radar cover AI (3000)
  ['qc_dragon_lock.mjs', false, false],    // dragon lock (3000)
  ['qc_salvage.js', false, true],          // salvage (3000, headed)
  ['qc_diag.mjs', false, false]            // diag (3000)
];

const toRun = SUITE.filter(([s]) => !only || only.includes(s));
for (const [script, need5199, needX, needNet] of toRun) {
  if (results[script]?.done) { console.log(`SKIP ${script} (already ${results[script].status})`); continue; }
  console.log(`\n===== RUN ${script} =====`);
  // headed probes need an X server; start one and pass DISPLAY
  let xv = null;
  if (needX) {
    xv = spawn('Xvfb', [':99', '-screen', '0', '1280x720x24'], { stdio: 'ignore' });
    await new Promise(r => setTimeout(r, 1200));
  }
  const ENV = needX ? { ...process.env, DISPLAY: ':99' } : process.env;
  // Colyseus server for multiplayer-room probes
  const net = needNet ? spawn('node', ['index.js'], { cwd: path.join(root, 'server'), stdio: 'ignore' }) : null;
  if (net) await new Promise(r => setTimeout(r, 2500));
  // start servers fresh for every probe (sandbox kills them between calls)
  const servers = [];
  const vite = (port) => spawn('npx', ['vite', '--port', String(port), '--strictPort'], { cwd: root, stdio: 'ignore', detached: false });
  servers.push(vite(3000));
  if (need5199) servers.push(vite(5199));
  // wait for the needed ports
  const waitPort = async (port, ms) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      try { await fetch(`http://localhost:${port}/`); return true; } catch { await new Promise(r => setTimeout(r, 1000)); }
    }
    return false;
  };
  const up3 = await waitPort(3000, 60000);
  if (!up3) { console.log('SERVER FAILED 3000'); results[script] = { done: true, status: 'server-fail' }; fs.writeFileSync(RES, JSON.stringify(results, null, 1)); servers.forEach(s => s.kill()); continue; }
  if (need5199) await waitPort(5199, 60000);
  const t0 = Date.now();
  const status = await new Promise((resolve) => {
    const pr = spawn('node', [path.join(root, 'scripts', script)], { cwd: root, env: ENV });
    let out = '';
    pr.stdout.on('data', (d) => { out += d; process.stdout.write(d); });
    pr.stderr.on('data', (d) => { out += d; process.stdout.write(d); });
    const to = setTimeout(() => { pr.kill('SIGKILL'); resolve(`timeout(${T / 1000}s)`); }, T);
    pr.on('exit', (code) => { clearTimeout(to); resolve(code === 0 ? 'PASS' : 'FAIL(' + code + ')'); });
  });
  results[script] = { done: true, status, ms: Date.now() - t0 };
  fs.writeFileSync(RES, JSON.stringify(results, null, 1));
  console.log(`\n>>> ${script}: ${status} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  servers.forEach(s => s.kill('SIGKILL'));
  if (xv) xv.kill('SIGKILL');
  if (net) net.kill('SIGKILL');
  await new Promise(r => setTimeout(r, 800));
}
const done = Object.entries(results);
const pass = done.filter(([, v]) => v.status === 'PASS').length;
console.log(`\n===== SUITE STATE: ${pass}/${done.length} PASS =====`);
for (const [k, v] of done) console.log(`  ${v.status.padEnd(14)} ${k} (${(v.ms / 1000).toFixed(0)}s)`);
