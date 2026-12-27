/* 青芽插件 · B站字幕导出页
   读取页面脚本存下的任务，选一次文件夹（默认停在桌面），按任务里的格式（TXT / SRT）写进去。
   页面底部附带可编辑的 AI 整理提示词（默认文本在 prompt.js，修改存 chrome.storage.local）。 */

import plugin from "./plugin.js";
import { DEFAULT_PROMPT, PROMPT_KEY } from "./prompt.js";

const JOB_KEY = "biliSubsJob";
const FOLDER_ID = "qingya-bili-subs";
const FORMAT_TEXT = { txt: "TXT", srt: "SRT" };

const $ = (selector) => document.querySelector(selector);
const summary = $("#summary");
const badge = $("#badge");
const meta = $("#meta");
const saveBtn = $("#save");
const statusEl = $("#status");
const progressEl = $("#progress");
const report = $("#report");
const foot = $("#foot");

const promptText = $("#promptText");
const promptStatus = $("#promptStatus");
const copyBtn = $("#copyPrompt");
const resetBtn = $("#resetPrompt");
const savePromptBtn = $("#savePrompt");

let job = null;
let saving = false;
let savedPrompt = DEFAULT_PROMPT;

$("#ver").textContent = `v${plugin.version}`;

function sanitizeFolder(text) {
  return String(text || "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 60);
}

function formatTime(ts) {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function setStatus(text) { statusEl.textContent = text; }
function setProgress(ratio) {
  progressEl.style.width = `${Math.round(Math.max(0, Math.min(1, ratio)) * 100)}%`;
}

function renderReport() {
  report.replaceChildren();
  if (!job) return;
  const section = (title, rows, bad) => {
    const heading = document.createElement("h2");
    heading.textContent = title;
    const list = document.createElement("ul");
    for (const [name, note] of rows) {
      const item = document.createElement("li");
      if (bad) item.className = "bad";
      const span = document.createElement("span");
      span.textContent = name;
      const em = document.createElement("em");
      em.textContent = note;
      item.append(span, em);
      list.append(item);
    }
    report.append(heading, list);
  };
  if (job.files?.length) {
    section(`可导出（${job.files.length}）`, job.files.map((file) => [
      file.name,
      `${file.source === "AI" ? "AI 原声" : "原字幕"}${file.lanDoc ? ` · ${file.lanDoc}` : ""}`,
    ]));
  }
  if (job.failures?.length) {
    section(`未导出（${job.failures.length}）`, job.failures.map((item) => [item.title, item.reason]), true);
  }
}

async function loadJob() {
  try {
    const stored = await chrome.storage.local.get(JOB_KEY);
    job = stored?.[JOB_KEY] || null;
  } catch {
    job = null;
  }
  const files = Array.isArray(job?.files) ? job.files : [];
  const failures = Array.isArray(job?.failures) ? job.failures : [];
  if (!job || !job.collection || (!files.length && !failures.length)) {
    job = null;
    summary.textContent = "还没有可导出的任务：先去 B 站视频页点右下角「导出字幕」，跑完会自动打开本页。";
    saveBtn.disabled = true;
    return;
  }
  job.files = files;
  job.failures = failures;
  const format = job.format === "srt" ? "srt" : "txt";
  const kind = job.collection.kind || "collection";
  const cc = files.filter((file) => file.source !== "AI").length;
  const ai = files.length - cc;
  const total = job.collection.total ?? files.length;
  const selected = job.collection.selected ?? (files.length + failures.length);
  const failed = failures.length;
  let sourceLabel = `视频《${job.collection.title}》`;
  if (kind === "collection") sourceLabel = `合集《${job.collection.title}》· 共 ${total} 个视频`;
  else if (kind === "pages") sourceLabel = `视频《${job.collection.title}》· 共 ${total} 个分P`;
  const parts = [sourceLabel];
  if (selected !== total) parts.push(`已选 ${selected}`);
  parts.push(`可导出 ${files.length} 个字幕`);
  if (failed) parts.push(`${failed} 个没拿到`);
  summary.textContent = parts.join(" · ");
  badge.textContent = files.length
    ? `${FORMAT_TEXT[format]} · CC ${cc} · AI ${ai}`
    : `${FORMAT_TEXT[format]} · 无可导出`;
  meta.textContent = job.createdAt ? `生成于 ${formatTime(job.createdAt)}` : "";
  foot.textContent = `点保存后在系统弹窗里选中「桌面」，脚本会自动建一个以合集名（或视频标题）命名的子文件夹，字幕按「序号_标题.${format}」写进去（只有一个视频时直接用标题命名）；选过一次后，同一个文件夹下次打开会停在上次的位置。`;
  saveBtn.disabled = !files.length;
  renderReport();
}

async function saveJob() {
  if (!job || saving || !job.files?.length) return;
  if (typeof window.showDirectoryPicker !== "function") {
    setStatus("当前浏览器不支持目录选择，无法保存到桌面");
    return;
  }
  let root;
  try {
    root = await window.showDirectoryPicker({ id: FOLDER_ID, mode: "readwrite", startIn: "desktop" });
  } catch (error) {
    if (error?.name !== "AbortError") setStatus(`选择文件夹失败：${error?.message || error}`);
    return;
  }
  const files = job.files;
  const folderName = sanitizeFolder(job.collection?.title) || "B站字幕";
  saving = true;
  saveBtn.disabled = true;
  saveBtn.textContent = "正在保存…";
  let done = 0;
  const failed = [];
  try {
    const folder = await root.getDirectoryHandle(folderName, { create: true });
    for (const file of files) {
      setStatus(`正在写入 ${done + 1}/${files.length}：${file.name}`);
      try {
        const handle = await folder.getFileHandle(file.name, { create: true });
        const writable = await handle.createWritable();
        await writable.write(file.content);
        await writable.close();
        done += 1;
      } catch (error) {
        failed.push(`${file.name}：${error?.message || error}`);
      }
      setProgress(done / files.length);
    }
    setProgress(1);
    const failedNote = failed.length
      ? `；${failed.length} 个写入失败：${failed.slice(0, 3).join("；")}${failed.length > 3 ? " 等" : ""}`
      : "";
    setStatus(`已保存 ${done} 个字幕到 ${root.name} / ${folderName}${failedNote}`);
    saveBtn.textContent = done ? "再次保存（可换文件夹）" : "选择文件夹并保存";
  } catch (error) {
    setStatus(`保存失败：${error?.message || error}`);
    saveBtn.textContent = "选择文件夹并保存";
  } finally {
    saving = false;
    saveBtn.disabled = false;
  }
}

/* ---------- AI 整理提示词 ---------- */

function syncPromptButtons() {
  const value = promptText.value;
  savePromptBtn.disabled = value === savedPrompt;
  resetBtn.disabled = value === DEFAULT_PROMPT && savedPrompt === DEFAULT_PROMPT;
}

function onPromptInput() {
  const dirty = promptText.value !== savedPrompt;
  syncPromptButtons();
  promptStatus.textContent = dirty ? "有未保存的修改" : "";
}

async function loadPrompt() {
  let custom = "";
  try {
    const stored = await chrome.storage.local.get(PROMPT_KEY);
    custom = typeof stored?.[PROMPT_KEY] === "string" ? stored[PROMPT_KEY] : "";
  } catch {
    custom = "";
  }
  savedPrompt = custom || DEFAULT_PROMPT;
  promptText.value = savedPrompt;
  syncPromptButtons();
  promptStatus.textContent = custom ? "正在使用本机保存的版本" : "";
}

async function savePrompt() {
  const value = promptText.value;
  if (!value.trim()) {
    promptStatus.textContent = "提示词不能为空";
    return;
  }
  try {
    if (value === DEFAULT_PROMPT) await chrome.storage.local.remove(PROMPT_KEY);
    else await chrome.storage.local.set({ [PROMPT_KEY]: value });
    savedPrompt = value;
    syncPromptButtons();
    promptStatus.textContent = value === DEFAULT_PROMPT ? "已恢复默认" : "已保存";
  } catch (error) {
    promptStatus.textContent = `保存失败：${error?.message || error}`;
  }
}

async function copyPrompt() {
  try {
    await navigator.clipboard.writeText(promptText.value);
    promptStatus.textContent = "已复制提示词";
  } catch {
    promptText.focus();
    promptText.select();
    promptStatus.textContent = "自动复制失败，已全选，请按 Ctrl+C";
  }
}

saveBtn.addEventListener("click", () => { void saveJob(); });
promptText.addEventListener("input", onPromptInput);
savePromptBtn.addEventListener("click", () => { void savePrompt(); });
resetBtn.addEventListener("click", () => {
  promptText.value = DEFAULT_PROMPT;
  void savePrompt();
});
copyBtn.addEventListener("click", () => { void copyPrompt(); });
promptText.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    if (!savePromptBtn.disabled) void savePrompt();
  }
});

void loadJob();
void loadPrompt();
