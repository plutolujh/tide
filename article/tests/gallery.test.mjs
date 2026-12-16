// 文章展览样式 —— 默认样式（两栏列表）与块状样式（卡片墙）。
//
// 两种样式是同一份内容的两副皮：文章节点不重建，只换摆放方式。
// 排列方式（作者 / 来源 / 时间 / 标题）也一样 —— 节点挪位置，不重新取数。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderListPage } from "../tools/lib/list.mjs";
import { ARRANGEMENTS, arrangeArticles } from "../tools/lib/index.mjs";
import { cardHtml, galleryHtml } from "../tools/lib/gallery.mjs";
import { groupBySite } from "../tools/lib/group.mjs";

const css = () => readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");

const a1 = { slug: "addyosmani-1", author: "Addy Osmani", authorUrl: "https://x.com/addyosmani", title: "How to ship", url: "/article/addyosmani-1/", published: "2026-01-01T00:00:00+08:00", excerpt: "一篇讲怎么把东西发出去的文章。", readingMinutes: 5, source: "X", cover: "imgs/img-0.jpg" };
const a2 = { slug: "addyosmani-2", author: "Addy Osmani", authorUrl: "https://x.com/addyosmani", title: "Verification", url: "/article/addyosmani-2/", published: "2026-02-01T00:00:00+08:00", excerpt: "第二篇。", readingMinutes: 9, source: "X" };
const b1 = { slug: "rolandw-1", author: "Roland.W", authorUrl: "https://x.com/rwayne", title: "FDE 教材", url: "/article/rolandw-1/", published: "2026-03-01T00:00:00+08:00", excerpt: "第三篇。", readingMinutes: 12, source: "X" };
const c1 = { slug: "claude-1", author: "Anthropic", authorUrl: null, title: "Claude 的三件事", url: "/article/claude-1/", published: "2026-04-01T00:00:00+08:00", excerpt: "第四篇。", readingMinutes: 3, source: "Claude", sourceUrl: "https://claude.com/blog/x" };

const all = [a1, a2, b1, c1];

// ---- 控制条 ----

test("the control bar offers the two styles", () => {
  const h = renderListPage(all);
  assert.ok(h.includes('id="tide-list-controls"'), "控制条在页面上");
  assert.ok(h.includes('data-style="default"'), "默认样式");
  assert.ok(h.includes('data-style="gallery"'), "块状样式");
  assert.ok(h.includes("默认样式"), "按钮上写着「默认样式」");
  assert.ok(h.includes("块状样式"), "按钮上写着「块状样式」");
});

test("the default style is the one that shows first", () => {
  const h = renderListPage(all);
  assert.ok(
    /data-style="default"[^>]*aria-pressed="true"/.test(h),
    "默认样式是按下的那个"
  );
  assert.ok(/data-style="gallery"[^>]*aria-pressed="false"/.test(h), "块状样式没按下");
});

test("the control bar offers the four arrangements", () => {
  const h = renderListPage(all);
  for (const a of ARRANGEMENTS) {
    assert.ok(h.includes(`data-arrange="${a.id}"`), `有「${a.label}」这个排列`);
  }
  assert.deepEqual(
    ARRANGEMENTS.map((a) => a.id),
    ["author", "site", "date", "title"],
    "四种排列就是这四种"
  );
});

test("the chosen style and arrangement are remembered", () => {
  const h = renderListPage(all);
  assert.ok(h.includes("tide-list-style"), "样式记在本地");
  assert.ok(h.includes("tide-list-arrange"), "排列记在本地");
  assert.ok(h.includes("localStorage"), "真的存了");
});

test("the search box lives in the control bar", () => {
  const h = renderListPage(all);
  assert.ok(h.includes('id="tide-list-search"'), "搜索框在控制条上");
});

// ---- 卡片 ----

test("one card per article", () => {
  const h = renderListPage(all);
  const cards = h.match(/class="tide-card"/g) || [];
  assert.equal(cards.length, all.length, "每篇文章一块");
});

test("a card carries the cover, the title, the excerpt and the meta line", () => {
  const c = cardHtml(a1, "Addy Osmani", "addyosmani");
  assert.ok(c.includes("imgs/img-0.jpg".replace("imgs/", "addyosmani-1/imgs/")), "封面图指向文章自己的目录");
  assert.ok(c.includes("How to ship"), "标题在");
  assert.ok(c.includes("一篇讲怎么把东西发出去的文章。"), "摘要在");
  assert.ok(c.includes("Addy Osmani"), "作者在");
  assert.ok(c.includes("2026.01.01"), "日期在");
  assert.ok(c.includes("5 分钟"), "时长在");
});

test("the meta line also says how long the article is", () => {
  const c = cardHtml({ ...a1, words: 18113 }, "Addy Osmani", "addyosmani");
  assert.ok(c.includes("18,113 字"), "字数在");
});

test("a card without a cover leaves the image out but keeps the text", () => {
  const c = cardHtml(a2, "Addy Osmani", "addyosmani");
  assert.ok(!c.includes("<img"), "没有封面就没有图");
  assert.ok(c.includes("Verification"), "标题还在");
});

test("a card links to the article's own page", () => {
  const c = cardHtml(a1, "Addy Osmani", "addyosmani");
  assert.ok(c.includes('href="addyosmani-1/"'), "点卡片进文章页");
});

test("a card carries the sort keys the regrouping script needs", () => {
  const c = cardHtml(a1, "Addy Osmani", "addyosmani");
  assert.ok(c.includes('data-slug="addyosmani-1"'), "slug");
  assert.ok(c.includes('data-title="How to ship"'), "标题");
  assert.ok(c.includes('data-handle="addyosmani"'), "分组键");
  assert.ok(c.includes('data-author="Addy Osmani"'), "作者");
  assert.ok(c.includes('data-site="X"'), "来源");
  assert.ok(c.includes('data-date="2026-01-01T00:00:00+08:00"'), "日期");
});

// ---- 排列 ----

test("arranging by author groups the articles under their author", () => {
  const g = arrangeArticles(all, "author");
  const addy = g.find((x) => x.name === "Addy Osmani");
  assert.ok(addy, "有 Addy Osmani 这一组");
  assert.equal(addy.items.length, 2);
  assert.equal(addy.items[0].slug, "addyosmani-2", "组内新的在前");
});

test("arranging by source groups the articles under the site they came from", () => {
  const g = arrangeArticles(all, "site");
  assert.equal(g.length, 2, "两个来源两组");
  const x = g.find((s) => s.name === "X");
  assert.equal(x.items.length, 3, "X 的三篇");
  const claude = g.find((s) => s.name === "Claude");
  assert.equal(claude.items.length, 1, "Claude 的一篇");
});

test("grouping by source keeps a site together even when the authors differ", () => {
  const g = groupBySite([
    { slug: "a", author: "A", source: "Claude" },
    { slug: "b", author: "B", source: "Claude" },
  ]);
  assert.equal(g.length, 1);
  assert.equal(g[0].items.length, 2);
});

test("arranging by date puts the newest first", () => {
  const g = arrangeArticles(all, "date");
  assert.equal(g.length, 1, "不分组");
  assert.deepEqual(
    g[0].items.map((m) => m.slug),
    ["claude-1", "rolandw-1", "addyosmani-2", "addyosmani-1"]
  );
});

test("arranging by title sorts the titles", () => {
  const g = arrangeArticles(all, "title");
  assert.equal(g.length, 1, "不分组");
  assert.deepEqual(
    g[0].items.map((m) => m.title),
    ["Claude 的三件事", "FDE 教材", "How to ship", "Verification"]
  );
});

test("an unknown arrangement is an error, not a silent empty list", () => {
  assert.throws(() => arrangeArticles(all, "nope"), /不认识的排列方式/);
});

// ---- 页面 ----

test("the gallery is on the page but hidden until the reader asks for it", () => {
  const h = renderListPage(all);
  assert.ok(h.includes('id="tide-gallery"'), "卡片墙在页面上");
  assert.ok(/<section class="tide-gallery" id="tide-gallery" hidden>/.test(h), "默认藏着");
  assert.ok(h.includes('id="tide-default-layout"'), "默认样式那一套也在");
});

test("the gallery groups carry a title and a count", () => {
  const h = renderListPage(all);
  assert.ok(h.includes('class="tide-gallery-group-title"'), "组有标题");
  assert.ok(/tide-gallery-group-count">2</.test(h), "组带篇数");
});

test("the page script can regroup and restyle", () => {
  const h = renderListPage(all);
  assert.ok(h.includes("rebuildGallery"), "脚本会重排卡片墙");
  assert.ok(h.includes("rebuildNav"), "脚本会重排左栏");
  assert.ok(h.includes("applyStyle"), "脚本会换样式");
  assert.ok(h.includes("data-handle"), "脚本按分组键归堆");
  assert.ok(h.includes("data-site"), "脚本按来源归堆");
});

test("the stylesheet has a card grid that reflows on narrow screens", () => {
  const c = css();
  assert.ok(c.includes(".tide-gallery-cards"), "网格有名字");
  assert.ok(c.includes("grid-template-columns: repeat(auto-fill, minmax(300px, 1fr))"), "列宽自适应");
  assert.ok(/\.tide-gallery-cards \{ grid-template-columns: 1fr; \}/.test(c), "窄屏一列");
});
