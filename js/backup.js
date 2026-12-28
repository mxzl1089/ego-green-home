/* 配置一键备份与恢复（JSON）：
   覆盖全扩展全部 9 项持久配置（不含相册图片与壁纸视频）；
   支持文件导出/导入、剪贴板复制/粘贴、导入前摘要确认、以及自动快照撤销上次导入。 */

import { $ } from "./dom.js";
import {
  BACKUP_KEYS,
  MAX_BACKUP_BYTES,
  buildBackupPayload,
  parseBackupPayload,
} from "./backup-core.js";
import { showToast } from "./toast.js";

const UNDO_KEY = "greenHomeBackupUndo";

function dateStamp() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatExportTime(iso) {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  const hh = String(dt.getHours()).padStart(2, "0");
  const mm = String(dt.getMinutes()).padStart(2, "0");
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

async function storageGet(keys) {
  if (typeof chrome !== "undefined" && chrome.storage?.local) {
    return chrome.storage.local.get(keys);
  }
  const out = {};
  const list = Array.isArray(keys) ? keys : [keys];
  for (const key of list) {
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null) out[key] = JSON.parse(raw);
    } catch {
      /* 忽略不可解析项 */
    }
  }
  return out;
}

async function storageSet(entries) {
  if (typeof chrome !== "undefined" && chrome.storage?.local) {
    await chrome.storage.local.set(entries);
    return;
  }
  for (const [key, val] of Object.entries(entries)) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      /* 忽略写入受限 */
    }
  }
}

async function storageRemove(keys) {
  if (typeof chrome !== "undefined" && chrome.storage?.local) {
    await chrome.storage.local.remove(keys);
    return;
  }
  const list = Array.isArray(keys) ? keys : [keys];
  for (const key of list) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* 忽略 */
    }
  }
}

function syncFirstPaintCache(data) {
  try {
    if ("greenHomeTheme" in data) localStorage.removeItem("greenHomeThemePaint");
    if ("greenHomeZen" in data) {
      const z = data.greenHomeZen;
      if (z === "zen" || z === "1" || z === true) localStorage.setItem("greenHomeZen", "zen");
      else localStorage.removeItem("greenHomeZen");
    }
  } catch {
    /* 忽略 localStorage 不可用 */
  }
}

async function createCurrentPayload() {
  const stored = await storageGet(BACKUP_KEYS);
  const version = typeof chrome !== "undefined" ? chrome.runtime?.getManifest?.()?.version || "" : "";
  return buildBackupPayload(stored, version);
}

export async function initBackup() {
  const exportBtn = $("#backup-export");
  const copyBtn = $("#backup-copy");
  const importBtn = $("#backup-import");
  const pasteBtn = $("#backup-paste");
  const undoBtn = $("#backup-undo");
  const fileInput = $("#backup-import-input");
  const pasteBox = $("#backup-paste-box");
  const pasteArea = $("#backup-paste-text");
  const pasteParseBtn = $("#backup-paste-parse");
  const pasteCancelBtn = $("#backup-paste-cancel");
  const previewEl = $("#backup-preview");
  const previewText = $("#backup-preview-text");
  const previewConfirm = $("#backup-confirm");
  const previewCancel = $("#backup-cancel");
  if (!exportBtn || !importBtn || !fileInput) return;

  let pendingImport = null;

  const refreshUndoButton = async () => {
    if (!undoBtn) return;
    try {
      const stored = await storageGet([UNDO_KEY]);
      const snap = stored?.[UNDO_KEY];
      undoBtn.hidden = !(snap && typeof snap === "object" && snap.data && typeof snap.data === "object");
    } catch {
      undoBtn.hidden = true;
    }
  };

  const clearPreview = () => {
    pendingImport = null;
    if (previewEl) previewEl.hidden = true;
    if (previewText) previewText.textContent = "";
  };

  const closePasteBox = () => {
    if (pasteBox) pasteBox.hidden = true;
    if (pasteArea) pasteArea.value = "";
  };

  const stageImportText = (text) => {
    if (typeof text === "string" && text.length > MAX_BACKUP_BYTES) {
      showToast("备份内容过大（超过 1 MB），请确认是青芽 JSON 配置");
      return;
    }
    const result = parseBackupPayload(text);
    if (!result.ok) {
      showToast(result.error);
      return;
    }
    closePasteBox();
    pendingImport = result;
    if (!previewEl || !previewText) return;
    const metaParts = [];
    if (result.version) metaParts.push(`v${result.version}`);
    const timeLabel = formatExportTime(result.exportedAt);
    if (timeLabel) metaParts.push(timeLabel);
    const metaPrefix = metaParts.length ? `备份（${metaParts.join(" · ")}）含 ` : "将恢复 ";
    previewText.textContent = `${metaPrefix}${result.summary.join("、")}。导入前会自动保留一份撤销快照。`;
    previewEl.hidden = false;
  };

  exportBtn.addEventListener("click", async () => {
    try {
      const payload = await createCurrentPayload();
      const count = Object.keys(payload.data).length;
      const blob = new Blob([`${JSON.stringify(payload, null, 2)}\n`], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `qingya-backup-${dateStamp()}.json`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(`已导出 ${count} 项配置备份`);
    } catch {
      showToast("导出配置失败，请重试");
    }
  });

  copyBtn?.addEventListener("click", async () => {
    try {
      const payload = await createCurrentPayload();
      const count = Object.keys(payload.data).length;
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      showToast(`已复制 ${count} 项配置到剪贴板`);
    } catch {
      showToast("复制失败，请改用「导出文件」");
    }
  });

  importBtn.addEventListener("click", () => {
    closePasteBox();
    fileInput.click();
  });

  fileInput.addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > MAX_BACKUP_BYTES) {
      showToast("备份文件过大（超过 1 MB），请确认选择的是 JSON 配置文件");
      return;
    }
    try {
      stageImportText(await file.text());
    } catch {
      showToast("读取备份文件失败");
    }
  });

  pasteBtn?.addEventListener("click", async () => {
    clearPreview();
    if (navigator.clipboard?.readText) {
      try {
        const text = await navigator.clipboard.readText();
        if (text && text.trim()) {
          stageImportText(text);
          return;
        }
      } catch {
        /* 剪贴板读取被拒时回退到内联粘贴框 */
      }
    }
    if (pasteBox && pasteArea) {
      pasteBox.hidden = false;
      pasteArea.focus();
    }
  });

  pasteParseBtn?.addEventListener("click", () => {
    if (!pasteArea) return;
    stageImportText(pasteArea.value);
  });

  pasteCancelBtn?.addEventListener("click", closePasteBox);
  previewCancel?.addEventListener("click", clearPreview);

  previewConfirm?.addEventListener("click", async () => {
    if (!pendingImport) return;
    const toApply = pendingImport;
    clearPreview();
    try {
      /* 导入前自动保存回滚快照，记录当前全部白名单键及缺失键 */
      const current = await storageGet(BACKUP_KEYS);
      const snapshotData = {};
      const missingKeys = [];
      for (const key of BACKUP_KEYS) {
        if (Object.prototype.hasOwnProperty.call(current, key) && current[key] !== undefined) {
          snapshotData[key] = current[key];
        } else {
          missingKeys.push(key);
        }
      }
      await storageSet({
        [UNDO_KEY]: { savedAt: new Date().toISOString(), data: snapshotData, missingKeys },
        ...toApply.data,
      });
      syncFirstPaintCache(toApply.data);
      showToast(`已恢复 ${toApply.count} 项配置，即将刷新生效`);
      setTimeout(() => location.reload(), 650);
    } catch {
      showToast("写入配置失败，请重试");
    }
  });

  undoBtn?.addEventListener("click", async () => {
    try {
      const stored = await storageGet([UNDO_KEY]);
      const snap = stored?.[UNDO_KEY];
      if (!snap || typeof snap !== "object" || !snap.data) {
        undoBtn.hidden = true;
        return;
      }
      if (Object.keys(snap.data).length) await storageSet(snap.data);
      const toRemove = [UNDO_KEY, ...(Array.isArray(snap.missingKeys) ? snap.missingKeys : [])];
      await storageRemove(toRemove);
      syncFirstPaintCache({
        greenHomeTheme: snap.data.greenHomeTheme ?? null,
        greenHomeZen: snap.data.greenHomeZen ?? "",
      });
      showToast("已撤销上次导入，即将刷新恢复");
      setTimeout(() => location.reload(), 650);
    } catch {
      showToast("撤销失败，请重试");
    }
  });

  await refreshUndoButton();
}
