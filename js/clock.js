/* 时钟：秒只改秒数，分/日期/问候/进度每分钟才算一次。
   页面切到后台就停表，回到前台再对齐重开 —— 这是本页唯一的常驻定时器。 */

import { $, setText } from "./dom.js";
import { SUN_ARC, THEME_AUTO } from "./config.js";

const pad = (value) => String(value).padStart(2, "0");

const GREETINGS = [
  [6, "夜深了"], [11, "早上好"], [14, "中午好"], [18, "下午好"], [24, "晚上好"]
];
const PHASES = [
  [6, "夜里 · 慢一点"], [9, "清晨 · 生长中"], [12, "上午 · 正当时"],
  [18, "午后 · 慢慢来"], [22, "傍晚 · 收个尾"], [24, "夜里 · 松口气"]
];

function labelAt(table, hour) {
  const hit = table.find(([until]) => hour < until);
  return hit ? hit[1] : table[table.length - 1][1];
}

let timer = 0;
let lastMinute = -1;
let lastDay = -1;

/* 太阳/月亮：同一条航段走两趟 —— 白天是太阳，夜里换成月亮。
   落点先按**屏幕**算，再用 getScreenCTM() 反算回 SVG 坐标：
   背景是 slice 裁切铺满的，直接写 viewBox 坐标会"换个窗口大小就找不到"。
   换班时间沿用主题的 dayStart/nightStart，所以太阳落下和页面变暗永远同一刻。 */
function paintSun(now) {
  const sun = $("#sun");
  const svg = sun?.ownerSVGElement;
  const ctm = svg?.getScreenCTM();
  if (!ctm) return;

  const { dayStart, nightStart } = THEME_AUTO;
  const hour = now.getHours() + now.getMinutes() / 60;
  const isDay = hour >= dayStart && hour < nightStart;

  /* t：这一段航程走了多少（0 = 刚升起，1 = 正要落下） */
  const from = isDay ? dayStart : nightStart;
  const span = isDay ? nightStart - dayStart : 24 - nightStart + dayStart;
  const t = (((hour - from) + 24) % 24) / span;

  const { fromRight, toRight, lowY, highY, baseX, baseY } = SUN_ARC;
  const arc = Math.sin(Math.PI * t);  // 正弦弧：中间最高，两头贴地平线
  /* 横向挂在内容区右边缘上，不挂在窗口比例上：顶栏的空白带是按内容宽度排的 */
  const edge = $(".home")?.getBoundingClientRect().right ?? innerWidth * 0.9;
  const screenX = edge - (fromRight + (toRight - fromRight) * t);
  const screenY = lowY - (lowY - highY) * arc;
  const point = new DOMPoint(screenX, screenY).matrixTransform(ctm.inverse());

  sun.dataset.body = isDay ? "sun" : "moon";
  sun.style.transform = `translate(${(point.x - baseX).toFixed(1)}px, ${(point.y - baseY).toFixed(1)}px)`;
}

function renderSeconds(now) {
  setText($("#clock-seconds"), pad(now.getSeconds()));
}

function renderMinute(now) {
  const clock = $("#clock");
  setText(clock, `${pad(now.getHours())}:${pad(now.getMinutes())}`);
  if (clock) clock.dateTime = now.toISOString();

  const hour = now.getHours();
  setText($("#greeting"), labelAt(GREETINGS, hour));
  setText($("#clock-phase"), labelAt(PHASES, hour));
  setText($("#date"), now.toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" }));

  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dayRatio = (now - dayStart) / 86400000;
  const yearStart = new Date(now.getFullYear(), 0, 1);
  const yearEnd = new Date(now.getFullYear() + 1, 0, 1);
  const yearRatio = (now - yearStart) / (yearEnd - yearStart);

  setText($("#day-progress-text"), `${Math.round(dayRatio * 100)}%`);
  setText($("#year-progress-text"), `${Math.round(yearRatio * 100)}%`);
  const dayBar = $("#day-progress-bar");
  const yearBar = $("#year-progress-bar");
  if (dayBar) dayBar.style.width = `${(dayRatio * 100).toFixed(1)}%`;
  if (yearBar) yearBar.style.width = `${(yearRatio * 100).toFixed(1)}%`;

  paintSun(now);
}

function tick() {
  const now = new Date();
  renderSeconds(now);
  const minute = now.getMinutes();
  const day = now.getDate();
  /* 跨分钟才重算问候与进度；跨天顺带刷新日期 */
  if (minute !== lastMinute || day !== lastDay) {
    lastMinute = minute;
    lastDay = day;
    renderMinute(now);
  }
  schedule();
}

/* 对齐到下一个整秒，避免 setInterval 长期漂移累积 */
function schedule() {
  clearTimeout(timer);
  timer = setTimeout(tick, 1000 - (Date.now() % 1000));
}

export function initClock() {
  const now = new Date();
  lastMinute = -1;
  lastDay = -1;
  renderSeconds(now);
  renderMinute(now);
  lastMinute = now.getMinutes();
  lastDay = now.getDate();
  schedule();

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      clearTimeout(timer);
      timer = 0;
    } else if (!timer) {
      tick();
    }
  });

  /* 窗口尺寸一变，屏幕坐标→SVG 坐标的换算就变了，天体得重新落位 */
  window.addEventListener("resize", () => paintSun(new Date()));
}
