/* 配置备份纯逻辑：全量配置白名单、逐项结构与安全清洗、摘要生成。
   无 DOM / Chrome API 依赖，可直接由 node:test 单元测试。 */

import { CLEAR_RANGES, CLEAR_TYPES, ENGINES } from "./config.js";

export const BACKUP_APP = "ego-green-home";
export const BACKUP_SCHEMA = 1;
export const MAX_BACKUP_BYTES = 1024 * 1024; // 1 MB 上限

export const BACKUP_KEYS = [
  "greenHomeSettings",
  "greenHomeTheme",
  "greenHomeMotion",
  "greenHomeClearPrefs",
  "greenHomeAlbum",
  "greenHomePlugins",
  "greenHomeWallpaper",
  "greenHomeZen",
  "biliSubsPrompt",
];

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const CLEAR_HOURS = new Set(CLEAR_RANGES.map((r) => r.hours));
const CLEAR_TYPE_KEYS = CLEAR_TYPES.map((t) => t.id);

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function clamp(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function isSafeHttpUrl(url) {
  if (typeof url !== "string") return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function sanitizeSettings(raw) {
  if (!isPlainObject(raw)) return null;
  const out = {};
  if (typeof raw.engine === "string" && Object.hasOwn(ENGINES, raw.engine)) {
    out.engine = raw.engine;
  }
  if (Array.isArray(raw.groups)) {
    out.groups = raw.groups
      .slice(0, 12)
      .filter((g) => isPlainObject(g) && typeof g.title === "string")
      .map((g) => ({
        title: g.title.trim().slice(0, 20) || "未命名",
        links: Array.isArray(g.links)
          ? g.links
            .filter((item) => isPlainObject(item) && typeof item.name === "string" && isSafeHttpUrl(item.url))
            .map((item) => ({ name: item.name.trim().slice(0, 20), url: item.url.trim() }))
            .filter((item) => Boolean(item.name))
          : [],
      }));
  }
  return Object.keys(out).length ? out : null;
}

function sanitizeTheme(raw) {
  if (!isPlainObject(raw)) return null;
  const out = {};
  if (raw.mode === "manual" || raw.mode === "auto") out.mode = raw.mode;
  if (["sprout", "mist", "dusk"].includes(raw.theme)) out.theme = raw.theme;
  return Object.keys(out).length ? out : null;
}

function sanitizeClearPrefs(raw) {
  if (!isPlainObject(raw)) return null;
  const out = {};
  if (raw.hours !== undefined && CLEAR_HOURS.has(Number(raw.hours))) {
    out.hours = Number(raw.hours);
  }
  if (isPlainObject(raw.types)) {
    const types = {};
    for (const key of CLEAR_TYPE_KEYS) {
      if (typeof raw.types[key] === "boolean") types[key] = raw.types[key];
    }
    if (Object.keys(types).length) out.types = types;
  }
  if (typeof raw.albumClearsWallpaper === "boolean") {
    out.albumClearsWallpaper = raw.albumClearsWallpaper;
  }
  return Object.keys(out).length ? out : null;
}

/* 与 js/config.js 的 ALBUM_DEFAULT 严格对齐：interval 单位毫秒、scale 0.2–3、opacity 0–1、opacityKeys 与 pos */
function sanitizeAlbum(raw) {
  if (!isPlainObject(raw)) return null;
  const out = {};
  if (typeof raw.enabled === "boolean") out.enabled = raw.enabled;
  if (typeof raw.autoplay === "boolean") out.autoplay = raw.autoplay;
  if (typeof raw.cycleZoomed === "boolean") out.cycleZoomed = raw.cycleZoomed;
  if (raw.interval !== undefined && Number.isFinite(Number(raw.interval))) {
    out.interval = Math.round(clamp(raw.interval, 500, 60000, 2000));
  }
  if (raw.scale !== undefined && Number.isFinite(Number(raw.scale))) {
    out.scale = Math.round(clamp(raw.scale, 0.2, 3, 1) * 100) / 100;
  }
  if (raw.opacity !== undefined && Number.isFinite(Number(raw.opacity))) {
    out.opacity = Math.round(clamp(raw.opacity, 0, 1, 1) * 100) / 100;
  }
  if (isPlainObject(raw.opacityKeys)) {
    const down = typeof raw.opacityKeys.down === "string" ? raw.opacityKeys.down.trim().slice(0, 30) : "";
    const up = typeof raw.opacityKeys.up === "string" ? raw.opacityKeys.up.trim().slice(0, 30) : "";
    if (down && up) out.opacityKeys = { down, up };
  }
  if (raw.pos === null) {
    out.pos = null;
  } else if (isPlainObject(raw.pos) && Number.isFinite(Number(raw.pos.x)) && Number.isFinite(Number(raw.pos.y))) {
    out.pos = {
      x: Math.round(clamp(raw.pos.x, 0, 1, 0.5) * 1000) / 1000,
      y: Math.round(clamp(raw.pos.y, 0, 1, 0.5) * 1000) / 1000,
    };
  }
  return Object.keys(out).length ? out : null;
}

function sanitizePlugins(raw) {
  if (!isPlainObject(raw)) return null;
  const out = {};
  for (const [id, entry] of Object.entries(raw)) {
    if (UNSAFE_KEYS.has(id) || !/^[a-z0-9_-]{1,40}$/i.test(id)) continue;
    if (!isPlainObject(entry)) continue;
    const cleanEntry = {};
    if (typeof entry.enabled === "boolean") cleanEntry.enabled = entry.enabled;
    if (entry.format === "txt" || entry.format === "srt") cleanEntry.format = entry.format;
    if (Object.keys(cleanEntry).length) out[id] = cleanEntry;
  }
  return Object.keys(out).length ? out : null;
}

function sanitizeWallpaper(raw) {
  if (!isPlainObject(raw)) return null;
  const out = {};
  if (["tab", "ended", "interval", "single"].includes(raw.mode)) out.mode = raw.mode;
  if (["sequential", "random"].includes(raw.order)) out.order = raw.order;
  if ([5, 10, 30].includes(Number(raw.intervalMin))) out.intervalMin = Number(raw.intervalMin);
  if (["cover-center", "cover-top", "contain"].includes(raw.fit)) out.fit = raw.fit;
  if (typeof raw.muted === "boolean") out.muted = raw.muted;
  if (raw.volume !== undefined && Number.isFinite(Number(raw.volume))) {
    out.volume = Math.round(clamp(raw.volume, 0, 1, 0.4) * 100) / 100;
  }
  if (raw.scrim !== undefined && Number.isFinite(Number(raw.scrim))) {
    out.scrim = Math.round(clamp(raw.scrim, 0, 0.7, 0.28) * 100) / 100;
  }
  if (typeof raw.currentId === "string") out.currentId = raw.currentId.slice(0, 200);
  return Object.keys(out).length ? out : null;
}

function sanitizeZen(raw) {
  if (raw === "zen" || raw === "1" || raw === true) return "zen";
  if (raw === "" || raw === false || raw === "pure") return "";
  return null;
}

function sanitizePrompt(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, 20000);
}

const SANITIZERS = {
  greenHomeSettings: sanitizeSettings,
  greenHomeTheme: sanitizeTheme,
  greenHomeMotion: (v) => (typeof v === "boolean" ? v : null),
  greenHomeClearPrefs: sanitizeClearPrefs,
  greenHomeAlbum: sanitizeAlbum,
  greenHomePlugins: sanitizePlugins,
  greenHomeWallpaper: sanitizeWallpaper,
  greenHomeZen: sanitizeZen,
  biliSubsPrompt: sanitizePrompt,
};

export function summarizeBackup(data) {
  if (!isPlainObject(data)) return [];
  const tags = [];
  if (data.greenHomeSettings) {
    const groups = Array.isArray(data.greenHomeSettings.groups) ? data.greenHomeSettings.groups : [];
    const linkCount = groups.reduce((sum, g) => sum + (Array.isArray(g.links) ? g.links.length : 0), 0);
    tags.push(groups.length ? `快捷入口（${groups.length} 组 ${linkCount} 条）` : "搜索引擎");
  }
  if (data.greenHomeTheme) tags.push("主题");
  if (data.greenHomeMotion !== undefined) tags.push("动效开关");
  if (data.greenHomeClearPrefs) tags.push("一键清除");
  if (data.greenHomeAlbum) tags.push("相册设置");
  if (data.greenHomePlugins) tags.push("插件开关");
  if (data.greenHomeWallpaper) tags.push("动态壁纸设置");
  if (data.greenHomeZen !== undefined) tags.push("极简模式");
  if (data.biliSubsPrompt) tags.push("B 站 AI 提示词");
  return tags;
}

export function buildBackupPayload(stored, appVersion = "1.11.0", now = new Date()) {
  const data = {};
  if (isPlainObject(stored)) {
    for (const key of BACKUP_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(stored, key)) continue;
      const val = stored[key];
      if (val === undefined || val === null) continue;
      const clean = SANITIZERS[key](val);
      if (clean !== null && clean !== undefined) data[key] = clean;
    }
  }
  return {
    app: BACKUP_APP,
    schema: BACKUP_SCHEMA,
    version: String(appVersion || ""),
    exportedAt: now.toISOString(),
    data,
  };
}

export function parseBackupPayload(text) {
  if (typeof text !== "string" || !text.trim()) {
    return { ok: false, error: "备份内容为空" };
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "JSON 格式无效，无法解析" };
  }
  if (!isPlainObject(parsed)) {
    return { ok: false, error: "备份文件结构不正确" };
  }
  if (parsed.app && parsed.app !== BACKUP_APP) {
    return { ok: false, error: "不是青芽导出的配置文件" };
  }
  const source = isPlainObject(parsed.data) ? parsed.data : null;
  if (!source) {
    return { ok: false, error: "备份文件缺少 data 配置字段" };
  }

  const clean = {};
  for (const key of BACKUP_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
    const val = source[key];
    if (val === undefined || val === null) continue;
    const safe = SANITIZERS[key](val);
    if (safe !== null && safe !== undefined) clean[key] = safe;
  }

  const count = Object.keys(clean).length;
  if (!count) {
    return { ok: false, error: "备份文件中没有可恢复的有效配置" };
  }
  return {
    ok: true,
    data: clean,
    count,
    version: typeof parsed.version === "string" ? parsed.version.slice(0, 30) : "",
    exportedAt: typeof parsed.exportedAt === "string" ? parsed.exportedAt.slice(0, 40) : "",
    summary: summarizeBackup(clean),
  };
}
