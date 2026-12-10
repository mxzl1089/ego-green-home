/* 相册的存储层，只做读写，不掺 UI。
   三级分开存，为的是别把 1.7MB 的原图塞进 27px 的缩略图里：
     thumbs  长边 512 的 WebP，轮播和网页注入用它
     views   长边 2560 的 WebP，展开看大图用它
     images  旧版原图，只在迁移时读一次，迁完清空
   background.js 里的 service worker 不能 import，那边有一份同样的库名和版本。 */

import { STORAGE_KEYS } from "./config.js";
import { write } from "./store.js";

export const DB_NAME = "qingya-album";
export const DB_VERSION = 3;
export const STORE = { kv: "kv", thumb: "thumbs", view: "views", legacy: "images" };
export const MANIFEST_KEY = "manifest";

let dbPromise = null;

export function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const conn = req.result;
      for (const name of Object.values(STORE)) {
        if (!conn.objectStoreNames.contains(name)) conn.createObjectStore(name);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const db = () => (dbPromise ||= openDb());

export function dbGet(store, key) {
  return db().then((conn) => new Promise((resolve, reject) => {
    const req = conn.transaction(store, "readonly").objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

export function dbWrite(store, fn) {
  return db().then((conn) => new Promise((resolve, reject) => {
    const tx = conn.transaction(store, "readwrite");
    fn(tx.objectStore(store));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

/* 两个图片仓库各占多少：用 cursor 逐个累加 Blob.size。
   不能用 getAll —— 那会把整个相册的 Blob 一次性读进内存，
   几千张时开个设置面板就能把标签页撑爆。cursor 只碰元数据，内存恒定。 */
export async function albumUsage() {
  const conn = await db();
  const sum = (store) => new Promise((resolve) => {
    let count = 0;
    let bytes = 0;
    const tx = conn.transaction(store, "readonly");
    const req = tx.objectStore(store).openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) {
        resolve({ count, bytes });
        return;
      }
      count += 1;
      bytes += cursor.value?.size || 0;
      cursor.continue();
    };
    tx.onerror = () => resolve({ count: 0, bytes: 0 });
  });
  const [thumb, view, legacy] = await Promise.all([sum(STORE.thumb), sum(STORE.view), sum(STORE.legacy)]);
  return {
    count: Math.max(thumb.count, view.count),
    thumb: thumb.bytes,
    view: view.bytes,
    legacy: legacy.bytes,
    total: thumb.bytes + view.bytes + legacy.bytes,
  };
}

/* 清空相册：图片、缩略图、清单一起清，设置（大小/速度/开关）不动 */
export async function clearAlbum() {
  await Promise.all(Object.values(STORE).map((store) => dbWrite(store, (s) => s.clear())));
}

/* 数据变了就打个戳。已经打开的网页标签页里的注入层把清单和图片缓存留在内存里，
   只有它能叫醒它们重拉 —— IndexedDB 的变化不会跨标签页通知。 */
export function markAlbumChanged() {
  return write(STORAGE_KEYS.albumRev, Date.now());
}
