import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderArticlePage } from "../tools/lib/render.mjs";
import { renderListPage } from "../tools/lib/list.mjs";
import { READER_STYLE, READER_PANEL, READER_BUTTON, READER_SCRIPT } from "../tools/lib/reader.mjs";

const meta = {
  slug: "chrishkai-21280197",
  title: "如何变得自律到令人发指",
  url: "https://blog.hao123456.cn/article/chrishkai-21280197/",
  author: "Dan Koe",
  authorUrl: "https://x.com/thedankoe",
  translator: null,
  translatorUrl: null,
  source: "X",
  sourceUrl: "https://x.com/ChrisHKAI/status/2128019785435000973",
  published: "2026-12-02T14:53:48+08:00",
  excerpt: "你看看下面这一幕熟不熟悉。",
  readingMinutes: 7,
  cover: null,
  promo_cut: [],
};

const base =
  "<!doctype html><html><head><title>x</title></head><body><div id=\"output\"><p>正文</p></div></body></html>";

const themeCss = readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");
const homeHtml = readFileSync(new URL("../../index.html", import.meta.url), "utf8");

// 安全闸扫的是「顶栏 </nav> 之后、页脚之前」这一段（见 tests/published.test.mjs）。
// 面板里全是 <button>，落在这段里会被当成第三方内容拦下来。
function scannedRegion(page) {
  const from = page.indexOf("</nav>");
  const to = page.indexOf('<footer class="tide-article-footer">');
  return page.slice(from, to);
}

test("the article page carries the reader panel, its style and its script", () => {
  const page = renderArticlePage({ html: base, meta });
  assert.ok(page.includes(READER_BUTTON), "顶栏要有「阅读」按钮");
  assert.ok(page.includes(READER_STYLE), "面板的样式要带在页面里");
  assert.ok(page.includes(READER_PANEL), "面板本身要带在页面里");
  assert.ok(page.includes(READER_SCRIPT), "面板的脚本要带在页面里");
});

test("the reader style sits in the head, so it applies before the body renders", () => {
  const page = renderArticlePage({ html: base, meta });
  const head = page.slice(0, page.indexOf("</head>"));
  assert.ok(head.includes(READER_STYLE), "样式要放进 <head>");
});

test("the reader panel and its buttons stay out of the scanned body region", () => {
  // 第三方内容的安全闸只放行一串白名单标签，<button> 和 <style> 都不在其中。
  const page = renderArticlePage({ html: base, meta });
  const region = scannedRegion(page);
  assert.ok(!region.includes("<button"), "面板的按钮不能落在扫描区间里");
  assert.ok(!region.includes("<style"), "样式不能落在扫描区间里");
  assert.ok(!region.includes("tide-reader-panel"), "面板本体不能落在扫描区间里");
});

test("the reader button sits in the topbar, before the scanned region starts", () => {
  const page = renderArticlePage({ html: base, meta });
  assert.ok(page.indexOf(READER_BUTTON) < page.indexOf("</nav>"), "按钮在顶栏里");
});

test("the list page carries the same reader panel", () => {
  const page = renderListPage([]);
  assert.ok(page.includes(READER_BUTTON));
  assert.ok(page.includes(READER_STYLE));
  assert.ok(page.includes(READER_PANEL));
  assert.ok(page.includes(READER_SCRIPT));
});

test("the main site carries the same reader panel", () => {
  // 主站是手写的静态页面，没有构建步骤 —— 同一段代码贴两处，
  // 这个测试盯着两边不许跑偏。
  assert.ok(homeHtml.includes(READER_STYLE), "主站要带同一份样式");
  assert.ok(homeHtml.includes(READER_PANEL), "主站要带同一份面板");
  assert.ok(homeHtml.includes(READER_SCRIPT), "主站要带同一份脚本");
  assert.ok(homeHtml.includes(READER_BUTTON), "主站要有「阅读」按钮");
});

test("the panel offers background, text tone, size and font", () => {
  for (const [kind, value] of [
    ["theme", "sepia"],
    ["tone", "soft"],
    ["size", "xlarge"],
    ["font", "charter"],
  ]) {
    assert.ok(
      READER_PANEL.includes(`data-reader-choice="${kind}" data-value="${value}"`),
      `面板里没有 ${kind}=${value} 这一项`
    );
  }
});

test("the panel stores its choices under the keys the two sections already share", () => {
  // 主题与字号的键是现成的（主站和文章区已经在用），字体和字色是新的。
  assert.ok(READER_SCRIPT.includes("'theme'"), "主题的键是 theme");
  assert.ok(READER_SCRIPT.includes("'fontSize'"), "字号的键是 fontSize");
  assert.ok(READER_SCRIPT.includes("'bodyFont'"), "字体的键是 bodyFont");
  assert.ok(READER_SCRIPT.includes("'textTone'"), "字色的键是 textTone");
});

test("the article theme knows the sepia background and the soft text tone", () => {
  assert.ok(themeCss.includes('[data-theme="sepia"]'), "护眼背景的配色");
  assert.ok(themeCss.includes('[data-text-tone="soft"]'), "柔和字色");
});

test("the article body takes the chosen font even though it carries an inline one", () => {
  // 正文容器带着内联的 font-family（源文档留下的）—— 内联的赢，
  // 所以覆盖它的那条规则必须带 !important。
  assert.ok(
    /\[data-font-body="charter"\][\s\S]*?\.container[\s\S]*?!important/.test(themeCss),
    "选字体要能盖住正文容器的内联 font-family"
  );
});

test("the article body scales with the size setting", () => {
  // 正文容器带着内联的 font-size: 16px —— 外层的字号设置被它顶掉了，
  // 所以正文一直是 16px。得用 !important 盖过内联的那一份。
  assert.ok(
    /\.container\s*\{[^}]*font-size:\s*calc\([^)]*var\(--font-size-base[^)]*\)[^}]*!important/.test(themeCss),
    "正文的字号要跟着字号设置走"
  );
});

test("the article theme keeps Charter as its default font", () => {
  // 没选过的时候，文章区保持原来的 Charter —— 不因为加了面板就换掉看惯的排版。
  assert.ok(
    /:root\s*\{[\s\S]*?--font-body:\s*Charter/.test(themeCss),
    "文章区的默认正文字体还是 Charter"
  );
});

test("the main site knows the sepia background, the soft text tone and the body font", () => {
  assert.ok(homeHtml.includes('[data-theme="sepia"]'), "护眼背景的配色");
  assert.ok(homeHtml.includes('[data-text-tone="soft"]'), "柔和字色");
  assert.ok(homeHtml.includes("--font-body"), "正文体的变量");
});

test("the main site's post body uses the body font, not the display font", () => {
  assert.ok(
    /\.post-body\s*\{[^}]*font-family:\s*var\(--font-body\)/.test(homeHtml),
    "正文要跟标题分开 —— 标题留 Cormorant，正文用可调的那个"
  );
});
