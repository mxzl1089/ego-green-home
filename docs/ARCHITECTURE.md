# 青芽架构概览（ARCHITECTURE）

## 目录地图与模块职责

```text
ego-green-home/
├── manifest.json            # MV3 清单：权限、content_scripts、快捷键、弹窗
├── index.html / style.css   # 主页文档结构与核心主题/布局样式
├── atmosphere.css           # 独立氛围与彩蛋样式（4 时段 × 4 季节、动效与后台暂停）
├── app.js                   # 主页装配入口：按 step 隔离初始化各模块并动态加载插件
├── background.js            # Service Worker：新标签页转发、相册快捷键与 IndexedDB 转发、plugin:open-tab
├── content.js               # 网页相册浮层（Shadow DOM），经 background 读取相册图片
├── settings.html / .js      # 扩展工具栏弹窗：一键打开青芽新标签页
├── js/
│   ├── config.js            # 默认快捷入口、搜索引擎、语录、主题/清理/相册常量与存储键
│   ├── dom.js               # $/$$ 选择器与变更检测 setText
│   ├── store.js             # chrome.storage.local 封装与 localStorage 兜底
│   ├── theme-init.js        # 首屏防闪同步脚本（读取 localStorage 缓存主题）
│   ├── theme.js             # 主题切换、按钟点自动切换与首屏缓存写入
│   ├── atmosphere.js        # 时段/季节氛围、三层视差、花园彩蛋与临时预览
│   ├── zen.js / zen-mode.js # 极简三态（完整/极简/纯享）、页面全屏联动与纯逻辑
│   ├── clock.js             # 时钟、问候语、日/年进度与太阳/月亮弧线位置
│   ├── quotes.js            # 每日一句展示与点击切换
│   ├── motion.js            # 动效总开关与状态查询
│   ├── links.js             # 快捷入口渲染、设置编辑与搜索框地址解析
│   ├── clear.js             # 左下角一键清除浏览数据与相册清空
│   ├── toast.js             # 左下角统一气泡提示
│   ├── keys.js              # 键盘组合键名归一化
│   ├── album-db.js          # 相册 IndexedDB（qingya-album）读写与占用统计
│   ├── album-settings.js    # 相册参数设置面板与键位录制
│   └── album.js             # 主页相册导入、双档压缩、轮播与大图交互
├── plugins/
│   ├── registry.js          # 插件唯一注册清单（PLUGINS）
│   ├── host.js              # 主页右下角插件菜单、弹窗容器与启用开关
│   ├── plugins.css          # 插件弹窗与动态壁纸舞台样式
│   ├── wallpaper/           # 动态壁纸插件（plugin / logic / db，独立 IndexedDB）
│   └── bili-subs/           # B站字幕导出插件（plugin / core / formats / content / export / prompt）
├── tests/                   # Node 原生纯逻辑单测（不依赖 DOM / 浏览器）
└── tools/                   # 本地只读工具（拉取 ego 线上设置快照，不随扩展发布）
```

## 数据流

1. **主页**：`theme-init.js` 同步防闪 → `app.js` 按 `step()` 逐个初始化 `js/*` → 动态 `import("./plugins/host.js")` 挂载插件菜单；设置走 `store.js` 读写 `chrome.storage.local`。
2. **网页注入（相册）**：`content.js` 监听 `chrome.storage.local` 的相册偏好与版本号，通过 `chrome.runtime.sendMessage` 向 `background.js` 请求 `album:manifest` / `album:image`（base64）。
3. **后台**：`background.js` 拦截默认新标签页跳转至 `index.html`；响应 `toggle-album` 命令；代理读取 `qingya-album` IndexedDB；处理插件发来的 `plugin:open-tab`（仅放行 `plugins/`）。
4. **插件（B站字幕）**：`plugins/bili-subs/content.js` 读取 `greenHomePlugins["bili-subs"]`，调用 B 站接口并借助 `core.js` / `formats.js` 生成字幕，写入 `biliSubsJob` 后通知后台打开 `export.html`。
5. **导出页**：`plugins/bili-subs/export.js` 读取 `biliSubsJob` 用 File System Access API 写盘，并读写 `biliSubsPrompt` 管理可编辑的 AI 整理提示词。
6. **插件（动态壁纸）**：`plugins/host.js` 初始化时调用插件的 `boot(ctx)`；`plugins/wallpaper/plugin.js` 读取 `greenHomeWallpaper` 与 `qingya-wallpaper` IndexedDB，在 `body` 前注入全屏舞台，并监听 `album:cleared` 与插件开关变化。
7. **极简与氛围**：`js/zen.js` 维护 `html[data-zen]` 三态并同步 `greenHomeZen`，进入 `zen`/`pure` 时调用 Fullscreen API 隐藏浏览器工具栏、退出全屏时同步复位；`js/atmosphere.js` 按当前时间/季节写 `html[data-daypart]`、`html[data-season]`，预览面板只改 DOM 不写存储。

## 存储键清单

- `chrome.storage.local`：`greenHomeSettings`（分组与搜索引擎）、`greenHomeTheme`、`greenHomeMotion`、`greenHomeZen`、`greenHomeClearPrefs`、`greenHomeAlbum`、`greenHomeAlbumRev`、`greenHomeAlbumIndex`、`greenHomePlugins`、`greenHomeWallpaper`、`greenHomeWallpaperRev`、`biliSubsJob`、`biliSubsPrompt`。
- `localStorage`：`greenHomeThemePaint`（首屏防闪缓存，非真值）、`greenHomeZen`（极简模式首屏防闪缓存）。
- `IndexedDB`：`qingya-album`（objectStore：`kv`、`thumbs`、`views`、`images`）；`qingya-wallpaper`（`videos`、`posters`、`kv`）。

## 校验命令

```bash
npm run lint   # ESLint 静态 bug 检查
npm test       # 运行 tests/*.test.mjs 纯逻辑单测
npm run check  # 依次执行 lint 与 test
```
