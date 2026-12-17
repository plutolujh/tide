import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderListPage, renderFeed, renderSitemap, groupByAuthor, unifyAuthorNames } from "../tools/lib/list.mjs";

const a = { slug: "chrishkai-21280197", title: "如何变得自律", url: "https://blog.hao123456.cn/article/chrishkai-21280197/", published: "2026-12-02T14:53:48+08:00", excerpt: "你看看下面这一幕熟不熟悉。", readingMinutes: 7, cover: "imgs/img-0.jpg", author: "Dan Koe", authorUrl: "https://x.com/thedankoe", translator: "Chris (@ChrisHKAI)", translatorUrl: "https://x.com/ChrisHKAI", source: "X", sourceUrl: "u", promo_cut: [] };
const b = { ...a, slug: "old-11111111", title: "旧文章", url: "https://blog.hao123456.cn/article/old-11111111/", published: "2026-05-08T17:56:00+08:00" };

test("the left column is the article page's sidebar nav, same markup", () => {
  const h = renderListPage([a1, a2, a3]);
  // 与文章页侧栏同款 markup：aside.tide-sidebar > nav.tide-sidebar-nav，
  // 组标题 + 文章链接（当前文章高亮由脚本加 aria-current）。
  assert.ok(h.includes('<aside class="tide-sidebar">'), "左栏是文章页侧栏的 aside");
  assert.ok(h.includes('<nav class="tide-sidebar-nav"'), "左栏导航是 tide-sidebar-nav");
  assert.ok(h.includes('<summary class="tide-sidebar-group-title">Dan Koe'), "组标题同文章页（可折叠的 details/summary）");
  assert.ok(!/href="\/article\/thedankoe-1\/"/.test(h), "不出现旧的条目式绝对链接");
  assert.ok(h.includes('href="thedankoe-1/"'), "文章链接是 nav 的直链（aria-current 由脚本运行时加）");
});

test("lists every title in the static html", () => {
  const h = renderListPage([a, b]);
  assert.ok(h.includes("如何变得自律"));
  assert.ok(h.includes("旧文章"));
});

test("links each article by a relative path so the reader stays on their own domain", () => {
  const h = renderListPage([a, b]);
  assert.ok(h.includes('href="chrishkai-21280197/"'), "列表页的文章链接用相对路径");
  assert.ok(!h.includes(`href="${a.url}"`));
});

test("lists newest first", () => {
  const h = renderListPage([a, b]);
  assert.ok(h.indexOf("如何变得自律") < h.indexOf("旧文章"));
});

test("the nav carries the author group titles", () => {
  const h = renderListPage([a]);
  assert.ok(h.includes('<summary class="tide-sidebar-group-title">Dan Koe'), "作者分组标题");
  assert.ok(h.includes("Dan Koe"), "作者名在左栏");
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

test("each article link sits directly under the group title, no heading wrapper", () => {
  const h = renderListPage([a1]);
  assert.ok(h.includes('<a href="thedankoe-1/"'), "文章链接是 nav 的直子节点");
  assert.ok(!h.includes("tide-item-title"), "旧的条目标题结构不再出现");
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

const a1 = { slug: "thedankoe-1", author: "Dan Koe", authorUrl: "https://x.com/thedankoe", title: "T1", url: "/article/thedankoe-1/", published: "2026-01-01T00:00:00+08:00", excerpt: "e", readingMinutes: 5 };
const a2 = { slug: "thedankoe-2", author: "Dan Koe", authorUrl: "https://x.com/thedankoe", title: "T2", url: "/article/thedankoe-2/", published: "2026-02-01T00:00:00+08:00", excerpt: "e", readingMinutes: 5 };
const a3 = { slug: "nolist-3", author: "Someone", authorUrl: null, title: "T3", url: "/article/nolist-3/", published: "2026-03-01T00:00:00+08:00", excerpt: "e", readingMinutes: 5 };

test("groupByAuthor groups by handle and drops articles without authorUrl", () => {
  const g = groupByAuthor([a1, a2, a3]);
  assert.equal(g.length, 1);
  assert.equal(g[0].handle, "thedankoe");
  assert.equal(g[0].name, "Dan Koe");
  assert.equal(g[0].items.length, 2);
});

test("one handle gets one group title, whatever case the author name is written in", () => {
  // 同一个 handle 的文章，作者名可能一种写法（Dan Koe）、另一种写法（DAN KOE）——
  // 那是 X 账号的显示名，不是两个人。组标题要统一，不能一个组挂两个名字，
  // 也不能取决于哪篇文章排在前面。
  const shouty = { ...a1, slug: "thedankoe-0", author: "DAN KOE", authorUrl: "https://x.com/thedankoe", published: "2025-12-01T00:00:00+08:00" };
  const g = groupByAuthor([shouty, a1, a2]);
  assert.equal(g.length, 1, "同一个 handle 只应该有一组");
  assert.equal(g[0].items.length, 3);
  assert.equal(g[0].name, "Dan Koe", `组标题要统一，实际是「${g[0].name}」`);
});

test("group titles and article links sit in one flat nav, groups in handle order", () => {
  const h = renderListPage([a1, a2, a3]);
  assert.ok(!h.includes("tide-author-group"), "旧的分组 section 不再出现（扁平导航）");
  assert.ok(h.includes("Dan Koe"), "作者组标题在导航里");
  assert.ok(h.indexOf("Dan Koe") < h.indexOf("thedankoe-1"), "先组标题后链接");
});

test("the list page is a two-pane layout: list on the left, detail pane on the right", () => {
  const h = renderListPage([a1, a2]);
  assert.ok(h.includes('<div class="tide-layout two-column" id="tide-default-layout">'), "外层两列布局");
  assert.ok(h.includes('<aside class="tide-sidebar">'), "左栏是侧栏");
  assert.ok(h.includes('<nav class="tide-sidebar-nav"'), "左栏是文章页同款导航");
  assert.ok(h.includes('<section class="tide-pane"'), "右栏放详情，初始为空");
  assert.ok(h.includes('id="tide-pane"'));
});

test("the pane opens with a welcome page explaining the section", () => {
  const h = renderListPage([a1, a2]);
  assert.ok(h.includes('class="tide-pane-welcome"'), "右栏初始要有一张说明页");
  assert.ok(h.includes("把 X 上的好文"), "说明页说出这个区是什么");
  assert.ok(h.includes("在左边选一篇文章"), "说明页要告诉读者怎么开始");
});

test("the welcome page is styled with the section's own typography", () => {
  const css = readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");
  assert.ok(/\.tide-pane-lead\s*\{[^}]*line-height:\s*1\.8/.test(css), "说明页正文要有舒展的行距");
  assert.ok(/\.tide-pane-hint\s*\{[^}]*border-top:\s*1px solid/.test(css), "操作提示用分隔线收在底部");
});

test("the list page drops the author group heading rows", () => {
  const h = renderListPage([a1, a2, a3]);
  assert.ok(!h.includes("<h2>@"), "分组标题行不再出现");
  assert.ok(!h.includes("@thedankoe"), "首页不再显示 @handle 行");
});

test("a draggable divider sits between the two panes and the script wires it up", () => {
  const h = renderListPage([a1]);
  assert.ok(h.includes('<div class="tide-divider" id="tide-divider"'), "两栏之间要有分隔条");
  assert.ok(h.includes("tideListDivider"), "分隔条要可拖动");
  assert.ok(h.includes("tide-col-left"), "拖动结果要落回左栏宽度");
});

test("the divider can drag over a wide range, not a narrow one", () => {
  const h = renderListPage([a1]);
  assert.ok(/MIN = 240/.test(h), "左栏至少要能拖到 240px");
  assert.ok(/MAX_RATIO = 0\.7/.test(h), "左栏最多要能拖到容器的 70%");
});

test("the divider line stays hidden until the pointer rests on it", () => {
  const css = readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");
  assert.ok(
    /\.tide-divider::after\s*\{[^}]*opacity:\s*0/.test(css),
    "分隔线默认不显示"
  );
  assert.ok(
    /\.tide-divider:hover::after[\s\S]*?\{[^}]*opacity:\s*1/.test(css),
    "鼠标放上去才显示"
  );
});

test("clicking the divider collapses the left column and clicking again restores it", () => {
  const h = renderListPage([a1]);
  assert.ok(h.includes("layout.classList.toggle('collapsed')"), "点击分隔条切换折叠态");
  assert.ok(/Math\.abs\([^)]*startX[^)]*\)\s*>\s*\d+/.test(h), "要区分点击和拖动（移动超过阈值才算拖）");
});

test("collapsing the layout drops the grid to a single column and keeps the divider as the handle", () => {
  const css = readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");
  assert.ok(
    /\.tide-layout\.two-column\.collapsed\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/.test(css),
    "折叠后单列，正文占满"
  );
  assert.ok(
    /\.tide-layout\.two-column\.collapsed \.tide-sidebar\s*\{[^}]*display:\s*none/.test(css),
    "折叠后左栏隐藏"
  );
  assert.ok(
    /\.tide-layout\.two-column\.collapsed \.tide-divider\s*\{[^}]*left:\s*6px/.test(css),
    "分隔条停在左缘作为翻回手柄（让开正文那一条边）"
  );
});

test("the sidebar stays inside its own column", () => {
  // 左栏是网格项，宽度:auto 时会跟着内容长 —— 一条长标题或一条「继续读」
  // 就能把它撑到 300px，压到右栏正文上。
  const css = readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");
  assert.ok(
    /\.tide-layout\.two-column \.tide-sidebar\s*\{[^}]*width:\s*100%/.test(css),
    "左栏钉在自己那一列上"
  );
  assert.ok(
    /\.tide-layout\.two-column \.tide-sidebar\s*\{[^}]*min-width:\s*0/.test(css),
    "不许再长"
  );
});

test("a title longer than the sidebar wraps instead of stretching it", () => {
  const css = readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");
  assert.ok(
    /\.tide-sidebar-nav a\s*\{[^}]*overflow-wrap:\s*anywhere/.test(css),
    "超长的标题断行"
  );
  assert.ok(
    /\.tide-sidebar-nav a\s*\{[^}]*display:\s*block/.test(css),
    "整条占一行 —— 换行时上下留白才不压到相邻行"
  );
});

test("the divider sits in the gap between the two columns", () => {
  // 压着左栏右缘的话，左栏最右边那一指宽的地方点不着。
  const css = readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");
  assert.ok(
    /\.tide-divider\s*\{[^}]*left:\s*calc\(var\(--tide-col-left,\s*220px\)\s*\+\s*48px\)/.test(css),
    "分隔条落在两栏之间那道缝的正中间"
  );
});

test("the pane script only takes over clicks on wide screens, narrow screens keep plain links", () => {
  const h = renderListPage([a1]);
  assert.ok(h.includes('tideListPane'), "点列表项要就地打开详情");
  assert.ok(h.includes('min-width: 1100px'), "窄屏不劫持，点击仍是普通导航");
});

test("the pane detail shows the article's own outline", () => {
  const h = renderListPage([a1]);
  assert.ok(h.includes('pane-toc'), "右栏详情要带内容大纲");
  assert.ok(h.includes('id="tide-pane-toc"'), "模板里要有大纲浮动面板的位置");
  assert.ok(
    /doc\.getElementById\('tide-pane-toc'\)/.test(h),
    "大纲搬的是文章页自己的那份 —— 点开与刷新一模一样"
  );
});

test("the pane splits into a fixed outline region and its own scrolling body", () => {
  const css = readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");
  assert.ok(
    /\.tide-layout\.two-column \.tide-pane\s*\{[^}]*overflow-y:\s*auto/.test(css),
    "右栏正文区自己滚动"
  );
  const h = renderListPage([a1]);
  assert.ok(h.includes('<section class="tide-pane" id="tide-pane"'), "右栏就位");
  assert.ok(h.includes('id="tide-pane-toc"'), "大纲是独立于右栏的固定面板");
});

test("the outline floats as its own panel on the far right of the page", () => {
  const css = readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");
  assert.ok(
    /\.tide-pane-toc\s*\{[^}]*position:\s*fixed/.test(css),
    "大纲浮动在页面右侧，独立于正文"
  );
  assert.ok(
    !/\.pane-toc\s*\{[^}]*position:\s*sticky/.test(css),
    "大纲不再粘在正文上"
  );
  const h = renderListPage([a1]);
  assert.ok(h.includes('id="tide-pane-toc"'), "模板里要有大纲浮动面板的位置");
  assert.ok(h.includes("tide-pane-toc"), "脚本把大纲装进浮动面板");
});

test("list item titles still escape markup characters after the pane upgrade", () => {
  const tricky = { ...a1, title: "A & B <c> \"d\"" };
  const h = renderListPage([tricky]);
  assert.ok(h.includes("A &amp; B &lt;c&gt;"));
  assert.ok(!h.includes("<c>"));
});

test("the list column shares the article sidebar-nav's look via shared css", () => {
  const css = readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");
  // 形制单一来源：文章页侧栏的 .tide-sidebar-nav a 规则同时服务列表页左栏。
  assert.ok(
    /\.tide-sidebar-nav a\s*\{[^}]*border-left:\s*2px solid transparent/.test(css),
    "链接形制：文章页侧栏同款左边框"
  );
  assert.ok(
    /\.tide-sidebar-nav a\[aria-current="true"\]\s*\{[^}]*font-weight:\s*500/.test(css),
    "当前选中文章要高亮（同文章页侧栏）"
  );
});

test("the sidebar-nav look needs author group titles, shown on wide screens", () => {
  const h = renderListPage([a1, a2]);
  assert.ok(h.includes('<summary class="tide-sidebar-group-title">Dan Koe'), "按作者分组标题");
  const css = readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");
  assert.ok(
    /@media \(min-width: 1100px\)[\s\S]*?\.tide-sidebar-group-title\s*\{[^}]*display:\s*block/.test(css),
    "宽屏分组标题可见"
  );
});

test("narrow screens keep the block items and show the group titles", () => {
  const css = readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");
  // 窄屏是一份竖排的阅读目录：作者分组是这层信息的主要线索，标题保留。
  assert.ok(
    /@media \(max-width: 1099px\)[\s\S]*?\.tide-sidebar-group-title\s*\{[^}]*font-size:\s*11px/.test(css),
    "窄屏保留作者分组标题"
  );
  assert.ok(
    !/@media \(max-width: 1099px\)[\s\S]*?\.tide-sidebar-group-title\s*\{[^}]*display:\s*none/.test(css),
    "窄屏不再把分组标题藏起来"
  );
  const h = renderListPage([a1, a2]);
  assert.ok(h.includes('<a href="thedankoe-1/"'), "条目结构本身保留，窄屏照常显示");
});

test("narrow screens stack the article links one per row", () => {
  const css = readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");
  // 宽屏的 .tide-sidebar-nav 规则都在 min-width:1100px 里，窄屏不生效 ——
  // 链接退回默认 display:inline，于是 11 篇文章横向挤成几行，读起来像乱码。
  const narrow = css.slice(css.indexOf("@media (max-width: 1099px)", css.indexOf("@media (max-width: 1099px)") + 10));
  assert.ok(
    /@media \(max-width: 1099px\)[\s\S]*?\.tide-sidebar-nav\s*\{[^}]*display:\s*flex[^}]*flex-direction:\s*column/.test(css),
    "窄屏的目录要竖排（flex column），不能横着挤"
  );
  assert.ok(
    /@media \(max-width: 1099px\)[\s\S]*?\.tide-sidebar-nav a\s*\{[^}]*display:\s*block/.test(css),
    "窄屏的目录项要独占一行"
  );
  assert.ok(
    /@media \(max-width: 1099px\)[\s\S]*?\.tide-sidebar-nav a\s*\{[^}]*font-size:\s*1[5-9]px/.test(css),
    "窄屏正文要放大到 15px 以上（桌面侧栏是 14px 的导航字号）"
  );
  assert.ok(narrow.length > 0, "窄屏样式块存在");
});

test("narrow screens keep the list page's left column visible", () => {
  const css = readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");
  // 列表页的 aside 就是全部文章链接 —— 窄屏也得留着（手机上是主要入口）。
  //
  // 文章页现在**根本没有** aside（左栏索引拆了）—— 所以那条
  // 「窄屏藏掉桌面侧栏」的规则跟着一起没了，不需要再限定在文章页上。
  assert.ok(
    !/@media \(max-width: 1099px\)\s*\{\s*aside\.tide-sidebar\s*\{/.test(css),
    "不能有无差别隐藏所有 aside 的窄屏规则"
  );
  assert.ok(
    !/\.tide-article-page aside\.tide-sidebar\s*\{[^}]*display:\s*none/.test(css),
    "文章页没有侧栏了 —— 那条藏侧栏的规则该跟着一起删掉"
  );
  assert.ok(
    /\.tide-list-page \.tide-pane\s*\{[^}]*display:\s*none/.test(css),
    "窄屏收起的是列表页的右栏 —— 文章页的右栏是正文，要留着"
  );
});

test("the list page's body is marked as the list kind", () => {
  const h = renderListPage([a1]);
  assert.ok(/<body[^>]*class="[^"]*tide-list-page/.test(h), "窄屏靠 body 上的类区分两种页面");
});

// 点开一篇文章看到的，必须和刷新后（直开文章页）看到的一模一样。
// 做法只有一个：文章页把全文装在 #tide-pane 里，列表页把那段原样搬过来。
test("the pane script copies the article page's own pane, so clicking and refreshing agree", () => {
  const h = renderListPage([a1]);
  assert.ok(
    /doc\.getElementById\('tide-pane'\)/.test(h),
    "脚本搬的是文章页自己的 #tide-pane —— 点开和刷新是同一份 DOM"
  );
  assert.ok(
    /doc\.getElementById\('tide-pane-toc'\)/.test(h),
    "大纲也搬文章页自己的那份"
  );
  assert.ok(
    !/querySelector\('\.x-doc-title'\)/.test(h),
    "不再自己拼标题节点 —— 搬原文的就好"
  );
});

test("the pane script is shared with the article page", () => {
  const h = renderListPage([a1]);
  assert.ok(h.includes("tideListPane"), "列表页的就地打开脚本");
  assert.ok(h.includes("tideTocSpy"), "目录高亮一份实现，两个页面共用");
});

test("the theme css braces balance, so no rule gets swallowed", () => {
  const css = readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");
  // 一次编辑把 .tide-list-title 的开括号留下了，两栏规则整段被吞 ——
  // 布局退化成文章页的 220px 侧栏形制。括号配平是最便宜的哨兵。
  assert.equal((css.match(/{/g) || []).length, (css.match(/}/g) || []).length, "花括号必须配平");
});

test("the wide-screen left column is the article page's nav tree, header block always gone", () => {
  const h = renderListPage([a1]);
  assert.ok(
    !/classList\.(add|remove)\('tide-list-open'\)/.test(h),
    "宽屏左栏始终同款导航树，不需要 pane 打开态类"
  );
  const css = readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");
  assert.ok(
    /@media \(min-width: 1100px\)[\s\S]*?\.tide-layout\.two-column \.tide-list-head\s*\{[^}]*display:\s*none/.test(css),
    "宽屏左栏表头块无条件隐藏 —— 与文章页侧栏同款纯导航树"
  );
});

test("the page declares no-cache so browsers never serve a stale copy", () => {
  const h = renderListPage([a1]);
  assert.ok(
    /<meta http-equiv="Cache-Control" content="no-cache">/.test(h),
    "静态页要声明 no-cache —— 本地静态服务器不发缓存头，Chrome 会启发式缓存旧 HTML"
  );
});

test("the list page carries the article-style top bar", () => {
  const h = renderListPage([a]);
  // 列表页与文章页同款页面级顶栏（回首页 / 文章区 / RSS / 主题切换），
  // 宽度无关 —— 之前只隐掉了表头块，切换按钮一并丢了。
  assert.ok(h.includes('<nav class="tide-topbar">'), "列表页要有顶栏");
  assert.ok(h.includes('<a href="/">← 潮汐 · Tides</a>'), "顶栏带回首页链接");
  assert.ok(h.includes('tideToggleTheme'), "顶栏带主题切换");
  assert.ok(h.includes('/article/feed.xml'), "RSS 留在顶栏");
});

test("the pane carries the article page's own title node", () => {
  const h = renderListPage([a]);
  // 文章页标题是 <h1 class="x-doc-title">（34px/800，内联样式自带）——
  // 现在整段搬文章页的右栏，标题节点就是原文那个：
  // 点开和刷新看到的是同一个元素，不会一个 34px 一个 32px。
  assert.ok(
    /doc\.getElementById\('tide-pane'\)/.test(h),
    "脚本搬的是文章页的右栏整段"
  );
  assert.ok(
    /importNode/.test(h),
    "跨文档搬节点要用 importNode"
  );
});

test("the pane title matches the article page's doc title (34px, weight 800)", () => {
  const css = readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");
  // 刷新直开的文章标题是 <h1 class="x-doc-title"> 34px / 800；
  // 右栏 pane-title 之前是 32px / 400 —— 两边标题看起来不一样。
  const m = css.match(/\.pane-title\s*\{([^}]*)\}/);
  assert.ok(m, "缺 .pane-title 规则");
  assert.ok(/font-size:\s*34px/.test(m[1]), "字号与文章页一致（34px）");
  assert.ok(/font-weight:\s*800/.test(m[1]), "字重与文章页一致（800）");
});

test("the pane view does not duplicate the page-level top bar", () => {
  const h = renderListPage([a]);
  // 页面级顶栏在 body 顶部（与文章页同款）；右栏再搬一份就会出现两遍。
  assert.ok(
    !/doc\.body\.querySelector\('\.tide-topbar'\)/.test(h),
    "脚本不再把顶栏搬进右栏"
  );
});

test("the pane view keeps the article cover, which sits outside .container", () => {
  const h = renderListPage([a]);
  // 封面区块（x-cover）在 .container 之外 —— 以前脚本只搬 container，封面就没了。
  // 现在整段搬文章页的右栏（标题、封面、正文都在里面），封面自然跟着来。
  assert.ok(
    /doc\.getElementById\('tide-pane'\)/.test(h),
    "脚本搬的是文章页的右栏整段"
  );
  assert.ok(
    /importNode/.test(h),
    "跨文档搬节点要用 importNode"
  );
});

test("the pane script resolves links against the list page's own url, not the mutated one", () => {
  const h = renderListPage([a1]);
  // replaceState 把文档 URL 改成已打开的文章；之后点击的相对链接若按
  // location.href 解析会变成 /article/A/B/ → 404「没能加载」。基数要在启动时记住。
  assert.ok(
    /var pageUrl = location\.href\.split\('#'\)\[0\]/.test(h),
    "脚本启动时捕获列表页地址做基数"
  );
  assert.ok(
    /new URL\(url, pageUrl\)/.test(h),
    "点击的链接按记住的基数补全"
  );
  assert.ok(
    /fetch\(absUrl\)/.test(h),
    "fetch 走补全后的绝对地址"
  );
});

test("the pane view absolutizes relative image urls against the article's own url", () => {
  const h = renderListPage([a1]);
  // 封面是相对路径 imgs/…；注入到 /article/ 文档里会解析错 —— 必须按
  // 文章自己的 URL 补全，否则 pane 视图没有封面、刷新（直开文章页）才有。
  // 列表项 href 是相对路径，直接当 new URL 的基数会抛错 —— 必须先补成绝对地址。
  assert.ok(
    /new URL\(url, pageUrl\)/.test(h),
    "load 里要先把相对 href 补成绝对地址（按记住的页面基数）再传给 show"
  );
  assert.ok(
    /new URL\(src, articleUrl\)/.test(h),
    "脚本里要出现按文章 URL 补全相对 src 的调用"
  );
  assert.ok(
    /img\.setAttribute\('src'/.test(h),
    "补全后的地址要写回 img 的 src"
  );
});

const webArticle = {
  slug: "how-anthropics-engineers-turn-ideas-into-ai-agents",
  title: "How Anthropic's engineers turn ideas into AI agents",
  author: "Anthropic",
  authorUrl: "https://x.com/claudeai",
  source: "Claude",
  sourceUrl: "https://claude.com/resources/articles/how-anthropics-engineers-turn-ideas-into-ai-agents",
  published: "2026-12-07T00:00:00+08:00",
};

test("groups web articles by the domain they came from", () => {
  // 两篇作者链接都不同（一个 X 账号、一个个人页），但都来自 claude.com ——
  // 同一个域名就该在同一组。
  const groups = groupByAuthor([
    webArticle,
    { ...webArticle, slug: "b", author: "Someone Else", authorUrl: "https://example.com/someone", sourceUrl: "https://claude.com/other" },
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].items.length, 2);
});

test("names a web group after the site", () => {
  const groups = groupByAuthor([webArticle]);
  assert.equal(groups[0].name, "Claude");
});

test("falls back to the domain when the site has no name", () => {
  const groups = groupByAuthor([{ ...webArticle, source: "blog.example.com", sourceUrl: "https://blog.example.com/post" }]);
  assert.equal(groups[0].name, "blog.example.com");
});

test("keeps X articles grouped by their handle", () => {
  const groups = groupByAuthor([
    { slug: "a", author: "Dan Koe", authorUrl: "https://x.com/thedankoe", source: "X", sourceUrl: "https://x.com/thedankoe/status/1" },
    { slug: "b", author: "Dan Koe", authorUrl: "https://x.com/thedankoe", source: "X", sourceUrl: "https://x.com/thedankoe/status/2" },
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].handle, "thedankoe");
  assert.equal(groups[0].name, "Dan Koe");
});

test("keeps a web article in the sidebar even when its author has no x.com link", () => {
  const groups = groupByAuthor([{ ...webArticle, authorUrl: null }]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].items.length, 1);
});

test("unifies a web author's spelling by their own link, not by the domain", () => {
  const articles = unifyAuthorNames([
    { slug: "a", author: "Anthropic", authorUrl: "https://example.com/team", source: "Claude" },
    { slug: "b", author: "anthropic", authorUrl: "https://example.com/team", source: "Claude" },
    { slug: "c", author: "Someone Else", authorUrl: "https://example.com/other", source: "Claude" },
  ]);
  assert.equal(articles[0].author, "Anthropic");
  assert.equal(articles[1].author, "Anthropic", "同一个人的两种写法要统一");
  assert.equal(articles[2].author, "Someone Else", "同域名的另一个人不能被统一掉");
});

test("one domain is one group even when its articles name the site differently", () => {
  const groups = groupByAuthor([
    { slug: "a", author: "A", source: "Claude", sourceUrl: "https://claude.com/a" },
    { slug: "b", author: "B", source: "claude.com", sourceUrl: "https://claude.com/b" },
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].name, "Claude");
});
