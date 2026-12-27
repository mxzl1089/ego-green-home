import test from "node:test";
import assert from "node:assert/strict";
import "../plugins/bili-subs/core.js";

const { describeCode, pickTrack, readCollection, readTargets, sanitizeName } = globalThis.QingyaBiliSubsCore;

const track = (lan, extra = {}) => ({ lan, subtitle_url: `//cdn.example/${lan}.json`, ...extra });

test("pickTrack 优先选择非 AI 的 CC 字幕而非 AI 轨", () => {
  const tracks = [
    track("ai-zh", { type: 1, ai_type: 0 }),
    track("zh-CN", { type: 0 }),
  ];
  const { track: picked } = pickTrack(tracks, "中文教程");
  assert.equal(picked?.lan, "zh-CN");
});

test("pickTrack 英文标题不被 ai-zh 翻译轨或老结构 ai-zh 带偏", () => {
  const withTranslated = [
    track("ai-zh", { type: 1, ai_type: 1 }),
    track("en-US", { type: 0 }),
    track("zh-Hans", { type: 0 }),
  ];
  const r1 = pickTrack(withTranslated, "Understanding Transformers in 10 Minutes");
  assert.equal(r1.hint, "en");
  assert.equal(r1.track?.lan, "en-US");

  const withLegacyAiZh = [
    track("ai-zh"),
    track("en-US", { type: 0 }),
    track("zh-Hans", { type: 0 }),
  ];
  const r2 = pickTrack(withLegacyAiZh, "Attention Is All You Need");
  assert.equal(r2.hint, "en");
  assert.equal(r2.track?.lan, "en-US");
});

test("pickTrack 绝不选择翻译轨，只有翻译轨时返回 null", () => {
  const tracks = [
    track("ai-zh", { type: 1, ai_type: 1 }),
    track("ai-en", { type: 1, ai_type: 1 }),
  ];
  const { track: picked } = pickTrack(tracks, "English Talk");
  assert.equal(picked, null);
});

test("pickTrack 明确标了 ai_type=0 的原声轨优先决定语言提示，并可作无 CC 时的兜底", () => {
  const tracks = [
    track("ai-ja", { type: 1, ai_type: 0 }),
    track("ai-zh", { type: 1, ai_type: 1 }),
  ];
  const { track: picked, hint } = pickTrack(tracks, "搬运合集");
  assert.equal(hint, "ja");
  assert.equal(picked?.lan, "ai-ja");
});

test("pickTrack 日文标题识别为 ja，中文 CC 按简体优先并过滤无效轨", () => {
  const ja = pickTrack([track("zh-CN"), track("ja")], "はじめての日本語");
  assert.equal(ja.hint, "ja");
  assert.equal(ja.track?.lan, "ja");

  const tracks = [
    { lan: "close", subtitle_url: "//cdn.example/close.json" },
    { lan: "local", subtitle_url: "//cdn.example/local.json" },
    { lan: "zh-Hans", subtitle_url: "" },
    track("zh-HK"),
    track("zh-Hans"),
    track("zh-TW"),
  ];
  const { track: picked } = pickTrack(tracks, "中文视频");
  assert.equal(picked?.lan, "zh-Hans");
  assert.equal(pickTrack(null, "").track, null);
});

test("readCollection 扁平化分节、按 bvid 去重、纯数字标题回退 arc.title、兼容老结构", () => {
  const video = {
    ugc_season: {
      id: 42,
      title: "算法合集",
      sections: [
        {
          episodes: [
            { bvid: "BV1a", aid: 1, cid: 11, title: "01", arc: { title: "第一讲 动态规划" } },
            { bvid: "BV1a", aid: 1, cid: 11, title: "重复项" },
          ],
        },
        {
          episodes: [
            { title: "第二讲 贪心", arc: { bvid: "BV1b", aid: 2 }, page: { cid: 22 } },
          ],
        },
      ],
    },
  };
  const col = readCollection(video);
  assert.equal(col.id, 42);
  assert.equal(col.title, "算法合集");
  assert.deepEqual(col.episodes, [
    { aid: 1, bvid: "BV1a", cid: 11, title: "第一讲 动态规划" },
    { aid: 2, bvid: "BV1b", cid: 22, title: "第二讲 贪心" },
  ]);

  const legacy = readCollection({
    ugc_season: { id: 7, episodes: [{ bvid: "BV9", aid: 9, cid: 99, title: "老合集" }] },
  });
  assert.equal(legacy.title, "B站合集");
  assert.equal(legacy.episodes.length, 1);

  assert.equal(readCollection({}), null);
  assert.equal(readCollection({ ugc_season: { sections: [{ episodes: [] }] } }), null);
});

test("readTargets 正确识别合集、多 P、单视频与空输入", () => {
  const col = readTargets({
    bvid: "BV1",
    aid: 1,
    title: "单集名",
    ugc_season: { id: 1, title: "大合集", episodes: [{ bvid: "BV1", aid: 1, cid: 10, title: "E1" }] },
  });
  assert.equal(col.kind, "collection");
  assert.equal(col.folder, "大合集");
  assert.equal(col.episodes.length, 1);

  const multiP = readTargets({
    bvid: "BV2",
    aid: 2,
    title: "系列课",
    pages: [
      { page: 1, cid: 201, part: "开篇" },
      { page: 2, cid: 202, part: "" },
      { page: 3, cid: 0, part: "无效分P" },
    ],
  });
  assert.equal(multiP.kind, "pages");
  assert.deepEqual(multiP.episodes, [
    { aid: 2, bvid: "BV2", cid: 201, title: "P1 开篇" },
    { aid: 2, bvid: "BV2", cid: 202, title: "P2" },
  ]);

  const single = readTargets({ bvid: "BV3", aid: 3, title: "普通视频", pages: [{ cid: 301 }] });
  assert.equal(single.kind, "video");
  assert.deepEqual(single.episodes, [{ aid: 3, bvid: "BV3", cid: 301, title: "普通视频" }]);

  assert.equal(readTargets(null), null);
  assert.equal(readTargets({}), null);
});

test("sanitizeName 替换非法文件名字符、折叠空白、截断 60 字与兜底", () => {
  assert.equal(sanitizeName('a/b:c*d?"e<f>g|h\n\t'), "a b c d e f g h");
  assert.equal(sanitizeName("   ///   "), "未命名");
  assert.equal(sanitizeName(""), "未命名");
  assert.equal(sanitizeName("a".repeat(80)).length, 60);
});

test("describeCode 映射常见 B 站错误码并兜底其它返回", () => {
  assert.equal(describeCode({ code: -412 }), "被 B 站风控拦截，请稍后再试");
  assert.equal(describeCode({ code: -101 }), "B 站未登录");
  assert.equal(describeCode({ code: -404 }), "内容不存在");
  assert.equal(describeCode({ code: -400, message: "参数错误" }), "-400 参数错误");
  assert.equal(describeCode(null), "?");
});
