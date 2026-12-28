import test from "node:test";
import assert from "node:assert/strict";

import {
  BACKUP_APP,
  BACKUP_KEYS,
  BACKUP_SCHEMA,
  buildBackupPayload,
  parseBackupPayload,
  summarizeBackup,
} from "../js/backup-core.js";

test("buildBackupPayload 仅导出白名单配置键（含 B 站 AI 提示词）并清洗脏字段", () => {
  const payload = buildBackupPayload(
    {
      greenHomeSettings: { engine: "bing", groups: [] },
      greenHomeMotion: true,
      biliSubsPrompt: "  请总结重点  ",
      greenHomeAlbumRev: 12345,
      unrelatedKey: "skip-me",
    },
    "1.11.0",
    new Date("2026-12-28T07:00:00.000Z")
  );
  assert.equal(payload.app, BACKUP_APP);
  assert.equal(payload.schema, BACKUP_SCHEMA);
  assert.equal(payload.version, "1.11.0");
  assert.equal(payload.exportedAt, "2026-12-28T07:00:00.000Z");
  assert.equal(BACKUP_KEYS.includes("biliSubsPrompt"), true);
  assert.deepEqual(Object.keys(payload.data).sort(), ["biliSubsPrompt", "greenHomeMotion", "greenHomeSettings"]);
  assert.equal(payload.data.biliSubsPrompt, "请总结重点");
});

test("parseBackupPayload 逐项强校验、防原型链污染并与真实相册/清理字段对齐", () => {
  const raw = JSON.stringify({
    app: BACKUP_APP,
    schema: 1,
    version: "1.11.0",
    exportedAt: "2026-12-28T08:00:00.000Z",
    data: {
      greenHomeSettings: {
        engine: "google",
        groups: [
          {
            title: "常用",
            links: [
              { name: "GitHub", url: "https://github.com/" },
              { name: "XSS", url: "javascript:alert(1)" },
            ],
          },
        ],
      },
      greenHomeTheme: { mode: "auto", theme: "dusk", extra: 1 },
      greenHomeMotion: false,
      greenHomeClearPrefs: { hours: 24, types: { history: true, formData: true, album: false, wallpaper: true, bad: "x" }, albumClearsWallpaper: true },
      greenHomeAlbum: {
        enabled: true,
        autoplay: true,
        cycleZoomed: true,
        interval: 2500,
        scale: 9,
        opacity: 0.85,
        opacityKeys: { down: "Alt+[", up: "Alt+]" },
        pos: { x: 0.25, y: 1.5 },
        evil: "drop",
      },
      greenHomePlugins: {
        wallpaper: { enabled: true, hacked: 1 },
        "bili-subs": { enabled: true, format: "srt" },
        __proto__: { polluted: true },
        "bad id!": { enabled: true },
      },
      greenHomeWallpaper: { mode: "ended", fit: "cover-top", volume: 1.8, scrim: 0.9, muted: false },
      greenHomeZen: "pure",
      biliSubsPrompt: "整理为要点列表",
      evilKey: { hacked: true },
    },
  });

  const parsed = parseBackupPayload(raw);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.count, 9);
  assert.equal("evilKey" in parsed.data, false);
  assert.deepEqual(parsed.data.greenHomeSettings.groups[0].links, [
    { name: "GitHub", url: "https://github.com/" },
  ]);
  assert.deepEqual(parsed.data.greenHomeTheme, { mode: "auto", theme: "dusk" });
  assert.deepEqual(parsed.data.greenHomeClearPrefs, {
    hours: 24,
    types: { history: true, formData: true, album: false, wallpaper: true },
    albumClearsWallpaper: true,
  });
  assert.deepEqual(parsed.data.greenHomeAlbum, {
    enabled: true,
    autoplay: true,
    cycleZoomed: true,
    interval: 2500,
    scale: 3,
    opacity: 0.85,
    opacityKeys: { down: "Alt+[", up: "Alt+]" },
    pos: { x: 0.25, y: 1 },
  });
  assert.deepEqual(parsed.data.greenHomePlugins, {
    wallpaper: { enabled: true },
    "bili-subs": { enabled: true, format: "srt" },
  });
  assert.equal(Object.prototype.hasOwnProperty.call(parsed.data.greenHomePlugins, "__proto__"), false);
  assert.deepEqual(parsed.data.greenHomeWallpaper, {
    mode: "ended",
    fit: "cover-top",
    volume: 1,
    scrim: 0.7,
    muted: false,
  });
  assert.equal(parsed.data.greenHomeZen, "");
  assert.equal(parsed.data.biliSubsPrompt, "整理为要点列表");
  assert.equal(parsed.summary.includes("快捷入口（1 组 1 条）"), true);
  assert.equal(parsed.summary.includes("B 站 AI 提示词"), true);
});

test("parseBackupPayload 与 summarizeBackup 拒绝非法与空配置", () => {
  assert.equal(parseBackupPayload("").ok, false);
  assert.equal(parseBackupPayload("{bad json").ok, false);
  assert.equal(parseBackupPayload(JSON.stringify({ app: "other", data: {} })).ok, false);
  assert.equal(parseBackupPayload(JSON.stringify({ app: BACKUP_APP, data: {} })).ok, false);
  assert.equal(
    parseBackupPayload(JSON.stringify({ app: BACKUP_APP, data: { greenHomeTheme: { mode: "bad" } } })).ok,
    false
  );
  assert.deepEqual(summarizeBackup(null), []);
});
