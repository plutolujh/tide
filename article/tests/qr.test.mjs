// 二维码编码器的自检：把生成的矩阵读回来，确认里面装的还是原来那句话。
//
// 这比「肉眼看图对不对」可靠得多：读回来要经过格式信息、反掩码、反交织、
// 字节模式解析四步，任何一步错了都凑不回原文。真正的扫码枪（微信、相机）
// 走的是同样的路。
//
// 另外用一组固定输入锁住版本选择和矩阵尺寸 —— 尺寸变了就说明编码改了。

import { test } from "node:test";
import assert from "node:assert/strict";
import { qrMatrix, qrSvg } from "../tools/lib/qr.mjs";
import { decodeModules, modulesFromSvg } from "./helpers/qr-decode.mjs";

const SAMPLE = [
  "https://blog.hao123456.cn/article/extended-interview-anthropic-ceo-dario-amodei-zh/",
  "https://blog.hao123456.cn/article/extended-interview-anthropic-ceo-dario-amodei/",
  "https://blog.hao123456.cn/article/how-anthropics-engineers-turn-ideas-into-ai-agents/",
  "https://blog.hao123456.cn/article/a/",
  "https://example.com/hello",
  "潮汐",
];

test("二维码矩阵读回来还是原来那句话", () => {
  for (const text of SAMPLE) {
    const r = decodeModules(qrMatrix(text).modules);
    assert.equal(r.text, text, `读回来的不是原文：${text}`);
    assert.equal(r.mode, 0b0100, "模式指示符应该是字节模式");
    assert.equal(r.ecLevel, 0b00, "纠错等级应该是 M");
    assert.ok(r.formatCopiesMatch, "格式信息的两份拷贝应该一致");
  }
});

test("二维码的版本和尺寸跟着长度走", () => {
  // 短地址用小版本，长地址换大版本 —— 尺寸 = 17 + 4 × 版本。
  const short = qrMatrix("https://example.com/a/");
  const long = qrMatrix(
    "https://blog.hao123456.cn/article/how-anthropics-engineers-turn-ideas-into-ai-agents/"
  );
  assert.equal(short.size, 17 + 4 * short.version);
  assert.equal(long.size, 17 + 4 * long.version);
  assert.ok(long.version > short.version, "长地址该用更大的版本");
  assert.ok(long.size <= 57, "版本不应该超过 10");
});

test("二维码 SVG 是一个自足的矢量图", () => {
  const text = "https://example.com/";
  const svg = qrSvg(text, { label: "文章二维码" });
  const size = qrMatrix(text).size;
  const span = size + 8; // 四圈留白，规范要求
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.ok(svg.includes(`viewBox="0 0 ${span} ${span}"`), "viewBox 应该算上留白");
  assert.match(svg, /shape-rendering="crispEdges"/);
  assert.match(svg, /aria-label="文章二维码"/);
  // 只有一个 <path>：连续的黑模块合成一段横线。
  assert.equal((svg.match(/<path/g) || []).length, 1);
  assert.match(svg, /<\/svg>$/);
  // 没有外链、没有脚本 —— 页面里跑的是我们自己的东西。
  assert.ok(!/https?:\/\/(?!www\.w3\.org)/.test(svg.replace(/xmlns="[^"]+"/, "")));
  assert.ok(!/<script/i.test(svg));
});

test("二维码 SVG 里的每个横线都落在矩阵内", () => {
  const text = "https://example.com/some/path";
  const size = qrMatrix(text).size;
  const svg = qrSvg(text);
  const runs = [...svg.matchAll(/M(\d+) (\d+)h(\d+)/g)].map((m) => ({
    x: +m[1],
    y: +m[2],
    len: +m[3],
  }));
  assert.ok(runs.length > 0, "应该有黑色的横线");
  for (const r of runs) {
    assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.len <= size, `横线跑出矩阵：${JSON.stringify(r)}`);
  }
});

test("从 SVG 抠回矩阵，读出来的还是原来那句话", () => {
  // 页面里贴的就是这段 SVG —— 从页面抠出来的必须还能读回去。
  for (const text of SAMPLE) {
    const r = decodeModules(modulesFromSvg(qrSvg(text)));
    assert.equal(r.text, text);
  }
});

test("太长的内容会明确报错，而不是悄悄画错", () => {
  assert.throws(() => qrMatrix("x".repeat(400)), /太长/);
});
