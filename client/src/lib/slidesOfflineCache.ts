// Teaching Slides, Slice 5b: an IndexedDB copy of each saved deck the teacher opens, so a deck still opens and presents
// if the network drops mid-lesson (docs/features/teaching-slides/README.md §8.6, D24). A deliberate, narrow cache of the
// teacher's own content; the service worker's API policy stays NetworkOnly. Keys carry the user id, so one teacher's copy
// is never shown to another on a shared browser, and logout or a server-ended session deletes them all (G10).
//
// IndexedDB can be missing, blocked or throwing (private mode, storage pressure, §9.4). Every function here resolves and
// never rejects: a failed read is "no copy", a failed write or delete is silently skipped, and presenting falls back to
// online-only.
import type { LibraryResource } from '../types';

const DB_NAME = 'sarastech-slides';
const STORE = 'decks';
const DB_VERSION = 1;

export interface DeckCopy {
  resource: LibraryResource;
  savedAt: number;
}

export function deckCopyKey(userId: string, resourceId: string): string {
  return `${userId}:${resourceId}`;
}

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    // A 'blocked' open has already resolved null but can still succeed later; that late connection is closed, not leaked.
    let settled = false;
    const settle = (db: IDBDatabase | null) => {
      if (settled) {
        try { db?.close(); } catch { /* already closed */ }
        return;
      }
      settled = true;
      resolve(db);
    };
    try {
      if (typeof indexedDB === 'undefined' || !indexedDB) {
        settle(null);
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => settle(req.result);
      req.onerror = () => settle(null);
      req.onblocked = () => settle(null);
    } catch {
      settle(null);
    }
  });
}

// Runs one request in its own transaction and closes the connection afterwards. Resolves `fallback` on any failure.
async function run<T>(
  mode: IDBTransactionMode,
  fallback: T,
  makeRequest: (store: IDBObjectStore) => IDBRequest,
): Promise<T> {
  const db = await openDb();
  if (!db) return fallback;
  return new Promise<T>((resolve) => {
    const done = (value: T) => {
      try { db.close(); } catch { /* already closed */ }
      resolve(value);
    };
    try {
      const tx = db.transaction(STORE, mode);
      const req = makeRequest(tx.objectStore(STORE));
      let result: T = fallback;
      req.onsuccess = () => { result = (req.result as T) ?? fallback; };
      tx.oncomplete = () => done(result);
      tx.onerror = () => done(fallback);
      tx.onabort = () => done(fallback);
    } catch {
      done(fallback);
    }
  });
}

export async function saveDeckCopy(userId: string, resource: LibraryResource): Promise<void> {
  const copy: DeckCopy = { resource, savedAt: Date.now() };
  await run('readwrite', undefined, (store) => store.put(copy, deckCopyKey(userId, resource.id)));
}

export async function getDeckCopy(userId: string, resourceId: string): Promise<LibraryResource | null> {
  const copy = await run<DeckCopy | null>('readonly', null, (store) => store.get(deckCopyKey(userId, resourceId)));
  return copy && typeof copy === 'object' && copy.resource ? copy.resource : null;
}

export async function removeDeckCopy(userId: string, resourceId: string): Promise<void> {
  await run('readwrite', undefined, (store) => store.delete(deckCopyKey(userId, resourceId)));
}

// Deletes the whole database rather than opening it: it runs on every server-ended session, which includes every
// signed-out page load, and opening would create an empty database for visitors who never had one. A delete of a missing
// database is a no-op. A 'blocked' delete (another tab mid-operation) still completes once that connection closes, and
// later opens wait behind it, so it resolves at once.
export function clearDeckCopies(): Promise<void> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined' || !indexedDB) {
        resolve();
        return;
      }
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}
