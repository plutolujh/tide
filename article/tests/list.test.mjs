import { test } from "node:test";
import assert from "node:assert/strict";
import { renderListPage, renderFeed, renderSitemap } from "../tools/lib/list.mjs";

const a = { slug: "chrishkai-21280197", title: "如何变得自律", url: "https://blog.hao123456.cn/article/chrishkai-21280197/", published: "2026-12-02T14:53:48+08:00", excerpt: "你看看下面这一幕熟不熟悉。", readingMinutes: 7, cover: "imgs/img-0.jpg", author: "Dan Koe", authorUrl: "https://x.com/thedankoe", translator: "Chris (@ChrisHKAI)", translatorUrl: "https://x.com/ChrisHKAI", source: "X", sourceUrl: "u", promo_cut: [] };
const b = { ...a, slug: "old-11111111", title: "旧文章", url: "https://blog.hao123456.cn/article/old-11111111/", published: "2026-05-08T17:56:00+08:00" };

test("lists every title in the static html", () => {
  const h = renderListPage([a, b]);
  assert.ok(h.includes("如何变得自律"));
  assert.ok(h.includes("旧文章"));
});

test("links each article by a relative path so the reader stays on their own domain", () => {
  const h = renderListPage([a, b]);
  assert.ok(h.includes('href="/article/chrishkai-21280197/"'), "列表页的文章链接要用相对路径");
  assert.ok(!h.includes(`href="${a.url}"`));
});

test("lists newest first", () => {
  const h = renderListPage([a, b]);
  assert.ok(h.indexOf("如何变得自律") < h.indexOf("旧文章"));
});

test("shows the author, the translator, the date and the reading time", () => {
  const h = renderListPage([a]);
  assert.ok(h.includes("Dan Koe"));
  assert.ok(h.includes("Chris (@ChrisHKAI)"));
  assert.ok(h.includes("2026-12-02"));
  assert.ok(h.includes("7 分钟"));
});

test("writes an rss item per article with a +0800 pubDate", () => {
  const x = renderFeed([a]);
  assert.ok(x.includes("<pubDate>Wed, 02 Dec 2026 14:53:48 +0800</pubDate>"));
  assert.ok(x.includes(a.url));
  assert.ok(x.includes('<atom:link rel="self" href="https://blog.hao123456.cn/article/feed.xml"'));
});

test("lists every article url in the sitemap", () => {
  const s = renderSitemap([a, b]);
  assert.ok(s.includes(`<loc>${a.url}</loc>`));
  assert.ok(s.includes(`<loc>${b.url}</loc>`));
});

test("wraps the theme script in a script element so the browser runs it", () => {
  const h = renderListPage([a]);
  assert.ok(/<script>\s*\(function \(\)/.test(h), "主题脚本必须包在 <script> 元素里");
});

test("escapes a title that contains markup characters in the list and the feed", () => {
  const tricky = { ...a, title: "A & B <c> \"d\"" };
  for (const out of [renderListPage([tricky]), renderFeed([tricky])]) {
    assert.ok(out.includes("A &amp; B &lt;c&gt; &quot;d&quot;"), out.slice(0, 300));
    assert.ok(!out.includes("<c>"));
  }
});

test("does not link an author url that can execute", () => {
  const h = renderListPage([
    { ...a, authorUrl: "javascript:alert(1)", translatorUrl: "javascript:alert(1)" },
  ]);
  assert.ok(!h.includes("javascript:"), "危险的 url 不能出现在列表页上");
});

test("uses a heading level below the page title for each item", () => {
  const h = renderListPage([a]);
  assert.ok(h.includes('<h3 class="tide-item-title">'), "条目标题要用 h3");
});

test("computes the weekday from the Beijing date, not from the UTC moment", () => {
  // 北京时间 12 月 1 日早上 —— UTC 还是 11 月 30 日，星期差一天。
  const late = {
    ...a,
    slug: "late-21275457",
    url: "https://blog.hao123456.cn/article/late-21275457/",
    published: "2026-12-01T07:30:00+08:00",
  };
  const x = renderFeed([late]);
  assert.ok(x.includes("<pubDate>Tue, 01 Dec 2026 07:30:00 +0800</pubDate>"), x.slice(0, 400));
});
