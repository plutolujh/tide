// 左栏导航的管理能力：搜索框、篇数统计、作者分组可折叠。
//
// 左栏就是全部文章（23 篇、13 个作者组），而且只会越来越长。
// 三件事各管一段：搜索框管「找得到」，统计管「有多少」，折叠管「能收起」。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderListPage } from "../tools/lib/list.mjs";
import { renderArticlePage } from "../tools/lib/render.mjs";
import { dangerousIn } from "../tools/lib/sanitize.mjs";

const css = () => readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");

const a1 = { slug: "addyosmani-1", author: "Addy Osmani", authorUrl: "https://x.com/addyosmani", title: "How to ship", url: "/article/addyosmani-1/", published: "2026-01-01T00:00:00+08:00", excerpt: "e", readingMinutes: 5 };
const a2 = { slug: "addyosmani-2", author: "Addy Osmani", authorUrl: "https://x.com/addyosmani", title: "Verification", url: "/article/addyosmani-2/", published: "2026-02-01T00:00:00+08:00", excerpt: "e", readingMinutes: 5 };
const b1 = { slug: "rolandw-1", author: "Roland.W", authorUrl: "https://x.com/rwayne", title: "FDE 教材", url: "/article/rolandw-1/", published: "2026-03-01T00:00:00+08:00", excerpt: "e", readingMinutes: 5 };

const baseHtml = `<html><head><title>x</title></head><body><section class="container"><h1>T</h1><p>正文</p></section></body></html>`;
const meta = { slug: "addyosmani-1", title: "How to ship", url: "https://blog.hao123456.cn/article/addyosmani-1/", author: "Addy Osmani", authorUrl: "https://x.com/addyosmani", published: "2026-01-01T00:00:00+08:00", excerpt: "e", readingMinutes: 5 };

test("the list page's search box sits in the control bar, not the sidebar", () => {
  // 块状样式下左栏根本不在屏幕上 —— 搜索框跟着样式、排列一起放在控制条上。
  const h = renderListPage([a1, a2, b1]);
  assert.ok(h.includes('type="search"'), "页面上有搜索框");
  assert.ok(h.includes('id="tide-list-search"'), "搜索框在控制条上，有 id");
  assert.ok(h.includes('aria-label="搜索文章标题或作者"'), "搜索框有可读的名字");
  assert.ok(!h.includes('id="tide-nav-search"'), "列表页的左栏不再有搜索框");
});

test("the article page keeps its own search box in the sidebar", () => {
  const h = renderArticlePage({
    html: baseHtml,
    meta,
    toc: [],
    groups: [{ handle: "addyosmani", name: "Addy Osmani", items: [{ slug: meta.slug, title: meta.title, href: "addyosmani-1/" }] }],
  });
  assert.ok(h.includes('id="tide-nav-search"'), "文章页左栏有搜索框");
});

test("the nav says how many articles and authors there are", () => {
  const h = renderListPage([a1, a2, b1]);
  assert.ok(h.includes("3 篇文章"), "总数写出来");
  assert.ok(h.includes("2 位作者"), "作者数写出来");
});

test("author groups are collapsible", () => {
  const h = renderListPage([a1, a2, b1]);
  assert.ok(h.includes('<details class="tide-nav-group"'), "分组是 details");
  assert.ok(h.includes('<summary class="tide-sidebar-group-title">Addy Osmani'), "组标题是 summary");
  assert.ok(h.includes('data-author="Addy Osmani"'), "组带着作者名 —— 搜索作者名时要靠它");
});

test("each group summary says how many articles it holds", () => {
  const h = renderListPage([a1, a2, b1]);
  assert.ok(/tide-group-count">2</.test(h), "Addy 有 2 篇");
  assert.ok(/tide-group-count">1</.test(h), "Roland.W 有 1 篇");
});

test("the search filters on title and on author", () => {
  const h = renderListPage([a1, a2, b1]);
  assert.ok(h.includes("data-tide-search"), "脚本认得搜索框");
  assert.ok(h.includes("data-author"), "脚本按作者名匹配");
  assert.ok(/textContent/.test(h) && /toLowerCase\(\)/.test(h), "标题比对要大小写不敏感");
  assert.ok(/a\.hidden\s*=/.test(h), "不匹配的条目要藏起来");
  assert.ok(/g\.hidden\s*=/.test(h), "整组没有命中就藏整组");
});

test("a group with a match opens itself, so the hit is visible", () => {
  const h = renderListPage([a1, a2, b1]);
  assert.ok(/g\.open\s*=\s*true/.test(h), "命中的组要展开");
});

test("the search says so when nothing matches", () => {
  const h = renderListPage([a1]);
  assert.ok(h.includes('id="tide-nav-empty"'), "空结果提示在页面里");
  assert.ok(h.includes("没有匹配"), "提示有字");
});

test("the collapsed state is remembered across pages", () => {
  const h = renderListPage([a1, a2, b1]);
  assert.ok(h.includes("localStorage"), "折叠状态存在本地");
  assert.ok(h.includes("tide-nav-collapsed"), "有确定的键名");
});

test("the article page's sidebar has the same search box and count", () => {
  const h = renderArticlePage({ html: baseHtml, meta, groups: [{ handle: "addyosmani", name: "Addy Osmani", items: [{ slug: "addyosmani-1", title: "How to ship", href: "../addyosmani-1/" }] }] });
  assert.ok(h.includes('id="tide-nav-search"'), "文章页左栏也有搜索框");
  assert.ok(h.includes("1 篇文章"), "文章页左栏也报总数");
});

test("the article page opens the group the current article is in", () => {
  const h = renderArticlePage({ html: baseHtml, meta, groups: [{ handle: "addyosmani", name: "Addy Osmani", items: [{ slug: "addyosmani-1", title: "How to ship", href: "../addyosmani-1/" }] }] });
  assert.ok(h.includes('data-current="1"'), "当前文章所在的组要标出来");
});

test("a filtered-out link really disappears (the nav's display:block would beat [hidden])", () => {
  const c = css();
  // .tide-sidebar-nav a 的 display:block 权重高过 UA 的 [hidden]{display:none} ——
  // 不专门写一条隐藏规则，被筛掉的条目照样显示。
  assert.ok(/\.tide-sidebar-nav a\[hidden\]\s*\{[^}]*display:\s*none/.test(c), "隐藏规则要压过 display:block");
  assert.ok(/\.tide-nav-group\[hidden\]\s*\{[^}]*display:\s*none/.test(c), "整组也要能藏");
});

test("the group summary carries its own marker (details' default triangle is killed by display:block)", () => {
  const c = css();
  assert.ok(/\.tide-nav-group > summary::before\s*\{[^}]*content:\s*"▸"/.test(c), "折叠时是 ▸");
  assert.ok(/\.tide-nav-group\[open\] > summary::before\s*\{[^}]*content:\s*"▾"/.test(c), "展开时是 ▾");
  assert.ok(/\.tide-nav-group > summary\s*\{[^}]*list-style:\s*none/.test(c), "默认三角要去掉");
});

test("the search box sticks to the top of the scrolling column", () => {
  const c = css();
  assert.ok(/\.tide-nav-tools\s*\{[^}]*position:\s*sticky/.test(c), "滚动时搜索框要留在眼前");
  assert.ok(/\.tide-nav-tools\s*\{[^}]*background/.test(c), "粘住的块要有底色（不然字叠字）");
});

test("the search box takes the full width of the column", () => {
  const c = css();
  assert.ok(/\.tide-nav-search\s*\{[^}]*width:\s*100%/.test(c), "占满左栏");
  assert.ok(/\.tide-nav-search\s*\{[^}]*box-sizing:\s*border-box/.test(c), "别被 padding 撑破");
});

test("an input in the content can still not execute anything", () => {
  // 为了让我们自己的搜索框过闸，input 进了白名单 —— 但它必须依然无害：
  // 事件属性和 javascript: 协议各有各的闸。
  assert.deepEqual(dangerousIn('<input type="text" placeholder="x">'), [], "普通输入框无害");
  assert.ok(dangerousIn('<input onfocus="alert(1)">').length, "事件属性要拦");
  assert.ok(dangerousIn('<input type="image" src="javascript:alert(1)">').length, "javascript: 要拦");
});

test("a group's links stay one per row, not inline flow", () => {
  const c = css();
  // 链接从 nav 的 flex 子项挪进了 <details>，退回 inline 流 ——
  // 两个短标题就会并排，hover 底色也只包住文字。组本身要是 flex 列。
  assert.ok(/\.tide-nav-group\s*\{[^}]*display:\s*flex/.test(c), "组是竖排的 flex 列");
  assert.ok(/\.tide-nav-group\s*\{[^}]*flex-direction:\s*column/.test(c), "竖着排");
  // 光给 <details> 加 flex 不够：Chrome 把非 summary 的子元素包进了
  // ::details-content，链接不在 details 的 flex 排布里，得直接点名。
  assert.ok(/\.tide-nav-group a\s*\{[^}]*display:\s*block/.test(c), "链接要自己撑满整行");
});

test("the group keeps the old spacing between its links", () => {
  const c = css();
  // 加搜索之前，链接是 nav 的 flex 子项，彼此之间有 2px 的 gap。
  // 现在它们在 <details> 的块流里，得自己补上这个间距，
  // 否则整栏比原来紧 2px。
  assert.ok(/\.tide-nav-group a[^{]*\{[^}]*margin-bottom:\s*2px/.test(c), "链接之间还是 2px");
});

test("a collapsed group really hides its links", () => {
  const c = css();
  // 不能只靠浏览器自己的 details 行为：窄屏那条 .tide-sidebar-nav a { display: block }
  // 是作者规则，权重高过浏览器的 display:none —— 收起组时链接会漏出来。
  assert.ok(/\.tide-nav-group:not\(\[open\]\) > a\s*\{[^}]*display:\s*none/.test(c), "收起的组要自己藏链接");
});

test("only the first group loses its top padding", () => {
  const c = css();
  // :first-child 以前挑的是「nav 里的第一个标题」；现在每个 summary 都是
  // 自己 <details> 的第一个子元素 —— 那样每一组都没了组间那 14px 的分隔。
  assert.ok(!/\.tide-sidebar-group-title:first-child/.test(c), "不能再用 :first-child 挑第一组");
  assert.ok(/\.tide-nav-group:first-of-type > \.tide-sidebar-group-title/.test(c), "只让第一组免掉顶部留白");
});

test("the collapse marker does not change the title's line height", () => {
  const c = css();
  // 三角是加搜索之后才有的。它要是占了行高，每组标题就高 1px，
  // 整栏的间距和加搜索之前对不上。行高归零，字形照画。
  assert.ok(/\.tide-nav-group > summary::before\s*\{[^}]*line-height:\s*0/.test(c), "三角不占行高");
});
