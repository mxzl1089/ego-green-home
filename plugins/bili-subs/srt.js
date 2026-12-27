/* SRT 编码：复用 ScriptCat 脚本「Bilibili CC字幕工具」v0.5.48（作者 indefined）的
   encodeToSRT / encodeTime，输出格式保持一致（HH:MM:SS,mmm，\r\n 换行，条目间空行）。
   唯一区别：时间换算用纯算术，不依赖本机时区（原实现用 Date 取本地分/秒）。 */
(function (global) {
  "use strict";

  function encodeTime(input) {
    const totalMs = Math.max(0, Math.floor(Number(input) * 1000));
    const ms = totalMs % 1000;
    const totalSec = Math.floor(totalMs / 1000);
    const pad = (value, width) => String(value).padStart(width, "0");
    return `${pad(Math.floor(totalSec / 3600), 2)}:${pad(Math.floor(totalSec / 60) % 60, 2)}:${pad(totalSec % 60, 2)},${pad(ms, 3)}`;
  }

  function encodeToSRT(body) {
    return body
      .map(({ from, to, content }, index) => `${index + 1}\r\n${encodeTime(from)} --> ${encodeTime(to)}\r\n${content}`)
      .join("\r\n\r\n");
  }

  global.QingyaSrt = { encodeTime, encodeToSRT };
})(typeof globalThis !== "undefined" ? globalThis : window);
