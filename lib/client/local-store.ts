"use client";
// Minimal IndexedDB key-value store for drafts, pending sends and the catalog cache.
// Keys are always prefixed with `${uid}:${storeId}:` so data is isolated per user and store.
// No tokens, audio or customer details are stored here.
const DB_NAME = "bolocart";
const STORE = "kv";
let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("IndexedDB unavailable"));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const localStore = {
  async get<T>(key: string): Promise<T | undefined> {
    try {
      return (await run("readonly", (s) => s.get(key))) as T | undefined;
    } catch {
      return undefined;
    }
  },
  async set(key: string, value: unknown): Promise<boolean> {
    try {
      await run("readwrite", (s) => s.put(value, key));
      return true;
    } catch {
      return false;
    }
  },
  async del(key: string): Promise<void> {
    try {
      await run("readwrite", (s) => s.delete(key));
    } catch {
      /* ignore */
    }
  },
  async clearPrefix(prefix: string): Promise<void> {
    try {
      const keys = (await run("readonly", (s) => s.getAllKeys())) as IDBValidKey[];
      await Promise.all(keys.filter((k) => String(k).startsWith(prefix)).map((k) => run("readwrite", (s) => s.delete(k))));
    } catch {
      /* ignore */
    }
  },
};
