/* 左下角那颗气泡提示。清理数据、相册导入都用它。
   定时器必须只有一份 —— 两个模块各持一个 timer 会互相踩，
   后弹的那条被前一条的 timer 提前关掉。 */

const TOAST_MS = 4500;
let timer = 0;

export function showToast(text) {
  const el = document.querySelector("#clear-toast");
  if (!el) return;
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(timer);
  timer = setTimeout(() => el.classList.remove("show"), TOAST_MS);
}
