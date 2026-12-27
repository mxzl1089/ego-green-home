/* 青芽插件 · B站字幕导出（纯逻辑，不碰 DOM / 网络 / chrome API）
   独立出来是为了能脱离浏览器单测；content.js 通过 globalThis.QingyaBiliSubsCore 取用。 */
(function (global) {
  "use strict";

  function describeCode(ret) {
    if (ret?.code === -412) return "被 B 站风控拦截，请稍后再试";
    if (ret?.code === -101) return "B 站未登录";
    if (ret?.code === -404) return "内容不存在";
    return `${ret?.code ?? "?"} ${ret?.message || ""}`.trim();
  }

  /* ---------- 字幕轨选择 ---------- */

  const isAiTrack = (t) => t.type === 1 || t.ai_type === 1 || /^ai-/i.test(t.lan || "");
  const isTranslated = (t) => t.ai_type === 1; // AI 翻译轨，不要
  const baseLang = (t) => (t.lan || "").toLowerCase().replace(/^ai-/, "").split("-")[0];
  const ZH_RANK = ["zh-hans", "zh-cn", "zh", "zh-hant", "zh-tw", "zh-hk"];

  /* 原语言提示：明确标了 ai_type=0 的原声轨最准；否则看标题文字；
     都没有（老接口不带 ai_type）时退回“非翻译 AI 轨”的语言 */
  function guessOriginalLang(tracks, title) {
    const marked = tracks.find((t) => isAiTrack(t) && t.ai_type === 0 && baseLang(t));
    if (marked) return baseLang(marked);
    if (/[\u3040-\u30ff]/.test(title)) return "ja";
    if (/[\u4e00-\u9fff]/.test(title)) return "zh";
    if (/[A-Za-z]{3,}/.test(title)) return "en";
    const legacy = tracks.find((t) => isAiTrack(t) && !isTranslated(t) && baseLang(t));
    return legacy ? baseLang(legacy) : "";
  }

  function scoreTrack(track, hint, translated) {
    let score = 0;
    const lan = (track.lan || "").toLowerCase();
    const base = baseLang(track);
    /* B 站只在“非原语言”上给 ai_type=1 的翻译轨：被翻译成的语言不可能是原语言，降权 */
    if (translated.has(base)) score -= 200;
    if (hint && base === hint) score += 100;
    if (base === "zh") {
      const rank = ZH_RANK.indexOf(lan);
      if (rank !== -1) score += 50 - rank * 5;
    }
    return score;
  }

  /* 先非 AI 的 CC；没有再看 AI 原声识别轨；只有翻译轨就返回 null（不翻译） */
  function pickTrack(tracks, title) {
    const usable = (Array.isArray(tracks) ? tracks : [])
      .filter((t) => t && t.subtitle_url && t.lan !== "close" && t.lan !== "local");
    const hint = guessOriginalLang(usable, String(title || ""));
    const translated = new Set(
      usable.filter((t) => t.ai_type === 1 && baseLang(t)).map((t) => baseLang(t))
    );
    const best = (list) => list.reduce(
      (top, item) => (!top || scoreTrack(item, hint, translated) > scoreTrack(top, hint, translated) ? item : top),
      null
    );
    const cc = usable.filter((t) => !isAiTrack(t));
    if (cc.length) return { track: best(cc), hint };
    const aiNative = usable.filter((t) => isAiTrack(t) && !isTranslated(t));
    if (aiNative.length) return { track: best(aiNative), hint };
    return { track: null, hint };
  }

  /* ---------- 合集结构 ---------- */

  /* 合集（ugc_season）→ 扁平剧集列表；节名、纯数字标题、老结构（顶层 episodes）都兜住 */
  function readCollection(video) {
    const season = video?.ugc_season;
    if (!season) return null;
    const sections = Array.isArray(season.sections) && season.sections.length
      ? season.sections
      : [{ episodes: season.episodes || [] }];
    const seen = new Set();
    const episodes = [];
    for (const section of sections) {
      for (const item of section.episodes || []) {
        const bvid = item.bvid || item.arc?.bvid;
        if (!bvid || seen.has(bvid)) continue;
        seen.add(bvid);
        const rawTitle = item.title && !/^\d+$/.test(String(item.title))
          ? item.title
          : (item.arc?.title || item.title || bvid);
        episodes.push({
          aid: Number(item.aid ?? item.arc?.aid) || 0,
          bvid,
          cid: Number(item.cid ?? item.page?.cid) || 0,
          title: String(rawTitle),
        });
      }
    }
    if (!episodes.length) return null;
    return { id: season.id, title: season.title || "B站合集", episodes };
  }

  /* 视频页可导出的目标：
     - 属于合集 → 整个合集的所有分集（kind: collection）
     - 多 P 视频 → 每个分 P（kind: pages）
     - 普通单视频 → 只有当前这一个（kind: video）
     返回 { kind, title, folder, episodes }，episodes 形如 [{ aid, bvid, cid, title }] */
  function readTargets(video) {
    const collection = readCollection(video);
    if (collection) {
      return { kind: "collection", title: collection.title, folder: collection.title, episodes: collection.episodes };
    }
    if (!video || (!video.bvid && !video.aid)) return null;
    const title = String(video.title || "").trim() || String(video.bvid || video.aid || "视频");
    const aid = Number(video.aid) || 0;
    const bvid = String(video.bvid || "");
    const pages = Array.isArray(video.pages) ? video.pages.filter((page) => page && page.cid) : [];
    if (pages.length > 1) {
      return {
        kind: "pages",
        title,
        folder: title,
        episodes: pages.map((page, i) => {
          const num = page.page ?? i + 1;
          const part = String(page.part || "").trim();
          return { aid, bvid, cid: Number(page.cid) || 0, title: part ? `P${num} ${part}` : `P${num}` };
        }),
      };
    }
    const cid = Number(video.cid) || Number(pages[0]?.cid) || 0;
    return {
      kind: "video",
      title,
      folder: title,
      episodes: [{ aid, bvid, cid, title }],
    };
  }

  function sanitizeName(text) {
    return String(text || "")
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60) || "未命名";
  }

  global.QingyaBiliSubsCore = { describeCode, isAiTrack, pickTrack, readCollection, readTargets, sanitizeName };
})(typeof globalThis !== "undefined" ? globalThis : window);
