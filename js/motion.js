/* 动效总开关：不跟随系统 prefers-reduced-motion，只认这颗开关，默认开启。
   状态集中在 enabled 变量里，其他模块用 motionOn() 查询，不再各自读 DOM。 */

import { $ } from "./dom.js";
import { STORAGE_KEYS } from "./config.js";
import { read, write } from "./store.js";

let enabled = true;

export const motionOn = () => enabled;

function paint() {
  const button = $("#motion-toggle");
  if (!button) return;
  button.setAttribute("aria-checked", String(enabled));
  button.title = enabled ? "页面在动，点一下让它静下来" : "页面已静止，点一下让它动起来";
  const text = button.querySelector(".motion-text");
  if (text) text.textContent = enabled ? "动效" : "静止";
  document.body.classList.toggle("no-motion", !enabled);
}

export function setMotion(on, persist = false) {
  enabled = Boolean(on);
  paint();
  document.dispatchEvent(new CustomEvent("motion:change", { detail: { enabled } }));
  if (persist) write(STORAGE_KEYS.motion, enabled);
}

export async function initMotion() {
  const stored = await read(STORAGE_KEYS.motion, undefined);
  setMotion(typeof stored === "boolean" ? stored : true, false);

  const button = $("#motion-toggle");
  if (!button) return;
  button.addEventListener("click", () => setMotion(!enabled, true));
}
