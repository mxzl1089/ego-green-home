/* 动态壁纸纯逻辑：配置归一化、轮换选片与体积格式化。
   无 DOM / Chrome API 依赖，可直接由 node:test 单元测试。 */

export const VIDEO_EXT = /\.(mp4|webm|mov|m4v)$/i;
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
export const ROTATE_MODES = ["tab", "ended", "interval", "single"];
export const ROTATE_ORDERS = ["sequential", "random"];
export const FIT_MODES = ["cover-center", "cover-top", "contain"];
export const INTERVAL_OPTIONS = [5, 10, 30];

export const WALLPAPER_DEFAULT = {
  mode: "tab",
  order: "sequential",
  intervalMin: 10,
  fit: "cover-center",
  muted: true,
  volume: 0.4,
  scrim: 0.28,
  currentId: "",
};

const clamp = (value, min, max, fallback) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
};

export function normalizePrefs(raw) {
  if (!raw || typeof raw !== "object") return { ...WALLPAPER_DEFAULT };
  const mode = ROTATE_MODES.includes(raw.mode) ? raw.mode : WALLPAPER_DEFAULT.mode;
  const order = ROTATE_ORDERS.includes(raw.order) ? raw.order : WALLPAPER_DEFAULT.order;
  const intervalMin = INTERVAL_OPTIONS.includes(Number(raw.intervalMin))
    ? Number(raw.intervalMin)
    : WALLPAPER_DEFAULT.intervalMin;
  const fit = FIT_MODES.includes(raw.fit) ? raw.fit : WALLPAPER_DEFAULT.fit;
  const muted = raw.muted === undefined ? WALLPAPER_DEFAULT.muted : Boolean(raw.muted);
  const volume = Math.round(clamp(raw.volume, 0, 1, WALLPAPER_DEFAULT.volume) * 100) / 100;
  const scrim = Math.round(clamp(raw.scrim, 0, 0.7, WALLPAPER_DEFAULT.scrim) * 100) / 100;
  const currentId = typeof raw.currentId === "string" ? raw.currentId : "";
  return { mode, order, intervalMin, fit, muted, volume, scrim, currentId };
}

/* 选下一段壁纸 ID：
   - 空列表返回 ""；仅 1 段返回该段；
   - random 模式尽量避开当前正在播的那一段；
   - sequential 模式按列表顺序循环。 */
export function pickNextId(ids, currentId, order = "sequential", rng = Math.random) {
  if (!Array.isArray(ids) || !ids.length) return "";
  if (ids.length === 1) return ids[0];
  if (order === "random") {
    const pool = ids.filter((id) => id !== currentId);
    const list = pool.length ? pool : ids;
    const idx = Math.min(list.length - 1, Math.floor(Math.max(0, rng()) * list.length));
    return list[idx];
  }
  const cur = ids.indexOf(currentId);
  return ids[(cur + 1 + ids.length) % ids.length];
}

/* 选上一段壁纸 ID（顺序模式向后退一格，随机模式避开当前段） */
export function pickPrevId(ids, currentId, order = "sequential", rng = Math.random) {
  if (!Array.isArray(ids) || !ids.length) return "";
  if (ids.length === 1) return ids[0];
  if (order === "random") return pickNextId(ids, currentId, "random", rng);
  const cur = ids.indexOf(currentId);
  if (cur < 0) return ids[ids.length - 1];
  return ids[(cur - 1 + ids.length) % ids.length];
}

export function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
