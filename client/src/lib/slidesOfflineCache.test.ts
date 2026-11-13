// Slice 5b offline deck copy. jsdom has no IndexedDB and D24(d) rules out a fake-indexeddb dependency, so this covers the
// degrade paths (missing, throwing, failing IndexedDB) and the keying with a small hand-rolled stub. The real IndexedDB is
// checked by hand in the browser (README P3).
import { afterEach, describe, expect, test, vi } from 'vitest';
import { clearDeckCopies, deckCopyKey, getDeckCopy, removeDeckCopy, saveDeckCopy } from './slidesOfflineCache';
import type { LibraryResource } from '../types';

const DECK = {
  id: 'r1', type: 'slides', title: 'Photosynthesis', grade: 'Class 7', subject: 'Science', language: 'en',
  content: '', structured: '{}', createdAt: '2026-11-13T00:00:00.000Z', updatedAt: '2026-11-13T00:00:00.000Z',
} as LibraryResource;

// The smallest IndexedDB stand-in the module uses: open → transaction → put/get/delete/clear, with async callbacks like
// the real thing. `failTx` makes every transaction error instead of completing.
function installStub({ failTx = false } = {}) {
  const data = new Map<string, unknown>();
  const close = vi.fn();
  const later = (fn: () => void) => setTimeout(fn, 0);
  const db = {
    objectStoreNames: { contains: () => true },
    createObjectStore: vi.fn(),
    close,
    transaction: () => {
      const tx: Record<string, (() => void) | null> = { oncomplete: null, onerror: null, onabort: null };
      const request = (exec: () => unknown) => {
        const req: { result?: unknown; onsuccess: (() => void) | null } = { onsuccess: null };
        later(() => {
          if (failTx) { tx.onerror?.(); return; }
          req.result = exec();
          req.onsuccess?.();
          tx.oncomplete?.();
        });
        return req;
      };
      return Object.assign(tx, {
        objectStore: () => ({
          put: (value: unknown, key: string) => request(() => { data.set(key, value); return key; }),
          get: (key: string) => request(() => data.get(key)),
          delete: (key: string) => request(() => { data.delete(key); }),
          clear: () => request(() => { data.clear(); }),
        }),
      });
    },
  };
  const open = vi.fn(() => {
    const req: Record<string, unknown> = { result: db, onsuccess: null, onerror: null, onblocked: null, onupgradeneeded: null };
    later(() => (req.onsuccess as () => void)?.());
    return req;
  });
  const deleteDatabase = vi.fn(() => {
    const req: Record<string, unknown> = { onsuccess: null, onerror: null, onblocked: null };
    later(() => { data.clear(); (req.onsuccess as () => void)?.(); });
    return req;
  });
  vi.stubGlobal('indexedDB', { open, deleteDatabase });
  return { data, close, open, deleteDatabase };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('slidesOfflineCache', () => {
  test('keys carry the user id, so two teachers on one browser never share a copy', async () => {
    const { data, close } = installStub();
    await saveDeckCopy('u1', DECK);
    expect([...data.keys()]).toEqual([deckCopyKey('u1', 'r1')]);
    expect(await getDeckCopy('u1', 'r1')).toEqual(DECK);
    expect(await getDeckCopy('u2', 'r1')).toBeNull();
    // Each operation closes its connection.
    expect(close).toHaveBeenCalled();
  });

  test('remove deletes one copy; clear deletes every copy', async () => {
    const { data, deleteDatabase } = installStub();
    await saveDeckCopy('u1', DECK);
    await saveDeckCopy('u1', { ...DECK, id: 'r2' });
    await saveDeckCopy('u2', DECK);
    await removeDeckCopy('u1', 'r1');
    expect(await getDeckCopy('u1', 'r1')).toBeNull();
    expect(data.size).toBe(2);
    await clearDeckCopies();
    expect(deleteDatabase).toHaveBeenCalledWith('sarastech-slides');
    expect(data.size).toBe(0);
  });

  // Review #1: clear runs on every signed-out page load, so it must never open (and so create) the database.
  test('clear deletes the database without opening it', async () => {
    const { open, deleteDatabase } = installStub();
    await clearDeckCopies();
    expect(deleteDatabase).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
  });

  test('clear resolves when the delete errors, is blocked, or throws', async () => {
    for (const event of ['onerror', 'onblocked']) {
      vi.stubGlobal('indexedDB', {
        deleteDatabase: () => {
          const req: Record<string, unknown> = {};
          setTimeout(() => (req[event] as () => void)?.(), 0);
          return req;
        },
      });
      await expect(clearDeckCopies()).resolves.toBeUndefined();
    }
    vi.stubGlobal('indexedDB', { deleteDatabase: () => { throw new DOMException('denied', 'SecurityError'); } });
    await expect(clearDeckCopies()).resolves.toBeUndefined();
  });

  // Review #4: an open reported 'blocked' resolves as "no cache"; if it succeeds later, that connection is closed.
  test('an open that is blocked and then succeeds closes the late connection', async () => {
    const close = vi.fn();
    let req: Record<string, unknown> = {};
    vi.stubGlobal('indexedDB', {
      open: () => {
        req = { result: { close } };
        setTimeout(() => (req.onblocked as () => void)?.(), 0);
        return req;
      },
    });
    await expect(getDeckCopy('u1', 'r1')).resolves.toBeNull();
    (req.onsuccess as () => void)();
    expect(close).toHaveBeenCalledTimes(1);
  });

  test('with no IndexedDB (jsdom, very old browsers) every call resolves quietly', async () => {
    vi.stubGlobal('indexedDB', undefined);
    await expect(saveDeckCopy('u1', DECK)).resolves.toBeUndefined();
    await expect(getDeckCopy('u1', 'r1')).resolves.toBeNull();
    await expect(removeDeckCopy('u1', 'r1')).resolves.toBeUndefined();
    await expect(clearDeckCopies()).resolves.toBeUndefined();
  });

  test('an open() that throws (blocked storage) is treated as no cache', async () => {
    vi.stubGlobal('indexedDB', { open: () => { throw new DOMException('denied', 'SecurityError'); } });
    await expect(saveDeckCopy('u1', DECK)).resolves.toBeUndefined();
    await expect(getDeckCopy('u1', 'r1')).resolves.toBeNull();
    await expect(clearDeckCopies()).resolves.toBeUndefined();
  });

  test('an open() that errors or is blocked is treated as no cache', async () => {
    for (const event of ['onerror', 'onblocked']) {
      vi.stubGlobal('indexedDB', {
        open: () => {
          const req: Record<string, unknown> = {};
          setTimeout(() => (req[event] as () => void)?.(), 0);
          return req;
        },
      });
      await expect(getDeckCopy('u1', 'r1')).resolves.toBeNull();
      await expect(saveDeckCopy('u1', DECK)).resolves.toBeUndefined();
    }
  });

  test('a failing transaction (storage full) resolves instead of rejecting', async () => {
    installStub({ failTx: true });
    await expect(saveDeckCopy('u1', DECK)).resolves.toBeUndefined();
    await expect(getDeckCopy('u1', 'r1')).resolves.toBeNull();
    await expect(clearDeckCopies()).resolves.toBeUndefined();
  });

  test('a malformed stored value reads as no copy', async () => {
    const { data } = installStub();
    data.set(deckCopyKey('u1', 'r1'), 'not an object');
    await expect(getDeckCopy('u1', 'r1')).resolves.toBeNull();
  });
});
