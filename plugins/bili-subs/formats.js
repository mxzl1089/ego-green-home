/* 字幕正文编码：TXT 纯文本（默认）与 SRT 字幕。
   SRT 输出格式沿用 ScriptCat 脚本「Bilibili CC字幕工具」v0.5.48（作者 indefined）的
   encodeToSRT / encodeTime；时间换算改为纯算术，不依赖本机时区。
   挂在 globalThis.QingyaFormats 上供内容脚本使用，也可脱离浏览器单测。 */
(function (global) {
  "use strict";

  const DEFAULT_FORMAT = "txt";

  function normalizeFormat(value) {
    return String(value || "").trim().toLowerCase() === "srt" ? "srt" : DEFAULT_FORMAT;
  }

  function encodeTime(input) {
    const totalMs = Math.max(0, Math.floor(Number(input) * 1000));
    const ms = totalMs % 1000;
    const totalSec = Math.floor(totalMs / 1000);
    const pad = (value, width) => String(value).padStart(width, "0");
    return `${pad(Math.floor(totalSec / 3600), 2)}:${pad(Math.floor(totalSec / 60) % 60, 2)}:${pad(totalSec % 60, 2)},${pad(ms, 3)}`;
  }

  /* 每句一行纯文本（与原脚本的 TXT 导出格式一致） */
  function encodeTXT(body) {
    return body.map(({ content }) => String(content)).join("\r\n");
  }

  function encodeSRT(body) {
    return body
      .map(({ from, to, content }, index) => `${index + 1}\r\n${encodeTime(from)} --> ${encodeTime(to)}\r\n${content}`)
      .join("\r\n\r\n");
  }

  function encode(body, format) {
    return normalizeFormat(format) === "srt" ? encodeSRT(body) : encodeTXT(body);
  }

  global.QingyaFormats = { DEFAULT_FORMAT, normalizeFormat, encode, encodeTXT, encodeSRT, encodeTime };
})(typeof globalThis !== "undefined" ? globalThis : window);
