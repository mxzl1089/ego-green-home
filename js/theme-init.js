/* 首屏防闪：在解析 HTML 时同步把上次用过的主题与极简状态刷到 <html> 上。
   MV3 的默认 CSP 禁止内联脚本，所以这段必须放在独立文件里。
   这里刻意写死 key 字符串 —— 本文件是普通脚本，不能 import config.js。 */

try {
  var saved = localStorage.getItem("greenHomeThemePaint");
  if (saved) document.documentElement.dataset.theme = saved;
  var zen = localStorage.getItem("greenHomeZen");
  if (zen === "1" || zen === "zen") document.documentElement.dataset.zen = "zen";
  else if (zen === "pure") document.documentElement.dataset.zen = "pure";
} catch (e) {
  /* 拿不到就按 CSS 里的默认主题走，最多闪一下 */
}
