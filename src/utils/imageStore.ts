/**
 * Local IndexedDB store for generated images, keyed by `message.id`.
 * Keeps huge base64 PNG blobs strictly on-device so Supabase Free Tier
 * (`messages.content`) and `localStorage` (5 MB limit) never bloat.
 */

const DB_NAME = 'lumina_images_v1';
const DB_VERSION = 1;
const STORE_NAME = 'generated_images';

interface StoredImageRecord {
  messageId: string;
  dataUrl: string;
  createdAt: number;
}

const memoryImageCache = new Map<string, string>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openImageDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'messageId' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

export function getCachedGeneratedImage(messageId: string): string | null {
  return memoryImageCache.get(messageId) ?? null;
}

export async function saveGeneratedImage(messageId: string, dataUrl: string): Promise<void> {
  if (!messageId || !dataUrl) return;
  memoryImageCache.set(messageId, dataUrl);

  const db = await openImageDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record: StoredImageRecord = {
        messageId,
        dataUrl,
        createdAt: Date.now(),
      };
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getGeneratedImage(messageId: string): Promise<string | null> {
  if (!messageId) return null;
  const cached = memoryImageCache.get(messageId);
  if (cached) return cached;

  const db = await openImageDb();
  if (!db) return null;

  return new Promise<string | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(messageId);
      req.onsuccess = () => {
        const rec = req.result as StoredImageRecord | undefined;
        if (rec?.dataUrl) {
          memoryImageCache.set(messageId, rec.dataUrl);
          resolve(rec.dataUrl);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function deleteGeneratedImage(messageId: string): Promise<void> {
  if (!messageId) return;
  memoryImageCache.delete(messageId);

  const db = await openImageDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(messageId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

const IMAGE_MARKER_PREFIX = '[Generated image:';

export function formatGeneratedImageMarker(prompt: string): string {
  const clean = prompt.replace(/\s+/g, ' ').trim();
  const clipped = clean.length > 240 ? `${clean.slice(0, 237)}...` : clean;
  return `${IMAGE_MARKER_PREFIX} ${clipped || 'Untitled prompt'}]`;
}

export function parseGeneratedImageMarker(content: string): string | null {
  const trimmed = (content || '').trim();
  if (!trimmed.startsWith(IMAGE_MARKER_PREFIX) || !trimmed.endsWith(']')) {
    return null;
  }
  const inner = trimmed.slice(IMAGE_MARKER_PREFIX.length, -1).trim();
  return inner || 'Generated image';
}
