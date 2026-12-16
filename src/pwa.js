/** Installable app: service worker + INSTALL button on the main menu. */
let prompt = null;

export function setupPWA() {
  const installed = window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches
    || navigator.standalone;
  const host = document.querySelector('.mm-right');
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);

  if (host && !installed) {
    const btn = document.createElement('button');
    btn.className = 'mm-install';
    btn.textContent = 'INSTALL APP';
    btn.hidden = !(prompt || ios);
    host.appendChild(btn);
    btn.addEventListener('click', async () => {
      if (!prompt) { btn.textContent = 'TAP SHARE, THEN “ADD TO HOME SCREEN”'; return; }
      prompt.prompt();
      await prompt.userChoice;
      prompt = null;
      btn.hidden = true;
    });
    window.addEventListener('wz-installable', () => { btn.hidden = false; });
    window.addEventListener('appinstalled', () => { btn.hidden = true; });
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
