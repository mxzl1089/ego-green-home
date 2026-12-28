/* 青芽插件 · 动态壁纸（Wallpaper 风格）
   - 独立存储在 qingya-wallpaper IndexedDB，与相册互不干扰；
   - 监听 album:cleared 事件：点左下角「清空相册」时一并清空壁纸并恢复青芽花园；
   - 启用壁纸时隐藏并暂停 .scene 花园动画，切后台或关闭「动效」自动暂停视频解码；
   - 支持多视频轮换（开新页 / 播完切 / 定时 / 单曲）、平滑淡入淡出、画面对齐、静音音量、暗幕及 M/N/B/P 快捷键。 */

import { showToast } from "../../js/toast.js";
import {
  addWallpaper,
  clearWallpapers,
  getPosterBlob,
  getWallpaperBlob,
  listWallpapers,
  removeWallpaper,
} from "./db.js";
import {
  INTERVAL_OPTIONS,
  MAX_VIDEO_BYTES,
  VIDEO_EXT,
  WALLPAPER_DEFAULT,
  formatBytes,
  normalizePrefs,
  pickNextId,
  pickPrevId,
} from "./logic.js";

const PREFS_KEY = "greenHomeWallpaper";
const REV_KEY = "greenHomeWallpaperRev";
const SYNC_KEY = "greenHomeWallpaperSync";
const POSTER_MAX_EDGE = 1280;
const CROSSFADE_MS = 400;
const HISTORY_LIMIT = 30;

let hostCtx = null;
let prefs = { ...WALLPAPER_DEFAULT };
let items = [];
let stage = null;
let posterEl = null;
let videoSlots = [];
let activeIdx = 0;
let slotUrls = ["", ""];
let fadeTimers = [0, 0];
let posterUrl = "";
let rotateTimer = 0;
let loadToken = 0;
let playingId = "";
let userPaused = false;
let unmuteArmed = false;
let history = [];
let panelRefresh = null;

function activeVideo() {
  return videoSlots[activeIdx] || null;
}

function isMotionPaused() {
  return document.body.classList.contains("no-motion");
}

function isPageReload() {
  try {
    const nav = window.performance?.getEntriesByType?.("navigation")?.[0];
    return nav?.type === "reload";
  } catch {
    return false;
  }
}

async function loadPrefs() {
  try {
    const stored = await chrome.storage.local.get(PREFS_KEY);
    prefs = normalizePrefs(stored?.[PREFS_KEY]);
  } catch {
    prefs = { ...WALLPAPER_DEFAULT };
  }
  return prefs;
}

async function savePrefs(patch) {
  prefs = normalizePrefs({ ...prefs, ...patch });
  try {
    await chrome.storage.local.set({ [PREFS_KEY]: prefs });
  } catch {
    /* 忽略写入失败 */
  }
  return prefs;
}

function markRev() {
  chrome.storage?.local?.set?.({ [REV_KEY]: Date.now() }).catch?.(() => {});
}

function broadcastManualPick(id) {
  chrome.storage?.local?.set?.({ [SYNC_KEY]: { id, at: Date.now() } }).catch?.(() => {});
}

/* 导入时截首帧 WebP 作为垫底图，新标签页打开瞬间零黑屏 */
async function capturePoster(file) {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timeout")), 4500);
      video.onloadeddata = () => { clearTimeout(timer); resolve(); };
      video.onerror = () => { clearTimeout(timer); reject(new Error("decode")); };
    });
    if (video.duration && video.duration > 0.2) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 800);
        video.onseeked = () => { clearTimeout(timer); resolve(); };
        video.currentTime = Math.min(0.15, video.duration / 4);
      });
    }
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) return null;
    const ratio = Math.min(1, POSTER_MAX_EDGE / Math.max(vw, vh));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(vw * ratio)), Math.max(1, Math.round(vh * ratio)));
    canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
    return await canvas.convertToBlob({ type: "image/webp", quality: 0.72 });
  } catch {
    return null;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

function clearSlot(idx) {
  clearTimeout(fadeTimers[idx]);
  fadeTimers[idx] = 0;
  const el = videoSlots[idx];
  if (el) {
    el.pause();
    el.classList.remove("ready", "is-front");
    el.removeAttribute("src");
    el.load();
  }
  if (slotUrls[idx]) {
    URL.revokeObjectURL(slotUrls[idx]);
    slotUrls[idx] = "";
  }
}

function ensureStage() {
  if (stage) return;
  stage = document.createElement("div");
  stage.id = "wp-stage";
  stage.className = "wp-stage";
  stage.setAttribute("aria-hidden", "true");
  stage.innerHTML = `
    <img class="wp-poster" alt="">
    <video class="wp-video" autoplay loop muted playsinline preload="auto"></video>
    <video class="wp-video" autoplay loop muted playsinline preload="auto"></video>
    <div class="wp-scrim"></div>
  `;
  posterEl = stage.querySelector(".wp-poster");
  videoSlots = Array.from(stage.querySelectorAll(".wp-video"));
  videoSlots.forEach((slot) => {
    slot.addEventListener("ended", () => {
      if (slot !== activeVideo()) return;
      if (prefs.mode !== "ended" || items.length < 2) return;
      if (document.hidden || isMotionPaused() || userPaused) return;
      void switchNext();
    });
  });
  document.body.prepend(stage);
}

function applyScrim() {
  if (stage) stage.style.setProperty("--wp-scrim", String(prefs.scrim));
}

function applyFit() {
  if (stage) stage.dataset.fit = prefs.fit;
}

function syncLoopMode() {
  const el = activeVideo();
  if (!el) return;
  el.loop = prefs.mode !== "ended" || items.length < 2;
}

function armGestureUnmute() {
  if (unmuteArmed) return;
  unmuteArmed = true;
  const unlock = () => {
    unmuteArmed = false;
    const el = activeVideo();
    if (!el || !document.body.classList.contains("wp-active")) return;
    if (prefs.muted || prefs.volume <= 0 || userPaused) return;
    el.volume = prefs.volume;
    el.muted = false;
    el.play().catch(() => {});
  };
  document.addEventListener("pointerdown", unlock, { capture: true, once: true });
  document.addEventListener("keydown", unlock, { capture: true, once: true });
}

function applyAudio(targetEl = activeVideo()) {
  if (!targetEl) return;
  targetEl.volume = prefs.volume;
  if (prefs.muted || prefs.volume <= 0) {
    targetEl.muted = true;
    return;
  }
  targetEl.muted = false;
  if (!document.hidden && !isMotionPaused() && !userPaused) {
    const attempt = targetEl.play();
    if (attempt?.catch) {
      attempt.catch(() => {
        /* 浏览器拦截未交互出声：先静音保画面流畅，等用户首次点击页面自动恢复音量 */
        targetEl.muted = true;
        targetEl.play().catch(() => {});
        armGestureUnmute();
      });
    }
  }
}

function syncPlaybackState() {
  const el = activeVideo();
  if (!el || !document.body.classList.contains("wp-active")) return;
  syncLoopMode();
  if (document.hidden || isMotionPaused() || userPaused) {
    el.pause();
    return;
  }
  applyAudio(el);
  if (el.paused) {
    el.play().catch(() => {
      el.muted = true;
      el.play().catch(() => {});
    });
  }
}

function stopRotateTimer() {
  clearInterval(rotateTimer);
  rotateTimer = 0;
}

function scheduleRotate() {
  stopRotateTimer();
  if (!hostCtx?.isEnabled() || items.length < 2 || prefs.mode !== "interval") return;
  rotateTimer = setInterval(() => {
    if (document.hidden || isMotionPaused() || userPaused) return;
    void switchNext();
  }, prefs.intervalMin * 60 * 1000);
}

function releaseMedia() {
  loadToken += 1;
  playingId = "";
  userPaused = false;
  clearSlot(0);
  clearSlot(1);
  if (posterEl) {
    posterEl.removeAttribute("src");
    posterEl.classList.remove("on");
  }
  if (posterUrl) {
    URL.revokeObjectURL(posterUrl);
    posterUrl = "";
  }
}

function deactivate() {
  stopRotateTimer();
  releaseMedia();
  document.body.classList.remove("wp-active");
}

async function playById(id, { persist = false, broadcast = false, pushHistory = false } = {}) {
  if (!hostCtx?.isEnabled() || !items.length) {
    deactivate();
    return;
  }
  const target = items.find((entry) => entry.id === id) || items[0];
  if (!target) {
    deactivate();
    return;
  }
  if (pushHistory && playingId && playingId !== target.id) {
    history.push(playingId);
    if (history.length > HISTORY_LIMIT) history.shift();
  }
  userPaused = false;
  if (persist && target.id !== prefs.currentId) {
    await savePrefs({ currentId: target.id });
  } else if (persist) {
    prefs.currentId = target.id;
  }
  if (broadcast) broadcastManualPick(target.id);

  ensureStage();
  applyScrim();
  applyFit();
  document.body.classList.add("wp-active");

  const token = ++loadToken;
  const [posterBlob, videoBlob] = await Promise.all([
    getPosterBlob(target.id),
    getWallpaperBlob(target.id),
  ]);
  if (token !== loadToken) return;
  if (!videoBlob) {
    deactivate();
    return;
  }

  const prevIdx = activeIdx;
  const prevEl = videoSlots[prevIdx];
  const hasVisiblePrev = Boolean(playingId && prevEl && prevEl.classList.contains("ready") && slotUrls[prevIdx]);
  const nextIdx = hasVisiblePrev ? 1 - prevIdx : prevIdx;
  const nextEl = videoSlots[nextIdx];

  clearSlot(nextIdx);
  const nextVideoUrl = URL.createObjectURL(videoBlob);
  slotUrls[nextIdx] = nextVideoUrl;

  const nextPosterUrl = posterBlob ? URL.createObjectURL(posterBlob) : "";
  if (!hasVisiblePrev) {
    if (posterUrl) URL.revokeObjectURL(posterUrl);
    posterUrl = nextPosterUrl;
    if (posterUrl) {
      posterEl.src = posterUrl;
      posterEl.classList.add("on");
    } else {
      posterEl.removeAttribute("src");
      posterEl.classList.remove("on");
    }
  } else if (nextPosterUrl) {
    /* 交叉淡入时保持旧画面在底层不闪屏，淡入结束后再静默更新垫底封面 */
    if (posterUrl) URL.revokeObjectURL(posterUrl);
    posterUrl = nextPosterUrl;
  }

  activeIdx = nextIdx;
  playingId = target.id;

  if (hasVisiblePrev) {
    prevEl.muted = true;
    prevEl.classList.remove("is-front");
    nextEl.classList.add("is-front");
  } else {
    nextEl.classList.add("is-front");
  }

  let revealed = false;
  const reveal = () => {
    if (revealed || token !== loadToken) return;
    revealed = true;
    nextEl.classList.add("ready");
    if (hasVisiblePrev) {
      const delay = isMotionPaused() ? 0 : CROSSFADE_MS;
      clearTimeout(fadeTimers[prevIdx]);
      fadeTimers[prevIdx] = setTimeout(() => {
        if (activeIdx === prevIdx) return;
        clearSlot(prevIdx);
        if (posterUrl && posterEl) {
          posterEl.src = posterUrl;
          posterEl.classList.add("on");
        }
      }, delay);
    }
  };

  nextEl.addEventListener("playing", reveal, { once: true });
  nextEl.addEventListener("loadeddata", () => {
    if (isMotionPaused() || document.hidden) reveal();
  }, { once: true });

  nextEl.loop = prefs.mode !== "ended" || items.length < 2;
  nextEl.muted = true;
  nextEl.src = nextVideoUrl;
  syncPlaybackState();
  scheduleRotate();
  panelRefresh?.();
}

async function switchNext() {
  if (!items.length) return;
  const ids = items.map((entry) => entry.id);
  const nextId = pickNextId(ids, playingId || prefs.currentId, prefs.order);
  await playById(nextId, { persist: true, broadcast: false, pushHistory: true });
}

async function switchPrev() {
  if (!items.length) return;
  const ids = items.map((entry) => entry.id);
  const current = playingId || prefs.currentId;
  let prevId = "";
  while (history.length) {
    const candidate = history.pop();
    if (candidate && candidate !== current && ids.includes(candidate)) {
      prevId = candidate;
      break;
    }
  }
  if (!prevId) prevId = pickPrevId(ids, current, prefs.order);
  await playById(prevId, { persist: true, broadcast: false, pushHistory: false });
}

async function refreshFromStorage(advanceOnTab = false) {
  await loadPrefs();
  items = await listWallpapers();
  if (!hostCtx?.isEnabled() || !items.length) {
    deactivate();
    panelRefresh?.();
    return;
  }
  const ids = items.map((entry) => entry.id);
  let targetId = ids.includes(prefs.currentId) ? prefs.currentId : ids[0];
  if (advanceOnTab && prefs.mode === "tab" && ids.length > 1) {
    targetId = pickNextId(ids, prefs.currentId, prefs.order);
    await savePrefs({ currentId: targetId });
  }
  await playById(targetId, { persist: false, broadcast: false, pushHistory: false });
}

async function handleClearAll(fromAlbumEvent = false) {
  await clearWallpapers();
  items = [];
  history = [];
  await savePrefs({ currentId: "" });
  deactivate();
  markRev();
  panelRefresh?.();
  if (!fromAlbumEvent) showToast("已清空动态壁纸，恢复青芽花园");
}

async function importFiles(fileList) {
  const files = Array.from(fileList || []).filter((file) => VIDEO_EXT.test(file.name) || Boolean(file.type && file.type.startsWith("video/")));
  if (!files.length) {
    showToast("请选择 mp4 / webm / mov / m4v 视频文件");
    return;
  }
  let added = 0;
  let oversized = 0;
  let firstId = "";
  for (const file of files) {
    if (file.size > MAX_VIDEO_BYTES) {
      oversized += 1;
      continue;
    }
    const id = `${file.name}::${file.size}`;
    const poster = await capturePoster(file);
    items = await addWallpaper(
      { id, name: file.name, size: file.size, addedAt: Date.now() },
      file,
      poster
    );
    if (!firstId) firstId = id;
    added += 1;
  }
  if (added) {
    if (hostCtx && !hostCtx.isEnabled()) await hostCtx.setEnabled(true);
    markRev();
    await playById(firstId, { persist: true, broadcast: true, pushHistory: true });
  }
  const parts = [];
  if (added) parts.push(`已导入 ${added} 段壁纸`);
  if (oversized) parts.push(`超 200MB 跳过 ${oversized} 个`);
  if (parts.length) showToast(parts.join(" · "));
  panelRefresh?.();
}

let booted = false;

export default {
  id: "wallpaper",
  name: "动态壁纸",
  version: "1.1.0",
  summary: "Wallpaper 风格动态视频背景：支持多视频轮换、平滑过渡、画面对齐、音量与静音控制、画面暗幕调节，并与清空相册联动一键恢复花园。",
  defaultEnabled: true,

  async boot(ctx) {
    hostCtx = ctx;
    if (!booted) {
      booted = true;
      document.addEventListener("visibilitychange", syncPlaybackState);
      document.addEventListener("motion:change", syncPlaybackState);
      /* 进/出往返缓存（从新标签页搜索后点“后退”）会触发 pagehide，不能把媒体提前释放掉；
         真正离页才释放，从缓存恢复时再把被浏览器暂停的播放续上 */
      window.addEventListener("pagehide", (event) => {
        if (!event.persisted) releaseMedia();
      });
      window.addEventListener("pageshow", (event) => {
        if (event.persisted) syncPlaybackState();
      });
      /* 监听独立壁纸清理事件（由「设置 → 数据清理」中的勾选或联动开关按需触发） */
      document.addEventListener("wallpaper:cleared", () => {
        void handleClearAll(true);
      });
      /* 纯享 / 极简赏图快捷控制：M 静音、N 下一段、B 上一段、P 暂停/继续 */
      document.addEventListener("keydown", (event) => {
        if (!document.body.classList.contains("wp-active")) return;
        if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
        if (document.querySelector("dialog[open]")) return;
        const t = event.target;
        if (t instanceof Element && t.closest("input, textarea, select, [contenteditable='true']")) return;
        const key = event.key.toLowerCase();
        if (key === "m") {
          event.preventDefault();
          const nextMuted = !prefs.muted;
          const nextVol = !nextMuted && prefs.volume <= 0 ? 0.4 : prefs.volume;
          void savePrefs({ muted: nextMuted, volume: nextVol }).then(() => {
            applyAudio();
            panelRefresh?.();
            showToast(prefs.muted ? "壁纸声音：已静音" : `壁纸声音：${Math.round(prefs.volume * 100)}%`);
          });
        } else if (key === "n") {
          event.preventDefault();
          if (items.length < 2) {
            showToast("当前只有 1 段壁纸");
            return;
          }
          void switchNext();
        } else if (key === "b") {
          event.preventDefault();
          if (items.length < 2) {
            showToast("当前只有 1 段壁纸");
            return;
          }
          void switchPrev();
        } else if (key === "p") {
          event.preventDefault();
          userPaused = !userPaused;
          syncPlaybackState();
          showToast(userPaused ? "壁纸：已暂停" : "壁纸：继续播放");
        }
      });
      chrome.storage?.onChanged?.addListener((changes, area) => {
        if (area !== "local") return;
        if (changes[REV_KEY] || changes.greenHomePlugins) {
          void refreshFromStorage(false);
          return;
        }
        if (changes[PREFS_KEY]) {
          /* 仅同步设置项，不因新标签页轮换 currentId 而连坐切换已打开的旧标签页 */
          prefs = normalizePrefs(changes[PREFS_KEY].newValue);
          applyScrim();
          applyFit();
          applyAudio();
          syncLoopMode();
          scheduleRotate();
          panelRefresh?.();
        }
        if (changes[SYNC_KEY]) {
          const syncId = changes[SYNC_KEY].newValue?.id;
          if (syncId && syncId !== playingId && document.body.classList.contains("wp-active")) {
            void playById(syncId, { persist: false, broadcast: false, pushHistory: false });
          }
        }
      });
    }
    /* F5 刷新当前页停留在原壁纸，仅真正打开新标签页时按「开新页换」轮换 */
    await refreshFromStorage(!isPageReload());
  },

  renderPanel(body, ctx) {
    hostCtx = ctx;

    const switchRow = document.createElement("div");
    switchRow.className = "plugin-switch";
    const switchLabel = document.createElement("span");
    switchLabel.textContent = "启用动态壁纸";
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "plugin-toggle";
    toggle.setAttribute("role", "switch");
    switchRow.append(switchLabel, toggle);

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = "video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v";
    fileInput.multiple = true;
    fileInput.hidden = true;
    fileInput.addEventListener("change", async (event) => {
      /* FileList 是实时的：必须先拷贝成数组再清空 value，否则会被立刻清成空列表 */
      const files = Array.from(event.target.files || []);
      event.target.value = "";
      if (!files.length) return;
      importBtn.disabled = true;
      importBtn.textContent = "导入中…";
      try {
        await importFiles(files);
      } finally {
        importBtn.disabled = false;
        importBtn.textContent = "导入视频";
      }
    });

    const toolbar = document.createElement("div");
    toolbar.className = "wp-toolbar";
    const importBtn = document.createElement("button");
    importBtn.type = "button";
    importBtn.className = "plugin-secondary";
    importBtn.textContent = "导入视频";
    importBtn.addEventListener("click", () => fileInput.click());

    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "plugin-secondary";
    nextBtn.textContent = "换下一段";
    nextBtn.addEventListener("click", () => { void switchNext(); });

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "plugin-secondary";
    clearBtn.textContent = "清空恢复花园";
    clearBtn.addEventListener("click", () => { void handleClearAll(false); });
    toolbar.append(importBtn, nextBtn, clearBtn);

    /* 轮换模式 + 顺序/随机 + 定时间隔 */
    const modeBlock = document.createElement("div");
    modeBlock.className = "wp-block";
    const modeTitle = document.createElement("div");
    modeTitle.className = "wp-label";
    modeTitle.textContent = "轮换方式";
    const modeSeg = document.createElement("div");
    modeSeg.className = "wp-seg";
    const modeDefs = [
      { id: "tab", label: "开新页换" },
      { id: "ended", label: "播完切" },
      { id: "interval", label: "定时轮换" },
      { id: "single", label: "单曲循环" },
    ];
    const modeBtns = modeDefs.map((def) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "wp-chip";
      btn.dataset.mode = def.id;
      btn.textContent = def.label;
      btn.addEventListener("click", async () => {
        await savePrefs({ mode: def.id });
        syncLoopMode();
        scheduleRotate();
        paint();
      });
      modeSeg.append(btn);
      return btn;
    });

    const subRow = document.createElement("div");
    subRow.className = "wp-subrow";
    const orderBtns = [
      { id: "sequential", label: "顺序" },
      { id: "random", label: "随机" },
    ].map((def) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "wp-chip";
      btn.dataset.order = def.id;
      btn.textContent = def.label;
      btn.addEventListener("click", async () => {
        await savePrefs({ order: def.id });
        paint();
      });
      subRow.append(btn);
      return btn;
    });

    const intervalWrap = document.createElement("div");
    intervalWrap.className = "wp-interval";
    const intervalBtns = INTERVAL_OPTIONS.map((mins) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "wp-chip";
      btn.dataset.min = String(mins);
      btn.textContent = `${mins} 分钟`;
      btn.addEventListener("click", async () => {
        await savePrefs({ intervalMin: mins });
        scheduleRotate();
        paint();
      });
      intervalWrap.append(btn);
      return btn;
    });
    subRow.append(intervalWrap);
    modeBlock.append(modeTitle, modeSeg, subRow);

    /* 画面对齐：居中 / 居上 / 完整适应 */
    const fitBlock = document.createElement("div");
    fitBlock.className = "wp-block";
    const fitTitle = document.createElement("div");
    fitTitle.className = "wp-label";
    fitTitle.textContent = "画面对齐";
    const fitSeg = document.createElement("div");
    fitSeg.className = "wp-seg";
    const fitBtns = [
      { id: "cover-center", label: "铺满居中" },
      { id: "cover-top", label: "铺满居上" },
      { id: "contain", label: "完整适应" },
    ].map((def) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "wp-chip";
      btn.dataset.fit = def.id;
      btn.textContent = def.label;
      btn.addEventListener("click", async () => {
        await savePrefs({ fit: def.id });
        applyFit();
        paint();
      });
      fitSeg.append(btn);
      return btn;
    });
    fitBlock.append(fitTitle, fitSeg);

    /* 声音控制：静音开关 + 音量滑块 */
    const audioBlock = document.createElement("div");
    audioBlock.className = "wp-block";
    const audioHead = document.createElement("div");
    audioHead.className = "wp-label-row";
    const audioTitle = document.createElement("span");
    audioTitle.className = "wp-label";
    audioTitle.textContent = "背景声音";
    const muteBtn = document.createElement("button");
    muteBtn.type = "button";
    muteBtn.className = "wp-chip";
    muteBtn.addEventListener("click", async () => {
      await savePrefs({ muted: !prefs.muted });
      applyAudio();
      paint();
    });
    audioHead.append(audioTitle, muteBtn);

    const volRow = document.createElement("div");
    volRow.className = "wp-slider-row";
    const volRange = document.createElement("input");
    volRange.type = "range";
    volRange.min = "0";
    volRange.max = "100";
    volRange.step = "1";
    const volVal = document.createElement("span");
    volVal.className = "wp-val";
    volRange.addEventListener("input", () => {
      const volume = Number(volRange.value) / 100;
      prefs = normalizePrefs({ ...prefs, volume, muted: volume === 0 ? true : prefs.muted });
      applyAudio();
      volVal.textContent = `${Math.round(prefs.volume * 100)}%`;
      muteBtn.textContent = prefs.muted ? "已静音" : "有声";
      muteBtn.classList.toggle("on", !prefs.muted);
    });
    volRange.addEventListener("change", async () => {
      await savePrefs({ volume: prefs.volume, muted: prefs.muted });
    });
    volRow.append(volRange, volVal);
    audioBlock.append(audioHead, volRow);

    /* 画面暗幕滑块 */
    const scrimBlock = document.createElement("div");
    scrimBlock.className = "wp-block";
    const scrimHead = document.createElement("div");
    scrimHead.className = "wp-label-row";
    const scrimTitle = document.createElement("span");
    scrimTitle.className = "wp-label";
    scrimTitle.textContent = "画面暗幕（护眼与文字清晰度）";
    const scrimVal = document.createElement("span");
    scrimVal.className = "wp-val";
    scrimHead.append(scrimTitle, scrimVal);

    const scrimRange = document.createElement("input");
    scrimRange.type = "range";
    scrimRange.min = "0";
    scrimRange.max = "70";
    scrimRange.step = "2";
    scrimRange.addEventListener("input", () => {
      const scrim = Number(scrimRange.value) / 100;
      prefs = normalizePrefs({ ...prefs, scrim });
      applyScrim();
      scrimVal.textContent = `${Math.round(prefs.scrim * 100)}%`;
    });
    scrimRange.addEventListener("change", async () => {
      await savePrefs({ scrim: prefs.scrim });
    });
    scrimBlock.append(scrimHead, scrimRange);

    /* 已导入视频列表 */
    const listWrap = document.createElement("div");
    listWrap.className = "wp-list";

    const note = document.createElement("p");
    note.className = "plugin-meta";
    note.textContent = "支持 mp4 / webm / mov / m4v（单段 ≤ 200 MB）。快捷键：M 静音、N 下一段、B 上一段、P 暂停；可在「设置 → 数据清理」决定是否随相册一并清空。";

    const paint = () => {
      const on = ctx.isEnabled();
      toggle.classList.toggle("on", on);
      toggle.setAttribute("aria-checked", String(on));
      toggle.textContent = on ? "已启用" : "已停用";

      nextBtn.disabled = items.length < 2;
      clearBtn.disabled = items.length === 0;

      modeBtns.forEach((btn) => btn.classList.toggle("on", btn.dataset.mode === prefs.mode));
      orderBtns.forEach((btn) => btn.classList.toggle("on", btn.dataset.order === prefs.order));
      intervalWrap.hidden = prefs.mode !== "interval";
      intervalBtns.forEach((btn) => btn.classList.toggle("on", Number(btn.dataset.min) === prefs.intervalMin));
      fitBtns.forEach((btn) => btn.classList.toggle("on", btn.dataset.fit === prefs.fit));

      muteBtn.textContent = prefs.muted ? "已静音" : "有声";
      muteBtn.classList.toggle("on", !prefs.muted);
      volRange.value = String(Math.round(prefs.volume * 100));
      volVal.textContent = `${Math.round(prefs.volume * 100)}%`;

      scrimRange.value = String(Math.round(prefs.scrim * 100));
      scrimVal.textContent = `${Math.round(prefs.scrim * 100)}%`;

      listWrap.replaceChildren();
      if (!items.length) {
        const empty = document.createElement("p");
        empty.className = "wp-empty";
        empty.textContent = "还没有导入视频，点「导入视频」即可启用动态背景";
        listWrap.append(empty);
        return;
      }
      const currentActiveId = playingId || prefs.currentId;
      for (const item of items) {
        const row = document.createElement("div");
        row.className = "wp-item";
        if (item.id === currentActiveId) row.classList.add("active");

        const pick = document.createElement("button");
        pick.type = "button";
        pick.className = "wp-item-name";
        pick.textContent = item.name;
        pick.title = `${item.name} (${formatBytes(item.size)})`;
        pick.addEventListener("click", () => {
          void playById(item.id, { persist: true, broadcast: true, pushHistory: true });
        });

        const size = document.createElement("span");
        size.className = "wp-item-size";
        size.textContent = formatBytes(item.size);

        const del = document.createElement("button");
        del.type = "button";
        del.className = "wp-item-del";
        del.setAttribute("aria-label", `移除 ${item.name}`);
        del.textContent = "×";
        del.addEventListener("click", async () => {
          items = await removeWallpaper(item.id);
          history = history.filter((entry) => entry !== item.id);
          markRev();
          if (!items.length) {
            await savePrefs({ currentId: "" });
            deactivate();
          } else if (item.id === (playingId || prefs.currentId)) {
            await playById(items[0].id, { persist: true, broadcast: true, pushHistory: false });
          } else {
            syncLoopMode();
          }
          paint();
        });

        row.append(pick, size, del);
        listWrap.append(row);
      }
    };

    toggle.addEventListener("click", async () => {
      const next = !ctx.isEnabled();
      await ctx.setEnabled(next);
      if (next) await refreshFromStorage(false);
      else deactivate();
      paint();
    });

    panelRefresh = paint;
    paint();
    body.append(switchRow, fileInput, toolbar, modeBlock, fitBlock, audioBlock, scrimBlock, listWrap, note);
  },
};
