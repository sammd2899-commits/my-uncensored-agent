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
  ownerId?: string;
  rawMessageId?: string;
  dataUrl: string;
  createdAt: number;
}

const memoryImageCache = new Map<string, string>();
let dbPromise: Promise<IDBDatabase | null> | null = null;
let activeImageUserId: string | null = null;
let imageStoreSupabaseMode = false;

export function setImageStoreSupabaseMode(enabled: boolean): void {
  imageStoreSupabaseMode = enabled;
}

export function setActiveImageStoreUserId(userId: string | null): void {
  const cleaned = typeof userId === 'string' ? userId.trim() : '';
  const next = cleaned || null;
  if (next !== activeImageUserId) {
    memoryImageCache.clear();
  }
  activeImageUserId = next;
}

export function clearImageMemoryCache(): void {
  memoryImageCache.clear();
}

export function getScopedImageKey(messageId: string, userId?: string | null): string | null {
  if (!messageId) return null;
  const resolved = userId === undefined ? activeImageUserId : userId?.trim() || null;
  if (resolved) return `${resolved}:${messageId}`;
  if (imageStoreSupabaseMode) return null;
  return `local:${messageId}`;
}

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

export function getCachedGeneratedImage(messageId: string, userId?: string | null): string | null {
  const scopedKey = getScopedImageKey(messageId, userId);
  if (!scopedKey) return null;
  return memoryImageCache.get(scopedKey) ?? null;
}

export async function saveGeneratedImage(
  messageId: string,
  dataUrl: string,
  userId?: string | null
): Promise<void> {
  if (!messageId || !dataUrl) return;
  const scopedKey = getScopedImageKey(messageId, userId);
  if (!scopedKey) return;
  const ownerId =
    (userId === undefined ? activeImageUserId : userId?.trim() || null) ?? 'local';
  memoryImageCache.set(scopedKey, dataUrl);

  const db = await openImageDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record: StoredImageRecord = {
        messageId: scopedKey,
        ownerId,
        rawMessageId: messageId,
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

export async function getGeneratedImage(
  messageId: string,
  userId?: string | null
): Promise<string | null> {
  if (!messageId) return null;
  const scopedKey = getScopedImageKey(messageId, userId);
  if (!scopedKey) return null;
  const cached = memoryImageCache.get(scopedKey);
  if (cached) return cached;

  const db = await openImageDb();
  if (!db) return null;

  return new Promise<string | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(scopedKey);
      req.onsuccess = () => {
        const rec = req.result as StoredImageRecord | undefined;
        if (rec?.dataUrl) {
          memoryImageCache.set(scopedKey, rec.dataUrl);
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

export async function deleteGeneratedImage(
  messageId: string,
  userId?: string | null
): Promise<void> {
  if (!messageId) return;
  const scopedKey = getScopedImageKey(messageId, userId);
  if (!scopedKey) return;
  memoryImageCache.delete(scopedKey);

  const db = await openImageDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(scopedKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Deletes cached generated images for the departing user (plus any legacy
 * un-namespaced entries without an `ownerId`). When `userId` is omitted,
 * wipes the entire generated image store cleanly.
 */
export async function clearUserGeneratedImages(userId?: string | null): Promise<void> {
  memoryImageCache.clear();

  const db = await openImageDb();
  if (!db) return;

  const targetOwner = typeof userId === 'string' ? userId.trim() : '';

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      if (!targetOwner) {
        store.clear();
      } else {
        const req = store.openCursor();
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) return;
          const rec = cursor.value as StoredImageRecord | undefined;
          const key = String(cursor.key || '');
          const belongsToTarget =
            rec?.ownerId === targetOwner || key.startsWith(`${targetOwner}:`);
          const isLegacyUnscoped = !rec?.ownerId && !key.includes(':');
          if (belongsToTarget || isLegacyUnscoped) {
            cursor.delete();
          }
          cursor.continue();
        };
      }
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
