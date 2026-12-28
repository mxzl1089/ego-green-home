/* 左下角「清除数据」胶囊：按设置面板里保存的配置一键直清，无弹窗。
   清完在左下角冒泡提示：能数的报条数，官方没计数接口的只写名字，不编数字。
   右键胶囊 = 浏览器原生清除页，处理扩展无权清的「网站设置」「托管应用数据」。

   扩展新的清理类型/时间段：只改 config.js 的 CLEAR_TYPES / CLEAR_RANGES，本文件不用动。 */

import { $, $$ } from "./dom.js";
import { CLEAR_DEFAULT_HOURS, CLEAR_RANGES, CLEAR_TYPES, STORAGE_KEYS } from "./config.js";
import { read, write } from "./store.js";
import { albumUsage, clearAlbum, markAlbumChanged } from "./album-db.js";
import { showToast } from "./toast.js";

const HOUR = 3600000;

const defaultPrefs = () => ({
  hours: CLEAR_DEFAULT_HOURS,
  types: Object.fromEntries(CLEAR_TYPES.map((type) => [type.id, type.defaultOn])),
  albumClearsWallpaper: false
});

export function normalizeClearPrefs(stored) {
  if (!stored || typeof stored !== "object") return defaultPrefs();
  const known = CLEAR_RANGES.map((item) => item.hours);
  return {
    hours: known.includes(Number(stored.hours)) ? Number(stored.hours) : CLEAR_DEFAULT_HOURS,
    types: Object.fromEntries(CLEAR_TYPES.map((type) => [type.id, stored.types?.[type.id] ?? type.defaultOn])),
    albumClearsWallpaper: Boolean(stored.albumClearsWallpaper)
  };
}

let prefs = defaultPrefs();
/* 清理要几百毫秒到几秒，期间连点会重复调 browsingData.remove */
let busy = false;

function openNativePage() {
  globalThis.chrome?.tabs?.create({ url: "chrome://settings/clearBrowserData" });
}

function save() {
  write(STORAGE_KEYS.clearPrefs, prefs);
}

/* 控件由注册表生成 —— 加一项只改 config.js */
function renderControls() {
  const range = $("#clear-range");
  if (range) {
    range.replaceChildren(...CLEAR_RANGES.map((item) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "seg-item";
      button.dataset.hours = String(item.hours);
      button.textContent = item.label;
      button.setAttribute("aria-pressed", String(item.hours === prefs.hours));
      button.addEventListener("click", () => {
        prefs.hours = item.hours;
        save();
        $$("#clear-range .seg-item").forEach((b) => {
          b.setAttribute("aria-pressed", String(Number(b.dataset.hours) === item.hours));
        });
      });
      return button;
    }));
  }

  const options = $("#clear-options");
  if (options) {
    options.replaceChildren(...CLEAR_TYPES.map((item) => {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.dataset.type = item.id;
      input.checked = Boolean(prefs.types[item.id]);
      input.addEventListener("change", () => {
        prefs.types[item.id] = input.checked;
        save();
      });
      const name = document.createElement("span");
      name.textContent = item.label;
      const note = document.createElement("small");
      note.textContent = item.note;
      label.append(input, name, note);
      return label;
    }));
  }

  const albumWp = $("#clear-album-wallpaper");
  if (albumWp) {
    albumWp.checked = Boolean(prefs.albumClearsWallpaper);
    albumWp.addEventListener("change", () => {
      prefs.albumClearsWallpaper = albumWp.checked;
      save();
    });
  }
}

/* 某个 API 不可用/报错就跳过那一项，不影响清理本身。 */
async function countBefore(since) {
  const counters = {
    history: async () => (await chrome.history.search({ text: "", startTime: since, maxResults: 10000 })).length,
    downloads: async () => (await chrome.downloads.search({ startTime: since, maxResults: 10000 })).length
  };
  const counts = {};
  for (const type of CLEAR_TYPES) {
    const kind = type.count;
    if (!kind || !counters[kind]) continue;
    try {
      counts[kind] = await counters[kind]();
    } catch {
      /* 权限缺失时静默跳过 */
    }
  }
  return counts;
}

function buildData() {
  const data = {};
  for (const type of CLEAR_TYPES) {
    if (!prefs.types[type.id]) continue;
    for (const key of type.apiKeys) data[key] = true;
  }
  return data;
}

const albumSelected = () => Boolean(prefs.types.album);
const wallpaperSelected = () => Boolean(prefs.types.wallpaper);

/* 清完顺手关掉当前窗口的其它标签页：清数据通常意味着"从头开始"，
   留着几十个旧标签页没意义。当前这一页留着 —— 把它也关掉会连窗口一起没。
   只关本窗口：别的窗口整窗关掉，那是"关窗口"而不是"关标签页"，超出这条按钮的意思。 */
async function closeOtherTabs() {
  const tabs = globalThis.chrome?.tabs;
  if (!tabs?.query || !tabs?.remove) return 0;
  try {
    const all = await tabs.query({ currentWindow: true });
    const keep = all.find((tab) => tab.active)?.id;
    /* 认不出自己在哪一页就不动手，免得把整窗关光 */
    if (keep === undefined) return 0;
    const ids = all.map((tab) => tab.id).filter((id) => id !== undefined && id !== keep);
    if (!ids.length) return 0;
    await tabs.remove(ids);
    return ids.length;
  } catch {
    return 0;   // 有关不掉的（有未保存提示之类）就算了，不影响清理本身
  }
}

/* 只清相册：不碰浏览记录、不碰快捷入口和主题设置。
   清完发个事件，主页的相册模块自己退回「点击选择相册」占位，不用刷新页面。 */
async function clearAlbumOnly(button) {
  if (busy) return;
  busy = true;
  button?.setAttribute("disabled", "");
  try {
    const use = await albumUsage();
    await clearAlbum();
    /* 打戳叫醒已经开着的网页：它们内存里还留着旧清单，不刷新就一直显示老照片 */
    await markAlbumChanged();
    document.dispatchEvent(new Event("album:cleared"));
    const withWallpaper = Boolean(prefs.albumClearsWallpaper);
    if (withWallpaper) document.dispatchEvent(new Event("wallpaper:cleared"));
    const mb = use.total / 1048576;
    const sizeText = mb < 10 ? mb.toFixed(1) : Math.round(mb);
    if (use.count) {
      showToast(withWallpaper
        ? `已清空相册 ${use.count} 张（${sizeText} MB）与动态壁纸，原文件夹没动。`
        : `已清空相册 ${use.count} 张（${sizeText} MB），动态壁纸已保留。`);
    } else {
      showToast(withWallpaper ? "已清空动态壁纸（相册本来就没有照片）。" : "相册里本来就没有照片。");
    }
  } catch (error) {
    showToast(`清空相册失败：${error?.message || error}`);
  } finally {
    busy = false;
    button?.removeAttribute("disabled");
  }
}

async function runClear() {
  if (busy) return;

  const data = buildData();
  const withAlbum = albumSelected();
  const withWallpaper = wallpaperSelected();
  if (!Object.keys(data).length && !withAlbum && !withWallpaper) {
    showToast("一项都没勾，先去「设置 → 数据清理」里选。");
    return;
  }

  const remove = globalThis.chrome?.browsingData?.remove;
  if (typeof remove !== "function" && !withAlbum && !withWallpaper) {
    openNativePage();
    showToast("当前环境不支持直接清除，已打开浏览器清除页。");
    return;
  }

  busy = true;
  const since = Date.now() - prefs.hours * HOUR;
  try {
    /* 必须在 remove 之前数，清完就没得数了 */
    const counts = await countBefore(since);
    const albumCount = withAlbum ? (await albumUsage().catch(() => ({ count: 0 }))).count : 0;
    if (Object.keys(data).length) await remove({ since }, data);
    if (withAlbum) {
      await clearAlbum();
      await markAlbumChanged();
      document.dispatchEvent(new Event("album:cleared"));
    }
    if (withWallpaper) {
      document.dispatchEvent(new Event("wallpaper:cleared"));
    }
    const details = CLEAR_TYPES
      .filter((type) => prefs.types[type.id])
      .map((type) => {
        if (type.local === "album") return `相册照片 ${albumCount} 张`;
        if (type.local === "wallpaper") return "动态壁纸";
        const n = type.count ? counts[type.count] : undefined;
        return Number.isInteger(n) ? `${type.label} ${n} 条` : type.label;
      });
    const label = CLEAR_RANGES.find((item) => item.hours === prefs.hours)?.label ?? "";
    const tail = (withAlbum || withWallpaper) ? "（本地媒体按整库清，不受时间范围限制）" : "（部分类型无法计数）";
    const closed = await closeOtherTabs();
    showToast(`已清除最近 ${label}：${details.join(" · ")}${tail}${closed ? `，并关掉 ${closed} 个标签页` : ""}`);
  } catch (error) {
    showToast(`清除失败：${error?.message || error}`);
  } finally {
    busy = false;
  }
}

export async function initClear() {
  const stored = await read(STORAGE_KEYS.clearPrefs, null);
  prefs = normalizeClearPrefs(stored);

  renderControls();

  $("#album-clear-button")?.addEventListener("click", (event) => clearAlbumOnly(event.currentTarget));

  const button = $("#clear-button");
  if (!button) return;
  button.addEventListener("click", runClear);
  button.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    openNativePage();
  });
}
