#!/usr/bin/env node
/* 拉取 ego 浏览器里青芽当前生效的设置快照（chrome.storage.local）。
   用法：node tools/pull-ego-state.mjs [--profile <Profile 目录>] [--id <扩展ID>] [--out <文件>] [--include-job]

   原理：chrome.storage.local 存在 ego 的 Local Extension Settings/<扩展ID>/ 下（LevelDB）。
   浏览器运行时会锁住该目录，所以脚本把 .log/.ldb/CURRENT/MANIFEST 复制到临时目录，
   再用 classic-level 只读打开副本；全程不写线上数据。
   输出默认写到 tools/ego-state.json（本地文件，已 gitignore），并对比线上快捷入口与 js/config.js 的默认值。 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function arg(name, fallback = "") {
  const index = process.argv.indexOf(`--${name}`);
  return index !== -1 && process.argv[index + 1] && !process.argv[index + 1].startsWith("--")
    ? process.argv[index + 1]
    : fallback;
}
const hasFlag = (name) => process.argv.includes(`--${name}`);

function defaultProfile() {
  if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    return path.join(local, "Citro Labs", "ego lite", "User Data", "Profile 1");
  }
  if (process.platform === "darwin") {
    return path.join(os.homedir(), "Library", "Application Support", "Citro Labs", "ego lite", "User Data", "Profile 1");
  }
  return path.join(os.homedir(), ".config", "Citro Labs", "ego lite", "User Data", "Profile 1");
}

function normPath(value) {
  const resolved = path.resolve(String(value || ""));
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

/* 从 Secure Preferences / Preferences 里找「已解压扩展且路径 = 本仓库」的扩展 ID */
function findExtensionId(profileDir) {
  for (const name of ["Secure Preferences", "Preferences"]) {
    const file = path.join(profileDir, name);
    if (!fs.existsSync(file)) continue;
    let data;
    try {
      data = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      continue;
    }
    const settings = data?.extensions?.settings || {};
    for (const [id, entry] of Object.entries(settings)) {
      if (entry?.location !== 4) continue; // 4 = 已解压扩展
      if (normPath(entry.path) === normPath(repoRoot)) return id;
    }
  }
  return "";
}

async function readStorageCopy(profileDir, id) {
  const ClassicLevel = (await import("classic-level")).ClassicLevel;
  const src = path.join(profileDir, "Local Extension Settings", id);
  if (!fs.existsSync(src)) throw new Error(`找不到扩展存储目录：${src}`);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "qingya-ego-state-"));
  try {
    for (const name of fs.readdirSync(src)) {
      const copy = /\.(log|ldb)$/i.test(name) || name === "CURRENT" || /^MANIFEST-/i.test(name);
      if (!copy) continue;
      try {
        fs.copyFileSync(path.join(src, name), path.join(temp, name));
      } catch {
        // 正在写入的文件偶尔会被占用，跳过；重跑一次即可
      }
    }
    const db = new ClassicLevel(temp, { keyEncoding: "utf8", valueEncoding: "json" });
    const out = {};
    try {
      for await (const [key, value] of db.iterator()) out[key] = value;
    } finally {
      await db.close();
    }
    return out;
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

/* 没在配置文件里找到 ID 时，按修改时间倒序试几个存储目录，认带有青芽键的那个 */
async function guessExtension(profileDir) {
  const root = path.join(profileDir, "Local Extension Settings");
  if (!fs.existsSync(root)) return null;
  const dirs = fs.readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({ id: entry.name, mtime: fs.statSync(path.join(root, entry.name)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  for (const { id } of dirs.slice(0, 12)) {
    try {
      const storage = await readStorageCopy(profileDir, id);
      if (storage.greenHomeSettings || storage.greenHomePlugins || storage.greenHomeTheme) return { id, storage };
    } catch {
      // 不是 LevelDB 或目录无法读取，换下一个
    }
  }
  return null;
}

function canonicalGroups(groups) {
  return JSON.stringify((Array.isArray(groups) ? groups : []).map((group) => ({
    title: String(group?.title ?? ""),
    links: (group?.links || []).map((link) => ({ name: String(link?.name ?? ""), url: String(link?.url ?? "") })),
  })));
}

/* 线上快捷入口 vs 代码默认；只报告差异，不改任何文件 */
async function compareDefaults(liveGroups) {
  if (!Array.isArray(liveGroups)) return;
  let defaults;
  try {
    const url = `${pathToFileURL(path.join(repoRoot, "js", "config.js")).href}?t=${Date.now()}`;
    defaults = (await import(url)).DEFAULT_GROUPS;
  } catch (error) {
    console.log(`! 无法读取 js/config.js 的默认快捷入口：${error.message}`);
    return;
  }
  if (canonicalGroups(liveGroups) === canonicalGroups(defaults)) {
    console.log("✓ 快捷入口：代码默认（js/config.js DEFAULT_GROUPS）与线上一致");
    return;
  }
  console.log("⚠ 快捷入口：代码默认与线上不一致（以线上为准，先同步 DEFAULT_GROUPS 再开发）：");
  const liveByTitle = new Map(liveGroups.map((group) => [String(group?.title ?? ""), group]));
  const defByTitle = new Map(defaults.map((group) => [String(group?.title ?? ""), group]));
  const titles = [...new Set([...liveByTitle.keys(), ...defByTitle.keys()])];
  for (const title of titles) {
    const live = liveByTitle.get(title);
    const def = defByTitle.get(title);
    if (!live) { console.log(`  [${title}] 仅代码默认有（线上已删）`); continue; }
    if (!def) { console.log(`  [${title}] 仅线上有（代码默认缺）`); continue; }
    const keyOf = (link) => `${link?.name} | ${link?.url}`;
    const liveKeys = new Set((live.links || []).map(keyOf));
    const defKeys = new Set((def.links || []).map(keyOf));
    const added = [...liveKeys].filter((key) => !defKeys.has(key));
    const removed = [...defKeys].filter((key) => !liveKeys.has(key));
    if (!added.length && !removed.length) continue;
    console.log(`  [${title}]`);
    for (const key of added) console.log(`    线上多出：${key}`);
    for (const key of removed) console.log(`    代码多出：${key}`);
  }
}

async function main() {
  const profileDir = path.resolve(arg("profile", defaultProfile()));
  if (!fs.existsSync(profileDir)) {
    console.error(`找不到 ego 的 Profile 目录：${profileDir}\n用 --profile 指定正确的目录。`);
    process.exitCode = 1;
    return;
  }
  try {
    await import("classic-level");
  } catch {
    console.error("缺少依赖 classic-level。先装一次：\n  cd tools && npm install --registry=https://registry.npmmirror.com");
    process.exitCode = 1;
    return;
  }

  let id = arg("id", "") || findExtensionId(profileDir);
  let storage = null;
  if (id) {
    try {
      storage = await readStorageCopy(profileDir, id);
    } catch (error) {
      console.error(`读取扩展 ${id} 的存储失败：${error.message}`);
      process.exitCode = 1;
      return;
    }
  }
  if (!storage) {
    const guessed = await guessExtension(profileDir);
    if (!guessed) {
      console.error("没找到青芽的扩展存储。确认青芽已加载到 ego 的 Profile 1，或用 --id 指定扩展 ID。");
      process.exitCode = 1;
      return;
    }
    id = guessed.id;
    storage = guessed.storage;
  }

  const includeJob = hasFlag("include-job");
  const snapshotStorage = {};
  for (const [key, value] of Object.entries(storage)) {
    if (key === "biliSubsJob" && !includeJob) continue;
    snapshotStorage[key] = value;
  }
  const snapshot = {
    pulledAt: new Date().toISOString(),
    profile: profileDir,
    extensionId: id,
    repoRoot,
    storage: snapshotStorage,
  };
  const outPath = path.resolve(arg("out", path.join(repoRoot, "tools", "ego-state.json")));
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");

  console.log(`✓ 已拉取 ego 线上状态  (扩展 ID: ${id})`);
  console.log(`  快照：${outPath}`);
  const keys = Object.keys(snapshotStorage);
  console.log(`  键（${keys.length}）：${keys.join(", ") || "(空)"}`);
  if (storage.biliSubsJob && !includeJob) console.log("  （biliSubsJob 是导出的字幕正文，默认不写入快照；需要就加 --include-job）");

  const settings = snapshotStorage.greenHomeSettings;
  if (settings?.groups) {
    const total = settings.groups.reduce((sum, group) => sum + (group.links?.length || 0), 0);
    console.log(`  快捷入口：${settings.groups.length} 组 / ${total} 条，搜索引擎 ${settings.engine}`);
    await compareDefaults(settings.groups);
  } else {
    console.log("  快捷入口：线上没有保存过 greenHomeSettings（用的是默认值）");
  }
  if (snapshotStorage.greenHomeTheme) {
    console.log(`  主题：${snapshotStorage.greenHomeTheme.mode} / ${snapshotStorage.greenHomeTheme.theme}`);
  }
  if (snapshotStorage.greenHomePlugins) {
    const parts = Object.entries(snapshotStorage.greenHomePlugins)
      .map(([name, entry]) => `${name}:${entry?.format || (entry?.enabled === false ? "off" : "on")}`);
    console.log(`  插件：${parts.join("，")}`);
  }
  if (typeof snapshotStorage.biliSubsPrompt === "string") {
    console.log(`  字幕 AI 提示词：本机改过（${snapshotStorage.biliSubsPrompt.length} 字）`);
  }
}

main().catch((error) => {
  console.error(error?.message || error);
  process.exitCode = 1;
});
