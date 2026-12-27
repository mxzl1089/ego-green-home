/* 主题引擎：一张注册表 + 一套 CSS 变量，逻辑与配色彻底分开。
   加一个主题只要两步，不用碰这个文件：
     1) 在下面 THEMES 里加一行 { id, name, hint }
     2) 在 style.css 写 html[data-theme="id"] { --变量: 值 } 和 [data-theme-id="id"] { --sw-bg/--sw-ink }
   渲染、切换、持久化、按时间判断都走同一套代码。

   两种模式：
     manual —— 用 state.theme 指定的那一套
     auto   —— 按钟点自动挑（规则在 config.js 的 THEME_AUTO） */

import { STORAGE_KEYS, THEME_AUTO } from "./config.js";
import { read, write } from "./store.js";
import { $, $$ } from "./dom.js";

export const THEMES = [
  { id: "sprout", name: "嫩芽", hint: "青绿，白天最舒服" },
  { id: "mist", name: "晨雾", hint: "灰绿，低饱和" },
  { id: "dusk", name: "暮色", hint: "深底浅字，夜里不刺眼" }
];

const FALLBACK = THEMES[0].id;

let state = { mode: "manual", theme: FALLBACK };
let hourTimer = 0;

const isValid = (id) => THEMES.some((item) => item.id === id);
const nameOf = (id) => THEMES.find((item) => item.id === id)?.name ?? id;
export const isDaylight = (hour) => hour >= THEME_AUTO.dayStart && hour < THEME_AUTO.nightStart;

/* 当前真正生效的主题 id —— 自动模式下按钟点算，手动模式校验合法性后回退默认主题 */
export function resolveThemeFor(current, hour = new Date().getHours()) {
  if (current?.mode === "auto") {
    return isDaylight(hour) ? THEME_AUTO.light : THEME_AUTO.dark;
  }
  return isValid(current?.theme) ? current.theme : FALLBACK;
}

const resolveTheme = () => resolveThemeFor(state);

/* 首屏是「先画后算」的：chrome.storage 异步，等它回来页面已经白了。
   所以把上次生效的主题同步写进 localStorage，theme-init.js 在解析 HTML 时先刷上。
   这只是缓存，真值仍以 chrome.storage 为准。 */
function cacheForFirstPaint(id) {
  try {
    localStorage.setItem(STORAGE_KEYS.themePaint, id);
  } catch {
    /* 隐私模式等场景忽略，最多闪一下 */
  }
}

function paint() {
  const active = resolveTheme();
  document.documentElement.dataset.theme = active;
  cacheForFirstPaint(active);

  const auto = state.mode === "auto";

  $$(".seg-item").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.mode === state.mode));
  });

  $$("#theme-picker .theme-card").forEach((card) => {
    card.setAttribute("aria-pressed", String(card.dataset.themeId === active));
  });

  const hint = $("#theme-hint");
  if (hint) {
    hint.textContent = auto
      ? `${THEME_AUTO.dayStart}:00–${THEME_AUTO.nightStart}:00 用${nameOf(THEME_AUTO.light)}，`
        + `其余时间用${nameOf(THEME_AUTO.dark)}；现在是${nameOf(active)}`
      : `现在用${nameOf(active)} · 手动选择`;
  }

  scheduleHourCheck();
}

/* 自动模式只需要在整点醒一次，别为了配色挂个每分钟跑的定时器 */
function scheduleHourCheck() {
  clearTimeout(hourTimer);
  hourTimer = 0;
  if (state.mode !== "auto") return;
  const toNextHour = 3600000 - (Date.now() % 3600000);
  hourTimer = setTimeout(paint, toNextHour + 500);
}

function commit(patch) {
  state = { ...state, ...patch };
  write(STORAGE_KEYS.theme, state);
  paint();
}

/* 按钮由注册表生成，加主题不用改 index.html */
function renderPicker() {
  const box = $("#theme-picker");
  if (!box) return;

  box.replaceChildren(...THEMES.map((item) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "theme-card";
    card.dataset.themeId = item.id;
    card.setAttribute("aria-pressed", "false");

    const swatch = document.createElement("span");
    swatch.className = "theme-swatch";
    swatch.setAttribute("aria-hidden", "true");
    swatch.append(document.createElement("i"));

    const name = document.createElement("span");
    name.className = "theme-name";
    name.textContent = item.name;

    const hint = document.createElement("span");
    hint.className = "theme-sub";
    hint.textContent = item.hint;

    card.append(swatch, name, hint);
    /* 自动模式下点卡片 = 改成手动并选中它，符合直觉，不用先去关开关 */
    card.addEventListener("click", () => commit({ mode: "manual", theme: item.id }));
    return card;
  }));
}

export async function initTheme() {
  const stored = await read(STORAGE_KEYS.theme, null);
  if (stored && typeof stored === "object") {
    state = {
      mode: stored.mode === "auto" ? "auto" : "manual",
      theme: isValid(stored.theme) ? stored.theme : FALLBACK
    };
  }

  renderPicker();
  $$(".seg-item").forEach((button) => {
    button.addEventListener("click", () => {
      commit({ mode: button.dataset.mode === "auto" ? "auto" : "manual" });
    });
  });

  paint();

  /* 页面从后台回来时可能已经跨过切换点（合盖一夜），补算一次 */
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && state.mode === "auto") paint();
  });
}
