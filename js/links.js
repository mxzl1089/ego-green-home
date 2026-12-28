/* 快捷入口：渲染卡片、渲染设置面板、读写配置、把搜索词解析成目标地址 */

import { $, $$ } from "./dom.js";
import { ENGINES, STORAGE_KEYS, cloneDefaults } from "./config.js";
import { read, write } from "./store.js";

let state = { engine: "bing", groups: cloneDefaults() };
let resizeBound = false;

const SCHEME_RE = /^https?:\/\//i;
const LOCAL_RE = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?([/?#]\S*)?$/i;
const DOMAIN_RE = /^[\w-]+(\.[\w-]+)*\.[a-z]{2,}(:\d+)?([/?#]\S*)?$/i;

export function validUrl(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/* 快捷入口网址宽容归一：
   - 已有 http/https 直接校验；
   - 其他协议（javascript:/data:/ftp: 等）一律拒绝；
   - localhost / 127.0.0.1 / [::1] 补 http://；
   - 裸域名（如 github.com/xxx）补 https://。 */
export function normalizeLinkUrl(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  if (SCHEME_RE.test(text)) return validUrl(text);
  if (LOCAL_RE.test(text)) return validUrl(`http://${text}`);
  if (DOMAIN_RE.test(text)) return validUrl(`https://${text}`);
  return null;
}

export function normalizeGroupTitle(raw, fallback = "未命名") {
  const text = String(raw ?? "").trim().slice(0, 20);
  return text || String(fallback || "未命名").trim().slice(0, 20) || "未命名";
}

/* 解析设置框中的多行快捷入口：兼容英文 | 与中文全角 ｜，只按首个分隔符拆分，
   避免网址查询参数里带竖线时被截断。 */
export function parseLinksText(text, groupTitle = "分组") {
  return String(text ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const sep = line.search(/[|｜]/);
      if (sep < 0) throw new Error(`“${groupTitle}”中有无效行：${line}`);
      const name = line.slice(0, sep).trim();
      const url = normalizeLinkUrl(line.slice(sep + 1));
      if (!name || !url) throw new Error(`“${groupTitle}”中有无效行：${line}`);
      return { name: name.slice(0, 20), url };
    });
}

function syncOverflowHint(el) {
  if (!el) return;
  const hasMore = el.scrollHeight - el.clientHeight - el.scrollTop > 4;
  el.classList.toggle("has-more", hasMore);
}

function syncAllOverflowHints() {
  $$("#links .group-links").forEach(syncOverflowHint);
}

function renderLinks() {
  const container = $("#links");
  if (!container) return;

  const visibleGroups = state.groups.filter((group) => group.links.length > 0);
  container.hidden = visibleGroups.length === 0;
  container.dataset.count = String(visibleGroups.length);

  const fragment = document.createDocumentFragment();

  visibleGroups.forEach((group) => {
    const section = document.createElement("section");
    section.className = "group";

    const title = document.createElement("h2");
    title.className = "group-title";
    title.textContent = group.title;

    const links = document.createElement("div");
    links.className = "group-links";

    group.links.forEach((link) => {
      const url = validUrl(link.url);
      if (!url) return;
      const anchor = document.createElement("a");
      anchor.className = "site-link";
      anchor.href = url;
      anchor.title = link.name;

      const icon = document.createElement("span");
      icon.className = "site-icon";
      icon.textContent = [...link.name][0] || "·";

      const text = document.createElement("span");
      text.textContent = link.name;

      anchor.append(icon, text);
      links.append(anchor);
    });

    links.addEventListener("scroll", () => syncOverflowHint(links), { passive: true });

    section.append(title, links);
    fragment.append(section);
  });

  container.replaceChildren(fragment);

  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(syncAllOverflowHints);
  }
  if (!resizeBound && typeof window !== "undefined") {
    resizeBound = true;
    window.addEventListener("resize", syncAllOverflowHints, { passive: true });
  }
}

export function renderEditor() {
  const engine = $("#engine");
  if (engine) engine.value = state.engine;

  const editor = $("#editor");
  if (!editor) return;
  const fragment = document.createDocumentFragment();

  state.groups.forEach((group, index) => {
    const field = document.createElement("div");
    field.className = "editor-group";

    const titleInput = document.createElement("input");
    titleInput.type = "text";
    titleInput.className = "editor-group-title";
    titleInput.dataset.group = String(index);
    titleInput.value = group.title;
    titleInput.maxLength = 20;
    titleInput.placeholder = "分组名称";
    titleInput.setAttribute("aria-label", `第 ${index + 1} 组名称`);

    const textarea = document.createElement("textarea");
    textarea.dataset.group = String(index);
    textarea.value = group.links.map((link) => `${link.name} | ${link.url}`).join("\n");
    textarea.placeholder = "名称 | 网址（清空则自动隐藏该分组）";
    textarea.wrap = "off";
    textarea.spellcheck = false;
    textarea.setAttribute("aria-label", `${group.title} 网址列表`);

    field.append(titleInput, textarea);
    fragment.append(field);
  });

  editor.replaceChildren(fragment);
}

/* 存储能手改，也可能留着旧版本写坏的结构。
   这里只做一件事：保证 groups / links 都是数组、链接都是 http(s)，
   否则 renderLinks 会抛错，而 boot() 又是顺序 await 的 —— 一处抛错，后面全不绑。 */
function normalize(saved, fallback) {
  if (!saved || !Array.isArray(saved.groups)) return fallback;
  return {
    engine: Object.hasOwn(ENGINES, saved.engine) ? saved.engine : fallback.engine,
    groups: saved.groups.map((group) => ({
      title: normalizeGroupTitle(group?.title, "未命名"),
      links: (group?.links || []).filter((link) => link?.name && validUrl(link.url))
    }))
  };
}

export async function loadSettings() {
  const saved = await read(STORAGE_KEYS.settings, null);
  state = normalize(saved, { engine: "bing", groups: cloneDefaults() });
  renderLinks();
  renderEditor();

  /* 引擎选完立刻生效并写盘。
     原来只认「保存设置」那一下：选完直接把面板关掉就还原成必应，看着像切不动。 */
  const select = $("#engine");
  select?.addEventListener("change", () => {
    if (!Object.hasOwn(ENGINES, select.value)) return;
    state = { ...state, engine: select.value };
    write(STORAGE_KEYS.settings, state);
  });
}

export async function saveSettings() {
  /* 以内存里的分组为骨架（组数跟着它走），再按 data-group 覆盖标题与链接。 */
  const groups = state.groups.map((group) => ({ title: group.title, links: [...group.links] }));

  try {
    $$("#editor .editor-group-title").forEach((input) => {
      const index = Number(input.dataset.group);
      const group = groups[index];
      if (!group) return;
      group.title = normalizeGroupTitle(input.value, group.title);
    });

    $$("#editor textarea").forEach((textarea) => {
      const index = Number(textarea.dataset.group);
      const group = groups[index];
      if (!group) return;
      group.links = parseLinksText(textarea.value, group.title);
    });

    const picked = $("#engine")?.value;
    state = { engine: Object.hasOwn(ENGINES, picked) ? picked : state.engine, groups };
    await write(STORAGE_KEYS.settings, state);
    renderLinks();
    renderEditor();
    return { ok: true, message: "已保存。新标签页会使用这套配置。" };
  } catch (error) {
    return { ok: false, message: error.message || "保存失败，请检查配置。" };
  }
}

export async function resetSettings() {
  state = { engine: "bing", groups: cloneDefaults() };
  await write(STORAGE_KEYS.settings, state);
  renderLinks();
  renderEditor();
  return { ok: true, message: "已恢复默认入口。" };
}

/* 输入框内容 → 目标地址。三类走三条路，其余当搜索词：
     1) 带 http:// https:// 的完整地址 —— 原样放行
     2) localhost / 127.0.0.1 / [::1]（可带端口）—— 补上 http://。
        不补的话 location.href 会按相对路径解析，跳到 chrome-extension://…/localhost:8080，直接 404。
     3) 裸域名 —— 补 https://。顶级段要求至少两个字母，
        这样 "1.5" "2024.10" 才不会被当成网站（原来的写法两个都会被导航走）。 */
export function resolveTarget(query) {
  const text = String(query ?? "").trim();
  if (SCHEME_RE.test(text)) return text;
  if (LOCAL_RE.test(text)) return `http://${text}`;
  if (DOMAIN_RE.test(text)) return `https://${text}`;
  const engine = Object.hasOwn(ENGINES, state.engine) ? ENGINES[state.engine] : ENGINES.bing;
  return `${engine}${encodeURIComponent(text)}`;
}
