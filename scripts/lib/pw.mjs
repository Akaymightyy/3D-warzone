/**
 * Portable Playwright resolver for the QC probes.
 *
 * The probes used to import playwright from a hard-coded sandbox path
 * (/home/z/.npm-global/lib/node_modules/playwright/index.js), which broke on
 * any other machine. ESM imports ignore NODE_PATH, so a bare
 * `import 'playwright'` only works when the package is resolvable from this
 * project. This helper walks the standard lookup order and imports the first
 * copy it finds:
 *
 *   1. local node_modules (npm i -D playwright)   — repo-local install
 *   2. the npm global root (npm root -g)          — sandbox / CI global install
 *
 * Both import styles the probes use are re-exported:
 *   import pw from './lib/pw.mjs';          // default export, full module
 *   import { chromium } from './lib/pw.mjs'; // named, like `from 'playwright'`
 */
import { existsSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { execSync } from 'child_process';

const here = dirname(fileURLToPath(import.meta.url));

function firstExisting(candidates) {
  for (const c of candidates) {
    try { if (existsSync(c)) return c; } catch { /* ignore */ }
  }
  return null;
}

function resolvePlaywright() {
  const candidates = [];
  // 1. walk up from this file: project-local node_modules
  let dir = here;
  for (let i = 0; i < 6; i++) {
    candidates.push(join(dir, 'node_modules', 'playwright', 'index.js'));
    dir = dirname(dir);
  }
  // 2. npm global root (sandbox keeps playwright installed globally)
  try {
    const root = execSync('npm root -g', { encoding: 'utf8', timeout: 10000 }).trim();
    if (root) candidates.push(join(root, 'playwright', 'index.js'));
  } catch { /* npm missing: local lookup is all we have */ }

  const hit = firstExisting(candidates);
  if (!hit) {
    throw new Error(
      'playwright not found for the QC probes.\n' +
      'Install it locally:  npm i -D playwright && npx playwright install chromium\n' +
      'or globally:         npm i -g playwright && playwright install chromium'
    );
  }
  return hit;
}

const mod = await import(resolvePlaywright());
const pw = mod.default ?? mod;
export default pw;
export const chromium = pw.chromium;
export const firefox = pw.firefox;
export const webkit = pw.webkit;
