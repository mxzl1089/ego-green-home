/* 插件宿主：把插件清单挂到右下角「自定义 ego」菜单里，并负责各插件的启用开关。
   宿主不认识任何插件内部，只约定插件对象的最小字段：
     id / name / defaultEnabled / renderPanel(body, ctx)
   ctx: { isEnabled(), setEnabled(bool), openPage(path) } */

import { PLUGINS } from "./registry.js";

const STORE_KEY = "greenHomePlugins";

function enabledOf(plugin, state) {
  const value = state?.[plugin.id]?.enabled;
  return value === undefined ? plugin.defaultEnabled !== false : Boolean(value);
}

export async function initPlugins() {
  const menu = document.getElementById("dock-menu");
  if (!menu || !PLUGINS.length) return;

  const dialog = document.createElement("dialog");
  dialog.id = "plugin-dialog";
  dialog.className = "panel plugin-panel";
  dialog.innerHTML = `
    <div class="panel-heading">
      <h2></h2>
      <button class="close-button" type="button" aria-label="关闭">×</button>
    </div>
    <div class="plugin-body"></div>`;
  document.body.append(dialog);

  const title = dialog.querySelector("h2");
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

  /* 清掉占位，按清单生成菜单项 */
  menu.replaceChildren();
  for (const plugin of PLUGINS) {
    const item = document.createElement("button");
    item.type = "button";
    item.setAttribute("role", "menuitem");
    item.dataset.plugin = plugin.id;
    item.textContent = plugin.name || plugin.id;
    item.addEventListener("click", () => { void open(plugin); });
    menu.append(item);
  }

  async function open(plugin) {
    let state = {};
    try {
      const stored = await chrome.storage.local.get(STORE_KEY);
      state = stored?.[STORE_KEY] || {};
    } catch (error) {
      console.error("[青芽插件] 读取开关失败：", error);
    }
    const ctx = {
      isEnabled: () => enabledOf(plugin, state),
      setEnabled: async (on) => {
        const next = { ...state, [plugin.id]: { ...(state[plugin.id] || {}), enabled: Boolean(on) } };
        await chrome.storage.local.set({ [STORE_KEY]: next });
        state = next;
      },
      openPage: (path) => chrome.tabs.create({ url: chrome.runtime.getURL(path) }),
    };
    title.textContent = plugin.name || plugin.id;
    body.replaceChildren();
    if (typeof plugin.renderPanel === "function") plugin.renderPanel(body, ctx);
    if (!dialog.open) dialog.showModal();
  }
}
