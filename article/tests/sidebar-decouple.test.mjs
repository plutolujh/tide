// 文章页不再带左栏索引 —— 目录只存在于列表页。
//
// 为什么：每篇文章页都内联一份全量文章索引，文章越多每个页面越臃肿。
// 实测 45 篇时侧栏 gzip 4.1 KB，平均占整页 11.7%（最短的那篇占 16.3%）。
// 2000 篇时每页要背 160 KB —— 而且每一篇都得重发才能更新索引。
//
// 目录是「去哪儿找文章」，正文是「这一篇」。这两件事本来就不该绑在一起。
//
// 这里盯住的是：文章页里不该再有那 45 条索引；
// 而「上一篇/下一篇」和「接着读」不能跟着一起消失 —— 它们是阅读体验的一部分。

import { test } from "node:test";
import assert from "node:assert/strict";
import { renderArticlePage } from "../tools/lib/render.mjs";
import { renderListPage } from "../tools/lib/list.mjs";
import { buildNavIndex, neighboursOf } from "../tools/lib/nav.mjs";
import { READING_SCRIPT } from "../tools/lib/reading.mjs";

const baseHtml = `<html><head><title>x</title></head><body><section class="container"><h1>T</h1><p>正文</p></section></body></html>`;

const a1 = { slug: "addyosmani-1", author: "Addy Osmani", authorUrl: "https://x.com/addyosmani", title: "How to ship", url: "/article/addyosmani-1/", published: "2026-01-01T00:00:00+08:00", excerpt: "e", readingMinutes: 5, source: "X" };
const a2 = { slug: "addyosmani-2", author: "Addy Osmani", authorUrl: "https://x.com/addyosmani", title: "Verification", url: "/article/addyosmani-2/", published: "2026-02-01T00:00:00+08:00", excerpt: "e", readingMinutes: 9, source: "X" };
// 另一篇作者的文章 —— 它既不是这篇的邻居，也不是它的作者。
// 拿它当「不该出现在文章页里」的把柄：邻居会出现在（那是文末那一行），
// 索引里的每一篇都会。
const a3 = { slug: "rolandw-1", author: "Roland.W", authorUrl: "https://x.com/rwayne", title: "FDE 教材", url: "/article/rolandw-1/", published: "2026-03-01T00:00:00+08:00", excerpt: "e", readingMinutes: 6, source: "X" };

// 这一篇的邻居：a2 更新（新），所以它是「上一篇」；a1 更旧，是「下一篇」。
const neighbours = neighboursOf([a1, a2], a1.slug);

const page = renderArticlePage({
  html: baseHtml,
  meta: { ...a1, url: "https://blog.hao123456.cn/article/addyosmani-1/" },
  toc: [],
  neighbours,
});

// ---- 文章页不再带索引 ----

test("the article page carries no article index", () => {
  // 目录只该在列表页。带着它，文章页就永远背着全站那份清单。
  //
  // 盯的是**标记**，不是那个字符串 —— 阅读脚本里有一行
  // getElementById('tide-nav-index')，那行是给列表页用的（文章页上它取到 null）。
  assert.ok(!page.includes('id="tide-nav-index"'), "文章页没有左栏索引");
  assert.ok(!page.includes("<aside class=\"tide-sidebar\">"), "文章页没有侧栏");
  assert.ok(!page.includes(a3.title), "不相干的那篇的标题不该出现在文章页里");
});

test("the article page still links back to the index", () => {
  // 没有左栏了，读者得有个地方回去找别的文章。
  assert.ok(page.includes('href="/article/"'), "文章页有回列表页的链接");
});

test("the index page keeps the full index", () => {
  // 目录搬到列表页，不是删掉了。
  const list = renderListPage([a1, a2]);
  assert.ok(list.includes("tide-nav-index"), "列表页有索引");
  assert.ok(list.includes("addyosmani-2"), "列表页列出了每一篇");
});

// ---- 单栏形制 ----

test("the article page is a single column", () => {
  // 没有左栏，两栏网格就没意义了 —— 正文占满。
  assert.ok(!page.includes("<aside class=\"tide-sidebar\">"), "文章页没有侧栏");
  assert.ok(!page.includes("tide-divider"), "文章页没有分隔条");
  assert.ok(page.includes("tide-article-layout"), "文章页用单栏布局");
});

// ---- 目录得还在，得有个地方跳过去 ----

test("the article page has a way to reach the other articles", () => {
  // 左栏拆了，读者得有个地方跳去别的文章 —— 顶栏上那个「目录」按钮。
  assert.ok(page.includes("tide-drawer-btn"), "顶栏上有目录按钮");
  assert.ok(page.includes('aria-controls="tide-drawer"'), "按钮指向那个抽屉");
});

test("the article page carries its own slug", () => {
  // 阅读脚本靠它认出「现在读的是哪一篇」，抽屉靠它标出当前那一条。
  // 以前是从左栏里那条高亮的链接取的 —— 左栏拆了就没了。
  const bodyTag = page.match(/<body[^>]*>/)[0];
  assert.ok(/data-slug="addyosmani-1"/.test(bodyTag), "slug 写在 body 上");
});

test("the drawer fetches the index instead of carrying it inline", () => {
  // 抽屉按需去取 /article/nav.json —— 文章页的体积与文章总数无关。
  assert.ok(page.includes('id="tide-drawer"'), "抽屉在页面里");
  assert.ok(page.includes("/article/nav.json"), "抽屉知道去哪儿取索引");
  assert.ok(!page.includes(a3.title), "别的那篇的标题没内联进来");
});

test("the article page does not carry the list page's rearranging script", () => {
  // 那个脚本是给左栏用的（作者 / 来源 / 时间 / 标题 四种排列）。
  // 文章页没有左栏 —— 带着它只是白占每页 2 KB gzip。
  assert.ok(!page.includes("tide-list-arrange"), "文章页没有重排脚本");
  assert.ok(!page.includes("tideListPane"), "文章页没有就地打开脚本");
  assert.ok(!page.includes("tideListDivider"), "文章页没有分隔条脚本");
});

test("the index the drawer fetches lists every article", () => {
  // 索引是一份独立文件，全站共用一份 —— 它得列全。
  const idx = JSON.parse(buildNavIndex([a1, a2]));
  assert.equal(idx.total, 2, "总数写出来");
  const slugs = idx.groups.flatMap((g) => g.items.map((i) => i.slug));
  assert.deepEqual(slugs.sort(), ["addyosmani-1", "addyosmani-2"]);
});

test("the index links to each article by an absolute path", () => {
  // 抽屉在 /article/<slug>/ 里 —— 相对路径在少一层目录的站点上会解析到
  // 站点根下面去，点下去是 404。
  const idx = JSON.parse(buildNavIndex([a1, a2]));
  const item = idx.groups[0].items[0];
  assert.equal(item.href, "/article/" + item.slug + "/");
});

// ---- 上一篇/下一篇不能跟着消失 ----

test("the article page knows its own neighbours", () => {
  // 原来「上一篇/下一篇」是从左栏 DOM 里找前后邻居 —— 左栏没了就没了。
  // 现在改成构建期算好，直接写进页面。
  assert.ok(page.includes("tide-article-next"), "文章页有上一篇/下一篇");
  assert.ok(page.includes("Verification"), "上一篇的标题写在页面里");
  assert.ok(page.includes("/article/addyosmani-2/"), "上一篇的链接写在页面里");
});

test("the neighbours are built in, not looked up in the sidebar", () => {
  // 脚本不该再从左栏里找邻居。
  assert.ok(!READING_SCRIPT.includes("paintNeighbours"), "脚本不再自己算邻居");
  assert.ok(!/links\[i - 1\]/.test(READING_SCRIPT), "脚本不再按链接顺序找邻居");
});

test("an article with no neighbours gets no neighbour bar", () => {
  // 只有一篇的时候没有上一篇也没有下一篇 —— 不该渲染一个空的条。
  const solo = renderArticlePage({
    html: baseHtml,
    meta: { ...a1, url: "https://blog.hao123456.cn/article/addyosmani-1/" },
    toc: [],
    neighbours: neighboursOf([a1], a1.slug),
  });
  assert.ok(!solo.includes("tide-article-next"), "没有邻居就没有那条");
});

test("the neighbours follow the order of the feed", () => {
  // 时间序（新→旧）—— 跟 feed.xml、sitemap.xml 一个顺序。
  // a2 更新，它是 a1 的「上一篇」。
  assert.equal(neighbours.prev.slug, "addyosmani-2");
  assert.equal(neighbours.next, null);
});

// ---- 继续读 ----

test("the continue-reading line survives without a sidebar", () => {
  // 「继续读」原来插在左栏顶部。左栏没了，它得换个地方 —— 或者没了。
  // 文章页没有左栏可插，所以文章页没有它；列表页还有。
  //
  // 盯的是**标记** —— 脚本里还留着 tide-continue 这个词（那是给列表页用的）。
  assert.ok(!page.includes('id="tide-continue"'), "文章页没有继续读那条");
  assert.ok(!page.includes("tide-continue-link\""), "文章页没有那条链接");
  assert.ok(READING_SCRIPT.includes("tide-read"), "位置还是记着");
  const list = renderListPage([a1, a2]);
  assert.ok(list.includes('id="tide-nav-index"'), "列表页的左栏还在，继续读有地方插");
});
