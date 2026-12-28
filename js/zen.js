/* 极简观赏模式（三态原地切换）：
   完整主页 → 极简模式（方案 A 现代时钟 + 极淡日期 + 通透搜索框）→ 纯享壁纸（连时钟与搜索一并隐去）→ 完整主页。
   - 点击小眼睛进入极简/纯享时同时请求页面全屏（Fullscreen API），浏览器控件全部隐藏；
   - Esc：任意观赏态一键回到完整主页（不与弹窗、相册展开态冲突），浏览器退出全屏时极简状态同步复位；
   - / 键：纯享壁纸下直接按 / 立刻切回极简并聚焦搜索框；
   - 状态同步写入 localStorage（首屏零闪烁）与 chrome.storage.local（跨标签页同步）。 */

import { $ } from "./dom.js";
import { nextZenMode, normalizeZenMode, zenUsesFullscreen } from "./zen-mode.js";

const ZEN_KEY = "greenHomeZen";

const MODE_META = {
  "": { label: "进入极简模式", title: "极简模式（时钟 + 搜索，再点全屏纯享）" },
  zen: { label: "进入全屏纯享壁纸", title: "当前：极简模式（再点进入全屏纯享，Esc 退出）" },
  pure: { label: "恢复完整主页", title: "当前：全屏纯享（再点或按 Esc 恢复主页，按 / 搜索）" },
};

/* 页面级全屏：只有请求全屏的按钮才会触发，无用户手势时静默失败即可 */
function enterFullscreen() {
  if (document.fullscreenElement) return;
  document.documentElement.requestFullscreen?.().catch?.(() => {});
}

function exitFullscreen() {
  if (!document.fullscreenElement) return;
  document.exitFullscreen?.().catch?.(() => {});
}

function readLocal() {
  try {
    return normalizeZenMode(localStorage.getItem(ZEN_KEY));
  } catch {
    return "";
  }
}

function writeLocal(mode) {
  try {
    if (mode) localStorage.setItem(ZEN_KEY, mode);
    else localStorage.removeItem(ZEN_KEY);
  } catch {
    /* 隐私模式或存储受限时忽略 */
  }
}

function isTyping(target) {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest("input, textarea, select, [contenteditable='true']"));
}

export function initZen() {
  const button = $("#zen-button");
  if (!button) return;

  let current = readLocal();

  const apply = (raw, persist = false) => {
    current = normalizeZenMode(raw);
    const root = document.documentElement;
    if (current) root.dataset.zen = current;
    else delete root.dataset.zen;

    const meta = MODE_META[current];
    button.setAttribute("aria-pressed", String(Boolean(current)));
    button.setAttribute("aria-label", meta.label);
    button.title = meta.title;

    if (persist) {
      writeLocal(current);
      chrome.storage?.local?.set?.({ [ZEN_KEY]: current }).catch?.(() => {});
    }
  };

  apply(current, false);

  chrome.storage?.local?.get?.(ZEN_KEY).then((stored) => {
    if (stored && Object.prototype.hasOwnProperty.call(stored, ZEN_KEY)) {
      const next = normalizeZenMode(stored[ZEN_KEY]);
      writeLocal(next);
      apply(next, false);
    }
  }).catch(() => {});

  button.addEventListener("click", () => {
    const next = nextZenMode(current);
    apply(next, true);
    if (zenUsesFullscreen(next)) enterFullscreen();
    else exitFullscreen();
  });

  /* 浏览器自己退出了全屏（Esc / F11 / 切系统全屏）：极简状态跟着复位，
     保证「小眼睛亮着 = 正在全屏观赏」永远一致 */
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement && zenUsesFullscreen(current)) apply("", true);
  });

  document.addEventListener("keydown", (event) => {
    if (!current) return;
    if (document.querySelector("dialog[open]")) return;

    if (event.key === "Escape") {
      if ($("#media-mini")?.classList.contains("zoomed")) return;
      apply("", true);
      exitFullscreen();
      return;
    }

    /* 纯享壁纸下按 / 键：立刻浮出极简搜索框并聚焦，随手搜完即走 */
    if (current === "pure" && event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey && !isTyping(event.target)) {
      event.preventDefault();
      exitFullscreen();
      apply("zen", true);
      $("#search-input")?.focus();
    }
  });

  chrome.storage?.onChanged?.addListener((changes, area) => {
    if (area === "local" && changes[ZEN_KEY]) {
      const next = normalizeZenMode(changes[ZEN_KEY].newValue);
      writeLocal(next);
      apply(next, false);
    }
  });
}
