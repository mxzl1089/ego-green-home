/* 入口：只做装配，不写业务逻辑。
   各模块职责：
     clock.js          时钟与今日/今年进度
     quotes.js         每日一句
     motion.js         动效总开关（其他模块用它查询状态）
     theme.js          主题：手动切换 / 按时间自动切换
     atmosphere.js     时段/季节氛围、三层视差、花园彩蛋与临时预览
     clear.js          左下角一键清除浏览数据（按设置面板配置执行）
     album.js          右上角相册
     album-settings.js 相册设置面板
     links.js          快捷入口 + 设置面板 + 搜索地址解析
     store.js          存储读写
     config.js         默认数据与可调参数
     plugins/host.js   插件菜单与启用开关（动态加载） */

import { $, $$ } from "./js/dom.js";
import { initClock } from "./js/clock.js";
import { initMotion } from "./js/motion.js";
import { initZen } from "./js/zen.js";
import { initQuotes } from "./js/quotes.js";
import { initAlbum } from "./js/album.js";
import { initAlbumSettings } from "./js/album-settings.js";
import { initTheme } from "./js/theme.js";
import { initAtmosphere } from "./js/atmosphere.js";
import { initClear } from "./js/clear.js";
import { initBackup } from "./js/backup.js";
import {
  loadSettings, renderEditor, resetSettings, resolveTarget, saveSettings
} from "./js/links.js";

function openDialog(selector) {
  const dialog = $(selector);
  if (dialog && !dialog.open) dialog.showModal();
}

function initSearch() {
  const form = $("#search-form");
  if (!form) return;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const query = $("#search-input").value.trim();
    if (query) location.href = resolveTarget(query);
  });
}

function initDialogs() {
  $$(".close-button").forEach((button) => {
    button.addEventListener("click", () => button.closest("dialog")?.close());
  });

  $$("dialog").forEach((dialog) => {
    dialog.addEventListener("click", (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const outside = event.clientX < rect.left || event.clientX > rect.right
        || event.clientY < rect.top || event.clientY > rect.bottom;
      if (outside) dialog.close();
    });
  });

  $("#shortcuts-button")?.addEventListener("click", () => openDialog("#shortcuts-dialog"));

  const tabs = $$(".settings-tab");
  const panes = $$(".settings-pane");
  const selectTab = (id) => {
    tabs.forEach((tab) => tab.setAttribute("aria-selected", String(tab.dataset.tab === id)));
    panes.forEach((pane) => { pane.hidden = pane.dataset.pane !== id; });
  };
  tabs.forEach((tab) => {
    tab.addEventListener("click", () => selectTab(tab.dataset.tab));
  });

  $("#settings-button")?.addEventListener("click", () => {
    renderEditor();
    const status = $("#save-status");
    if (status) status.textContent = "";
    openDialog("#settings-dialog");
  });

  $("#save-button")?.addEventListener("click", async () => {
    const result = await saveSettings();
    const status = $("#save-status");
    if (status) status.textContent = result.message;
  });

  $("#reset-button")?.addEventListener("click", async () => {
    const result = await resetSettings();
    const status = $("#save-status");
    if (status) status.textContent = result.message;
  });
}

/* 右下角胶囊：一颗按钮 + 一个菜单。
   菜单项的点击行为仍由各自的模块按 id 绑定，这里只负责开关，不掺业务。 */
function initDock() {
  const pill = $("#dock-pill");
  const menu = $("#dock-menu");
  if (!pill || !menu) return;

  const setOpen = (open) => {
    menu.hidden = !open;
    pill.setAttribute("aria-expanded", String(open));
  };

  pill.addEventListener("click", (event) => {
    event.stopPropagation();
    setOpen(menu.hidden);
  });

  menu.addEventListener("click", (event) => {
    if (event.target.closest("button")) setOpen(false);
  });

  document.addEventListener("click", (event) => {
    if (!menu.hidden && !menu.contains(event.target) && !pill.contains(event.target)) setOpen(false);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !menu.hidden) setOpen(false);
  });
}

/* 一个模块失败不该拖死整页：顺序 await 里中间一步抛错，后面的搜索、胶囊、
   清除按钮就全都不绑了。这里把每步隔开，出错只记日志。 */
const step = (name, run) => Promise.resolve()
  .then(run)
  .catch((error) => console.error(`[青芽] ${name} 初始化失败：`, error));

async function boot() {
  await step("主题", initTheme);
  await step("动效开关", initMotion);
  await step("极简模式", initZen);
  await step("时钟", initClock);
  await step("氛围动效", initAtmosphere);
  await step("每日一句", initQuotes);
  await step("相册", initAlbum);
  await step("相册设置", initAlbumSettings);
  await step("快捷入口配置", loadSettings);
  await step("搜索框", initSearch);
  await step("右下角胶囊", initDock);
  await step("清除数据", initClear);
  await step("弹窗", initDialogs);
  await step("配置备份", initBackup);
  /* 插件动态加载：插件目录出任何错都只记一条日志，不影响主页其它功能 */
  await step("插件", async () => {
    const { initPlugins } = await import("./plugins/host.js");
    await initPlugins();
  });
}

boot();
