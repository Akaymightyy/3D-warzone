import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

/** models that are in the repo but not used by the game yet: don't make phones download them for offline play */
const NOT_IN_USE_YET = [
  // NOTE: models/vehicles/ (apache, hmmwv, mlrs) and every operator skin ARE
  // used now — ironcast spawns the convoy, operators/soldiers use the skins —
  // so they are precached for offline play on purpose.
];

/** write dist/sw.js with a hash of every built file */
const serviceWorker = () => ({
  name: 'service-worker',
  apply: 'build',
  closeBundle() {
    const files = {};
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (name !== 'sw.js' && !NOT_IN_USE_YET.some((x) => path.replaceAll('\\', '/').includes(x))) {
          files['/' + relative('dist', path).replaceAll('\\', '/')] =
            createHash('sha1').update(readFileSync(path)).digest('hex').slice(0, 10);
        }
      }
    };
    walk('dist');
    writeFileSync('dist/sw.js',
      readFileSync('sw.template.js', 'utf8').replace('__FILES__', JSON.stringify(files)));
  }
});

export default defineConfig({
  base: './',
  plugins: [serviceWorker()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    allowedHosts: true
  },
  build: {
    chunkSizeWarningLimit: 1200,
    assetsInlineLimit: 0,
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        admin: fileURLToPath(new URL('./admin.html', import.meta.url)),
        viewer: fileURLToPath(new URL('./viewer.html', import.meta.url))
      }
    }
  }
});
