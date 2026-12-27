/* 新标签页转发：不再用 chrome_url_overrides 接管 NTP，
   改成监听"新建/更新到默认新标签页"的事件，把那个标签页导航到青芽。
   少一个接管标记，浏览器就不会在页面底部叠加归属提示条。

   为什么要重试：刚建出来的标签页有时候还没完成 NTP 的提交，
   第一次 tabs.update 会被忽略，必须过一会儿再看一眼。 */

const HOME = chrome.runtime.getURL("index.html");

/* 两种写法都认：chrome://newtab/ 与 chrome://new-tab-page/ */
const NEW_TAB = [/^chrome:\/\/newtab\/?([?#]|$)/i, /^chrome:\/\/new-tab-page\/?([?#]|$)/i];
const MAX_TRIES = 4;
const RETRY_DELAY = 450;

const isNewTab = (url) => Boolean(url) && NEW_TAB.some((pattern) => pattern.test(url));
const isNewTabTab = (tab) => isNewTab(tab?.pendingUrl || tab?.url || "");

const tries = new Map();

function goHome(tabId, url) {
  if (!tabId || !isNewTab(url)) return;
  const count = tries.get(tabId) || 0;
  if (count >= MAX_TRIES) return;
  tries.set(tabId, count + 1);

  chrome.tabs.update(tabId, { url: HOME }).catch(() => {
    /* 标签页已关闭或不允许导航时忽略 */
  });

  setTimeout(() => {
    chrome.tabs.get(tabId)
      .then((tab) => {
        if (isNewTabTab(tab)) goHome(tabId, "chrome://newtab/");
        else tries.delete(tabId);
      })
      .catch(() => tries.delete(tabId));
  }, RETRY_DELAY);
}

chrome.tabs.onCreated.addListener((tab) => {
  goHome(tab.id, tab.pendingUrl || tab.url);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  goHome(tabId, changeInfo.url || tab.pendingUrl || tab.url);
});

chrome.tabs.onRemoved.addListener((tabId) => tries.delete(tabId));

/* ---- 快捷键开关相册 ----
   浏览器级命令，任何标签页都生效，页面上不用多一个按钮。
   开关只写 storage，主页和每个网页的注入层都靠 storage.onChanged 跟着变。 */
chrome.commands.onCommand.addListener((command) => {
  if (command !== "toggle-album") return;
  chrome.storage.local.get("greenHomeAlbum").then((v) => {
    const prefs = v.greenHomeAlbum || {};
    chrome.storage.local.set({ greenHomeAlbum: { ...prefs, enabled: prefs.enabled === false } });
  });
});

/* ---- 相册数据接口 ----
   网页里的注入层拿不到扩展的 IndexedDB，只能经这里转发。
   库结构与 js/album-db.js 一致：kv.manifest 存文件名清单，
   thumbs 存 512 缩略图、views 存 2560 展示图。 */

const DB_NAME = "qingya-album";
const DB_VERSION = 3;
const IMAGE_STORES = ["kv", "thumbs", "views", "images"];
let dbPromise = null;

function openAlbumDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const conn = req.result;
      for (const name of IMAGE_STORES) {
        if (!conn.objectStoreNames.contains(name)) conn.createObjectStore(name);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const albumDb = () => (dbPromise ||= openAlbumDb());

/* runtime 消息是 JSON 序列化，ArrayBuffer 传过去会变成空对象，
   所以图片按 base64 走。 */
function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function albumGet(store, key) {
  return albumDb().then((conn) => new Promise((resolve, reject) => {
    const req = conn.transaction(store, "readonly").objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

/* 单张送进页面的上限。缩略图只有 20KB 左右，正常永远碰不到这条线；
   它防的是意外 —— 比如旧库里存了原图或整段视频，别把页面拖死。 */
const MAX_SEND = 8 * 1024 * 1024;

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "album:manifest") {
    albumGet("kv", "manifest")
      .then((m) => sendResponse({ names: m?.names || [] }))
      .catch(() => sendResponse({ names: [] }));
    return true;
  }
  if (msg?.type === "album:image") {
    const store = msg.kind === "view" ? "views" : "thumbs";
    albumGet(store, msg.name)
      /* 视频没有缩略图档，直接退回展示档 */
      .then((blob) => blob || (store === "thumbs" ? albumGet("views", msg.name) : null))
      .then(async (blob) => {
        if (!blob) return sendResponse({ data: null });
        if (blob.size > MAX_SEND) return sendResponse({ data: null, oversized: true });
        sendResponse({ data: toBase64(await blob.arrayBuffer()), type: blob.type || "" });
      })
      .catch(() => sendResponse({ data: null }));
    return true;
  }
  return false;
});

/* ---- 插件打开自己的扩展页 ----
   插件页面脚本（如 B 站字幕导出）发来 { type: "plugin:open-tab", url: "plugins/..." } 时新开标签页。
   只放行 plugins/ 目录下的本地文件，避免被当成任意跳转口。 */
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== "plugin:open-tab") return false;
  const rel = typeof msg.url === "string" ? msg.url : "";
  if (!rel.startsWith("plugins/") || rel.includes("..")) {
    sendResponse({ ok: false });
    return false;
  }
  chrome.tabs.create({ url: chrome.runtime.getURL(rel) })
    .then(() => sendResponse({ ok: true }))
    .catch(() => sendResponse({ ok: false }));
  return true;
});
