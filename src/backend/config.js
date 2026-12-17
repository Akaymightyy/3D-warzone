/**
 * Firebase project configuration for 3D WARZONE: OUTBREAK.
 * Web API keys in Firebase client configs are public identifiers
 * (security is enforced by Firestore security rules, not by the key).
 */
export const firebaseConfig = {
  apiKey: "AIzaSyD_zn4inTBay3xqqna5bWYlAojIotUAZsE",
  authDomain: "d-warzone.firebaseapp.com",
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
