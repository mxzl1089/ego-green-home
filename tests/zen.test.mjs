import test from "node:test";
import assert from "node:assert/strict";

import { nextZenMode, normalizeZenMode, zenUsesFullscreen } from "../js/zen-mode.js";

test("normalizeZenMode 兼容旧值并正确归一三态", () => {
  assert.equal(normalizeZenMode(""), "");
  assert.equal(normalizeZenMode(null), "");
  assert.equal(normalizeZenMode(false), "");
  assert.equal(normalizeZenMode("1"), "zen");
  assert.equal(normalizeZenMode(true), "zen");
  assert.equal(normalizeZenMode("zen"), "zen");
  assert.equal(normalizeZenMode("pure"), "pure");
  assert.equal(normalizeZenMode("unknown"), "");
});

test("nextZenMode 按 完整 → 极简 → 纯享 → 完整 循环切换", () => {
  assert.equal(nextZenMode(""), "zen");
  assert.equal(nextZenMode("zen"), "pure");
  assert.equal(nextZenMode("pure"), "");
});

test("zenUsesFullscreen 两个极简态都要全屏，完整主页不要", () => {
  assert.equal(zenUsesFullscreen(""), false);
  assert.equal(zenUsesFullscreen(null), false);
  assert.equal(zenUsesFullscreen("zen"), true);
  assert.equal(zenUsesFullscreen("pure"), true);
  assert.equal(zenUsesFullscreen("1"), true);
});
