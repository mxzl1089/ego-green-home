/* 动态壁纸独立 IndexedDB 存储：与相册数据库彻底隔离。
   videos 存原始视频 Blob；posters 存首帧 WebP 垫底图；kv.manifest 存视频清单。 */

const DB_NAME = "qingya-wallpaper";
const DB_VERSION = 1;
const MANIFEST_KEY = "manifest";

const STORE = {
  videos: "videos",
  posters: "posters",
  kv: "kv",
};

let opening = null;

function openDb() {
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE.videos)) db.createObjectStore(STORE.videos);
        if (!db.objectStoreNames.contains(STORE.posters)) db.createObjectStore(STORE.posters);
        if (!db.objectStoreNames.contains(STORE.kv)) db.createObjectStore(STORE.kv);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        opening = null;
        reject(req.error);
      };
    });
  }
  return opening;
}

async function dbGet(storeName, key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(storeName, "readonly").objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbWrite(storeNames, run) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeNames, "readwrite");
    run(tx);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function listWallpapers() {
  try {
    const manifest = await dbGet(STORE.kv, MANIFEST_KEY);
    return Array.isArray(manifest?.items) ? manifest.items : [];
  } catch {
    return [];
  }
}

export async function addWallpaper(item, videoBlob, posterBlob) {
  const items = await listWallpapers();
  const next = items.filter((entry) => entry.id !== item.id);
  next.push(item);
  await dbWrite([STORE.videos, STORE.posters, STORE.kv], (tx) => {
    tx.objectStore(STORE.videos).put(videoBlob, item.id);
    if (posterBlob) tx.objectStore(STORE.posters).put(posterBlob, item.id);
    tx.objectStore(STORE.kv).put({ items: next, updatedAt: Date.now() }, MANIFEST_KEY);
  });
  return next;
}

export async function removeWallpaper(id) {
  const items = await listWallpapers();
  const next = items.filter((entry) => entry.id !== id);
  await dbWrite([STORE.videos, STORE.posters, STORE.kv], (tx) => {
    tx.objectStore(STORE.videos).delete(id);
    tx.objectStore(STORE.posters).delete(id);
    tx.objectStore(STORE.kv).put({ items: next, updatedAt: Date.now() }, MANIFEST_KEY);
  });
  return next;
}

export async function getWallpaperBlob(id) {
  return dbGet(STORE.videos, id).catch(() => null);
}

export async function getPosterBlob(id) {
  return dbGet(STORE.posters, id).catch(() => null);
}

export async function clearWallpapers() {
  await dbWrite([STORE.videos, STORE.posters, STORE.kv], (tx) => {
    tx.objectStore(STORE.videos).clear();
    tx.objectStore(STORE.posters).clear();
    tx.objectStore(STORE.kv).clear();
  });
}
