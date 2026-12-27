import test from "node:test";
import assert from "node:assert/strict";
import {
  DAYPARTS, SEASONS, DAYPART_BOUNDS,
  daypartOf, seasonOf, previewHourFor, formatRemaining, pickFrogLine,
} from "../js/atmosphere.js";

test("daypartOf 正确划分清晨/白天/黄昏/夜晚边界并与 DAYPART_BOUNDS 对齐", () => {
  assert.deepEqual(DAYPARTS, ["dawn", "day", "dusk", "night"]);
  assert.deepEqual(SEASONS, ["spring", "summer", "autumn", "winter"]);
  assert.equal(daypartOf(0), "night");
  assert.equal(daypartOf(DAYPART_BOUNDS.dawn - 0.1), "night");
  assert.equal(daypartOf(DAYPART_BOUNDS.dawn), "dawn");
  assert.equal(daypartOf(DAYPART_BOUNDS.day - 0.1), "dawn");
  assert.equal(daypartOf(DAYPART_BOUNDS.day), "day");
  assert.equal(daypartOf(DAYPART_BOUNDS.dusk - 0.1), "day");
  assert.equal(daypartOf(DAYPART_BOUNDS.dusk), "dusk");
  assert.equal(daypartOf(DAYPART_BOUNDS.night - 0.1), "dusk");
  assert.equal(daypartOf(DAYPART_BOUNDS.night), "night");
  assert.equal(daypartOf(23), "night");
  assert.equal(daypartOf(-1), "night");
});

test("seasonOf 正确划分春夏秋冬月份", () => {
  assert.equal(seasonOf(3), "spring");
  assert.equal(seasonOf(5), "spring");
  assert.equal(seasonOf(6), "summer");
  assert.equal(seasonOf(8), "summer");
  assert.equal(seasonOf(9), "autumn");
  assert.equal(seasonOf(11), "autumn");
  assert.equal(seasonOf(12), "winter");
  assert.equal(seasonOf(1), "winter");
  assert.equal(seasonOf(2), "winter");
});

test("previewHourFor 返回与各时段一致的代表钟点并对未知值返回 null", () => {
  for (const dp of DAYPARTS) {
    assert.equal(daypartOf(previewHourFor(dp)), dp);
  }
  assert.equal(previewHourFor("unknown"), null);
});

test("formatRemaining 准确计算今日与今年剩余时间", () => {
  const noon = new Date(2026, 11, 27, 21, 30, 0);
  const res = formatRemaining(noon);
  assert.equal(res.day, "距今日结束还有 2 小时 30 分");
  assert.equal(res.year, "今年还剩 5 天");

  const late = new Date(2026, 11, 31, 23, 45, 0);
  const res2 = formatRemaining(late);
  assert.equal(res2.day, "距今日结束还有 15 分钟");
  assert.equal(res2.year, "今年还剩 1 天");
});

test("pickFrogLine 根据时段、季节与三连点状态返回对应台词", () => {
  const nightLine = pickFrogLine({ daypart: "night", season: "winter", index: 0 });
  assert.match(nightLine, /夜深/);
  const winterLine = pickFrogLine({ daypart: "night", season: "winter", index: 2 });
  assert.match(winterLine, /冬天/);
  const comboLine = pickFrogLine({ daypart: "day", season: "spring", index: 0, combo: true });
  assert.match(comboLine, /连戳三次/);
});
