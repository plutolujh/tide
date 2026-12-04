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

const withHeadings = `<!doctype html><html><head></head><body><section class="container" id="output">
  <h1 class="x-doc-title">文档标题</h1>
  <h1 class="h1" data-heading="true">第一章</h1>
  <h2 class="h2">第二章</h2>
</section></body></html>`;

test("renders the sidebar toc with escaped text and correct hrefs", () => {
  const h = renderArticlePage({ html: withHeadings, meta, toc: [
    { text: "第一章", level: 1, id: "m-1", href: "#m-1" },
    { text: "第二章", level: 2, id: "m-2", href: "#m-2" },
  ], others: [{ handle: "thedankoe", name: "Dan Koe", url: "https://x.com/thedankoe" }] });
  assert.ok(h.includes('<aside class="tide-sidebar">'));
  assert.ok(h.includes('href="#m-1"'));
  assert.ok(h.includes("第一章"));
  assert.ok(h.includes('href="/article/#group-thedankoe"'));
  assert.ok(h.includes("Dan Koe"));
});

test("renders the collapsed details copy above the body when a toc exists", () => {
  const h = renderArticlePage({ html: withHeadings, meta, toc: [{ text: "第一章", level: 1, id: "m-1", href: "#m-1" }] });
  assert.ok(h.includes('<details class="toc-collapse"'));
  assert.ok(h.indexOf('<details class="toc-collapse"') < h.indexOf('class="container"'));
});

test("omits the toc block when the article has no section headings", () => {
  const h = renderArticlePage({ html: base, meta, others: [] });
  assert.ok(h.includes('<aside class="tide-sidebar">'), "左栏仍在");
  assert.ok(!h.includes('class="toc"'), "但没有目录");
});

test("escapes author names in the sidebar chips", () => {
  const h = renderArticlePage({ html: base, meta, others: [{ handle: "a_b", name: "<b>x</b>", url: "#" }] });
  assert.ok(h.includes("&lt;b&gt;x&lt;/b&gt;"));
  assert.ok(!h.includes("<b>x</b>"));
});

test("the scrollspy marks the visible tofu copy as well as the collapsed one", () => {
  const h = renderArticlePage({
    html: withHeadings,
    meta,
    toc: [
      { text: "第一章", level: 1, id: "m-1", href: "#m-1" },
      { text: "第二章", level: 2, id: "m-2", href: "#m-2" },
    ],
  });
  const m = h.match(/<script>\s*\(function \(\) \{\s*function init\(\)[\s\S]*?<\/script>/);
  assert.ok(m, "缺滚动高亮脚本");
  const script = m[0].replace(/^<script>/, "").replace(/<\/script>$/, "");

  // 假 DOM：两份 .toc（宽屏 aside 一份、窄屏 details 一份），各两条链接
  function linkEl(href) {
    return {
      attrs: { href },
      getAttribute(k) { return this.attrs[k]; },
      setAttribute(k, v) { this.attrs[k] = v; },
      removeAttribute(k) { delete this.attrs[k]; },
    };
  }
  const allLinks = [linkEl("#m-1"), linkEl("#m-2"), linkEl("#m-1"), linkEl("#m-2")];
  const headings = [{ id: "m-1" }, { id: "m-2" }];
  let observerCb;
  const fakeDoc = {
    querySelectorAll: (sel) => {
      const norm = sel.replace(/['"]/g, ""); // 引号风格无关紧要
      if (norm === ".toc a[href^=#]") return allLinks;
      if (norm.includes("aria-current")) return allLinks.filter((l) => "aria-current" in l.attrs);
      return [];
    },
    getElementById: (id) => headings.find((e) => e.id === id),
    addEventListener: (_ev, fn) => fn(),
  };
  const realWindow = globalThis.window;
  const realDoc = globalThis.document;
  const RealIO = globalThis.IntersectionObserver;
  const fakeIO = class { constructor(cb) { observerCb = cb; } observe() {} };
  globalThis.window = { IntersectionObserver: fakeIO };
  globalThis.IntersectionObserver = fakeIO;
  globalThis.document = fakeDoc;
  try {
    new Function(script)();
    observerCb([{ target: headings[0], isIntersecting: true }]);
    // 宽屏aside那份可见的那条链接必须拿到 aria-current，而不是只有 details 里的最后一份
    const marked = allLinks.filter((l) => l.attrs["aria-current"] === "true");
    assert.equal(marked.length, 2, "两份目录里同 href 的链接都要标上");
    assert.ok(marked[0].attrs["aria-current"] === "true" && marked[1].attrs["aria-current"] === "true");
  } finally {
    globalThis.window = realWindow;
    globalThis.IntersectionObserver = RealIO;
    globalThis.document = realDoc;
  }
});
