import test from "node:test";
import assert from "node:assert/strict";

import {
  WALLPAPER_DEFAULT,
  formatBytes,
  normalizePrefs,
  pickNextId,
} from "../plugins/wallpaper/logic.js";

test("normalizePrefs 归一合法配置、裁剪音量与暗幕范围并兜底异常输入", () => {
  assert.deepEqual(normalizePrefs(null), WALLPAPER_DEFAULT);
  assert.deepEqual(
    normalizePrefs({
      mode: "interval",
      order: "random",
      intervalMin: 30,
      muted: false,
      volume: 1.5,
      scrim: 0.95,
      currentId: "rain.mp4::1024",
    }),
    {
      mode: "interval",
      order: "random",
      intervalMin: 30,
      muted: false,
      volume: 1,
      scrim: 0.7,
      currentId: "rain.mp4::1024",
    }
  );
  assert.deepEqual(
    normalizePrefs({ mode: "bogus", order: "bad", intervalMin: 99, volume: -0.2, scrim: -1 }),
    {
      ...WALLPAPER_DEFAULT,
      volume: 0,
      scrim: 0,
    }
  );
});

test("pickNextId 正确处理空列表、单视频、顺序轮换与不重复随机轮换", () => {
  assert.equal(pickNextId([], "", "sequential"), "");
  assert.equal(pickNextId(["a"], "a", "sequential"), "a");
  assert.equal(pickNextId(["a", "b", "c"], "a", "sequential"), "b");
  assert.equal(pickNextId(["a", "b", "c"], "c", "sequential"), "a");
  assert.equal(pickNextId(["a", "b", "c"], "missing", "sequential"), "a");

  /* 随机模式在 2+ 段时应避开当前正在播的视频 */
  const next = pickNextId(["a", "b", "c"], "b", "random", () => 0);
  assert.equal(next, "a");
  const next2 = pickNextId(["a", "b", "c"], "b", "random", () => 0.99);
  assert.equal(next2, "c");
});

test("formatBytes 准确格式化 KB 与 MB", () => {
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(512), "1 KB");
  assert.equal(formatBytes(512 * 1024), "512 KB");
  assert.equal(formatBytes(12.5 * 1024 * 1024), "12.5 MB");
});
