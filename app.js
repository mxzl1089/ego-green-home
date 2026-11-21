const DEFAULT_GROUPS = [
  { title: "AI 助手", links: [
    { name: "DeepSeek", url: "https://chat.deepseek.com/" },
    { name: "ChatGPT", url: "https://chatgpt.com/" },
    { name: "千问", url: "https://www.qianwen.com/" }
  ] },
  { title: "科研学习", links: [
    { name: "兰州大学", url: "https://my.lzu.edu.cn/" },
    { name: "研创赛", url: "https://cpipc.acge.org.cn/cw/hp/4" },
    { name: "具身面试", url: "https://winstonjq.github.io/embodied-interview-qa/interviews/01_basics.html" }
  ] },
  { title: "工具资料", links: [
    { name: "Outlook 邮箱", url: "https://outlook.live.com/mail/0/" },
    { name: "GitHub", url: "https://github.com/" },
    { name: "夸克网盘", url: "https://pan.quark.cn/" }
  ] },
  { title: "放松一下", links: [
    { name: "B站", url: "https://www.bilibili.com/" },
    { name: "必应", url: "https://cn.bing.com/" },
    { name: "Google", url: "https://www.google.com/" }
  ] }
];
const ENGINES = {
  bing: "https://cn.bing.com/search?q=",
  baidu: "https://www.baidu.com/s?wd=",
  google: "https://www.google.com/search?q="
};
const cloneDefaults = () => JSON.parse(JSON.stringify(DEFAULT_GROUPS));
let state = { engine: "bing", groups: cloneDefaults() };
const $ = (selector) => document.querySelector(selector);

function updateClock() {
  const now = new Date();
  $("#clock").textContent = now.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
  $("#date").textContent = now.toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" });
  const hour = now.getHours();
  $("#greeting").textContent = hour < 6 ? "夜深了" : hour < 11 ? "早上好" : hour < 14 ? "中午好" : hour < 18 ? "下午好" : "晚上好";
}

function validUrl(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function renderLinks() {
  const container = $("#links");
  container.replaceChildren();
  state.groups.forEach((group) => {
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
    section.append(title, links);
    container.append(section);
  });
}

function openDialog(id) {
  const dialog = $(id);
  if (!dialog.open) dialog.showModal();
}

function renderEditor() {
  $("#engine").value = state.engine;
  const editor = $("#editor");
  editor.replaceChildren();
  state.groups.forEach((group, index) => {
    const label = document.createElement("label");
    label.textContent = group.title;
    const textarea = document.createElement("textarea");
    textarea.dataset.group = index;
    textarea.value = group.links.map((link) => `${link.name} | ${link.url}`).join("\n");
    textarea.spellcheck = false;
    label.append(textarea);
    editor.append(label);
  });
}

async function loadSettings() {
  try {
    const saved = await chrome.storage.local.get("greenHomeSettings");
    if (saved.greenHomeSettings) {
      const settings = saved.greenHomeSettings;
      if (ENGINES[settings.engine] && Array.isArray(settings.groups)) state = settings;
    }
  } catch (error) {
    console.info("使用本地默认配置", error);
  }
  renderLinks();
  renderEditor();
}

$("#search-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const query = $("#search-input").value.trim();
  if (!query) return;
  const directUrl = /^(https?:\/\/|localhost|127\.0\.0\.1)/i.test(query) ? query : /^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(query) ? `https://${query}` : null;
  location.href = directUrl || `${ENGINES[state.engine]}${encodeURIComponent(query)}`;
});
$("#shortcuts-button").addEventListener("click", () => openDialog("#shortcuts-dialog"));
$("#settings-button").addEventListener("click", () => {
  renderEditor();
  $("#save-status").textContent = "";
  openDialog("#settings-dialog");
});
document.querySelectorAll(".close-button").forEach((button) => button.addEventListener("click", () => button.closest("dialog").close()));
document.querySelectorAll("dialog").forEach((dialog) => dialog.addEventListener("click", (event) => {
  if (event.target === dialog) {
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  }
}));
$("#save-button").addEventListener("click", async () => {
  const groups = cloneDefaults();
  try {
    document.querySelectorAll("#editor textarea").forEach((textarea) => {
      const index = Number(textarea.dataset.group);
      const links = textarea.value.split("\n").map((line) => line.trim()).filter(Boolean).map((line) => {
        const [name, ...rest] = line.split("|");
        const url = validUrl(rest.join("|").trim());
        if (!name.trim() || !url) throw new Error(`“${groups[index].title}”中有无效行：${line}`);
        return { name: name.trim().slice(0, 20), url };
      });
      groups[index].links = links;
    });
    state = { engine: $("#engine").value, groups };
    await chrome.storage.local.set({ greenHomeSettings: state });
    renderLinks();
    $("#save-status").textContent = "已保存。新标签页会使用这套配置。";
  } catch (error) {
    $("#save-status").textContent = error.message || "保存失败，请检查配置。";
  }
});
$("#reset-button").addEventListener("click", async () => {
  state = { engine: "bing", groups: cloneDefaults() };
  await chrome.storage.local.set({ greenHomeSettings: state });
  renderLinks();
  renderEditor();
  $("#save-status").textContent = "已恢复默认入口。";
});
updateClock();
setInterval(updateClock, 30000);
loadSettings();
