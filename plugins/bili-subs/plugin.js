/* 青芽插件 · B站合集字幕（主页侧入口）
   主页只负责一个说明面板和启用开关；实际导出逻辑在页面脚本 content.js 与导出页 export.js 里。
   version 是插件自己的版本号，与 manifest.json 里青芽主页的 version 互相独立。 */

export default {
  id: "bili-subs",
  name: "B站合集字幕",
  version: "1.1.0",
  summary: "在 B 站视频合集页批量导出整集字幕（优先原字幕，其次 AI 原声，不翻译；默认 TXT，可切 SRT）。",
  defaultEnabled: true,

  renderPanel(body, ctx) {
    const intro = document.createElement("p");
    intro.className = "plugin-text";
    intro.textContent = "在 B 站的视频合集里任意一集的播放页，右下角会出现「导出合集字幕」按钮。点一下会逐个视频查字幕：优先 UP 主 / 社区上传的原文字幕（CC），没有才用 AI 的原声识别轨；不会下翻译轨，也不做翻译。导出格式在悬浮面板里切换：默认 TXT（每句一行纯文本），也可以选 SRT（带时间轴）。导出页里选一次文件夹（默认停在桌面），就会生成合集同名子文件夹，字幕按「序号_标题.txt」或「序号_标题.srt」存进去。";

    const steps = document.createElement("ol");
    steps.className = "plugin-list";
    [
      "打开合集里的任意一集（右侧带合集面板的视频页）",
      "点右下角「导出合集字幕」，在面板里选 TXT（默认）或 SRT，再点「开始导出」",
      "自动打开的导出页里点「选择文件夹并保存」，在弹窗里选中桌面（下次会记住位置）",
    ].forEach((text) => {
      const li = document.createElement("li");
      li.textContent = text;
      steps.append(li);
    });

    const formatRow = document.createElement("p");
    formatRow.className = "plugin-meta";
    formatRow.textContent = "当前默认格式：TXT 文本";
    chrome.storage.local.get("greenHomePlugins").then((stored) => {
      const format = stored?.greenHomePlugins?.["bili-subs"]?.format === "srt" ? "srt" : "txt";
      formatRow.textContent = `当前默认格式：${format === "srt" ? "SRT 字幕" : "TXT 文本"}（在 B 站页面悬浮面板里切换）`;
    }).catch(() => {});

    const switchRow = document.createElement("div");
    switchRow.className = "plugin-switch";
    const label = document.createElement("span");
    label.textContent = "在 B 站页面启用";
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
    switchRow.append(label, toggle);

    const openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.className = "plugin-secondary";
    openBtn.textContent = "打开上次的导出页";
    openBtn.addEventListener("click", () => ctx.openPage("plugins/bili-subs/export.html"));

    body.append(intro, steps, formatRow, switchRow, openBtn);
  },
};
