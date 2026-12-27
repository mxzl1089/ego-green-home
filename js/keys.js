/* 快捷键的键名归一：把一个 keydown 事件压成 "Alt+]" 这种字符串。
   相册的透明度键可自定义，存的就是这个字符串，匹配时现算一遍再整串比 ——
   比逐个比对 ctrlKey / altKey / key 少一半分支，也不用操心修饰键的书写顺序。 */

const MODIFIERS = new Set(["Control", "Alt", "Shift", "Meta"]);

/* 只按了修饰键（还在等真正的键）时返回空串，调用方据此判断"这一下还不算数" */
export function keyName(event) {
  if (MODIFIERS.has(event.key)) return "";
  const parts = [];
  if (event.ctrlKey) parts.push("Ctrl");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");
  if (event.metaKey) parts.push("Meta");
  /* event.key 已经是布局后的字符：Shift+[ 在这里就是 "{"，存与比用的是同一套口径 */
  parts.push(event.key);
  return parts.join("+");
}
