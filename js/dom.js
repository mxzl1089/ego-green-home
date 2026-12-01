/* DOM 选择器小工具：让各模块不各自重复写 querySelector */

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

/* 只在值真的变了才写 DOM，避免每帧触发无谓的重排/重绘 */
export function setText(node, value) {
  if (node && node.textContent !== value) node.textContent = value;
}
