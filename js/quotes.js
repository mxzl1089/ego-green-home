/* 每日一句：按天取一句，点击换一句（动效开关关闭时不播动画） */

import { $ } from "./dom.js";
import { QUOTES } from "./config.js";
import { motionOn } from "./motion.js";

let offset = 0;

function dayIndex() {
  const now = new Date();
  return Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
}

function rotate() {
  const node = $("#quote-text");
  if (!node) return;
  offset = (offset + 1) % QUOTES.length;
  node.textContent = QUOTES[(dayIndex() + offset) % QUOTES.length];
  if (!motionOn()) return;
  node.animate(
    [{ opacity: 0.15, transform: "translateY(3px)" }, { opacity: 1, transform: "translateY(0)" }],
    { duration: 280, easing: "ease-out" }
  );
}

export function initQuotes() {
  const node = $("#quote-text");
  if (node) node.textContent = QUOTES[dayIndex() % QUOTES.length];

  const button = $("#quote-button");
  if (button) button.addEventListener("click", rotate);
}
