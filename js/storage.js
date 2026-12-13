// Local persistence for "remember last session" (IndexedDB, never leaves the device).
// Images are stored as ArrayBuffer + type: more reliable than Blob in Safari.

const DB_NAME = 'photo-tracer';
const DB_VERSION = 1;
const STORE = 'kv';
const KEY_IMAGE = 'ref-image';
const KEY_STATE = 'ref-state';

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB blocked'));
  });
  dbPromise.catch(() => {
    dbPromise = null; // allow a retry later (e.g. private mode quirks)
  });
  return dbPromise;
}

async function run(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function saveImage(blob) {
  const buffer = await blob.arrayBuffer();
  await run('readwrite', (store) => store.put({ type: blob.type, buffer }, KEY_IMAGE));
}

export function saveState(state) {
  return run('readwrite', (store) => store.put(state, KEY_STATE));
}

/** @returns {Promise<{ blob: Blob, state: object|undefined } | null>} */
export async function loadSession() {
  const [image, state] = await Promise.all([
    run('readonly', (store) => store.get(KEY_IMAGE)),
    run('readonly', (store) => store.get(KEY_STATE)),
  ]);
  if (!image?.buffer) return null;
  return { blob: new Blob([image.buffer], { type: image.type || 'image/jpeg' }), state };
}

export function clearSession() {
  return run('readwrite', (store) => {
    store.delete(KEY_IMAGE);
    store.delete(KEY_STATE);
  });
}
