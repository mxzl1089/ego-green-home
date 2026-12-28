/* 极简三态纯逻辑：normal（完整主页）→ zen（极简时钟+搜索）→ pure（全屏纯享壁纸）→ normal */

export const ZEN_MODES = ["", "zen", "pure"];

export function normalizeZenMode(value) {
  if (value === "zen" || value === "1" || value === true) return "zen";
  if (value === "pure") return "pure";
  return "";
}

export function nextZenMode(current) {
  const mode = normalizeZenMode(current);
  const idx = ZEN_MODES.indexOf(mode);
  return ZEN_MODES[(idx + 1) % ZEN_MODES.length];
}

/* 只有纯享壁纸模式才进入浏览器全屏；极简模式保留标签栏方便日常搜索与切换 */
export function zenUsesFullscreen(mode) {
  return normalizeZenMode(mode) === "pure";
}
