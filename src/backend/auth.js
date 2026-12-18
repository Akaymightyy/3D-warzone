/**
 * Account layer — Google, Email/Password and Phone (SMS) sign-in on top of
 * the frictionless anonymous guest. A guest that signs in is LINKED to the
 * new credential when possible (progress carries into the account); when the
 * credential already exists elsewhere we simply sign in and let the cloud
 * profile merge handle the rest.
 *
 * All public methods resolve { ok:true } or { ok:false, error:<friendly> } —
 * the UI never needs to parse raw Firebase codes.
 */
import { state, getAuth } from './index.js';

const authMod = () => window.__authMod;

/** The Google credential hidden inside an 'already in use' error (modular SDK keeps it here, not on err.credential). */
const googleCred = (err) => {
  try { return authMod().GoogleAuthProvider.credentialFromError(err) || err?.credential || null; }
  catch { return err?.credential || null; }
};

let accListeners = new Set();
let accountsInited = false;
let reAnon = false;            // re-anonymous sign-in in flight (sign-out race)
let redirectNote = '';
export function takeAuthNote() { const n = redirectNote; redirectNote = ''; return n; }
let anonDisabled = false;      // console flag: anonymous provider is off
let phoneVerifier = null;
let confirmation = null;       // pending phone confirmationResult

let current = { signedIn: false, isGuest: true, name: '', email: '', phone: '', provider: 'guest', uid: null };

const FRIENDLY = {
  'auth/operation-not-allowed': 'That sign-in method is off in the Firebase console — see BACKEND_SETUP.md, step 2',
  'auth/admin-restricted-operation': 'That sign-in method is off in the Firebase console — see BACKEND_SETUP.md, step 2',
  'auth/configuration-not-found': 'Firebase Auth is not configured yet — see BACKEND_SETUP.md',
  'auth/unauthorized-domain': 'This site is not authorised for sign-in — add its domain under Authentication → Settings → Authorized domains',
  'auth/popup-blocked': 'The sign-in window was blocked — allow popups and retry',
  'auth/popup-closed-by-user': 'Sign-in window closed',
  'auth/cancelled-popup-request': 'Sign-in window closed',
  'auth/invalid-credential': 'Wrong email or password',
  'auth/wrong-password': 'Wrong email or password',
  'auth/user-not-found': 'No account with that email — use CREATE ACCOUNT first',
  'auth/email-already-in-use': 'That email already has an account — SIGN IN instead',
  'auth/weak-password': 'Password too weak — use at least 6 characters',
  'auth/invalid-email': 'That email address looks wrong',
  'auth/missing-password': 'Enter your password',
  'auth/too-many-requests': 'Too many attempts — wait a few minutes and retry',
  'auth/network-request-failed': 'Network problem — check your connection',
  'auth/user-disabled': 'That account has been disabled',
  'auth/account-exists-with-different-credential': 'That email is linked to another sign-in method — use that one',
  'auth/invalid-phone-number': 'Use the full number with country code, e.g. +2348012345678',
  'auth/missing-phone-number': 'Enter your phone number',
  'auth/missing-verification-code': 'Enter the SMS code',
  'auth/invalid-verification-code': 'Wrong code — check the SMS',
  'auth/code-expired': 'Code expired — send a new one',
  'auth/too-short-code': 'That code looks too short',
  'auth/quota-exceeded': 'SMS quota used up for today — try again tomorrow',
  'auth/captcha-check-failed': 'Verification check failed — try again',
  'auth/billing-not-enabled': 'Phone sign-in needs billing (Blaze) enabled on the Firebase project',
  'auth/local-only': 'Backend not ready yet — give it a second and retry'
};

const friendly = (err) => FRIENDLY[err?.code]
  || `Sign-in failed (${err?.code || err?.message || 'unknown error'})`;

/** Current account snapshot for the UI. */
export function currentAccount() { return { ...current }; }

/** Subscribe to identity changes (guest↔account, sign-in, sign-out). */
export function onAccount(cb) { accListeners.add(cb); cb({ ...current }); }

function emit(user) {
  if (!user) {
    current = { signedIn: false, isGuest: true, name: '', email: '', phone: '', provider: 'guest', uid: null };
  } else {
    const pid = user.isAnonymous ? 'guest' : (user.providerData?.[0]?.providerId || 'guest');
    current = {
      signedIn: true, isGuest: !!user.isAnonymous,
      name: user.displayName || '', email: user.email || '',
      phone: user.phoneNumber || '', provider: pid, uid: user.uid
    };
    state.uid = user.uid;
    state.anonymousAuth = !!user.isAnonymous;
  }
  for (const cb of accListeners) cb({ ...current });
}

function authReady() {
  const auth = getAuth();
  if (!auth) {
    throw Object.assign(new Error('backend not ready'),
      { code: 'auth/local-only' });
  }
  return auth;
}

/** Async wrapper: turn Firebase throws into { ok, error } results. */
async function attempt(label, fn) {
  try {
    await fn();
    // Linking a guest to Google/email keeps the same uid, so Firebase does NOT
    // fire onAuthStateChanged — refresh the snapshot ourselves.
    try {
      const u = getAuth()?.currentUser;
      if (u) { try { await u.reload(); } catch { /* offline */ } emit(getAuth().currentUser); }
    } catch { /* ignore */ }
    return { ok: true, label };
  }
  catch (err) {
    console.warn(`[auth] ${label}`, err?.code || err);
    return { ok: false, error: friendly(err), code: err?.code };
  }
}

/**
 * Register the identity watcher + catch redirect results. Safe to call once
 * after initBackend(); no-ops when the Firebase SDK never loaded (offline).
 */
export async function initAccounts() {
  const am = authMod();
  const auth = getAuth();
  if (!am || !auth || accountsInited) return { ...current };
  accountsInited = true;

  am.onAuthStateChanged(auth, async (user) => {
    if (user) { emit(user); return; }
    // no user: keep a guest identity so saves + co-op keep working
    if (reAnon || anonDisabled) { emit(null); return; }
    reAnon = true;
    try {
      await am.signInAnonymously(auth);
    } catch (err) {
      const code = err?.code || '';
      if (code.includes('operation-not-allowed') || code.includes('configuration-not-found') ||
          code.includes('service-not-enabled') || code.includes('admin-restricted-operation')) {
        anonDisabled = true;   // guests keep playing on a device id
        console.warn('[auth] anonymous provider disabled — guest mode uses a device id');
      } else {
        console.warn('[auth] guest re-sign-in failed', code);
      }
      emit(null);
    }
    reAnon = false;
  });

  // returning from a mobile full-page Google sign-in
  let pending = false;
  try { pending = sessionStorage.getItem('wz-auth-redirect') === '1'; sessionStorage.removeItem('wz-auth-redirect'); } catch { /* private mode */ }
  try {
    const res = await am.getRedirectResult(auth);
    if (pending && !res) {
      redirectNote = 'Sign-in did not finish: your browser blocked the return from Google. Use EMAIL / PASSWORD below, or open the game in Chrome (not inside another app).';
    }
  } catch (err) {
    console.warn('[auth] redirect result', err?.code || err);
    const cred = (err?.code === 'auth/credential-already-in-use' || err?.code === 'auth/email-already-in-use')
      ? googleCred(err) : null;
    if (cred) {
      try { await am.signInWithCredential(auth, cred); emit(auth.currentUser); }
      catch (e2) { if (pending) redirectNote = friendly(e2); }
    } else if (pending) redirectNote = friendly(err);
  }
  return { ...current };
}

/* ------------------------------------------------------- Google */
export async function signInGoogle() {
  return attempt('google', async () => {
    const am = authMod(); const auth = authReady();
    const provider = new am.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const user = auth.currentUser;

    if (user?.isAnonymous) {          // upgrade the guest in place
      try {
        await am.linkWithPopup(user, provider);
        return;
      } catch (err) {
        // this Google account already exists: sign in to it instead of linking
        if (err?.code === 'auth/credential-already-in-use' || err?.code === 'auth/email-already-in-use') {
          const cred = googleCred(err);
          if (cred) { await am.signInWithCredential(auth, cred); return; }
        }
        if (err?.code === 'auth/popup-blocked' ||
            err?.code === 'auth/operation-not-supported-in-this-environment') {
          try { sessionStorage.setItem('wz-auth-redirect', '1'); } catch { /* private mode */ }
          await am.linkWithRedirect(user, provider);
          return;
        }
        throw err;
      }
    }
    try {
      await am.signInWithPopup(auth, provider);
    } catch (err) {
      if (err?.code === 'auth/popup-blocked' ||
          err?.code === 'auth/operation-not-supported-in-this-environment') {
          try { sessionStorage.setItem('wz-auth-redirect', '1'); } catch { /* private mode */ }
        await am.signInWithRedirect(auth, provider);
      } else { throw err; }
    }
  });
}

/* ----------------------------------------------- Email / password */
export async function signInEmail(email, password) {
  return attempt('email-signin', async () => {
    const am = authMod();
    await am.signInWithEmailAndPassword(authReady(), email, password);
  });
}

export async function signUpEmail(email, password, name) {
  return attempt('email-signup', async () => {
    const am = authMod(); const auth = authReady();
    const user = auth.currentUser;
    if (user?.isAnonymous) {          // link: guest progress survives
      try {
        const r = await am.linkWithCredential(
          user, am.EmailAuthProvider.credential(email, password));
        if (name) await am.updateProfile(r.user, { displayName: name });
        return;
      } catch (err) {
        if (err?.code !== 'auth/email-already-in-use') throw err;
        // email exists elsewhere: sign in and let the cloud profile merge
      }
    }
    let cred;
    try {
      cred = await am.createUserWithEmailAndPassword(auth, email, password);
    } catch (err) {
      if (err?.code === 'auth/email-already-in-use') {
        cred = await am.signInWithEmailAndPassword(auth, email, password);
      } else { throw err; }
    }
    if (name) await am.updateProfile(cred.user, { displayName: name });
  });
}

export async function resetPassword(email) {
  return attempt('password-reset', async () => {
    const am = authMod();
    await am.sendPasswordResetEmail(authReady(), email);
  });
}

/* -------------------------------------------------- Phone (SMS) */
export async function startPhone(phoneE164) {
  const r = await attempt('phone-send', async () => {
    const am = authMod(); const auth = authReady();
    const RV = am.RecaptchaVerifier || am.ReCaptchaVerifier;
    if (!RV) throw Object.assign(new Error('no recaptcha'), { code: 'auth/local-only' });
    if (phoneVerifier) { try { phoneVerifier.clear(); } catch { /* stale */ } }
    phoneVerifier = new RV(auth, 'ac-recaptcha', { size: 'invisible' });
    const user = auth.currentUser;
    confirmation = user?.isAnonymous
      ? await am.linkWithPhoneNumber(user, phoneE164, phoneVerifier)
      : await am.signInWithPhoneNumber(auth, phoneE164, phoneVerifier);
  });
  return r;
}

export async function confirmPhone(code) {
  const r = await attempt('phone-confirm', async () => {
    if (!confirmation) throw Object.assign(
      new Error('no code requested'), { code: 'auth/missing-verification-code' });
    await confirmation.confirm(code);
    confirmation = null;
  });
  return r;
}

/* ------------------------------------------------------ Sign out */
/** Change the display name; also saved on the signed-in account (guests keep it on-device). */
export async function updateName(name) {
  const user = authReady()?.currentUser;
  if (!user || user.isAnonymous) return { ok: true, local: true };
  return attempt('update-name', async () => {
    await authMod().updateProfile(user, { displayName: name });
    emit(user);
  });
}

export async function signOutUser() {
  const r = await attempt('signout', async () => {
    const am = authMod();
    await am.signOut(authReady());
  });
  return r;
}
