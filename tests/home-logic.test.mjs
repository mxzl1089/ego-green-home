import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeGroupTitle,
  normalizeLinkUrl,
  parseLinksText,
  resolveTarget,
  validUrl,
} from "../js/links.js";
import { isDaylight, resolveThemeFor } from "../js/theme.js";
import { normalizeClearPrefs } from "../js/clear.js";
import { keyName } from "../js/keys.js";

test("resolveTarget 正确区分完整协议、本地地址、裸域名与普通搜索词", () => {
  assert.equal(resolveTarget("https://example.com/a?b=1"), "https://example.com/a?b=1");
  assert.equal(resolveTarget("  http://localhost:8080/test  "), "http://localhost:8080/test");

  assert.equal(resolveTarget("localhost"), "http://localhost");
  assert.equal(resolveTarget("localhost:3000/app"), "http://localhost:3000/app");
  assert.equal(resolveTarget("127.0.0.1:5173"), "http://127.0.0.1:5173");
  assert.equal(resolveTarget("[::1]:8000/api"), "http://[::1]:8000/api");

  assert.equal(resolveTarget("github.com"), "https://github.com");
  assert.equal(resolveTarget("docs.python.org/3/library/"), "https://docs.python.org/3/library/");

  assert.equal(resolveTarget("1.5"), "https://cn.bing.com/search?q=1.5");
  assert.equal(resolveTarget("2024.10"), "https://cn.bing.com/search?q=2024.10");
  assert.equal(resolveTarget("青芽 扩展"), "https://cn.bing.com/search?q=%E9%9D%92%E8%8A%BD%20%E6%89%A9%E5%B1%95");
});

test("validUrl 只放行 http/https 协议", () => {
  assert.equal(validUrl("https://github.com"), "https://github.com/");
  assert.equal(validUrl("http://127.0.0.1:8080"), "http://127.0.0.1:8080/");
  assert.equal(validUrl("javascript:alert(1)"), null);
  assert.equal(validUrl("ftp://example.com"), null);
  assert.equal(validUrl("not a url"), null);
});

test("normalizeLinkUrl 支持裸域名与本地地址补全并拒绝不安全协议", () => {
  assert.equal(normalizeLinkUrl("github.com"), "https://github.com/");
  assert.equal(normalizeLinkUrl("  scholar.google.com/schhp?hl=zh-CN  "), "https://scholar.google.com/schhp?hl=zh-CN");
  assert.equal(normalizeLinkUrl("localhost:3000/dev"), "http://localhost:3000/dev");
  assert.equal(normalizeLinkUrl("127.0.0.1:5173"), "http://127.0.0.1:5173/");
  assert.equal(normalizeLinkUrl("https://example.com/a?x=1|2"), "https://example.com/a?x=1|2");

  assert.equal(normalizeLinkUrl("javascript:alert(1)"), null);
  assert.equal(normalizeLinkUrl("data:text/html,hi"), null);
  assert.equal(normalizeLinkUrl("ftp://example.com"), null);
  assert.equal(normalizeLinkUrl("file:///etc/passwd"), null);
  assert.equal(normalizeLinkUrl("2024.10"), null);
  assert.equal(normalizeLinkUrl("   "), null);
});

test("parseLinksText 兼容中文全角竖线、裸域名与含竖线查询参数", () => {
  const parsed = parseLinksText(
    "GitHub | github.com\r\n\n  谷歌学术 ｜ https://scholar.google.com/?q=a|b  \n本地 | localhost:8080\n",
    "工具资料"
  );
  assert.deepEqual(parsed, [
    { name: "GitHub", url: "https://github.com/" },
    { name: "谷歌学术", url: "https://scholar.google.com/?q=a|b" },
    { name: "本地", url: "http://localhost:8080/" },
  ]);

  assert.deepEqual(parseLinksText("   \n  ", "空组"), []);
  assert.throws(() => parseLinksText("坏行没有分隔符", "测试组"), /测试组/);
  assert.throws(() => parseLinksText("危险 | javascript:alert(1)", "测试组"), /测试组/);
  assert.throws(() => parseLinksText(" | https://example.com", "测试组"), /测试组/);
});

test("normalizeGroupTitle 裁剪超长组名并在空值时回退", () => {
  assert.equal(normalizeGroupTitle("  我的常用  ", "默认"), "我的常用");
  assert.equal(normalizeGroupTitle("   ", "AI 助手"), "AI 助手");
  assert.equal(normalizeGroupTitle("", ""), "未命名");
  assert.equal(normalizeGroupTitle("一二三四五六七八九十一二三四五六七八九十超长", "默认").length, 20);
});

test("theme 按钟点判定白天/夜晚与手动回退", () => {
  assert.equal(isDaylight(6), false);
  assert.equal(isDaylight(7), true);
  assert.equal(isDaylight(18), true);
  assert.equal(isDaylight(19), false);

  assert.equal(resolveThemeFor({ mode: "auto", theme: "mist" }, 0), "dusk");
  assert.equal(resolveThemeFor({ mode: "auto", theme: "mist" }, 7), "sprout");
  assert.equal(resolveThemeFor({ mode: "auto", theme: "mist" }, 18), "sprout");
  assert.equal(resolveThemeFor({ mode: "auto", theme: "mist" }, 19), "dusk");

  assert.equal(resolveThemeFor({ mode: "manual", theme: "mist" }, 22), "mist");
  assert.equal(resolveThemeFor({ mode: "manual", theme: "dusk" }, 10), "dusk");
  assert.equal(resolveThemeFor({ mode: "manual", theme: "nonexistent" }, 10), "sprout");
});

test("normalizeClearPrefs 归一时间范围与勾选配置并保留显式 false", () => {
  const def = normalizeClearPrefs(null);
  assert.equal(def.hours, 24);
  assert.equal(def.types.history, true);
  assert.equal(def.types.cookies, false);
  assert.equal(def.types.album, false);
  assert.equal(def.types.wallpaper, false);
  assert.equal(def.albumClearsWallpaper, false);

  const custom = normalizeClearPrefs({
    hours: "0.25",
    types: { history: false, cookies: true, wallpaper: true },
    albumClearsWallpaper: true,
  });
  assert.equal(custom.hours, 0.25);
  assert.equal(custom.types.history, false);
  assert.equal(custom.types.cookies, true);
  assert.equal(custom.types.downloads, true);
  assert.equal(custom.types.album, false);
  assert.equal(custom.types.wallpaper, true);
  assert.equal(custom.albumClearsWallpaper, true);

  const badHours = normalizeClearPrefs({ hours: 999, types: {} });
  assert.equal(badHours.hours, 24);
});

test("keyName 归一快捷键组合并忽略纯修饰键", () => {
  assert.equal(keyName({ key: "Alt", altKey: true }), "");
  assert.equal(keyName({ key: "[", altKey: true }), "Alt+[");
  assert.equal(keyName({ key: "s", ctrlKey: true, shiftKey: true }), "Ctrl+Shift+s");
});
