/* 青芽插件 · B站字幕导出（页面脚本）
   只在 https://www.bilibili.com/video/* 注入，与主页其它模块零耦合。
   流程：识别当前视频可导出的目标（合集 → 整个合集；多 P → 每个分 P；普通视频 → 它自己）
        → 面板里勾选 / 全选要导出的条目 → 逐个查字幕（优先 UP 主/社区原文字幕 CC，
        没有则用 AI 原声识别轨，不取翻译轨、不翻译）→ 按所选格式（TXT 默认 / SRT）
        存成任务 → 通知后台打开导出页（导出页负责选文件夹并写盘）。

   接口来自 ScriptCat 脚本「Bilibili CC字幕工具」v0.5.48 的成熟做法：
     x/web-interface/view → ugc_season 合集结构 / pages 分 P / 单视频信息
     x/player/wbi/v2?cid=&aid= → data.subtitle.subtitles[]（-404 时退回 x/v2/dm/view）
     subtitle_url → JSON { body: [{ from, to, content }] } */

(() => {
  if (globalThis.__qingyaBiliSubsLoaded) return;
  globalThis.__qingyaBiliSubsLoaded = true;

  const ID = "bili-subs";
  const STORE_KEY = "greenHomePlugins";
  const JOB_KEY = "biliSubsJob";
  const API = "https://api.bilibili.com";
  const EXPORTER = "plugins/bili-subs/export.html";

  const { DEFAULT_FORMAT, normalizeFormat, encode } = globalThis.QingyaFormats || {};
  if (typeof encode !== "function") return;
  const { pickTrack, readTargets, sanitizeName, describeCode, isAiTrack } = globalThis.QingyaBiliSubsCore || {};
  if (typeof pickTrack !== "function" || typeof readTargets !== "function") return;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const FORMAT_TEXT = { txt: "TXT", srt: "SRT" };

  const state = {
    enabled: false,
    format: DEFAULT_FORMAT,
    bvid: "",
    ready: false,
    source: null,        // { kind, title, folder, episodes: [{ aid, bvid, cid, title }] }
    selected: new Set(), // 选中的 episodes 下标
    error: "",
    running: false,
    done: 0,
    total: 0,
    current: "",
    results: [],
    jobReady: false,
    token: 0,
  };

  let host = null;
  const ui = {};

  /* ---------- 小工具 ---------- */

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function bvidFromLocation() {
    const match = location.pathname.match(/\/video\/(BV[0-9A-Za-z]+)/);
    return match ? match[1] : "";
  }

  async function apiJson(url) {
    const response = await fetch(url, { credentials: "include" });
    if (!response.ok) throw new Error(`网络请求失败（${response.status}）`);
    return response.json();
  }

  /* ---------- B 站接口 ---------- */

  async function loadVideo(bvid) {
    const ret = await apiJson(`${API}/x/web-interface/view?${new URLSearchParams({ bvid })}`);
    if (ret.code !== 0 || !ret.data) throw new Error(describeCode(ret));
    return ret.data;
  }

  async function listTracks(ep) {
    const query = new URLSearchParams();
    if (ep.aid) query.set("aid", String(ep.aid));
    if (ep.bvid) query.set("bvid", ep.bvid);
    query.set("cid", String(ep.cid));
    const ret = await apiJson(`${API}/x/player/wbi/v2?${query}`);
    if (ret.code === -404) {
      /* 旧视频退回 App 字幕配置接口（原脚本同款兜底） */
      const fallbackQuery = new URLSearchParams({
        aid: String(ep.aid), oid: String(ep.cid), type: "1",
      });
      const fb = await apiJson(`${API}/x/v2/dm/view?${fallbackQuery}`);
      if (fb.code !== 0) throw new Error(describeCode(fb));
      return fb.data?.subtitle?.subtitles || [];
    }
    if (ret.code !== 0) throw new Error(describeCode(ret));
    return ret.data?.subtitle?.subtitles || [];
  }

  async function subtitleFor(ep, format) {
    let { aid, cid, bvid } = ep;
    if (!aid || !cid) {
      const info = await loadVideo(bvid);
      aid = aid || info.aid;
      cid = cid || info.cid;
    }
    if (!aid || !cid) throw new Error("缺少 aid/cid，无法查询");
    const queryEp = { aid, bvid, cid };
    let lastError = "没有可用字幕";
    for (let attempt = 0; attempt < 2; attempt++) {
      const tracks = await listTracks(queryEp);
      if (!tracks.length) throw new Error("无字幕");
      const { track } = pickTrack(tracks, ep.title);
      if (!track) throw new Error("只有翻译字幕，已跳过");
      const raw = String(track.subtitle_url);
      const url = raw.startsWith("//") ? `https:${raw}` : raw;
      try {
        /* 不加 credentials：字幕 CDN 的 CORS 只放行匿名请求 */
        const response = await fetch(url);
        if (!response.ok) throw new Error(`字幕正文请求失败（${response.status}）`);
        const data = await response.json();
        const body = (Array.isArray(data?.body) ? data.body : [])
          .filter((item) => item && typeof item.content === "string" && item.content.trim());
        if (!body.length) throw new Error("字幕正文为空");
        return {
          content: encode(body, format),
          ai: isAiTrack(track),
          lanDoc: track.lan_doc || track.lan || "未知语言",
        };
      } catch (error) {
        lastError = error?.message || String(error);
        if (attempt === 0) await sleep(800); // subtitle_url 可能过期，重取一次轨道列表再试
      }
    }
    throw new Error(lastError);
  }

  /* ---------- 批量导出 ---------- */

  function openExporter() {
    try {
      chrome.runtime.sendMessage({ type: "plugin:open-tab", url: EXPORTER }, (response) => {
        if (chrome.runtime.lastError || !response?.ok) {
          state.error = "导出页打开失败，可到青芽主页的插件菜单里重新打开";
          render();
        }
      });
    } catch (error) {
      state.error = `导出页打开失败：${error?.message || error}`;
      render();
    }
  }

  function selectedEntries() {
    const source = state.source;
    if (!source) return [];
    return source.episodes
      .map((ep, index) => ({ ep, index }))
      .filter(({ index }) => state.selected.has(index));
  }

  function fileNameFor(ep, index, totalEpisodes, format) {
    const base = totalEpisodes === 1
      ? sanitizeName(ep.title)
      : `${String(index + 1).padStart(2, "0")}_${sanitizeName(ep.title)}`;
    return `${base}.${format}`;
  }

  async function exportCollection() {
    if (state.running) return;
    const source = state.source;
    const chosen = selectedEntries();
    if (!source || !chosen.length) return;
    const format = normalizeFormat(state.format);
    Object.assign(state, {
      running: true, done: 0, total: chosen.length,
      current: "", results: [], error: "", jobReady: false,
    });
    render();

    try {
      const nav = await apiJson(`${API}/x/web-interface/nav`);
      if (!nav?.data?.isLogin) throw new Error("B 站未登录：字幕接口需要登录态，请先登录");
    } catch (error) {
      state.running = false;
      state.error = error?.message || String(error);
      render();
      return;
    }

    const files = [];
    const failures = [];
    let done = 0;
    for (const { ep, index } of chosen) {
      done += 1;
      state.current = ep.title;
      render();
      try {
        const sub = await subtitleFor(ep, format);
        const name = fileNameFor(ep, index, source.episodes.length, format);
        files.push({ name, content: sub.content, source: sub.ai ? "AI" : "CC", lanDoc: sub.lanDoc, title: ep.title });
        state.results.push({ ok: true, title: ep.title, note: `${FORMAT_TEXT[format]} · ${sub.ai ? "AI 原声" : "原字幕"} · ${sub.lanDoc}` });
      } catch (error) {
        const reason = error?.message || String(error);
        failures.push({ title: ep.title, reason });
        state.results.push({ ok: false, title: ep.title, note: reason });
      }
      state.done = done;
      render();
      if (done < chosen.length) await sleep(300);
    }

    if (files.length) {
      try {
        await chrome.storage.local.set({
          [JOB_KEY]: {
            createdAt: Date.now(),
            format,
            collection: {
              title: source.folder,
              kind: source.kind,
              total: source.episodes.length,
              selected: chosen.length,
            },
            files,
            failures,
          },
        });
        state.jobReady = true;
      } catch (error) {
        state.error = `任务保存失败：${error?.message || error}`;
      }
    } else {
      state.error = "没有拿到任何字幕";
    }
    state.running = false;
    state.current = "";
    render();
    if (state.jobReady) openExporter();
  }

  /* ---------- 页面上的悬浮层（Shadow DOM 隔离，不污染 B 站样式） ---------- */

  const PANEL_CSS = `
    * { box-sizing: border-box; }
    .trigger {
      display: inline-flex; align-items: center; gap: 8px; padding: 10px 16px 10px 13px;
      border: 1px solid rgba(255, 255, 255, .16); border-radius: 999px;
      background: linear-gradient(135deg, #2f6b4f, #3c8361); color: #fff;
      font: 600 13px/1 "Microsoft YaHei UI", "PingFang SC", system-ui, sans-serif;
      letter-spacing: .02em; cursor: pointer;
      box-shadow: 0 8px 22px rgba(24, 64, 44, .26), 0 2px 4px rgba(24, 64, 44, .16);
      transition: transform .16s ease, box-shadow .16s ease, filter .16s ease;
    }
    .trigger:hover { filter: brightness(1.06); transform: translateY(-1px); box-shadow: 0 10px 26px rgba(24, 64, 44, .3); }
    .trigger:active { transform: translateY(0); }
    .ico { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; flex: none; }
    .trigger.busy .ico svg { display: none; }
    .trigger.busy .ico {
      width: 13px; height: 13px; border: 2px solid rgba(255, 255, 255, .35);
      border-top-color: #fff; border-radius: 50%; animation: qy-spin .8s linear infinite;
    }
    @keyframes qy-spin { to { transform: rotate(360deg); } }
    .panel {
      width: 340px; max-width: calc(100vw - 40px); max-height: 72vh; margin-bottom: 4px;
      display: flex; flex-direction: column; gap: 9px; overflow-y: auto; overscroll-behavior: contain;
      background: #fffef8; color: #2f3a33; border: 1px solid #d6e2c5;
      border-radius: 14px; padding: 14px 15px; font-size: 12.5px; line-height: 1.6;
      box-shadow: 0 12px 32px rgba(20, 40, 30, .22); text-align: left;
      font-family: "Microsoft YaHei UI", "PingFang SC", system-ui, sans-serif;
    }
    .panel[hidden] { display: none; }
    .panel::-webkit-scrollbar, .list::-webkit-scrollbar, .log::-webkit-scrollbar { width: 6px; }
    .panel::-webkit-scrollbar-thumb, .list::-webkit-scrollbar-thumb, .log::-webkit-scrollbar-thumb {
      background: #cfdcc0; border-radius: 99px;
    }
    .head { display: flex; justify-content: space-between; align-items: center; }
    .head strong { font-size: 13.5px; font-weight: 600; color: #2c4638; }
    .close {
      border: 0; background: #eef2e6; width: 24px; height: 24px; border-radius: 50%;
      cursor: pointer; color: #5a6f60; font-size: 16px; line-height: 1;
    }
    .close:hover { background: #e2ead6; }
    .info { margin: 0; color: #5c6e62; }
    .error { margin: 0; color: #b3473a; }
    .error[hidden] { display: none; }
    .trigger:focus-visible, .close:focus-visible, .seg button:focus-visible,
    .action:focus-visible, .open-page:focus-visible, .toggle-all:focus-visible {
      outline: 2px solid #4f8a68; outline-offset: 2px;
    }
    .fmt {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 6px 8px 6px 10px; border: 1px solid #e1ead4; border-radius: 10px; background: #f6f9ef;
      color: #5c6e62;
    }
    .seg { display: inline-flex; gap: 3px; padding: 2px; border-radius: 999px; background: #e9f0dd; }
    .seg button {
      border: 0; background: transparent; border-radius: 999px; padding: 4px 11px;
      font-size: 12px; color: #6a7e6d; cursor: pointer;
    }
    .seg button.on { background: #fffef8; color: #315a41; box-shadow: 0 1px 3px rgba(40, 70, 45, .14); font-weight: 600; }
    .seg button:disabled { cursor: default; opacity: .6; }
    .pick { border: 1px solid #e1ead4; border-radius: 10px; background: #f8faf3; padding: 6px 8px; }
    .pick[hidden] { display: none; }
    .pick-head {
      display: flex; align-items: center; justify-content: space-between;
      padding: 0 2px 4px; color: #5c6e62; font-size: 12px;
    }
    .toggle-all {
      border: 0; background: transparent; color: #2f6b4f; font-size: 12px; cursor: pointer;
      padding: 2px 6px; border-radius: 6px; text-decoration: underline; text-underline-offset: 2px;
    }
    .toggle-all:hover { background: #e9f0dd; }
    .toggle-all:disabled { opacity: .5; cursor: default; }
    .list { max-height: 168px; overflow-y: auto; display: flex; flex-direction: column; gap: 1px; }
    .row {
      display: flex; align-items: center; gap: 8px; padding: 5px 6px; border-radius: 7px;
      cursor: pointer; color: #33463b;
    }
    .row:hover { background: #eef4e3; }
    .row input { accent-color: #2f6b4f; width: 14px; height: 14px; margin: 0; flex: none; cursor: pointer; }
    .row input:disabled { cursor: default; }
    .row .num { flex: none; width: 20px; color: #8aa08c; font-size: 11px; font-variant-numeric: tabular-nums; }
    .row .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
    .row input:not(:checked) ~ .name { color: #93a396; }
    .bar { height: 5px; border-radius: 99px; background: #e6eddc; overflow: hidden; }
    .bar[hidden] { display: none; }
    .bar i { display: block; height: 100%; width: 0; background: #6c9466; transition: width .2s ease; }
    .progress { margin: 0; color: #5c6e62; font-size: 12px; overflow-wrap: anywhere; }
    .progress[hidden] { display: none; }
    .log {
      list-style: none; margin: 0; padding: 0; max-height: 150px; overflow-y: auto;
      display: flex; flex-direction: column; gap: 4px;
    }
    .log:empty { display: none; }
    .log li { display: flex; flex-direction: column; padding: 4px 0; border-bottom: 1px dashed #e4ebd8; }
    .log li:last-child { border-bottom: 0; }
    .log li span { color: #33463b; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .log li em { font-style: normal; font-size: 11.5px; color: #7b8d80; }
    .log li.bad em { color: #b3473a; }
    .actions { display: flex; align-items: center; gap: 8px; }
    .actions[hidden] { display: none; }
    .action {
      flex: 1; padding: 8px 12px; border-radius: 9px; border: 1px solid #6c9466;
      background: #dce9c9; color: #375540; font: inherit; font-size: 13px; cursor: pointer;
    }
    .action:hover:not(:disabled) { background: #d2e3bc; }
    .action:disabled { opacity: .55; cursor: default; }
    .open-page {
      padding: 8px 12px; border-radius: 9px; border: 1px solid #cfe0bd;
      background: transparent; color: #43654c; font-size: 12.5px; cursor: pointer; white-space: nowrap;
      text-decoration: underline; text-underline-offset: 2px;
    }
    .open-page:hover { background: #eef5e2; }
    .open-page[hidden] { display: none; }
  `;

  function ensureUi() {
    if (host) return;
    host = document.createElement("div");
    host.id = "qingya-bili-subs";
    host.style.cssText = "all: initial; position: fixed; right: 20px; bottom: 20px; z-index: 2147483647; display: none; flex-direction: column; align-items: flex-end; gap: 8px;";
    const shadow = host.attachShadow({ mode: "open" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(PANEL_CSS);
    shadow.adoptedStyleSheets = [sheet];
    shadow.innerHTML = `
      <section class="panel" role="dialog" aria-label="B站字幕导出" hidden>
        <div class="head"><strong>B站字幕导出</strong><button class="close" type="button" aria-label="关闭">×</button></div>
        <p class="info"></p>
        <p class="error" hidden></p>
        <div class="fmt">
          <span>导出格式</span>
          <span class="seg" role="group" aria-label="导出格式">
            <button type="button" data-fmt="txt" class="fmt-btn">TXT 文本</button>
            <button type="button" data-fmt="srt" class="fmt-btn">SRT 字幕</button>
          </span>
        </div>
        <div class="pick" hidden>
          <div class="pick-head">
            <span class="count"></span>
            <button class="toggle-all" type="button">全选</button>
          </div>
          <div class="list" role="group" aria-label="选择要导出的视频"></div>
        </div>
        <div class="bar" hidden><i></i></div>
        <p class="progress" hidden></p>
        <ul class="log"></ul>
        <div class="actions" hidden>
          <button class="action" type="button">导出所选</button>
          <button class="open-page" type="button" hidden>打开导出页</button>
        </div>
      </section>
      <button class="trigger" type="button" aria-expanded="false">
        <span class="ico" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="5.5" width="18" height="13" rx="3"></rect>
            <path d="M7 11h5.5M7 14.5h10"></path>
          </svg>
        </span>
        <span class="label">导出字幕</span>
      </button>`;
    (document.body || document.documentElement).append(host);

    ui.trigger = shadow.querySelector(".trigger");
    ui.triggerLabel = shadow.querySelector(".trigger .label");
    ui.panel = shadow.querySelector(".panel");
    ui.info = shadow.querySelector(".info");
    ui.error = shadow.querySelector(".error");
    ui.fmtButtons = [...shadow.querySelectorAll(".fmt-btn")];
    ui.pick = shadow.querySelector(".pick");
    ui.count = shadow.querySelector(".count");
    ui.toggleAll = shadow.querySelector(".toggle-all");
    ui.list = shadow.querySelector(".list");
    ui.bar = shadow.querySelector(".bar");
    ui.barFill = shadow.querySelector(".bar i");
    ui.progress = shadow.querySelector(".progress");
    ui.log = shadow.querySelector(".log");
    ui.actions = shadow.querySelector(".actions");
    ui.action = shadow.querySelector(".action");
    ui.openPage = shadow.querySelector(".open-page");

    ui.trigger.addEventListener("click", () => {
      ui.panel.hidden = !ui.panel.hidden;
      render();
    });
    shadow.querySelector(".close").addEventListener("click", () => {
      ui.panel.hidden = true;
      render();
      ui.trigger.focus();
    });
    shadow.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || ui.panel.hidden) return;
      ui.panel.hidden = true;
      render();
      ui.trigger.focus();
    });
    for (const button of ui.fmtButtons) {
      button.addEventListener("click", () => { void setFormat(button.dataset.fmt); });
    }
    ui.list.addEventListener("change", (event) => {
      const box = event.target?.closest?.('input[type="checkbox"]');
      if (!box || !state.source) return;
      const index = Number(box.dataset.index);
      if (box.checked) state.selected.add(index);
      else state.selected.delete(index);
      render();
    });
    ui.toggleAll.addEventListener("click", () => {
      if (!state.source || state.running) return;
      const all = state.selected.size === state.source.episodes.length;
      state.selected = new Set(all ? [] : state.source.episodes.map((_, index) => index));
      for (const box of ui.list.querySelectorAll('input[type="checkbox"]')) box.checked = !all;
      render();
    });
    ui.action.addEventListener("click", () => {
      if (state.running || !state.source || !state.selected.size) return;
      void exportCollection();
    });
    ui.openPage.addEventListener("click", () => openExporter());
  }

  async function setFormat(value) {
    const next = normalizeFormat(value);
    if (next === state.format || state.running) return;
    state.format = next;
    /* 格式变了，上次的任务和结果都是旧格式：收起「打开导出页」，清掉旧日志 */
    state.jobReady = false;
    state.results = [];
    state.done = 0;
    state.total = 0;
    render();
    try {
      const data = await chrome.storage.local.get(STORE_KEY);
      const all = data?.[STORE_KEY] || {};
      await chrome.storage.local.set({ [STORE_KEY]: { ...all, [ID]: { ...(all[ID] || {}), format: next } } });
    } catch (error) {
      console.error("[青芽插件] 保存导出格式失败：", error);
    }
  }

  let listKey = "";
  let renderedLogCount = -1;

  function buildList() {
    if (!state.source) { ui.list.replaceChildren(); return; }
    const nodes = state.source.episodes.map((ep, index) => {
      const row = document.createElement("label");
      row.className = "row";
      const box = document.createElement("input");
      box.type = "checkbox";
      box.dataset.index = String(index);
      box.checked = state.selected.has(index);
      const num = el("span", "num", String(index + 1).padStart(2, "0"));
      const name = el("span", "name", ep.title);
      name.title = ep.title;
      row.append(box, num, name);
      return row;
    });
    ui.list.replaceChildren(...nodes);
  }

  function render() {
    if (!host) return;
    if (!state.enabled) { host.style.display = "none"; return; }
    const visible = state.running || Boolean(state.source) || !state.ready || Boolean(state.error);
    if (!visible) { host.style.display = "none"; ui.panel.hidden = true; return; }
    host.style.display = "flex";

    ui.trigger.classList.toggle("busy", state.running);
    ui.triggerLabel.textContent = state.running ? `导出中 ${state.done}/${state.total}` : "导出字幕";
    ui.trigger.setAttribute("aria-expanded", String(!ui.panel.hidden));

    let info = "";
    if (!state.ready) info = "正在识别视频…";
    else if (state.source) {
      const { kind, title, episodes } = state.source;
      if (kind === "collection") info = `合集《${title}》· 共 ${episodes.length} 个视频`;
      else if (kind === "pages") info = `视频《${title}》· 共 ${episodes.length} 个分P`;
      else info = `视频《${title}》`;
    } else info = "当前页面没有可导出的视频";
    ui.info.textContent = info;
    ui.error.hidden = !state.error;
    ui.error.textContent = state.error || "";

    for (const button of ui.fmtButtons) {
      const on = button.dataset.fmt === state.format;
      button.classList.toggle("on", on);
      button.setAttribute("aria-pressed", String(on));
      button.disabled = state.running;
    }

    const total = state.source?.episodes.length || 0;
    const chosen = state.source ? state.selected.size : 0;
    ui.pick.hidden = !state.source;
    if (state.source) {
      const key = `${state.token}|${state.bvid}|${state.source.kind}|${state.source.title}`;
      if (key !== listKey) { listKey = key; buildList(); }
      ui.count.textContent = `已选 ${chosen}/${total}`;
      ui.toggleAll.textContent = chosen === total ? "全不选" : "全选";
      ui.toggleAll.disabled = state.running;
      for (const box of ui.list.querySelectorAll('input[type="checkbox"]')) box.disabled = state.running;
    }

    const showProgress = state.running || state.done > 0;
    ui.bar.hidden = !showProgress;
    ui.progress.hidden = !showProgress;
    if (showProgress) {
      const progressTotal = state.total || 1;
      ui.barFill.style.width = `${Math.min(100, Math.round((state.done / progressTotal) * 100))}%`;
      if (state.running) {
        ui.progress.textContent = `正在处理 ${Math.min(state.done + 1, state.total)}/${state.total}：${state.current}`;
      } else {
        const ok = state.results.filter((item) => item.ok).length;
        ui.progress.textContent = `完成：成功 ${ok}，失败 ${state.results.length - ok}`;
      }
    }

    if (state.results.length !== renderedLogCount) {
      renderedLogCount = state.results.length;
      ui.log.replaceChildren();
      for (const item of state.results) {
        const li = el("li", item.ok ? "" : "bad");
        li.append(el("span", "", item.title), el("em", "", item.note));
        ui.log.append(li);
      }
      ui.log.scrollTop = ui.log.scrollHeight;
    }

    ui.actions.hidden = !(state.source || state.running);
    if (state.running) {
      ui.action.disabled = true;
      ui.action.textContent = `导出中…（${FORMAT_TEXT[state.format]}）`;
      ui.openPage.hidden = true;
    } else {
      ui.action.disabled = !(state.source && chosen > 0);
      ui.action.textContent = chosen > 0 ? `导出所选（${chosen}）` : "请先勾选视频";
      ui.openPage.hidden = !state.jobReady;
    }
  }

  /* ---------- 生命周期 ---------- */

  async function readConfig() {
    try {
      const data = await chrome.storage.local.get(STORE_KEY);
      const entry = data?.[STORE_KEY]?.[ID] || {};
      return { enabled: entry.enabled !== false, format: normalizeFormat(entry.format) };
    } catch {
      return { enabled: true, format: DEFAULT_FORMAT };
    }
  }

  async function syncJobReady(source, token) {
    if (!source) { state.jobReady = false; return; }
    let ready = false;
    try {
      const data = await chrome.storage.local.get(JOB_KEY);
      const job = data?.[JOB_KEY];
      const format = job?.format === "srt" ? "srt" : "txt";
      const kind = job?.collection?.kind || "collection";
      ready = Boolean(
        job && job.collection?.title === source.folder
        && kind === source.kind
        && job.collection?.total === source.episodes.length
        && format === state.format
        && Array.isArray(job.files) && job.files.length
      );
    } catch {
      ready = false;
    }
    if (token !== state.token) return;
    state.jobReady = ready;
  }

  async function refresh() {
    const config = await readConfig();
    state.enabled = config.enabled;
    if (state.running) { render(); return; }
    const formatChanged = config.format !== state.format;
    state.format = config.format;
    if (!state.enabled) { render(); return; }
    ensureUi();

    const bvid = bvidFromLocation();
    if (bvid && bvid === state.bvid && state.ready) {
      if (formatChanged) {
        state.jobReady = false;
        state.results = [];
        state.done = 0;
        state.total = 0;
      }
      render();
      return;
    }

    state.token += 1;
    const token = state.token;
    Object.assign(state, {
      bvid, ready: false, source: null, selected: new Set(), error: "",
      results: [], jobReady: false, done: 0, total: 0, current: "",
    });
    listKey = "";
    render();
    if (!bvid) { state.ready = true; render(); return; }
    try {
      const video = await loadVideo(bvid);
      if (token !== state.token) return;
      const source = readTargets(video);
      state.source = source;
      if (source) state.selected = new Set(source.episodes.map((_, index) => index));
      await syncJobReady(source, token);
      if (token !== state.token) return;
      state.ready = true;
    } catch (error) {
      if (token !== state.token) return;
      state.error = `读取视频信息失败：${error?.message || error}`;
      state.ready = true;
    }
    render();
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes[STORE_KEY]) return;
    void refresh();
  });

  /* B 站切集不一定整页刷新：轮询 URL 变化 */
  let lastHref = location.href;
  setInterval(() => {
    if (location.href === lastHref) return;
    if (state.running) return; // 导出中不打断；结束后下一轮再按新地址刷新
    lastHref = location.href;
    void refresh();
  }, 1000);

  void refresh();
})();
