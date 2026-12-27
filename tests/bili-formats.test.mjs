import test from "node:test";
import assert from "node:assert/strict";
import "../plugins/bili-subs/formats.js";

const { DEFAULT_FORMAT, normalizeFormat, encodeTime, encodeTXT, encodeSRT, encode } = globalThis.QingyaFormats;

test("DEFAULT_FORMAT 默认为 txt", () => {
  assert.equal(DEFAULT_FORMAT, "txt");
});

test("normalizeFormat 归一大小写、空白与未知值", () => {
  assert.equal(normalizeFormat("srt"), "srt");
  assert.equal(normalizeFormat("SRT"), "srt");
  assert.equal(normalizeFormat("  SrT \n"), "srt");
  assert.equal(normalizeFormat("txt"), "txt");
  assert.equal(normalizeFormat(""), "txt");
  assert.equal(normalizeFormat(null), "txt");
  assert.equal(normalizeFormat(undefined), "txt");
  assert.equal(normalizeFormat("vtt"), "txt");
});

test("encodeTime 正确格式化毫秒、分钟、小时与负数边界", () => {
  assert.equal(encodeTime(0), "00:00:00,000");
  assert.equal(encodeTime(-5), "00:00:00,000");
  assert.equal(encodeTime(0.005), "00:00:00,005");
  assert.equal(encodeTime(1.234), "00:00:01,234");
  assert.equal(encodeTime(65.5), "00:01:05,500");
  assert.equal(encodeTime(3661.009), "01:01:01,009");
});

test("encodeTXT 按 CRLF 拼接每句纯文本", () => {
  assert.equal(
    encodeTXT([{ from: 0, to: 1, content: "第一句" }, { from: 1, to: 2, content: "第二句" }]),
    "第一句\r\n第二句"
  );
  assert.equal(encodeTXT([]), "");
});

test("encodeSRT 输出标准序号、时间轴与空行分隔", () => {
  const sample = [
    { from: 0.5, to: 2.25, content: "你好" },
    { from: 61, to: 63.1, content: "世界" },
  ];
  assert.equal(
    encodeSRT(sample),
    "1\r\n00:00:00,500 --> 00:00:02,250\r\n你好\r\n\r\n2\r\n00:01:01,000 --> 00:01:03,100\r\n世界"
  );
  assert.equal(encodeSRT([]), "");
});

test("encode 默认输出 TXT，显式传 srt 输出 SRT", () => {
  const sample = [{ from: 0, to: 1.5, content: "hello" }];
  assert.equal(encode(sample), "hello");
  assert.equal(encode(sample, "unknown"), "hello");
  assert.equal(encode(sample, "SRT"), "1\r\n00:00:00,000 --> 00:00:01,500\r\nhello");
});
