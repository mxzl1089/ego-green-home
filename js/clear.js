/* 左下角「清除数据」胶囊：按设置面板里保存的配置一键直清，无弹窗。
   清完在左下角冒泡提示：能数的报条数，官方没计数接口的只写名字，不编数字。
   右键胶囊 = 浏览器原生清除页，处理扩展无权清的「网站设置」「托管应用数据」。

   扩展新的清理类型/时间段：只改 config.js 的 CLEAR_TYPES / CLEAR_RANGES，本文件不用动。 */

import { $, $$ } from "./dom.js";
import { CLEAR_DEFAULT_HOURS, CLEAR_RANGES, CLEAR_TYPES, STORAGE_KEYS } from "./config.js";
import { read, write } from "./store.js";

const HOUR = 3600000;
const TOAST_MS = 4500;

const defaultPrefs = () => ({
  hours: CLEAR_DEFAULT_HOURS,
  types: Object.fromEntries(CLEAR_TYPES.map((type) => [type.id, type.defaultOn]))
});

let prefs = defaultPrefs();
let toastTimer = 0;
/* 清理要几百毫秒到几秒，期间连点会重复调 browsingData.remove */
let busy = false;

function openNativePage() {
  globalThis.chrome?.tabs?.create({ url: "chrome://settings/clearBrowserData" });
}

function save() {
  write(STORAGE_KEYS.clearPrefs, prefs);
}

function showToast(text) {
  const toast = $("#clear-toast");
  if (!toast) return;
  toast.textContent = text;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), TOAST_MS);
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

async function runClear() {
  if (busy) return;

  const data = buildData();
  if (!Object.keys(data).length) {
    showToast("一项都没勾，先去「自定义 → 清除数据」里选。");
    return;
  }

  const remove = globalThis.chrome?.browsingData?.remove;
  if (typeof remove !== "function") {
    openNativePage();
    showToast("当前环境不支持直接清除，已打开浏览器清除页。");
    return;
  }

  busy = true;
  const since = Date.now() - prefs.hours * HOUR;
  try {
    /* 必须在 remove 之前数，清完就没得数了 */
    const counts = await countBefore(since);
    await remove({ since }, data);
    const details = CLEAR_TYPES
      .filter((type) => prefs.types[type.id])
      .map((type) => {
        const n = type.count ? counts[type.count] : undefined;
        return Number.isInteger(n) ? `${type.label} ${n} 条` : type.label;
      });
    const label = CLEAR_RANGES.find((item) => item.hours === prefs.hours)?.label ?? "";
    showToast(`已清除最近 ${label}：${details.join(" · ")}（部分类型无法计数）`);
  } catch (error) {
    showToast(`清除失败：${error?.message || error}`);
  } finally {
    busy = false;
  }
}

export async function initClear() {
  const stored = await read(STORAGE_KEYS.clearPrefs, null);
  if (stored && typeof stored === "object") {
    const known = CLEAR_RANGES.map((item) => item.hours);
    prefs = {
      hours: known.includes(Number(stored.hours)) ? Number(stored.hours) : CLEAR_DEFAULT_HOURS,
      types: Object.fromEntries(CLEAR_TYPES.map((type) => [type.id, stored.types?.[type.id] ?? type.defaultOn]))
    };
  }

  renderControls();

  const button = $("#clear-button");
  if (!button) return;
  button.addEventListener("click", runClear);
  button.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    openNativePage();
  });
}
