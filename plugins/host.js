/* 插件宿主：把插件清单挂到右下角「自定义 ego」菜单里，并负责各插件的启用开关与启动钩子。
   宿主不认识任何插件内部，只约定插件对象的最小字段：
     id / name / version / defaultEnabled / renderPanel(body, ctx) / 可选 boot(ctx)
   ctx: { isEnabled(), setEnabled(bool), openPage(path) }
   version 为插件自己的版本号（各插件独立维护，与主页 manifest.version 无关）。 */

import { PLUGINS } from "./registry.js";

const STORE_KEY = "greenHomePlugins";

function enabledOf(plugin, state) {
  const value = state?.[plugin.id]?.enabled;
  return value === undefined ? plugin.defaultEnabled !== false : Boolean(value);
}

export async function initPlugins() {
  const menu = document.getElementById("dock-menu");
  if (!menu || !PLUGINS.length) return;

  let state = {};
  const loadState = async () => {
    try {
      const stored = await chrome.storage.local.get(STORE_KEY);
      state = stored?.[STORE_KEY] || {};
    } catch (error) {
      console.error("[青芽插件] 读取开关失败：", error);
    }
  };
  await loadState();

  chrome.storage?.onChanged?.addListener((changes, area) => {
    if (area === "local" && changes[STORE_KEY]) {
      state = changes[STORE_KEY].newValue || {};
    }
  });

  const makeCtx = (plugin) => ({
    isEnabled: () => enabledOf(plugin, state),
    setEnabled: async (on) => {
      const next = { ...state, [plugin.id]: { ...(state[plugin.id] || {}), enabled: Boolean(on) } };
      await chrome.storage.local.set({ [STORE_KEY]: next });
      state = next;
    },
    openPage: (path) => {
      if (typeof path !== "string" || !path.startsWith("plugins/") || path.includes("..")) return;
      chrome.tabs.create({ url: chrome.runtime.getURL(path) });
    },
  });

  const dialog = document.createElement("dialog");
  dialog.id = "plugin-dialog";
  dialog.className = "panel plugin-panel";
  dialog.innerHTML = `
    <div class="panel-heading">
      <h2><span class="plugin-name"></span><span class="plugin-ver"></span></h2>
      <button class="close-button" type="button" aria-label="关闭">×</button>
    </div>
    <div class="plugin-body"></div>`;
  document.body.append(dialog);

  const nameEl = dialog.querySelector(".plugin-name");
  const verEl = dialog.querySelector(".plugin-ver");
  const body = dialog.querySelector(".plugin-body");
  const closeBtn = dialog.querySelector(".close-button");

  closeBtn.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const outside = event.clientX < rect.left || event.clientX > rect.right
      || event.clientY < rect.top || event.clientY > rect.bottom;
    if (outside) dialog.close();
  });

  /* 清掉占位，按清单生成菜单项，并触发带 boot 钩子的插件初始化 */
  menu.replaceChildren();
  for (const plugin of PLUGINS) {
    const item = document.createElement("button");
    item.type = "button";
    item.setAttribute("role", "menuitem");
    item.dataset.plugin = plugin.id;
    item.textContent = plugin.name || plugin.id;
    item.addEventListener("click", () => { void open(plugin); });
    menu.append(item);

    if (typeof plugin.boot === "function") {
      Promise.resolve()
        .then(() => plugin.boot(makeCtx(plugin)))
        .catch((error) => console.error(`[青芽插件] ${plugin.id} 启动失败：`, error));
    }
  }

  async function open(plugin) {
    await loadState();
    const ctx = makeCtx(plugin);
    nameEl.textContent = plugin.name || plugin.id;
    verEl.textContent = plugin.version ? `v${plugin.version}` : "";
    body.replaceChildren();
    try {
      if (typeof plugin.renderPanel === "function") plugin.renderPanel(body, ctx);
    } catch (error) {
      console.error(`[青芽插件] ${plugin.id} 面板渲染失败：`, error);
      const fail = document.createElement("p");
      fail.className = "plugin-text";
      fail.textContent = "插件面板加载失败，请重试。";
      body.append(fail);
    }
    if (!dialog.open) dialog.showModal();
  }
}
