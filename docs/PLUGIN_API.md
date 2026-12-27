# 青芽插件契约（PLUGIN API）

青芽的插件系统由 `plugins/registry.js`（清单）与 `plugins/host.js`（宿主）组成。主页不感知任何插件内部实现，新增插件不需要改动 `app.js`、`index.html`、`style.css` 或根 `content.js`。

## 1. 插件对象字段

每个插件在 `plugins/<id>/plugin.js` 默认导出一个对象：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | `string` | 是 | 全局唯一标识（建议 kebab-case，如 `"bili-subs"`），同时用作存储子键和目录名 |
| `name` | `string` | 是 | 显示在右下角「自定义 ego」菜单与弹窗标题里的名称 |
| `version` | `string` | 是 | 插件独立语义化版本号（如 `"1.2.0"`），弹窗标题旁显示为 `v1.2.0` |
| `defaultEnabled` | `boolean` | 否 | 首次未写入存储时的默认开关状态；缺省或非 `false` 视为默认启用 |
| `renderPanel(body, ctx)` | `function` | 是 | 打开插件弹窗时由宿主调用；`body` 为 `.plugin-body` 容器元素，已清空 |
| `boot(ctx)` | `function` | 否 | 主页启动、插件菜单挂好后调用一次（可返回 Promise）；用于不打开弹窗也要生效的功能（如动态壁纸）。抛错只记日志，不影响其它插件 |

## 2. `ctx` 方法

宿主每次打开弹窗时传入上下文对象 `ctx`；`boot(ctx)` 也会在启动时收到同样的 `ctx`：

- `ctx.isEnabled(): boolean` — 读取当前插件是否启用（基于 `greenHomePlugins[id].enabled`，未设置时按 `defaultEnabled !== false`）。
- `ctx.setEnabled(on: boolean): Promise<void>` — 更新 `greenHomePlugins[id].enabled` 并写回 `chrome.storage.local`，保留该插件在 `greenHomePlugins[id]` 下的其它配置字段。
- `ctx.openPage(path: string): void` — 在新标签页打开扩展内页面。**安全限制**：`path` 必须以 `"plugins/"` 开头且不含 `".."`。

## 3. Storage 命名空间约定

- **开关与轻量设置**：统一存放在 `chrome.storage.local` 的 `greenHomePlugins` 键下，按插件 `id` 隔离：
  ```json
  {
    "greenHomePlugins": {
      "<id>": { "enabled": true, "...自定义字段": "..." }
    }
  }
  ```
- **大数据 / 独立状态**：若插件需要存放体积较大或高频覆盖的数据（如任务队列、用户编辑的长文本），使用带插件前缀的独立顶层键（例如 `bili-subs` 使用 `biliSubsJob`、`biliSubsPrompt`，`wallpaper` 使用 `greenHomeWallpaper`、`greenHomeWallpaperRev`），避免把 `greenHomePlugins` 撑大或互相覆盖。
- **大文件（图片 / 视频）**：放独立 IndexedDB（如动态壁纸的 `qingya-wallpaper`），不要塞进 `chrome.storage.local`。
- 写入 `greenHomePlugins[id]` 时务必先读后合并，保留同键下的其它插件及同一插件的其它字段。

## 4. 版本号规则

- `manifest.json` 的 `version` 只跟随**青芽主页**迭代。
- 各插件的 `version` 写在 `plugins/<id>/plugin.js`，彼此独立：只改插件时只升该插件的 `version`，不动主页版本；只改主页时不动插件版本。

## 5. 打开独立扩展页

- **从主页弹窗打开**：直接调用 `ctx.openPage("plugins/<id>/page.html")`。
- **从网页 content script 打开**：向后台发送消息：
  ```js
  chrome.runtime.sendMessage({ type: "plugin:open-tab", url: "plugins/<id>/page.html" }, (res) => {
    // res?.ok === true 表示已打开
  });
  ```
  `background.js` 同样只放行以 `"plugins/"` 开头且不含 `".."` 的路径。

## 6. 最小插件骨架

```js
// plugins/my-plugin/plugin.js
export default {
  id: "my-plugin",
  name: "示例插件",
  version: "0.1.0",
  defaultEnabled: true,

  renderPanel(body, ctx) {
    const desc = document.createElement("p");
    desc.className = "plugin-text";
    desc.textContent = "在目标网站生效的小工具。";

    const row = document.createElement("div");
    row.className = "plugin-switch";
    const label = document.createElement("span");
    label.textContent = "启用插件";
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "plugin-toggle";
    toggle.setAttribute("role", "switch");

    const paint = () => {
      const on = ctx.isEnabled();
      toggle.classList.toggle("on", on);
      toggle.setAttribute("aria-checked", String(on));
      toggle.textContent = on ? "已启用" : "已停用";
    };
    toggle.addEventListener("click", async () => {
      await ctx.setEnabled(!ctx.isEnabled());
      paint();
    });
    paint();

    row.append(label, toggle);
    body.append(desc, row);
  },
};
```

## 7. 接入三步

1. **新建目录**：创建 `plugins/<id>/plugin.js`（以及按需的纯逻辑模块、页面脚本或独立页面；纯逻辑建议独立成无 DOM 文件，便于 `node --test` 单测）。
2. **注册清单**：在 `plugins/registry.js` 中 `import` 并加入 `PLUGINS` 数组。
3. **声明注入（如需在网页运行）**：在 `manifest.json` 的 `content_scripts` 中新增一条**只匹配目标站点**的规则；页面浮层用 Shadow DOM 隔离样式，并监听 `chrome.storage.onChanged` 响应 `greenHomePlugins` 开关变化。
