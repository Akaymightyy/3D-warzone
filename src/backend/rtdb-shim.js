/**
 * DEV/TEST ONLY — in-memory Realtime Database shim with the exact
 * firebase/database module surface rtdb.js touches (getDatabase, ref, get,
 * set, update, remove, push, runTransaction, onValue, off, onDisconnect).
 *
 * Activated by ?mpmock=1 (see rtdb.js). State lives in a plain tree and is
 * mirrored across same-origin tabs over a BroadcastChannel, so TWO BROWSER
 * TABS can play a real co-op match without publishing rules: create/join/
 * list/chat/state-sync all run through the same mp.js code path production
 * uses against the real RTDB. Security rules are NOT enforced here.
 */
const CH = 'wz-rtdb-shim';

let _active = null;      // the single shim db per tab
let _tabId = 't' + Math.random().toString(36).slice(2, 8);
let pushCounter = 0;

const segs = (path) => path.split('/').filter(Boolean);

function getIn(tree, p) {
  let n = tree;
  for (const s of p) {
    if (n == null || typeof n !== 'object') return null;
    n = n[s];
  }
  return n === undefined ? null : n;
}

function setIn(tree, p, val) {
  if (!p.length) return;
  let n = tree;
  for (let i = 0; i < p.length - 1; i++) {
    if (typeof n[p[i]] !== 'object' || n[p[i]] === null) n[p[i]] = {};
    n = n[p[i]];
  }
  const leaf = p[p.length - 1];
  if (val === null) delete n[leaf];
  else n[leaf] = val;
}

function delIn(tree, p) {
  if (!p.length) return;
  let n = tree;
  for (let i = 0; i < p.length - 1; i++) {
    n = n?.[p[i]];
    if (n == null || typeof n !== 'object') return;
  }
  delete n[p[p.length - 1]];
}

const isRelated = (a, b) => a === b || a.startsWith(b + '/') || b.startsWith(a + '/');

function deepMerge(dst, src) {
  for (const [k, v] of Object.entries(src || {})) {
    if (v && typeof v === 'object') {
      if (typeof dst[k] !== 'object' || dst[k] === null) dst[k] = {};
      deepMerge(dst[k], v);
    } else dst[k] = v;
  }
}

/** Create (or return) the shim database and make it the module's active one. */
export function getDatabase(_app, _url) {
  if (_active) return _active;

  const db = {
    tree: {},
    listeners: [],
    disconns: [],
    snapAt(path) {
      const v = getIn(db.tree, segs(path));
      return { val: () => v };
    },
    apply(op, notify = true) {
      const p = segs(op.path);
      if (op.type === 'set') setIn(db.tree, p, op.val);
      else if (op.type === 'update') {
        for (const [k, v] of Object.entries(op.val || {})) {
          setIn(db.tree, segs(`${op.path}/${k}`), v);
        }
      } else if (op.type === 'remove') delIn(db.tree, p);
      else if (op.type === 'push') setIn(db.tree, segs(`${op.path}/${op.key}`), op.val);
      else if (op.type === 'tx') setIn(db.tree, p, op.val);
      if (notify) {
        for (const l of [...db.listeners]) {
          if (isRelated(l.path, op.path)) {
            try { l.fire(); } catch (err) { console.warn('[shim] listener', err); }
          }
        }
      }
    }
  };

  const ch = new BroadcastChannel(CH);
  ch.onmessage = (e) => {
    const op = e.data;
    if (op?.from === _tabId) return;
    if (op?.type === 'sync-req') {
      ch.postMessage({ type: 'sync-full', tree: db.tree, from: _tabId });
      return;
    }
    if (op?.type === 'sync-full') {
      if (!Object.keys(db.tree).length) deepMerge(db.tree, op.tree || {});
      for (const l of [...db.listeners]) l.fire();
      return;
    }
    if (op?.path !== undefined) db.apply(op, true);
  };

  // late joiner: ask the other tabs for their tree
  ch.postMessage({ type: 'sync-req', from: _tabId });

  // tab close = the disconnect: fire registered onDisconnect cleanups
  const bye = () => {
    for (const d of db.disconns.splice(0)) {
      db.apply({ type: 'remove', path: d, from: _tabId });
      ch.postMessage({ type: 'remove', path: d, from: _tabId });
    }
  };
  addEventListener('pagehide', bye);
  addEventListener('beforeunload', bye);

  _active = db;
  return db;
}

/* ---- module-level API: mirrors firebase/database's function surface ---- */

export function ref(_db, path) {
  return { _db: _db || _active, _path: path || '/' };
}

export function get(r) {
  return Promise.resolve(r._db.snapAt(r._path));
}

export function set(r, val) {
  r._db.apply({ type: 'set', path: r._path, val: val === undefined ? null : val }, true);
  broadcast(r._db, { type: 'set', path: r._path, val });
  return Promise.resolve();
}

export function update(r, patch) {
  r._db.apply({ type: 'update', path: r._path, val: patch }, true);
  broadcast(r._db, { type: 'update', path: r._path, val: patch });
  return Promise.resolve();
}

export function remove(r) {
  r._db.apply({ type: 'remove', path: r._path }, true);
  broadcast(r._db, { type: 'remove', path: r._path });
  return Promise.resolve();
}

export function push(r, val) {
  const key = '-m' + Date.now().toString(36) + (pushCounter++).toString(36);
  r._db.apply({ type: 'push', path: r._path, key, val }, true);
  broadcast(r._db, { type: 'push', path: r._path, key, val });
  return Promise.resolve({ key });
}

export function runTransaction(r, fn) {
  const cur = getIn(r._db.tree, segs(r._path));
  const out = fn(cur === undefined ? null : cur);
  if (out === undefined) return Promise.resolve({ snapshot: r._db.snapAt(r._path) });
  r._db.apply({ type: 'tx', path: r._path, val: out }, true);
  broadcast(r._db, { type: 'tx', path: r._path, val: out });
  return Promise.resolve({ snapshot: { val: () => out } });
}

export function onValue(r, cb, errCb) {
  const l = { path: r._path, fire: () => cb(r._db.snapAt(r._path)) };
  r._db.listeners.push(l);
  l.fire();
  return function unsubscribe() {
    const i = r._db.listeners.indexOf(l);
    if (i >= 0) r._db.listeners.splice(i, 1);
  };
}

export function off(un) { try { un?.(); } catch { /* stale */ } }

export function onDisconnect(r) {
  return {
    remove: () => { r._db.disconns.push(r._path); },
    set: () => { r._db.disconns.push(r._path); },
    cancel: () => {}
  };
}

function broadcast(db, op) {
  try {
    if (!db._ch) db._ch = new BroadcastChannel(CH);
    db._ch.postMessage({ ...op, from: _tabId });
  } catch { /* channel closed */ }
}
