import { test } from "node:test";
import assert from "node:assert/strict";
import { renderArticlePage } from "../tools/lib/render.mjs";

const meta = {
  slug: "chrishkai-21280197",
  title: "如何变得自律到令人发指",
  url: "https://blog.hao123456.cn/article/chrishkai-21280197/",
  author: "Dan Koe",
  authorUrl: "https://x.com/thedankoe",
  translator: "Chris (@ChrisHKAI)",
  translatorUrl: "https://x.com/ChrisHKAI",
  source: "X",
  sourceUrl: "https://x.com/ChrisHKAI/status/2128019785435000973",
  published: "2026-12-02T14:53:48+08:00",
  excerpt: "你看看下面这一幕熟不熟悉。",
  readingMinutes: 7,
  cover: "imgs/img-0.jpg",
  promo_cut: [],
};

const base = "<!doctype html><html><head><title>x</title></head><body><div id=\"output\"><p>正文</p></div></body></html>";

test("sets the canonical url to the blog subdomain", () => {
  const h = renderArticlePage({ html: base, meta });
  assert.ok(h.includes('<link rel="canonical" href="https://blog.hao123456.cn/article/chrishkai-21280197/">'));
});

test("writes the description and og tags into the head", () => {
  const h = renderArticlePage({ html: base, meta });
  assert.ok(h.includes('<meta name="description" content="你看看下面这一幕熟不熟悉。">'));
  assert.ok(h.includes('<meta property="og:url" content="https://blog.hao123456.cn/article/chrishkai-21280197/">'));
  assert.ok(h.includes('<meta property="og:image" content="https://blog.hao123456.cn/article/chrishkai-21280197/imgs/img-0.jpg">'));
});

test("emits an Article json-ld block", () => {
  const h = renderArticlePage({ html: base, meta });
  const m = h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(m, "no json-ld block");
  const ld = JSON.parse(m[1]);
  assert.equal(ld["@type"], "Article");
  assert.equal(ld.headline, meta.title);
  assert.equal(ld.author.name, "Dan Koe");
  assert.equal(ld.datePublished, meta.published);
  assert.equal(ld.mainEntityOfPage, meta.url);
});

test("omits the image when the article has no cover", () => {
  const h = renderArticlePage({ html: base, meta: { ...meta, cover: null } });
  assert.ok(!h.includes("og:image"));
});

test("adds the top bar with the section link and the theme toggle", () => {
  const h = renderArticlePage({ html: base, meta });
  assert.ok(h.includes('<a href="/article/"'), h.slice(0, 400));
  assert.ok(h.includes("tideToggleTheme"));
});

test("links the shared theme stylesheet", () => {
  const h = renderArticlePage({ html: base, meta });
  assert.ok(h.includes('<link rel="stylesheet" href="/article/assets/tide-theme.css">'));
});

test("inlines the theme script inside the head so it runs before the body renders", () => {
  const h = renderArticlePage({ html: base, meta });
  assert.ok(h.indexOf("localStorage.getItem('theme')") < h.indexOf("</head>"));
});

test("wraps the theme script in a script element so the browser runs it", () => {
  const h = renderArticlePage({ html: base, meta });
  const m = h.match(/<script>\s*\(function \(\)[\s\S]*?\}\)\(\);\s*<\/script>/);
  assert.ok(m, "主题脚本必须包在 <script> 元素里，否则浏览器会把它当正文文本显示");
});

test("escapes a title that contains markup characters", () => {
  const h = renderArticlePage({ html: base, meta: { ...meta, title: "A & B <c> \"d\"" } });
  assert.ok(!h.includes('<title>A & B <c> "d"</title>'));
  assert.ok(h.includes("A &amp; B &lt;c&gt;"));
});

test("replaces the source document's own title and description", () => {
  const src = "<!doctype html><html><head><title>原文标题</title><meta name=\"description\" content=\"原文描述\"></head><body><p>正文</p></body></html>";
  const h = renderArticlePage({ html: src, meta });
  assert.equal(h.match(/<title>/g).length, 1);
  assert.ok(!h.includes("原文标题"));
  assert.ok(!h.includes("原文描述"));
  assert.ok(h.includes("<title>如何变得自律到令人发指</title>"));
});

test("gives the document a language", () => {
  const h = renderArticlePage({ html: base, meta });
  assert.ok(h.includes('<html lang="zh-CN"'));
});

test("does not link an author or source url that can execute", () => {
  const h = renderArticlePage({
    html: base,
    meta: { ...meta, authorUrl: "javascript:alert(1)", sourceUrl: "javascript:alert(1)" },
  });
  assert.ok(!h.includes("javascript:"), "危险的 url 不能出现在页面上");
});

test("does not put a dangerous url in the json-ld block", () => {
  const h = renderArticlePage({
    html: base,
    meta: { ...meta, authorUrl: "javascript:alert(1)" },
  });
  const m = h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(m);
  assert.ok(!m[1].includes("javascript:"));
});

test("names X as the source of the article", () => {
  const h = renderArticlePage({ html: base, meta });
  const m = h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  const ld = JSON.parse(m[1]);
  assert.equal(ld.source.name, "X");
  assert.equal(ld.source.url, meta.sourceUrl);
});
