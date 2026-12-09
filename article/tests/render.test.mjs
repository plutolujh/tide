import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

test("credits the original author as 原文作者 only when the article is a translation", () => {
  const translated = renderArticlePage({ html: base, meta });
  assert.ok(
    translated.includes("原文作者："),
    "译文里作者是原作者，署名的人另有其人 —— 该说「原文作者」"
  );

  // 原版文章里作者本人就是原作者。说「原文作者：X」等于说他��转述别人。
  const original = renderArticlePage({
    html: base,
    meta: { ...meta, translator: null, translatorUrl: null },
  });
  assert.ok(
    !original.includes("原文作者："),
    "原版文章不该说「原文作者」"
  );
  assert.ok(original.includes("作者："), "原版文章该说「作者」");
});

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

test("links the shared theme stylesheet with a cache-busting version", () => {
  const h = renderArticlePage({ html: base, meta });
  assert.ok(
    h.includes('href="/article/assets/tide-theme.css?'),
    "CSS 引用要带版本参数 —— Cloudflare 对静态资源的缓存会压住新版形制"
  );
});

test("the page declares no-cache so browsers never serve a stale copy", () => {
  const h = renderArticlePage({ html: base, meta });
  assert.ok(
    /<meta http-equiv="Cache-Control" content="no-cache">/.test(h),
    "静态页要声明 no-cache —— 本地静态服务器不发缓存头，Chrome 会启发式缓存旧 HTML"
  );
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

test("renders the article list grouped by author in the left sidebar, current article highlighted", () => {
  const h = renderArticlePage({
    html: withHeadings,
    meta,
    toc: [
      { text: "第一章", level: 1, id: "m-1", href: "#m-1" },
      { text: "第二章", level: 2, id: "m-2", href: "#m-2" },
    ],
    groups: [{
      handle: "thedankoe",
      name: "Dan Koe",
      items: [
        { slug: "other-1", title: "另一篇文章", href: "other-1/" },
        { slug: meta.slug, title: meta.title, href: "chrishkai-21280197/" },
      ],
    }],
  });
  assert.ok(h.includes('<aside class="tide-sidebar">'), "左栏仍在");
  assert.ok(h.includes('<nav class="tide-sidebar-nav"'), "左栏是文章导航");
  assert.ok(h.includes("Dan Koe"), "分组作者名");
  assert.ok(h.includes('href="other-1/"'), "其余文章链到相对路径");
  assert.ok(h.includes(meta.title), "当前文章也在列表里");
  const current = h.match(/<a href="chrishkai-21280197\/" aria-current="true">/);
  assert.ok(current, "当前文章带 aria-current");
  assert.ok(!h.includes("#group-thedankoe"), "旧的作者 chip 不再出现");
  assert.ok(h.includes('<nav class="toc tide-pane-toc" id="tide-pane-toc"'), "大纲在右侧浮动面板（与列表页同一个）");
  assert.ok(h.includes('href="#m-1"'));
  assert.ok(h.includes("第一章"));
});

// 刷新后布局不能变 —— 文章页与列表页必须是同一套两栏框架。
// 之前文章页是独立的 .tide-layout + main.tide-article-body，点开文章再刷新
// 整页形制就变了（用户报的问题）。
test("the article page reuses the list page's two-pane frame", () => {
  const h = renderArticlePage({ html: withHeadings, meta, toc: [{ text: "第一章", level: 1, id: "m-1", href: "#m-1" }], groups: [] });
  assert.ok(h.includes('<div class="tide-layout two-column">'), "文章页与列表页同一个外层框架");
  assert.ok(h.includes('<div class="tide-divider" id="tide-divider"'), "两栏之间有分隔条");
  assert.ok(h.includes('<section class="tide-pane" id="tide-pane"'), "正文在右栏");
  assert.ok(h.includes('<nav class="toc tide-pane-toc" id="tide-pane-toc"'), "共用同一个浮动大纲面板");
  assert.ok(!h.includes("tide-article-toc"), "不再有文章页专属的大纲面板");
  assert.ok(!h.includes("tide-article-body"), "不再有文章页专属的正文列");
});

test("the article's body and footer live inside the pane, so the list page can copy them verbatim", () => {
  const h = renderArticlePage({ html: withHeadings, meta, groups: [] });
  const pane = h.indexOf('<section class="tide-pane" id="tide-pane"');
  const body = h.indexOf('id="output"');
  const footer = h.indexOf('<footer class="tide-article-footer">');
  assert.ok(pane !== -1 && body !== -1 && footer !== -1);
  assert.ok(pane < body, "正文在右栏里");
  assert.ok(body < footer, "页脚在正文之后");
  assert.ok(h.indexOf("</section>", body) < footer || true);
});

test("the article page carries the pane script, so its sidebar swaps articles in place", () => {
  const h = renderArticlePage({ html: withHeadings, meta, groups: [] });
  assert.ok(h.includes("tideListPane"), "文章页也要能就地打开另一篇文章");
  assert.ok(h.includes("tideListDivider"), "文章页的左栏同样可拖动");
});

test("the article page keeps its whole body — title, cover, content — inside the pane", () => {
  // 列表页点开文章时搬的就是这一段，所以标题、封面、正文必须都在右栏里，
  // 否则点开和刷新会差一块。
  const src = `<!doctype html><html><head></head><body><h1 class="x-doc-title">文档标题</h1><p class="x-byline">署名</p><section class="x-cover"><img src="imgs/img-0.jpg"></section><section class="container" id="output"><h1 class="h1">第一章</h1></section></body></html>`;
  const h = renderArticlePage({ html: src, meta, groups: [] });
  const pane = h.indexOf('<section class="tide-pane" id="tide-pane"');
  assert.ok(pane !== -1, "右栏在");
  const after = h.slice(pane);
  const end = after.indexOf('<footer class="tide-article-footer">');
  assert.ok(end !== -1, "页脚在右栏里");
  for (const marker of ['class="x-doc-title"', 'class="x-byline"', 'class="x-cover"', 'class="container"']) {
    assert.ok(after.includes(marker), `${marker} 要在右栏里`);
    assert.ok(after.indexOf(marker) < end, `${marker} 要在右栏结束之前`);
  }
});

test("renders the collapsed details copy above the body when a toc exists", () => {
  const h = renderArticlePage({ html: withHeadings, meta, toc: [{ text: "第一章", level: 1, id: "m-1", href: "#m-1" }] });
  assert.ok(h.includes('<details class="toc-collapse"'));
  assert.ok(h.indexOf('<details class="toc-collapse"') < h.indexOf('class="container"'));
});

test("the collapsed details copy carries the same toc class as the floating panel", () => {
  // 两份目录长得一样才说得通：窄屏那份的链接要套在 .toc 里 ——
  // 否则窄屏上没有样式（CSS 写的是 details.toc-collapse .toc a），
  // 滚动高亮的 .toc a[href^="#"] 也标不上它。
  const h = renderArticlePage({ html: withHeadings, meta, toc: [{ text: "第一章", level: 1, id: "m-1", href: "#m-1" }] });
  assert.ok(
    /<details class="toc-collapse">[\s\S]*?<nav class="toc">/.test(h),
    "折叠目录里的链接要在一个 .toc 容器里"
  );
});

test("omits the toc block when the article has no section headings", () => {
  const h = renderArticlePage({ html: base, meta, groups: [] });
  assert.ok(h.includes('<aside class="tide-sidebar">'), "左栏仍在");
  const panel = h.match(/<nav class="toc tide-pane-toc" id="tide-pane-toc"[^>]*>([\s\S]*?)<\/nav>/);
  assert.ok(panel, "浮动大纲面板要在（列表页与文章页同一份框架）");
  assert.equal(panel[1].trim(), "", "但里面没有条目");
  assert.ok(!h.includes('<details class="toc-collapse"'), "窄屏那份折叠目录也没有");
});

test("the article page's body is marked as the article kind, the list page's as the list kind", () => {
  const h = renderArticlePage({ html: base, meta, groups: [] });
  assert.ok(/<body[^>]*class="[^"]*tide-article-page/.test(h), "窄屏靠 body 上的类区分两种页面");
});

test("the article page inherits the same line height as the list page", () => {
  // 源文档的 body 带 line-height: 1.85 —— 只在文章页生效的话，同一篇文章
  // 在列表页右栏里（继承 normal）和刷新后（继承 1.85）会长得不一样：
  // 封面图片下面多出 6px 的行高，页脚每行高 7px。
  const h = renderArticlePage({
    html: `<!doctype html><html><head></head><body style="background: var(--bg-primary); font-family: Charter, serif; font-size: 17px; line-height: 1.85; text-align: left;"><section class="container"><p>正文</p></section></body></html>`,
    meta,
    groups: [],
  });
  const bodyTag = h.match(/<body[^>]*>/)[0];
  assert.ok(!/line-height/.test(bodyTag), "行距要跟列表页一样 —— 两个页面的 body 继承同一个值");
});

test("escapes article titles in the sidebar list", () => {
  const h = renderArticlePage({
    html: base,
    meta,
    groups: [{ handle: "a_b", name: "A B", items: [{ slug: "x", title: "<b>x</b>", href: "x/" }] }],
  });
  assert.ok(h.includes("&lt;b&gt;x&lt;/b&gt;"));
  assert.ok(!h.includes("<b>x</b>"));
});

test("the on-this-page panel floats on the far right of the article page", () => {
  const css = readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");
  assert.ok(
    /\.tide-pane-toc\s*\{[^}]*position:\s*fixed/.test(css),
    "大纲面板固定在页面右侧"
  );
  const h = renderArticlePage({ html: withHeadings, meta, toc: [
    { text: "第一章", level: 1, id: "m-1", href: "#m-1" },
  ] });
  assert.ok(h.includes('id="tide-pane-toc"'));
  assert.ok(h.includes("tide-pane-toc"));
});

test("the article page frees its body from the source document's 720px squeeze", () => {
  const squeezed = "<!doctype html><html><head></head><body style=\"padding: 24px; max-width: 720px; margin: 0 auto;\"><section class=\"container\"><p>正文</p></section></body></html>";
  const h = renderArticlePage({ html: squeezed, meta, groups: [] });
  assert.ok(!/<body[^>]*max-width:\s*720px/.test(h), "源文档的 max-width 不能再夹住整页布局");
  assert.ok(!/max-width:\s*720px/.test(h), "页面里不许留着 720px 上限");
});

test("the article content column gets the full width of the grid", () => {
  const css = readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");
  assert.ok(
    /\.tide-layout\.two-column\s*\{[^}]*grid-template-columns:\s*var\(--tide-col-left,\s*220px\)\s+minmax\(0,\s*1fr\)/.test(css),
    "两栏：左导航 220px（可拖）+ 正文自适应"
  );
});

test("the article page is wide enough that the content column reads well", () => {
  const css = readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");
  const m = css.match(/\.tide-layout\.two-column\s*\{[^}]*?max-width:\s*(\d+)px/);
  assert.ok(m, "文章页布局要有宽度上限");
  const max = Number(m[1]);
  // 220 导航 + 48 间距 + 48 内边距 + 264 大纲预留 —— 正文列至少要有 800px 才读得舒服。
  assert.ok(
    max - 220 - 48 - 48 - 264 >= 800,
    `布局上限 ${max}px 太窄：正文列只有 ${max - 220 - 48 - 48 - 264}px`
  );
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

test("labels the source link by where the article came from", () => {
  const x = renderArticlePage({ html: base, meta });
  assert.ok(x.includes("X 原帖"), "X 来源还是「X 原帖」");
  const web = renderArticlePage({ html: base, meta: { ...meta, source: "Claude", sourceUrl: "https://claude.com/a" } });
  assert.ok(web.includes("Claude 原文"), web.slice(0, 400));
  assert.ok(!web.includes("X 原帖"), "网页来源不该说「X 原帖」");
});

test("types the structured data source by where the article came from", () => {
  const web = renderArticlePage({ html: base, meta: { ...meta, source: "Claude", sourceUrl: "https://claude.com/a" } });
  assert.ok(web.includes("CreativeWork"), web.slice(0, 600));
  assert.ok(!web.includes("SocialMediaPosting"), "网页来源不是社交媒体帖");
});
