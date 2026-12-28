/* 极简三态纯逻辑：normal（完整主页）→ zen（极简时钟+搜索）→ pure（纯享壁纸）→ normal */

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

/* 极简/纯享都要连同浏览器全屏一起进入；只有完整主页不占用全屏 */
export function zenUsesFullscreen(mode) {
  return normalizeZenMode(mode) !== "";
}
