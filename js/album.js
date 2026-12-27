/* 相册：照片按两档压缩后存进 IndexedDB，不再依赖目录句柄的运行时权限。
   选一次目录，照片就落在扩展本地；新标签页、换 Space、重启浏览器都直接读，
   不会出现“权限退回 prompt、照片消失”。
   内存只留当前这张的 objectURL，切图时立刻 revoke。 */

import { $ } from "./dom.js";
import { ALBUM, ALBUM_DEFAULT, MEDIA_EXT, STORAGE_KEYS, VIDEO_EXT } from "./config.js";
import { keyName } from "./keys.js";
import { loadAlbumPrefs, syncAlbumOpacity } from "./album-settings.js";
import { MANIFEST_KEY, STORE, dbGet, dbWrite, markAlbumChanged } from "./album-db.js";
import { write } from "./store.js";
import { showToast } from "./toast.js";

const NEXT_KEYS = new Set(["ArrowRight", "ArrowDown", "PageDown"]);
const PREV_KEYS = new Set(["ArrowLeft", "ArrowUp", "PageUp"]);

/* 展开态留白：几乎贴满整个窗口，只留一点边、一行进度条。
   盖住顶栏是有意的——探看时就该给最大的画面。 */
const PANEL_TOP = 10;
const PANEL_SIDE = 10;
const PANEL_FOOT = 15;
const PANEL_BOTTOM_SAFE = 14;
const PANEL_MAX_WIDTH = 2400;
const PANEL_MAX_HEIGHT = 2400;
const BAR_ROW = 46;      // 展开态底部进度胶囊（38px）+ 间距（8px），与 style.css 对齐

/* 拖动 / 收起的时序：位移不到阈值当单击，鼠标离开后给一点宽限 */
const DRAG_SLOP = 4;
/* 收起时缩略图会挪回鼠标底下，这次 mouseenter 是元素挪过来的，不是用户想再看一次。
   鼠标位移超过这个距离才算「人动了」，才允许再展开 */
const REPRESS_SLOP = 8;
const ENTER_GRACE = 500;

/* 键盘调透明的步长与下限：每按一下 10%，最低 10%（再低等于关掉相册） */
const OPACITY_STEP = 0.1;
const OPACITY_MIN = 0.1;

/* 一张原图出两档：缩略图（轮播/注入用）和展示图（展开用）。
   只解码一次 —— createImageBitmap 是最贵的一步，两个尺寸都从这张位图上画。
   长边小于目标时不放大，等比缩到目标内。 */
async function encodePair(blob) {
  const bitmap = await createImageBitmap(blob);
  const draw = async (edge, quality) => {
    const ratio = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * ratio));
    const height = Math.max(1, Math.round(bitmap.height * ratio));
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, width, height);
    return canvas.convertToBlob({ type: "image/webp", quality });
  };
  const thumb = await draw(ALBUM.thumbEdge, ALBUM.thumbQuality);
  const view = await draw(ALBUM.viewEdge, ALBUM.viewQuality);
  bitmap.close();
  return { thumb, view };
}

export function initAlbum() {
  const root = $("#media-mini");
  const view = $("#media-view");
  const bar = $("#media-bar");
  const track = $("#media-track");
  const tip = $("#media-tip");
  const prevBtn = $("#media-prev");
  const nextBtn = $("#media-next");
  const counter = $("#media-counter");
  const barCounter = $("#media-bar-counter");
  const input = $("#media-input");
  if (!root || !view || !bar || !track || !counter || !input) return;

  const setCounter = (value) => {
    counter.textContent = value;
    if (barCounter) barCounter.textContent = value;
  };

  let entries = [];        // [{ name }]
  let index = 0;
  let prefs = { ...ALBUM_DEFAULT };
  let hoverTimer = 0;
  let cycleTimer = 0;
  let showToken = 0;
  let scale = 1;
  let shiftX = 0;
  let shiftY = 0;
  let objectUrl = "";

  /* 自由摆放：按住大图直接拖，位移超过 4px 才算拖拽（否则当单击收起）。
     drag 记按下时的鼠标位置和卡片位置，拖动全程用两者的差值算新位置。 */
  let drag = null;
  let scrubbing = false;
  /* 拖过的位置可能离缩略图很远：展开那一刻大图根本不盖住鼠标，
     不做处理会被立刻判成「移开」而收起。armed 记「鼠标真的进过大图」，
     进了之后才恢复「移开就收」。 */
  let armed = false;
  let leaveTimer = 0;
  let enterPos = { x: 0, y: 0 };
  /* 收起那一刻的鼠标位置。同一个点上重入的 mouseenter 一律忽略 */
  let repressAt = null;

  const currentMedia = () => view.querySelector("img,video");

  /* 没照片就整块不渲染：不再留「点击选择相册」的占位框，导入入口在右下角胶囊 */
  function syncVisibility() {
    root.style.display = prefs.enabled && entries.length ? "" : "none";
  }

  /* 展开态使用稳定舞台尺寸（只随视口大小变，不随单张图的宽高比跳动）：
     图片在透明画布内 object-fit: contain 居中，正下方的进度胶囊全程一像素不晃，
     且左键拖动整块时进度条跟着大图一起移动并记住位置。 */
  function layout() {
    const maxW = Math.min(window.innerWidth - PANEL_SIDE * 2, PANEL_MAX_WIDTH);
    const maxH = Math.max(
      220,
      Math.min(window.innerHeight - PANEL_TOP - PANEL_BOTTOM_SAFE - BAR_ROW - PANEL_FOOT, PANEL_MAX_HEIGHT)
    );
    const width = Math.min(maxW, Math.round(maxH * 1.48));
    root.style.setProperty("--media-w", `${Math.round(width)}px`);
    root.style.setProperty("--media-h", `${Math.round(maxH)}px`);

    if (root.classList.contains("zoomed")) {
      if (drag) return;
      if (prefs.pos) placeMedia(prefs.pos);
      else centerPlace();
    } else {
      clearPlace();
    }
  }

  function syncRange() {
    const max = Math.max(0, entries.length - 1);
    const pct = max > 0 ? (index / max) * 100 : 0;
    track.style.setProperty("--progress", `${pct.toFixed(2)}%`);
    track.setAttribute("aria-valuemax", String(Math.max(1, entries.length)));
    track.setAttribute("aria-valuenow", String(entries.length ? index + 1 : 0));
  }

  function releaseMedia() {
    const el = currentMedia();
    if (el) {
      el.removeAttribute("src");
      if (el.tagName === "VIDEO") el.load();
      el.remove();
    }
    releaseHd();
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = "";
    }
  }

  function resetZoom() {
    scale = 1;
    shiftX = 0;
    shiftY = 0;
    const el = currentMedia();
    if (el) {
      el.style.transform = "";
      el.style.willChange = "";
    }
  }

  /* 轮播用 setTimeout 递归而不是 setInterval：每次翻页都重新计时，
     手动翻过之后不会刚看一眼就被切走。 */
  function stopCycle() {
    clearTimeout(cycleTimer);
    cycleTimer = 0;
  }

  function startCycle() {
    stopCycle();
    if (!prefs.enabled || !prefs.autoplay || entries.length < 2) return;
    /* 后台标签页和视频都不轮播：看得正专注时被换掉最恼人 */
    if (document.hidden) return;
    /* 展开态默认也不轮播，除非用户勾了「大图也轮播」 */
    if (root.classList.contains("zoomed") && !prefs.cycleZoomed) return;
    if (currentMedia()?.tagName === "VIDEO") return;
    cycleTimer = setTimeout(() => {
      index = (index + 1) % entries.length;
      show();
    }, prefs.interval);
  }

  /* 设置面板改完立刻生效：大小、透明度走 CSS 变量，速度和开关直接重启计时 */
  function applyPrefs(next) {
    prefs = { ...prefs, ...next };
    const style = document.documentElement.style;
    style.setProperty("--album-scale", String(prefs.scale));
    style.setProperty("--album-opacity", String(prefs.opacity));
    syncAlbumOpacity(prefs.opacity);
    /* 总开关：整块不渲染，比“透明度拖到 0”更彻底，也不占鼠标 */
    syncVisibility();
    if (!prefs.enabled) collapse();
    /* 透明到 0 就是关掉：不挡下面的点击，也不占视觉 */
    root.style.pointerEvents = prefs.opacity > 0 ? "" : "none";
    startCycle();
  }

  /* 键盘调透明度：和滑块共用 opacity 字段，写盘后网页里的浮层也跟着变。
     applyPrefs 会顺手把面板滑块拉回当前值，下次打开不会显示旧数 */
  function setOpacity(value) {
    const opacity = Math.min(1, Math.max(OPACITY_MIN, Math.round(value * 100) / 100));
    applyPrefs({ opacity });
    write(STORAGE_KEYS.album, { ...prefs });
    showToast(`相册透明度 ${Math.round(opacity * 100)}%`);
  }

  /* 缩略图先上，展开时再换成高清档。两档都解码好才换 src，
     所以中间不会出现空帧或糊图。 */
  let hdUrl = "";
  let hdToken = 0;

  async function upgradeToView() {
    const token = ++hdToken;
    const el = currentMedia();
    const name = entries[index]?.name;
    if (!el || !name || el.tagName === "VIDEO") return;
    let blob;
    try {
      blob = await dbGet(STORE.view, name);
    } catch {
      return;
    }
    if (!blob || token !== hdToken) return;
    const url = URL.createObjectURL(blob);
    const probe = new Image();
    probe.src = url;
    try {
      await probe.decode();
    } catch {
      /* 解不出来就继续用缩略图，不阻断查看 */
    }
    if (token !== hdToken || !root.classList.contains("zoomed")) {
      URL.revokeObjectURL(url);
      return;
    }
    releaseHd();
    hdUrl = url;
    el.src = url;
  }

  function releaseHd() {
    hdToken += 1;
    if (hdUrl) {
      URL.revokeObjectURL(hdUrl);
      hdUrl = "";
    }
  }

  /* 收回大图时换回缩略图，省内存；缩略图 URL 还在，换回去不闪 */
  function downgradeToThumb() {
    const el = currentMedia();
    releaseHd();
    if (el && el.tagName === "IMG" && objectUrl) el.src = objectUrl;
  }

  async function show() {
    const token = ++showToken;
    resetZoom();
    releaseHd();

    if (!entries.length) {
      releaseMedia();
      setCounter("0 / 0");
      syncRange();
      stopCycle();
      return;
    }

    /* 先从库里取到再换画面：中间不空一帧，切图不会闪白。
       视频只落 STORE.view（不生成缩略图），图片优先读缩略图再退回高清/旧库 */
    const name = entries[index].name;
    const isVideo = VIDEO_EXT.test(name);
    let blob;
    try {
      if (isVideo) {
        blob = await dbGet(STORE.view, name);
        if (!blob) blob = await dbGet(STORE.legacy, name);
      } else {
        blob = await dbGet(STORE.thumb, name);
        if (!blob) blob = await dbGet(STORE.view, name);
        if (!blob) blob = await dbGet(STORE.legacy, name);
      }
    } catch {
      return;
    }
    if (!blob || token !== showToken) return;

    /* 新图先解码，解完再换上去：直接插一个没解码的 img，第一帧是空的，
       2 秒一轮时看起来就是“照片闪了一下” */
    const prevUrl = objectUrl;
    objectUrl = "";
    const nextUrl = URL.createObjectURL(blob);

    const el = document.createElement(isVideo ? "video" : "img");
    el.src = nextUrl;
    if (isVideo) {
      /* 小图不要原生控件，缩略图才干净；展开时（含展开状态下翻页）才打开 */
      el.controls = root.classList.contains("zoomed");
      el.preload = "metadata";
    } else {
      el.alt = entries[index].name;
      el.decoding = "async";
      try {
        await el.decode();
      } catch {
        /* 解码失败也照常插，浏览器加载时会再试一次 */
      }
      if (token !== showToken) {
        URL.revokeObjectURL(nextUrl);
        return;
      }
    }

    releaseMedia();          // 此时 objectUrl 已清空，只移除旧元素
    if (prevUrl) URL.revokeObjectURL(prevUrl);
    objectUrl = nextUrl;
    view.append(el);
    layout();
    setCounter(`${index + 1} / ${entries.length}`);
    syncRange();
    /* 展开状态下翻页：拖拽进度条期间先用缩略图保持丝滑，松手再拉高清档 */
    if (root.classList.contains("zoomed") && !scrubbing) upgradeToView();
    startCycle();
  }

  /* 手动翻页（方向键、拖进度条）要同步给其它标签页。
     拖进度条会连发几十次事件，攒 150ms 再写一次。 */
  let indexTimer = 0;
  function publishIndex() {
    clearTimeout(indexTimer);
    indexTimer = setTimeout(() => {
      write(STORAGE_KEYS.albumIndex, { index, at: Date.now() });
    }, 150);
  }

  function jump(next) {
    if (!entries.length) return;
    const target = Math.max(0, Math.min(next, entries.length - 1));
    if (target === index) return;
    index = target;
    show();
    publishIndex();
  }

  function zoomAt(event) {
    const el = currentMedia();
    if (!el || !root.classList.contains("zoomed")) return;
    event.preventDefault();

    const rect = el.getBoundingClientRect();
    const dx = event.clientX - (rect.left + rect.width / 2);
    const dy = event.clientY - (rect.top + rect.height / 2);
    const next = Math.min(
      ALBUM.maxScale,
      Math.max(1, scale * Math.exp(-event.deltaY * ALBUM.wheelSensitivity))
    );
    if (next === scale) return;

    /* 让光标下那一点在缩放前后待在原地 */
    const ratio = next / scale;
    shiftX += dx * (1 - ratio);
    shiftY += dy * (1 - ratio);
    scale = next;
    if (scale === 1) {
      shiftX = 0;
      shiftY = 0;
    }
    el.style.willChange = "transform";
    el.style.transform = `translate(${shiftX}px, ${shiftY}px) scale(${scale})`;
  }

  /* 输入框、设置面板里按方向键不该翻页 */
  function isTyping(target) {
    if (!(target instanceof Element)) return false;
    if (target.closest("dialog[open]")) return true;
    return Boolean(target.closest("input, textarea, select, [contenteditable='true']"));
  }

  /* 一张文件落库：图片压成两档，视频原样存（转码要重编码，代价不值）。
     超大图独占解码：一张 8K 位图就 130MB，四路并发能吃掉半个 G；
     小图不排队，导入速度不受影响。 */
  let heavyChain = Promise.resolve();
  function exclusive(task) {
    const run = heavyChain.then(task, task);
    heavyChain = run.then(() => {}, () => {});
    return run;
  }

  async function storeItem(file, name) {
    if (VIDEO_EXT.test(name)) {
      await dbWrite(STORE.view, (s) => s.put(file, name));
      return;
    }
    const encode = async () => {
      const { thumb, view: big } = await encodePair(file);
      await dbWrite(STORE.thumb, (s) => s.put(thumb, name));
      await dbWrite(STORE.view, (s) => s.put(big, name));
    };
    if (file.size > ALBUM.heavyBytes) return exclusive(encode);
    return encode();
  }

  /* 超过上限直接跳过：一张 30MB 的 JPEG 解码后可能是上亿像素，
     几百 MB 的位图会把标签页拖死。宁可少一张，也不能卡住。 */
  function tooBig(file) {
    const limit = VIDEO_EXT.test(file.name) ? ALBUM.maxVideoBytes : ALBUM.maxImageBytes;
    return file.size > limit;
  }

  /* 导入结果分开报：只说「跳过 N 个」没人知道是重复还是太大 */
  function reportImport(added, duplicate, oversized) {
    const parts = [];
    if (added) parts.push(`新增 ${added} 张`);
    if (duplicate) parts.push(`已存在 ${duplicate} 张`);
    if (oversized) parts.push(`超限跳过 ${oversized} 个`);
    if (parts.length) showToast(`导入完成：${parts.join(" · ")}`);
  }

  /* 把一批文件写进库。增量：不清库，只往后追加。
     键是「文件夹名/文件名」—— 同一个文件夹重复导入会自动跳过，
     不同文件夹里各自的 IMG_0001.jpg 也不会互相覆盖。
     清单每 10 张落一次盘：中途关掉标签页，已经写进去的图不会变成
     「有名字没图」的坏状态，重新打开看到的就是已经导完的那些。 */
  async function ingest(items) {
    if (!items.length) return false;

    root.classList.add("ready");
    stopCycle();
    releaseMedia();

    const manifest = await dbGet(STORE.kv, MANIFEST_KEY).catch(() => null);
    const names = [...(manifest?.names || [])];
    const seen = new Set(names);
    const base = names.length;      // 新照片从这一位开始追加

    const total = items.length;
    let added = 0;
    let duplicate = 0;
    let oversized = 0;
    let handled = 0;

    /* 4 路并发都会来写清单，串成一条链 + 每次取快照，
       否则后发先至的那次会把多写的名字盖掉 */
    let dirty = 0;
    let writeChain = Promise.resolve();
    const flush = (force) => {
      dirty += 1;
      if (!force && dirty < 10) return Promise.resolve();
      dirty = 0;
      const snapshot = [...names];
      writeChain = writeChain.then(() =>
        dbWrite(STORE.kv, (s) => s.put({ names: snapshot, updatedAt: Date.now() }, MANIFEST_KEY)));
      return writeChain;
    };

    const take = async (item) => {
      try {
        if (seen.has(item.key)) {
          duplicate += 1;
          return;
        }
        const file = await item.getFile();
        if (tooBig(file)) {
          oversized += 1;
          return;
        }
        await storeItem(file, item.key);
        seen.add(item.key);
        names.push(item.key);
        added += 1;
        /* 第一张落库就显示，别让人对着空框等整批导完 */
        if (added === 1) {
          entries = names.map((name) => ({ name }));
          index = base;
          syncVisibility();
          show();
        }
        await flush(false);
      } catch {
        /* 单张读不到就跳过，不让整批失败 */
      } finally {
        handled += 1;
        setCounter(`导入 ${handled} / ${total}`);
      }
    };

    await take(items[0]);

    let cursor = 1;
    const worker = async () => {
      while (cursor < total) await take(items[cursor++]);
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    await flush(true);

    if (!names.length) {
      entries = [];
      root.classList.remove("ready");
      syncVisibility();
      markAlbumChanged();
      reportImport(0, duplicate, oversized);
      return false;
    }

    entries = names.map((name) => ({ name }));
    if (added) {
      /* 停在这次新导进来的第一张，而不是跳回相册开头 */
      index = Math.min(base, entries.length - 1);
      syncVisibility();
      show();
    }
    markAlbumChanged();
    reportImport(added, duplicate, oversized);
    return added > 0;
  }

  /* 键带上文件夹名：手机和相机都爱用 IMG_0001.jpg，不带前缀会互相覆盖 */
  async function importDir(dir) {
    const items = [];
    const prefix = dir.name || "";
    try {
      for await (const [name, handle] of dir.entries()) {
        if (handle.kind === "file" && MEDIA_EXT.test(name)) {
          items.push({
            key: prefix ? `${prefix}/${name}` : name,
            getFile: () => handle.getFile()
          });
        }
      }
    } catch {
      return false;
    }
    items.sort((a, b) => a.key.localeCompare(b.key, "zh-CN", { numeric: true }));
    return ingest(items);
  }

  /* 浏览器没有「一次选多个文件夹」的对话框：webkitdirectory 会忽略 multiple，
     showDirectoryPicker 也只给一个句柄。拖放是唯一能一次带进多份目录的入口，
     顺便还能把散落的单张图片一起拖进来。
     键名和目录导入保持一致（文件夹/文件名），重复拖同一个文件夹仍然自动跳过。 */
  function droppedItems(dataTransfer) {
    const roots = [];
    for (const item of dataTransfer.items) {
      const entry = item.webkitGetAsEntry?.();
      if (entry) roots.push(entry);
    }
    const items = [];
    const readBatch = (reader) => new Promise((resolve, reject) => reader.readEntries(resolve, reject));
    const walk = async (entry, prefix) => {
      if (entry.isFile) {
        const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
        if (MEDIA_EXT.test(file.name)) items.push({ key: `${prefix}${file.name}`, getFile: async () => file });
        return;
      }
      const reader = entry.createReader();
      for (;;) {
        /* readEntries 一次最多给 100 条，必须读到返回空数组才算读完 */
        const batch = await readBatch(reader);
        if (!batch.length) break;
        /* 目录把名字垫进前缀，文件留着前缀等自己那一层再拼，别拼两遍 */
        for (const child of batch) await walk(child, child.isFile ? prefix : `${prefix}${child.name}/`);
      }
    };
    return (async () => {
      for (const root of roots) await walk(root, root.isFile ? "" : `${root.name}/`);
      items.sort((a, b) => a.key.localeCompare(b.key, "zh-CN", { numeric: true }));
      return items;
    })();
  }

  document.addEventListener("dragover", (event) => {
    /* 只在拖文件时接管，别把页面里拖链接、拖文字的行为弄坏 */
    if (!event.dataTransfer?.types?.includes("Files")) return;
    event.preventDefault();            // 不拦的话浏览器会直接把图当网页打开
    event.dataTransfer.dropEffect = "copy";
  });

  document.addEventListener("drop", (event) => {
    if (!event.dataTransfer?.items?.length) return;
    event.preventDefault();
    /* webkitGetAsEntry 必须在这个回调里同步取：事件一结束，items 就失效了 */
    droppedItems(event.dataTransfer).then((items) => {
      if (items.length) ingest(items);
    });
  });

  /* 旧库（v2）只有原图，升级后第一次打开时补出两档再删原图，
     不然用户得重新选一次文件夹。只在 thumbs 为空时跑。 */
  async function migrateLegacy() {
    const legacy = await dbGet(STORE.kv, "migrated-v3").catch(() => null);
    if (legacy) return;
    const probe = await dbGet(STORE.thumb, entries[0]?.name).catch(() => null);
    if (probe) {
      await dbWrite(STORE.kv, (s) => s.put(true, "migrated-v3"));
      return;
    }

    let done = 0;
    for (const { name } of entries) {
      try {
        const blob = await dbGet(STORE.legacy, name);
        if (!blob) continue;
        await storeItem(blob, name);
        /* 只删这一张的原图：转换失败的留着，下次还能再试 */
        await dbWrite(STORE.legacy, (s) => s.delete(name));
        done += 1;
        setCounter(`整理 ${done} / ${entries.length}`);
      } catch {
        /* 单张失败就跳过 */
      }
    }
    await dbWrite(STORE.kv, (s) => s.put(true, "migrated-v3"));
  }

  async function boot() {
    const manifest = await dbGet(STORE.kv, MANIFEST_KEY).catch(() => null);
    if (manifest?.names?.length) {
      entries = manifest.names.map((name) => ({ name }));
      index = 0;
      root.classList.add("ready");
      /* 清单是异步读的，可能比设置先到：这里必须再放一次行，
         否则 applyPrefs 早先那次 syncVisibility 看到的是空 entries，卡片会一直藏着 */
      syncVisibility();
      await migrateLegacy();
      show();
      return;
    }
    entries = [];
    syncVisibility();
  }

  async function openPicker() {
    if (!window.showDirectoryPicker) {
      input.click();        // 旧内核没有目录选择器，退回 input
      return;
    }
    let dir;
    try {
      dir = await window.showDirectoryPicker({ id: "qingya-album", mode: "read" });
    } catch (err) {
      if (err?.name !== "AbortError") showToast("无法打开目录选择器，可直接拖入文件夹导入");
      return;
    }
    importDir(dir);
  }

  /* ---- 大图自由摆放 ---- */

  /* 展开后的卡片尺寸。宽度有 .2s 过渡，过渡期间 offsetWidth 还停在缩略图大小，
     拿它算位置会把图摆偏或让拖动范围缩水 —— 所以用 layout 写进变量里的目标值。
     BAR_ROW 是进度条那一行的高度，和 style.css 里 #media-bar 的 height 对齐。 */
  function panelSize() {
    const w = parseFloat(root.style.getPropertyValue("--media-w"));
    const h = parseFloat(root.style.getPropertyValue("--media-h"));
    return { w: w || root.offsetWidth, h: (h || root.offsetHeight) + BAR_ROW };
  }

  /* 能移动的范围 = 视口减卡片自身。比例 1 就贴住右下边 */
  function maxShift() {
    const { w, h } = panelSize();
    return {
      x: Math.max(0, window.innerWidth - w),
      y: Math.max(0, window.innerHeight - h)
    };
  }

  function placeMedia(pos) {
    const max = maxShift();
    root.style.left = `${Math.round(pos.x * max.x)}px`;
    root.style.top = `${Math.round(pos.y * max.y)}px`;
    root.style.right = "auto";
    root.style.bottom = "auto";
  }

  /* 默认位置：屏幕正中。用行内 left/top 而不是 CSS 的 right/bottom，
     这样和拖过的位置走同一条路径，收起时 clearPlace 一次清干净。 */
  function centerPlace() {
    const max = maxShift();
    root.style.left = `${Math.round(max.x / 2)}px`;
    root.style.top = `${Math.round(max.y / 2)}px`;
    root.style.right = "auto";
    root.style.bottom = "auto";
  }

  function clearPlace() {
    root.style.left = "";
    root.style.top = "";
    root.style.right = "";
    root.style.bottom = "";
  }

  /* 松手才写盘：拖动过程中每帧都写 chrome.storage 会把 IO 打满，
     而松开只有一次，所以直接写，不用再排定时器等“手停下” */
  function savePos() {
    const max = maxShift();
    const rect = root.getBoundingClientRect();
    prefs.pos = {
      x: max.x ? Math.min(1, Math.max(0, rect.left / max.x)) : 0,
      y: max.y ? Math.min(1, Math.max(0, rect.top / max.y)) : 0
    };
    write(STORAGE_KEYS.album, { ...prefs });
  }

  const insideRect = (rect, x, y) => x >= rect.left && x <= rect.right
    && y >= rect.top && y <= rect.bottom;

  function collapse() {
    if (!root.classList.contains("zoomed")) return;
    clearTimeout(leaveTimer);
    armed = false;
    scrubbing = false;
    track.classList.remove("scrubbing");
    tip?.classList.remove("on");
    /* 记住鼠标此刻在哪：缩略图随后可能正好挪回它底下，那一次重入要挡掉，
       否则会「展开 → 挪走 → 收起 → 又展开」来回抖 */
    repressAt = { x: enterPos.x, y: enterPos.y };
    root.classList.remove("zoomed");
    clearPlace();          // 行内定位只在展开态有效，收起必须清掉，否则缩略图跑到拖动后的位置
    resetZoom();
    downgradeToThumb();
    startCycle();
  }

  function coversMouse() {
    return insideRect(root.getBoundingClientRect(), enterPos.x, enterPos.y);
  }

  /* 拖拽和单击共用左键，靠位移阈值分开 —— 这是桌面拖拽的标准做法，
     也避免像「点一下」这样手抖 1px 就把图挪走。 */
  view.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !root.classList.contains("zoomed")) return;
    /* 视频底部原生控制条留给播放/暂停/进度/静音，不当作拖动或单击收起 */
    const media = currentMedia();
    if (media?.tagName === "VIDEO" && event.clientY >= media.getBoundingClientRect().bottom - 56) return;
    const rect = root.getBoundingClientRect();
    armed = true;          // 都上手拖了，肯定已经看到
    /* 可移动范围在按下时定死：拖动中每帧读 offsetWidth 会反复触发布局 */
    drag = { x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, max: maxShift(), moved: false };
    view.setPointerCapture(event.pointerId);
  });

  view.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_SLOP) return;
    drag.moved = true;
    const { max } = drag;
    root.style.left = `${Math.min(max.x, Math.max(0, drag.left + dx))}px`;
    root.style.top = `${Math.min(max.y, Math.max(0, drag.top + dy))}px`;
    root.style.right = "auto";
    root.style.bottom = "auto";
  });

  /* 松手：拖过就落盘；没拖过就是单击，收起。
     拖到边缘被夹住时鼠标可能已经离开卡片 —— 这里补一次收起，
     保证「鼠标一移开就收」的手感不被拖动破坏。 */
  view.addEventListener("pointerup", (event) => {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    if (!moved) { collapse(); return; }
    savePos();
    /* 拖到边缘被夹住时鼠标可能已经离开卡片 —— 这里补一次收起，
       保证「鼠标一移开就收」的手感不被拖动破坏。 */
    if (!insideRect(root.getBoundingClientRect(), event.clientX, event.clientY)) collapse();
  });

  view.addEventListener("pointercancel", () => { drag = null; });

  root.addEventListener("mouseenter", (event) => {
    const { clientX: x, clientY: y } = event;
    /* 元素挪回鼠标底下造成的重入：鼠标没动，不算「想再看一次」 */
    if (repressAt && Math.hypot(x - repressAt.x, y - repressAt.y) < REPRESS_SLOP) return;
    enterPos = { x, y };
    armed = false;
    stopCycle();            // 鼠标一靠近就停，免得刚要看清就被切走
    if (!entries.length) return;
    const el = currentMedia();
    layout();
    if (el?.tagName === "VIDEO") el.controls = true;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      root.classList.add("zoomed");
      layout();
      /* 位置就在鼠标下（默认右下），才算「已经看到了」，移开就收；
         拖到别处时不算，等鼠标自己移过去 */
      armed = coversMouse();
      upgradeToView();      // 展开的同时换高清档，缩略图先顶着不空
      startCycle();         // 勾了「大图也轮播」才会真的排上计时
    }, ALBUM.hoverDelay);
  });

  /* 鼠标移进大图（位置被拖远时会发生）就算接管，之后照常「移开就收」 */
  root.addEventListener("mousemove", (event) => {
    enterPos = { x: event.clientX, y: event.clientY };
    /* 真的动过手了，下一次进入缩略图就该正常展开 */
    if (repressAt && Math.hypot(event.clientX - repressAt.x, event.clientY - repressAt.y) >= REPRESS_SLOP) {
      repressAt = null;
    }
    if (armed || !root.classList.contains("zoomed")) return;
    if (coversMouse()) {
      armed = true;
      clearTimeout(leaveTimer);
    }
  });

  root.addEventListener("mouseleave", () => {
    clearTimeout(hoverTimer);
    /* 鼠标真的离开了：重入的屏蔽作废，下次悬停照常展开 */
    repressAt = null;
    /* 拖动大图或拖拽进度条期间不收起；松手后立刻恢复「移开就收」 */
    if (drag || scrubbing) return;
    const el = currentMedia();
    if (el?.tagName === "VIDEO") el.controls = false;
    if (armed) { collapse(); return; }
    /* 大图没盖住鼠标（居中默认位置就是这样）：留一点时间给鼠标移过去，别一悬停就消失 */
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(collapse, ENTER_GRACE);
  });

  /* 单击收起由 pointerup 判位移处理，这里不再重复绑 click */

  /* 导入入口只有右下角那颗「相册」：相册卡片本身和设置面板都不再放导入按钮 */
  $("#media-pick")?.addEventListener("click", openPicker);

  /* 滚轮只做一件事：放大缩小。透明度交给设置面板的滑块 ——
     同一个滚轮挂两种行为，按住 Alt 时缩放就失灵，手感会乱 */
  view.addEventListener("wheel", zoomAt, { passive: false });
  view.addEventListener("dblclick", resetZoom);

  input.addEventListener("change", (event) => {
    const items = Array.from(event.target.files || [])
      .filter((file) => MEDIA_EXT.test(file.name))
      /* webkitRelativePath 自带「文件夹/子文件夹/文件名」，正好当去重键 */
      .sort((a, b) => (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, "zh-CN", { numeric: true }))
      .map((file) => ({ key: file.webkitRelativePath || file.name, getFile: async () => file }));
    /* 清空 value，否则再选同一个文件夹不会再触发 change */
    event.target.value = "";
    ingest(items);
  });

  /* 自定义大热区进度条交互：全高可点可拖、悬停浮出页码、松手补高清、滚轮与左右键微调 */
  function scrubAt(clientX) {
    const rect = track.getBoundingClientRect();
    const ratio = rect.width > 0 ? Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) : 0;
    const max = Math.max(0, entries.length - 1);
    return { target: Math.round(ratio * max), pct: ratio * 100 };
  }

  function showScrubTip(clientX) {
    if (!tip || !entries.length) return;
    const { target, pct } = scrubAt(clientX);
    tip.textContent = `${target + 1} / ${entries.length}`;
    tip.style.setProperty("--tip-x", `${pct.toFixed(1)}%`);
    tip.classList.add("on");
  }

  track.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !entries.length) return;
    event.stopPropagation();
    scrubbing = true;
    armed = true;
    track.classList.add("scrubbing");
    track.setPointerCapture(event.pointerId);
    showScrubTip(event.clientX);
    jump(scrubAt(event.clientX).target);
  });

  track.addEventListener("pointermove", (event) => {
    if (!entries.length) return;
    showScrubTip(event.clientX);
    if (!scrubbing) return;
    jump(scrubAt(event.clientX).target);
  });

  const endScrub = (event) => {
    if (!scrubbing) return;
    scrubbing = false;
    track.classList.remove("scrubbing");
    if (!event) tip?.classList.remove("on");
    if (root.classList.contains("zoomed")) upgradeToView();
    if (event && !insideRect(root.getBoundingClientRect(), event.clientX, event.clientY)) collapse();
  };
  track.addEventListener("pointerup", endScrub);
  track.addEventListener("pointercancel", () => endScrub(null));
  track.addEventListener("mouseleave", () => { if (!scrubbing) tip?.classList.remove("on"); });

  const stepBy = (delta) => {
    if (!entries.length) return;
    armed = true;
    clearTimeout(leaveTimer);
    jump((index + delta + entries.length) % entries.length);
  };
  prevBtn?.addEventListener("click", (event) => { event.stopPropagation(); stepBy(-1); });
  nextBtn?.addEventListener("click", (event) => { event.stopPropagation(); stepBy(1); });
  bar.addEventListener("wheel", (event) => {
    if (!entries.length) return;
    event.preventDefault();
    event.stopPropagation();
    stepBy(event.deltaY > 0 ? 1 : -1);
  }, { passive: false });

  document.addEventListener("keydown", (event) => {
    if (!entries.length) return;
    /* Esc：放大后想马上收回去，不用把鼠标甩到屏幕边缘 */
    if (event.key === "Escape") {
      collapse();
      return;
    }
    /* 不再要求鼠标悬停在相册上：缩略图只有 136×92，很难一直压着按方向键 */
    if (isTyping(event.target)) return;
    /* 调透明度的那两个键可以自定义，所以整串比而不是认死方括号。
       只在大图展开时接管：平时把这个键还给浏览器和站点，冲突面小；
       透明度的日常调整本来也是看着大图调的 */
    const keys = prefs.opacityKeys || ALBUM_DEFAULT.opacityKeys;
    const name = keyName(event);
    if (root.classList.contains("zoomed") && name && (name === keys.up || name === keys.down)) {
      event.preventDefault();
      setOpacity(prefs.opacity + (name === keys.up ? OPACITY_STEP : -OPACITY_STEP));
      return;
    }
    /* 翻页键不接修饰键：Ctrl+←/Alt+← 在浏览器和站点里另有含义，别抢 */
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (NEXT_KEYS.has(event.key)) {
      event.preventDefault();
      jump(index + 1);
    } else if (PREV_KEYS.has(event.key)) {
      event.preventDefault();
      jump(index - 1);
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopCycle();
    else startCycle();
  });

  let resizeTimer = 0;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => layout(), 150);
  });

  window.addEventListener("pagehide", () => {
    stopCycle();
    resetZoom();
    releaseMedia();
  });

  /* 从往返缓存回来时 DOM 被浏览器按原样保留，但图已经在上面的 pagehide 里清掉了 */
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) show();
  });

  loadAlbumPrefs().then(applyPrefs);
  /* 左下角「清空相册」和设置里的清理都只发事件，这里退回占位状态，不刷新页面 */
  document.addEventListener("album:cleared", () => {
    stopCycle();
    releaseMedia();
    drag = null;
    entries = [];
    index = 0;
    root.classList.remove("ready", "zoomed");
    clearPlace();
    scrubbing = false;
    track.classList.remove("scrubbing");
    tip?.classList.remove("on");
    setCounter("0 / 0");
    syncRange();
    syncVisibility();
  });

  chrome.storage?.onChanged?.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes[STORAGE_KEYS.album]) applyPrefs(changes[STORAGE_KEYS.album].newValue);
    /* 别的页面手动翻页了：跟着跳。收到后不再往回写，否则两边来回打架 */
    if (changes[STORAGE_KEYS.albumIndex]) {
      const next = changes[STORAGE_KEYS.albumIndex].newValue?.index;
      if (Number.isInteger(next) && next !== index && next >= 0 && next < entries.length) {
        index = next;
        show();
      }
    }
  });

  boot();
}
