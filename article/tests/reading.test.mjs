// 阅读体验 —— 进度条、位置记忆、接着读、后退键。
//
// 正文在右栏里自己滚，浏览器的滚动条一动不动 —— 这几件事都是补这个。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderListPage } from "../tools/lib/list.mjs";
import { renderArticlePage } from "../tools/lib/render.mjs";
import { PANE_SCRIPT } from "../tools/lib/pane.mjs";
import { READING_SCRIPT } from "../tools/lib/reading.mjs";

const css = () => readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");

const a1 = { slug: "addyosmani-1", author: "Addy Osmani", authorUrl: "https://x.com/addyosmani", title: "How to ship", url: "/article/addyosmani-1/", published: "2026-01-01T00:00:00+08:00", excerpt: "e", readingMinutes: 5, source: "X" };
const a2 = { slug: "addyosmani-2", author: "Addy Osmani", authorUrl: "https://x.com/addyosmani", title: "Verification", url: "/article/addyosmani-2/", published: "2026-02-01T00:00:00+08:00", excerpt: "e", readingMinutes: 9, source: "X" };

const baseHtml = `<html><head><title>x</title></head><body><section class="container"><h1>T</h1><p>正文</p></section></body></html>`;
const meta = { slug: "addyosmani-1", title: "How to ship", url: "https://blog.hao123456.cn/article/addyosmani-1/", author: "Addy Osmani", authorUrl: "https://x.com/addyosmani", published: "2026-01-01T00:00:00+08:00", excerpt: "e", readingMinutes: 5 };

// ---- 进度条 ----

test("the reading script goes on both the index page and the article page", () => {
  const list = renderListPage([a1, a2]);
  assert.ok(list.includes("tide-progress"), "列表页有阅读脚本");
  const art = renderArticlePage({ html: baseHtml, meta, toc: [] });
  assert.ok(art.includes("tide-progress"), "文章页有阅读脚本");
});

test("the progress bar lives inside the scrolling pane", () => {
  assert.ok(READING_SCRIPT.includes("getElementById('tide-pane')"), "脚本找的是右栏");
  assert.ok(READING_SCRIPT.includes("pane.insertBefore(bar, pane.firstChild)"), "进度条插在右栏最前");
});

test("the progress bar is a thin line at the top of the pane", () => {
  const c = css();
  assert.ok(c.includes(".tide-progress {"), "进度条有样式");
  assert.ok(/\.tide-progress \{[^}]*position: sticky/.test(c), "宽屏钉在右栏上沿");
  assert.ok(/\.tide-progress \{[^}]*height: 2px/.test(c), "两像素的细线");
  assert.ok(/@media \(max-width: 1099px\)[\s\S]*?\.tide-progress \{[\s\S]*?position: fixed/.test(c), "窄屏钉在视口顶上");
});

// ---- 位置 ----

test("the reading position is kept in local storage", () => {
  assert.ok(READING_SCRIPT.includes("localStorage"), "存本地");
  assert.ok(READING_SCRIPT.includes("'tide-read'"), "有确定的键名");
});

test("the position is a percentage, not a pixel offset", () => {
  // 存像素的话，换个屏幕宽度就找不回来了。
  assert.ok(READING_SCRIPT.includes("Math.round(p * 100)"), "存的是百分比");
  assert.ok(READING_SCRIPT.includes("rec.p / 100"), "恢复时换算回比例");
});

test("an article that was read to the end is remembered as finished", () => {
  assert.ok(READING_SCRIPT.includes("done: 1"), "读完的记下来");
  assert.ok(READING_SCRIPT.includes("p >= 0.97"), "读到 97% 就算完");
});

test("the sidebar says how far you got", () => {
  assert.ok(READING_SCRIPT.includes("data-read"), "链接上写进度");
  assert.ok(css().includes("a[data-read]::after"), "样式把百分比显示出来");
});

// ---- 接着读 ----

test("the sidebar offers the article you were last reading", () => {
  assert.ok(READING_SCRIPT.includes("tide-continue"), "有「继续读」");
  assert.ok(READING_SCRIPT.includes("继续读"), "上面写着「继续读」");
});

test("the article ends with a way to carry on to the next one", () => {
  // 上下篇现在是构建期算好写进页面里的 —— 脚本不管它。
  const art = renderArticlePage({
    html: baseHtml,
    meta,
    toc: [],
    neighbours: { prev: { slug: "older", title: "更旧的一篇", href: "/article/older/" }, next: null },
  });
  assert.ok(art.includes("tide-article-next"), "文末有上下篇");
  assert.ok(art.includes("上一篇"), "上一篇");
  assert.ok(art.includes("更旧的一篇"), "上一篇的标题写在页面里");
});

test("the next article is decided at build time, not in the browser", () => {
  // 文章页没有左栏了 —— 以前上下篇是从左栏链接的顺序里找的。
  // 现在构建期定下来（lib/nav.mjs 的 neighboursOf），脚本不再自己找。
  assert.ok(!/links\[i - 1\]/.test(READING_SCRIPT), "脚本不再按链接顺序找邻居");
  assert.ok(!READING_SCRIPT.includes("paintNeighbours"), "没有自己画上下篇那段");
});

test("the continue link is not mistaken for an article in the index", () => {
  // 「继续读」链的也是一篇文章，但它不是索引里的条目 —— 混进去的话，
  // 高亮、上下篇、后退键都会找错那一条。
  assert.ok(READING_SCRIPT.includes("a[data-slug]:not(.tide-continue-link)"), "脚本排除它");
  assert.ok(PANE_SCRIPT.includes("a:not(.tide-continue-link)"), "右栏脚本也排除它");
});

test("the continue bar can be dismissed", () => {
  assert.ok(READING_SCRIPT.includes("tide-continue-close"), "有个收起按钮");
  assert.ok(READING_SCRIPT.includes("'aria-label', '收起这条'"), "按钮有名字");
  assert.ok(css().includes(".tide-continue-close"), "按钮有样式");
});

test("dismissing the continue bar keeps the reading position", () => {
  // 只是收起这一条 —— 位置还留着，左栏那篇文章后面仍写着百分比。
  // 删位置的是「回到顶部」那条路（读者主动从头再读），
  // 收起的按钮只写 hide 标记，不碰位置。
  assert.ok(READING_SCRIPT.includes("rec.hide = 1"), "记一个收起的标记");
  assert.ok(!/rec\.hide = 1;[\s\S]{0,120}delete store/.test(READING_SCRIPT), "收起不删位置");
  assert.ok(READING_SCRIPT.includes("rec.done || rec.hide"), "收起的、不再提");
});

test("a dismissed article stays dismissed after being read again", () => {
  assert.ok(READING_SCRIPT.includes("wasHidden"), "再读一段也不把它放回来");
  assert.ok(READING_SCRIPT.includes("store[slug].hide = 1"), "标记跟着走");
});

// ---- 后退键 ----

test("opening an article leaves a history entry to go back to", () => {
  assert.ok(PANE_SCRIPT.includes("history.pushState"), "用 pushState 留一条历史");
  assert.ok(!PANE_SCRIPT.includes("history.replaceState"), "不再用 replaceState 抹掉历史");
  assert.ok(PANE_SCRIPT.includes("popstate"), "听着后退键");
});

test("going back restores the article that was open", () => {
  assert.ok(PANE_SCRIPT.includes("initialPaneHtml"), "初始右栏留了快照");
  assert.ok(PANE_SCRIPT.includes("tide:shown"), "恢复完通知阅读脚本");
});

// ---- 事件 ----

test("the pane tells the reading script when an article is on screen", () => {
  assert.ok(PANE_SCRIPT.includes("tide:leaving"), "换之前说一声");
  assert.ok(PANE_SCRIPT.includes("tide:shown"), "换之后说一声");
  assert.ok(READING_SCRIPT.includes("tide:leaving"), "脚本在听");
  assert.ok(READING_SCRIPT.includes("tide:shown"), "脚本在听");
});

test("the position of the article being left is saved before the switch", () => {
  // 点开下一篇之前，左栏的高亮已经换成新文章了 —— 存位置得用开着的那篇。
  assert.ok(READING_SCRIPT.includes("shownSlug"), "记住开着的是哪一篇");
  assert.ok(READING_SCRIPT.includes("savePosition(shownSlug)"), "存的是开着的那篇");
});

// ---- 回到顶部 ----

test("there is a way back to the top while reading", () => {
  // 读到一半想回顶 —— 得有个一直能按的东西，不是滚到底才有。
  assert.ok(READING_SCRIPT.includes("tide-top-btn"), "有回顶按钮");
  assert.ok(READING_SCRIPT.includes("'aria-label', '回到顶部'"), "按钮有名字");
  assert.ok(css().includes(".tide-top-btn"), "按钮有样式");
});

test("the back-to-top button is on both the index page and the article page", () => {
  const list = renderListPage([a1, a2]);
  assert.ok(list.includes("tide-top-btn"), "列表页有");
  const art = renderArticlePage({ html: baseHtml, meta, toc: [] });
  assert.ok(art.includes("tide-top-btn"), "文章页有");
});

test("the button is hidden until the reader has scrolled in", () => {
  // 一进页面就杵着一个按钮没有意义。
  assert.ok(READING_SCRIPT.includes("progress() > 0.1"), "滚过一点才出现");
  assert.ok(css().includes(".tide-top-btn.is-on"), "出现时有个状态");
  assert.ok(/\.tide-top-btn \{[^}]*opacity: 0/.test(css()), "默认是藏着的");
});

test("the button scrolls the container the reader is actually scrolling", () => {
  // 宽屏正文在右栏里滚、窄屏整页滚 —— 回顶得滚对的那个。
  assert.ok(READING_SCRIPT.includes("var el = scroller()"), "先分清滚的是谁");
  assert.ok(READING_SCRIPT.includes("el.scrollTo({ top: 0"), "滚那个容器到顶");
  assert.ok(READING_SCRIPT.includes("window.scrollTo({ top: 0"), "整页时滚整页");
});

test("going back to the top clears the reading position of that article", () => {
  // 主动回顶是「从头再读一遍」的意思 —— 不清的话，一刷新又被拽回原处。
  assert.ok(READING_SCRIPT.includes("delete store[slug]"), "删掉这篇的位置");
  assert.ok(READING_SCRIPT.includes("clearPosition(shownSlug || currentSlug())"), "删的是开着的那篇");
});

test("the position is not saved while scrolling back to the top", () => {
  // 回顶的滚动过程一路触发 scroll 事件 —— 存下来的会是「滚到一半」的位置。
  assert.ok(READING_SCRIPT.includes("if (!settling && !clearing) scheduleSave()"), "回顶时不存");
  assert.ok(READING_SCRIPT.includes("clearing = true"), "按下去就开始拦");
});

test("the button follows the text column instead of the window edge", () => {
  // 宽屏布局是居中的，视口右缘不是正文 —— 按视口定位会把按钮甩到站点外面。
  assert.ok(READING_SCRIPT.includes("getBoundingClientRect()"), "量正文列");
  assert.ok(READING_SCRIPT.includes("topBtn.style.right"), "按量出来的右缘摆");
});

test("the reader's motion preference is respected", () => {
  assert.ok(READING_SCRIPT.includes("prefers-reduced-motion"), "问一句读者要不要动效");
  assert.ok(css().includes("prefers-reduced-motion"), "样式里也照顾到了");
});
