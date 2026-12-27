/* 青芽插件 · B站合集字幕导出页
   读取页面脚本存下的任务，选一次文件夹（默认停在桌面），把 SRT 写进去。 */

const JOB_KEY = "biliSubsJob";
const FOLDER_ID = "qingya-bili-subs";

const $ = (selector) => document.querySelector(selector);
const summary = $("#summary");
const badge = $("#badge");
const saveBtn = $("#save");
const statusEl = $("#status");
const progressEl = $("#progress");
const report = $("#report");

let job = null;
let saving = false;

function sanitizeFolder(text) {
  return String(text || "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 60);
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
  if (!job || !job.collection || !Array.isArray(job.files) || !job.files.length) {
    job = null;
    summary.textContent = "还没有可导出的任务：先去 B 站合集视频页点右下角「导出合集字幕」，跑完会自动打开本页。";
    saveBtn.disabled = true;
    return;
  }
  const cc = job.files.filter((file) => file.source !== "AI").length;
  const ai = job.files.length - cc;
  const total = job.collection.total ?? job.files.length;
  const failed = job.failures?.length || 0;
  summary.textContent = `合集《${job.collection.title}》· 共 ${total} 个视频 · 可导出 ${job.files.length} 个字幕${failed ? ` · ${failed} 个没拿到` : ""}`;
  badge.textContent = `CC ${cc} · AI ${ai}`;
  renderReport();
}

async function saveJob() {
  if (!job || saving) return;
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
  const folderName = sanitizeFolder(job.collection?.title) || "B站字幕";
  saving = true;
  saveBtn.disabled = true;
  let done = 0;
  const failed = [];
  try {
    const folder = await root.getDirectoryHandle(folderName, { create: true });
    for (const file of job.files) {
      setStatus(`正在写入 ${done + 1}/${job.files.length}：${file.name}`);
      try {
        const handle = await folder.getFileHandle(file.name, { create: true });
        const writable = await handle.createWritable();
        await writable.write(file.content);
        await writable.close();
        done += 1;
      } catch (error) {
        failed.push(`${file.name}：${error?.message || error}`);
      }
      setProgress(done / job.files.length);
    }
    setProgress(1);
    setStatus(`已保存 ${done} 个字幕到 ${root.name} / ${folderName}${failed.length ? `；${failed.length} 个失败：${failed.join("；")}` : ""}`);
    saveBtn.textContent = "再次保存（可换文件夹）";
  } catch (error) {
    setStatus(`保存失败：${error?.message || error}`);
  } finally {
    saving = false;
    saveBtn.disabled = false;
  }
}

saveBtn.addEventListener("click", () => { void saveJob(); });
void loadJob();
