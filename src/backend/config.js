/**
 * Firebase project configuration for 3D WARZONE: OUTBREAK.
 * Web API keys in Firebase client configs are public identifiers
 * (security is enforced by Firestore security rules, not by the key).
 */
/**
 * Sign-in runs on OUR OWN host (vercel.json proxies /__/auth/* to firebaseapp.com).
 * With the default cross-site authDomain, Chrome's storage partitioning breaks the redirect
 * return for the installed home-screen app, so Google login came back as GUEST.
 * Escape hatch: open the site with ?fbauth=default once to go back to firebaseapp.com.
 */
const ownAuthHost = (() => {
  try {
    if (/[?&]fbauth=default/.test(location.search)) localStorage.setItem('wz.fbauth', 'default');
    if (/[?&]fbauth=own/.test(location.search)) localStorage.setItem('wz.fbauth', 'own');
    if (localStorage.getItem('wz.fbauth') === 'default') return false;
    if (/^(localhost|127\.|192\.168\.|10\.)/.test(location.hostname)) return false;
    // own host only where it is needed: the installed home-screen app (a normal browser tab works with the
    // standard Firebase address, which every Firebase project already has registered). ?fbauth=own forces it.
    // ...and only on a phone/tablet: a PC's installed app signs in through the pop-up fine with the standard address,
    // and our own host is only accepted by Google once its /__/auth/handler URL is listed in the Google Cloud OAuth
    // client (otherwise: "Error 400: redirect_uri_mismatch").
    const mobile = /android|iphone|ipad|ipod/i.test(navigator.userAgent || '');
    const standalone = !!(window.matchMedia?.('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone);
    return mobile && (standalone || localStorage.getItem('wz.fbauth') === 'own');
  } catch { return false; }
})();

export const firebaseConfig = {
  apiKey: "AIzaSyD_zn4inTBay3xqqna5bWYlAojIotUAZsE",
  authDomain: ownAuthHost ? location.host : "d-warzone.firebaseapp.com",
  projectId: "d-warzone",
  storageBucket: "d-warzone.firebasestorage.app",
  messagingSenderId: "161858458510",
  appId: "1:161858458510:web:cb752846d9886decdb0adf",
  measurementId: "G-P24VYQP6NB",
  /** Realtime Database (US region) — probed live at runtime. Used by the
   *  multiplayer fast lane (src/backend/rtdb.js) and global presence. */
  databaseURL: "https://d-warzone-default-rtdb.firebaseio.com"
};

/** Firestore room everyone joins by default (co-op lobby). */
export const DEFAULT_ROOM = 'sector-7';

/** Named export used by the RTDB layer (src/backend/rtdb.js). */
export const DATABASE_URL = firebaseConfig.databaseURL;
