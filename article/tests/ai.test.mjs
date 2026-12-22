import { test } from "node:test";
import assert from "node:assert/strict";
import { renderArticlePage } from "../tools/lib/render.mjs";
import { renderListPage } from "../tools/lib/list.mjs";

const baseHtml = `<html><head><title>x</title></head><body><section class="container"><h1>T</h1><p>正文</p></section></body></html>`;
const meta = {
  slug: "demo-1",
  author: "Author",
  authorUrl: "https://x.com/author",
  title: "Demo Article",
  url: "https://blog.hao123456.cn/article/demo-1/",
  published: "2026-12-22T00:00:00+08:00",
  excerpt: "excerpt",
  readingMinutes: 3,
  source: "X",
};

const page = renderArticlePage({ html: baseHtml, meta, toc: [], neighbours: null });

test("article page includes the AI button, panel, style, and script", () => {
  assert.ok(page.includes("data-ai-toggle"), "顶栏应有 AI 按钮");
  assert.ok(page.includes('id="tide-ai"'), "页面应有 AI 对话面板");
  assert.ok(page.includes('id="tide-ai-style"'), "head 应有 AI 样式");
  assert.ok(page.includes("/api/ai/ask"), "脚本应调用 /api/ai/ask");
});

test("AI panel sits outside the third-party body scan region", () => {
  const footerIdx = page.indexOf('<footer class="tide-article-footer">');
  const panelIdx = page.indexOf('id="tide-ai"');
  assert.ok(footerIdx > 0 && panelIdx > footerIdx, "AI 面板应放在页脚之后");
});

test("list page does not include the AI assistant", () => {
  const list = renderListPage([meta]);
  assert.ok(!list.includes("data-ai-toggle"), "列表页不带 AI 按钮");
  assert.ok(!list.includes('id="tide-ai"'), "列表页不带 AI 面板");
});
