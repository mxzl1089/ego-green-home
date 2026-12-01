/* 相册：悬停铺开 → 滚轮以鼠标为原点放大 → 移开立刻收回。
   内存只有一张图：切图时立刻 revoke 上一个 objectURL，页面关闭再兜底清一次。 */

import { $ } from "./dom.js";
import { ALBUM, MEDIA_EXT, VIDEO_EXT } from "./config.js";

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

export function initAlbum() {
  const root = $("#media-mini");
  const view = $("#media-view");
  const range = $("#media-range");
  const counter = $("#media-counter");
  const input = $("#media-input");
  if (!root || !view || !range || !counter || !input) return;

  let files = [];
  let index = 0;
  let hoverTimer = 0;
  let scale = 1;
  let shiftX = 0;
  let shiftY = 0;
  let objectUrl = "";

  const currentMedia = () => view.querySelector("img,video");

  /* 按媒体真实比例算展开尺寸：16:9 就是 16:9 的窗口，竖图就是竖窗，
     同时受窗口 86% 宽 / 顶栏以下高度约束。 */
  function layout(el) {
    if (!el) return;
    const natW = el.naturalWidth || el.videoWidth || 16;
    const natH = el.naturalHeight || el.videoHeight || 9;
    const ratio = natW / natH;
    const maxWidth = Math.min(window.innerWidth - PANEL_SIDE * 2, PANEL_MAX_WIDTH);
    const maxHeight = Math.max(
      160,
      Math.min(window.innerHeight - PANEL_TOP - PANEL_BOTTOM_SAFE - PANEL_FOOT, PANEL_MAX_HEIGHT)
    );
    let width = maxWidth;
    let height = width / ratio;
    if (height > maxHeight) {
      height = maxHeight;
      width = height * ratio;
    }
    root.style.setProperty("--media-w", `${Math.round(width)}px`);
    root.style.setProperty("--media-h", `${Math.round(height)}px`);
  }

  function syncRange() {
    const max = Number(range.max) || 0;
    const value = Number(range.value) || 0;
    range.style.setProperty("--progress", max > 0 ? `${(value / max) * 100}%` : "0%");
  }

  function releaseMedia() {
    const el = currentMedia();
    if (el) {
      el.removeAttribute("src");
      if (el.tagName === "VIDEO") el.load();
      el.remove();
    }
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

  function show() {
    resetZoom();
    releaseMedia();

    if (!files.length) {
      counter.textContent = "0 / 0";
      range.max = 0;
      syncRange();
      return;
    }

    const file = files[index];
    const isVideo = VIDEO_EXT.test(file.name);
    objectUrl = URL.createObjectURL(file);

    const el = document.createElement(isVideo ? "video" : "img");
    el.src = objectUrl;
    if (isVideo) {
      /* 小图不要原生控件，缩略图才干净；展开时（含展开状态下翻页）才打开 */
      el.controls = root.classList.contains("zoomed");
      el.preload = "metadata";
    } else {
      el.alt = file.name;
      el.decoding = "async";
    }
    view.append(el);
    layout(el);
    if (isVideo) {
      el.addEventListener("loadedmetadata", () => layout(el), { once: true });
    } else {
      el.addEventListener("load", () => layout(el), { once: true });
    }

    counter.textContent = `${index + 1} / ${files.length}`;
    range.max = Math.max(0, files.length - 1);
    range.value = index;
    syncRange();
  }

  function jump(next) {
    if (!files.length) return;
    const target = Math.max(0, Math.min(next, files.length - 1));
    if (target === index) return;
    index = target;
    show();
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

  root.addEventListener("mouseenter", () => {
    if (!files.length) return;
    const el = currentMedia();
    layout(el);
    if (el?.tagName === "VIDEO") el.controls = true;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => root.classList.add("zoomed"), ALBUM.hoverDelay);
  });

  root.addEventListener("mouseleave", () => {
    clearTimeout(hoverTimer);
    root.classList.remove("zoomed");
    resetZoom();
    const el = currentMedia();
    if (el?.tagName === "VIDEO") el.controls = false;
  });

  view.addEventListener("wheel", zoomAt, { passive: false });
  view.addEventListener("dblclick", resetZoom);

  input.addEventListener("change", (event) => {
    files = Array.from(event.target.files || [])
      .filter((file) => MEDIA_EXT.test(file.name))
      .sort((a, b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true }));
    index = 0;
    root.classList.toggle("ready", files.length > 0);
    show();
  });

  range.addEventListener("input", (event) => jump(Number(event.target.value)));

  document.addEventListener("keydown", (event) => {
    if (!files.length || event.altKey || event.ctrlKey || event.metaKey) return;
    /* Esc：放大后想马上收回去，不用把鼠标甩到屏幕边缘 */
    if (event.key === "Escape" && root.classList.contains("zoomed")) {
      root.classList.remove("zoomed");
      resetZoom();
      return;
    }
    /* 不再要求鼠标悬停在相册上：缩略图只有 136×92，很难一直压着按方向键 */
    if (isTyping(event.target)) return;
    if (NEXT_KEYS.has(event.key)) {
      event.preventDefault();
      jump(index + 1);
    } else if (PREV_KEYS.has(event.key)) {
      event.preventDefault();
      jump(index - 1);
    }
  });

  let resizeTimer = 0;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => layout(currentMedia()), 150);
  });

  window.addEventListener("pagehide", () => {
    resetZoom();
    releaseMedia();
  });

  const picker = $("#media-pick");
  if (picker) picker.addEventListener("click", () => input.click());
}
