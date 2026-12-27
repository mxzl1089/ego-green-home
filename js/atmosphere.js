/* 氛围与动效层：时段（清晨/白天/黄昏/夜晚）、季节（春夏秋冬）、
   三层鼠标视差、花园彩蛋合集（日月/云朵/蘑菇/青蛙/蝴蝶/夜空许愿流星）、
   以及不写存储的临时「预览」浮层。所有动效均受 motionOn() 与 body.no-motion 控制。 */

import { $, $$ } from "./dom.js";
import { motionOn } from "./motion.js";

export const DAYPARTS = ["dawn", "day", "dusk", "night"];
export const SEASONS = ["spring", "summer", "autumn", "winter"];

/* 时段边界单一真源（小时，支持小数）：05:00 清晨、08:00 白天、17:00 黄昏、19:30 入夜 */
export const DAYPART_BOUNDS = Object.freeze({
  dawn: 5,
  day: 8,
  dusk: 17,
  night: 19.5,
});

/* 各时段对应的代表钟点（与日出 5:00 / 日落 19:30 弧线完全对齐） */
const PREVIEW_HOURS = { dawn: 6.1, day: 12.25, dusk: 18.8, night: 23.0 };

const FROG_DAYPART_LINES = {
  dawn: ["早安呀，露水还亮晶晶的。", "新的一天，慢慢热身就好。"],
  day: ["喝口水，起来伸个懒腰吧。", "今天也在认真生长。"],
  dusk: ["傍晚风很温柔，慢慢收个尾吧。", "太阳快下班了，你也歇一口气。"],
  night: ["夜深啦，别熬太晚，早点休息。", "星星都在陪你，累了就合上眼吧。"],
};

const FROG_SEASON_LINES = {
  spring: "春风吹过，樱花掉进草坡里了。",
  summer: "夏天要多喝水，记得吹吹风。",
  autumn: "秋天的风凉凉的，落叶好好看。",
  winter: "冬天好冷，手脚要记得保暖呀。",
};

const FROG_SHARED_LINES = [
  "慢慢来，不着急。",
  "小步前进也算数。",
  "深呼吸，肩膀放松。",
];

const FROG_COMBO_LINES = [
  "被你连戳三次，脸都红啦！",
  "好啦好啦，送你一颗小爱心～",
  "再戳我就要开心得跳进池塘了！",
];

/* 按时段/季节与连点状态挑选青蛙台词（纯函数，便于单测） */
export function pickFrogLine({ daypart = "day", season = "spring", index = 0, combo = false } = {}) {
  if (combo) {
    return FROG_COMBO_LINES[Math.abs(index) % FROG_COMBO_LINES.length];
  }
  const pool = [
    ...(FROG_DAYPART_LINES[daypart] || FROG_DAYPART_LINES.day),
    FROG_SEASON_LINES[season] || FROG_SEASON_LINES.spring,
    ...FROG_SHARED_LINES,
  ];
  return pool[Math.abs(index) % pool.length];
}

/* 按小时（支持小数，如 19.5 = 19:30）判定四个时段 */
export function daypartOf(hour) {
  const h = ((Number(hour) % 24) + 24) % 24;
  if (h >= DAYPART_BOUNDS.dawn && h < DAYPART_BOUNDS.day) return "dawn";
  if (h >= DAYPART_BOUNDS.day && h < DAYPART_BOUNDS.dusk) return "day";
  if (h >= DAYPART_BOUNDS.dusk && h < DAYPART_BOUNDS.night) return "dusk";
  return "night";
}

/* 按公历月份（1–12）判定四季 */
export function seasonOf(month) {
  const m = Number(month);
  if (m >= 3 && m <= 5) return "spring";
  if (m >= 6 && m <= 8) return "summer";
  if (m >= 9 && m <= 11) return "autumn";
  return "winter";
}

export function previewHourFor(daypart) {
  return Object.hasOwn(PREVIEW_HOURS, daypart) ? PREVIEW_HOURS[daypart] : null;
}

/* 进度条悬停提示：精确到剩余小时/分钟与剩余天数 */
export function formatRemaining(now = new Date()) {
  const nextDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const minsLeft = Math.max(0, Math.floor((nextDay - now) / 60000));
  const hours = Math.floor(minsLeft / 60);
  const mins = minsLeft % 60;
  const day = hours > 0 ? `距今日结束还有 ${hours} 小时 ${mins} 分` : `距今日结束还有 ${mins} 分钟`;

  const nextYear = new Date(now.getFullYear() + 1, 0, 1);
  const daysLeft = Math.max(0, Math.ceil((nextYear - now) / 86400000));
  const year = `今年还剩 ${daysLeft} 天`;
  return { day, year };
}

let previewDaypart = null;
let previewSeason = null;
let syncTimer = 0;

function applyAtmosphere(now = new Date()) {
  const hour = now.getHours() + now.getMinutes() / 60;
  const daypart = previewDaypart || daypartOf(hour);
  const season = previewSeason || seasonOf(now.getMonth() + 1);
  const root = document.documentElement;

  root.dataset.daypart = daypart;
  root.dataset.season = season;
  if (previewDaypart) root.dataset.previewDaypart = "on";
  else delete root.dataset.previewDaypart;
  if (previewSeason) root.dataset.previewSeason = "on";
  else delete root.dataset.previewSeason;

  document.dispatchEvent(new CustomEvent("atmosphere:change", {
    detail: {
      daypart,
      season,
      preview: Boolean(previewDaypart || previewSeason),
      previewHour: previewDaypart ? previewHourFor(previewDaypart) : null,
    },
  }));
}

function scheduleSync() {
  clearTimeout(syncTimer);
  const toNextCheck = 60000 - (Date.now() % 60000);
  syncTimer = setTimeout(() => {
    if (!previewDaypart || !previewSeason) applyAtmosphere();
    scheduleSync();
  }, toNextCheck + 300);
}

/* 三层鼠标视差：用阻尼插值写入 --px / --py（幅度 ±22px），动效关闭时即时清零 */
function initParallax() {
  const garden = $(".garden");
  if (!garden) return;
  let targetX = 0;
  let targetY = 0;
  let curX = 0;
  let curY = 0;
  let raf = 0;

  const reset = () => {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    targetX = 0;
    targetY = 0;
    curX = 0;
    curY = 0;
    garden.style.setProperty("--px", "0px");
    garden.style.setProperty("--py", "0px");
  };

  const step = () => {
    raf = 0;
    if (!motionOn()) {
      reset();
      return;
    }
    curX += (targetX - curX) * 0.12;
    curY += (targetY - curY) * 0.12;
    garden.style.setProperty("--px", `${curX.toFixed(2)}px`);
    garden.style.setProperty("--py", `${curY.toFixed(2)}px`);
    if (Math.abs(targetX - curX) > 0.05 || Math.abs(targetY - curY) > 0.05) {
      raf = requestAnimationFrame(step);
    }
  };

  window.addEventListener("pointermove", (event) => {
    if (!motionOn() || document.hidden) return;
    const nx = (event.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
    const ny = (event.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
    targetX = nx * 22;
    targetY = ny * 14;
    if (!raf) raf = requestAnimationFrame(step);
  }, { passive: true });

  window.addEventListener("pointerleave", () => {
    targetX = 0;
    targetY = 0;
    if (!raf) raf = requestAnimationFrame(step);
  });

  document.addEventListener("motion:change", (event) => {
    if (!event.detail?.enabled) reset();
  });
}

/* 一次性触发类动画通用绑定：pointerdown 左键即时触发，连点自动重播 */
function bindOneShot(el, cls, duration, stopProp = false) {
  if (!el) return;
  let timer = 0;
  el.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !motionOn()) return;
    if (stopProp) event.stopPropagation();
    el.classList.remove(cls);
    void el.getBoundingClientRect();
    el.classList.add(cls);
    clearTimeout(timer);
    timer = setTimeout(() => el.classList.remove(cls), duration);
  });
}

/* 夜空点击许愿流星：黄昏/夜晚点击空白天空，在落点划过一道细长流星（最多同时 3 道） */
function initWishSky() {
  const garden = $(".garden");
  const layer = $("#wish-layer");
  if (!garden || !layer) return;

  const SVG_NS = "http://www.w3.org/2000/svg";
  const BLOCKED_UI = [
    "button", "a", "input", "select", "textarea", "dialog",
    ".group", ".search", ".pulse", ".header-actions", ".dock", ".dock-left",
    ".media-mini", ".preview-popover", ".brand", ".dayclock",
    ".sun-body", ".moon-body", ".cloud-toy", ".frog", ".butterfly-flight", ".mushroom",
  ].join(", ");

  document.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !motionOn()) return;
    const root = document.documentElement;
    const isNightSky = root.dataset.daypart === "night"
      || root.dataset.daypart === "dusk"
      || (root.dataset.theme === "dusk" && root.dataset.previewDaypart !== "on");
    if (!isNightSky) return;
    if (event.clientY > window.innerHeight * 0.62) return;
    if (event.target instanceof Element && event.target.closest(BLOCKED_UI)) return;
    if (layer.childElementCount >= 3) return;

    const ctm = garden.getScreenCTM();
    if (!ctm) return;
    const pt = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse());

    const g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("class", "wish-star");
    g.setAttribute("transform", `translate(${(pt.x - 40).toFixed(1)} ${pt.y.toFixed(1)}) rotate(22)`);

    const streak = document.createElementNS(SVG_NS, "g");
    streak.setAttribute("class", "wish-streak");

    const line = document.createElementNS(SVG_NS, "line");
    line.setAttribute("x1", "0");
    line.setAttribute("y1", "0");
    line.setAttribute("x2", "92");
    line.setAttribute("y2", "0");
    line.setAttribute("stroke", "url(#shootingGrad)");
    line.setAttribute("stroke-width", "2.1");
    line.setAttribute("stroke-linecap", "round");

    const head = document.createElementNS(SVG_NS, "circle");
    head.setAttribute("cx", "92");
    head.setAttribute("cy", "0");
    head.setAttribute("r", "2.4");
    head.setAttribute("fill", "#fffef2");

    streak.append(line, head);
    g.appendChild(streak);
    layer.appendChild(g);

    setTimeout(() => g.remove(), 980);
  });
}

/* 花园彩蛋合集：日月、流云、蘑菇、青蛙（含连点彩蛋）、蝴蝶与夜空流星 */
function initGardenToys() {
  const frog = $(".frog");
  const bubble = $("#frog-bubble");
  let bubbleTimer = 0;
  let frogTimer = 0;
  let lineIndex = 0;
  let comboCount = 0;
  let comboIndex = 0;
  let lastTap = 0;

  if (frog) {
    frog.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.stopPropagation();

      const now = Date.now();
      comboCount = now - lastTap < 900 ? comboCount + 1 : 1;
      lastTap = now;
      const isCombo = comboCount >= 3;
      if (isCombo) comboCount = 0;

      if (motionOn()) {
        const cls = isCombo ? "joy" : "hop";
        frog.classList.remove("hop", "joy");
        void frog.getBoundingClientRect();
        frog.classList.add(cls);
        clearTimeout(frogTimer);
        frogTimer = setTimeout(() => frog.classList.remove("hop", "joy"), isCombo ? 1320 : 650);
      }

      if (bubble) {
        const root = document.documentElement;
        const rect = frog.getBoundingClientRect();
        bubble.style.left = `${Math.max(16, Math.round(rect.left + rect.width * 0.45))}px`;
        bubble.style.top = `${Math.max(16, Math.round(rect.top - 12))}px`;
        bubble.textContent = pickFrogLine({
          daypart: root.dataset.daypart,
          season: root.dataset.season,
          index: isCombo ? comboIndex++ : lineIndex++,
          combo: isCombo,
        });
        bubble.classList.add("show");
        clearTimeout(bubbleTimer);
        bubbleTimer = setTimeout(() => bubble.classList.remove("show"), 2600);
      }
    });
  }

  bindOneShot($(".butterfly-flight"), "soar", 1800, true);
  bindOneShot($("#sun .sun-body"), "sun-cheer", 920, true);
  bindOneShot($("#moon .moon-body"), "moon-dream", 2200, true);
  $$(".mushroom").forEach((el) => bindOneShot(el, "boing", 1180, true));
  $$(".cloud-toy").forEach((el) => bindOneShot(el, "puff", 1150, true));
  initWishSky();
}

/* 临时预览浮层：方便即时观察 4 时段 × 4 季节变化，不写任何存储 */
function initPreviewPanel() {
  const toggle = $("#preview-button");
  const pop = $("#preview-popover");
  if (!toggle || !pop) return;

  const syncButtons = () => {
    $$("[data-preview-daypart]", pop).forEach((btn) => {
      const val = btn.dataset.previewDaypart;
      const active = val === "auto" ? previewDaypart === null : previewDaypart === val;
      btn.setAttribute("aria-pressed", String(active));
    });
    $$("[data-preview-season]", pop).forEach((btn) => {
      const val = btn.dataset.previewSeason;
      const active = val === "auto" ? previewSeason === null : previewSeason === val;
      btn.setAttribute("aria-pressed", String(active));
    });
    toggle.classList.toggle("is-previewing", Boolean(previewDaypart || previewSeason));
  };

  const setOpen = (open) => {
    pop.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
  };

  toggle.addEventListener("click", (event) => {
    event.stopPropagation();
    setOpen(pop.hidden);
  });

  pop.addEventListener("click", (event) => {
    /* 必须限定 button：<html> 在预览时也带 data-preview-daypart="on"，
       用裸选择器会一路 closest 到 <html>，"回到实时"和季节按钮都会失效 */
    const dpBtn = event.target.closest("button[data-preview-daypart]");
    if (dpBtn) {
      const val = dpBtn.dataset.previewDaypart;
      previewDaypart = val === "auto" ? null : val;
      applyAtmosphere();
      syncButtons();
      return;
    }
    const snBtn = event.target.closest("button[data-preview-season]");
    if (snBtn) {
      const val = snBtn.dataset.previewSeason;
      previewSeason = val === "auto" ? null : val;
      applyAtmosphere();
      syncButtons();
      return;
    }
    if (event.target.closest("#preview-reset")) {
      previewDaypart = null;
      previewSeason = null;
      applyAtmosphere();
      syncButtons();
    }
  });

  document.addEventListener("click", (event) => {
    if (!pop.hidden && !pop.contains(event.target) && !toggle.contains(event.target)) setOpen(false);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !pop.hidden) setOpen(false);
  });

  syncButtons();
}

export function initAtmosphere() {
  applyAtmosphere();
  scheduleSync();
  initParallax();
  initGardenToys();
  initPreviewPanel();

  const syncVisibility = () => {
    document.body.classList.toggle("page-hidden", document.hidden);
    if (!document.hidden && (!previewDaypart || !previewSeason)) applyAtmosphere();
  };
  syncVisibility();
  document.addEventListener("visibilitychange", syncVisibility);
}
