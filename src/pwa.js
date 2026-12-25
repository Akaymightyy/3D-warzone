/** Installable app: service worker + INSTALL button on the home screen (phone and PC). */
let prompt = null;

/** what to tell the player when the browser has not handed us its install dialog */
function installHelp() {
  const ua = navigator.userAgent;
  if (/iphone|ipad|ipod/i.test(ua)) return 'On iPhone / iPad: tap the Share button, then “Add to Home Screen”.';
  if (/firefox/i.test(ua)) return 'Firefox on PC cannot install web apps. Open this page in Chrome or Edge, then press INSTALL.';
  if (/safari/i.test(ua) && !/chrome|chromium|edg/i.test(ua)) return 'On Mac Safari: File menu, then “Add to Dock”.';
  if (/android/i.test(ua)) return 'Open the browser menu (⋮) and choose “Install app” or “Add to Home screen”.';
  return 'Click the install icon at the right end of the address bar (a small screen with a down arrow), or open the browser menu (⋮) and choose “Install 3D WARZONE”.';
}

function tip(text) {
  document.querySelector('.pwa-tip')?.remove();
  const d = document.createElement('div');
  d.className = 'pwa-tip pad-ignore';
  d.textContent = text;
  d.addEventListener('click', () => d.remove());
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 9000);
}

export function setupPWA() {
  const installed = window.matchMedia('(display-mode: fullscreen), (display-mode: standalone), (display-mode: window-controls-overlay)').matches
    || navigator.standalone;
  // the home screen root (.hm); the older layout had .mm-menu. The button floats bottom-right of it.
  const host = document.querySelector('.mm.hm') || document.querySelector('.mm-menu');
  const desktop = !/android|iphone|ipad|ipod/i.test(navigator.userAgent);

  if (host && !installed) {
    const btn = document.createElement('button');
    btn.className = 'hm-install';
    btn.type = 'button';
    btn.innerHTML = desktop ? '&#11015; INSTALL ON PC' : '&#11015; INSTALL';
    btn.title = 'Install 3D WARZONE as an app';
    host.appendChild(btn);
    btn.addEventListener('click', async () => {
      if (!prompt) { tip(installHelp()); return; }
      prompt.prompt();
      const choice = await prompt.userChoice.catch(() => null);
      prompt = null;
      if (choice?.outcome === 'accepted') btn.hidden = true;
    });
    window.addEventListener('appinstalled', () => { btn.hidden = true; prompt = null; });
  }

  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker.ready.then((reg) => {
      // skip the background download when the phone asks to save data
      if (!navigator.connection?.saveData) reg.active?.postMessage('save-offline');
    });
    navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('sw', err));
  }
}

// the browser can offer installation before the game finishes loading
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  prompt = e;
  window.dispatchEvent(new Event('wz-installable'));
});
