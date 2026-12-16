// 列表页、RSS 和站点地图 —— 三个都从同一份清单生成，所以永远一致。
// 列表内容**静态内联**进 HTML，爬虫不执行 JS 也能读到全部标题和摘要。

import { readFileSync } from "node:fs";
import { escapeHtml } from "./text.mjs";
import { safeUrl } from "./sanitize.mjs";
import { THEME_SCRIPT } from "./render.mjs";
import { TOC_SPY_SCRIPT, PANE_SCRIPT, DIVIDER_SCRIPT } from "./pane.mjs";
import { READER_STYLE, READER_PANEL, READER_BUTTON, READER_SCRIPT } from "./reader.mjs";
import { SHARE_STYLE, SHARE_BUTTON, SHARE_SCRIPT, sharePanelHtml, cardUrl } from "./share.mjs";
import { topbar } from "./topbar.mjs";
import { groupByAuthor, unifyAuthorNames, newestFirst } from "./group.mjs";
import { ARRANGEMENTS, arrangeArticles, INDEX_SCRIPT, articleDataAttrs } from "./index.mjs";
import { READING_SCRIPT } from "./reading.mjs";
import { galleryHtml } from "./gallery.mjs";

// 分组函数住在 group.mjs —— 这里转出去，引用它的地方不用改。
export { groupByAuthor, unifyAuthorNames };
import { sectionFooter } from "./footer.mjs";
import { CHANGELOG_URL, readChangelog } from "./changelog.mjs";

import { navToolsHtml, NAV_EMPTY_HTML } from "./navsearch.mjs";

const BLOG = "https://blog.hao123456.cn";
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// published 已经是北京时间的墙上时钟，星期几要按这个日期算，不能按 UTC 时刻算。
function rfc822(published) {
  const m = String(published || "").match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/);
  if (!m) return "";
  const [, y, mo, d, hh, mm, ss] = m;
  const wd = WEEKDAYS[new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d))).getUTCDay()];
  return `${wd}, ${d} ${MONTHS[Number(mo) - 1]} ${y} ${hh}:${mm}:${ss} +0800`;
}

// 列表页的文章链接用相对路径 —— 读者在哪个域就留在哪个域（设计文档 §4.6 的原则）。
// canonical / RSS / sitemap 仍然用绝对的 blog 子域地址。
function itemPath(m) {
  try {
    return new URL(m.url).pathname;
  } catch {
    return m.url;
  }
}

// 每篇文章身上带的那几个排序键 —— 页面上的重排脚本靠它们把文章挪来挪去，
// 不用另外塞一份 JSON 数据过去。
// 与文章页侧栏同款 markup：链接直接是 nav 的子节点，href 用相对路径
// （/article/ 基准下的 <slug>/），读者在哪个域就留在哪个域。
function linkHtml(m, groupName, handle = "") {
  const href = m.slug ? `${m.slug}/` : itemPath(m).replace(/^\/article\//, "");
  return `      <a href="${escapeHtml(safeUrl(href))}" rel="noopener" ${articleDataAttrs(m, groupName, handle)}>${escapeHtml(m.title)}</a>`;
}

// 作者分组是可折叠的 <details> —— 组多了以后标题行本身
// 就占掉半屏，点作者名才展开。summary 里带着这一组有几篇，
// 收起时也还看得见规模。
function groupHtml(g) {
  const rows = g.items.map((m) => linkHtml(m, g.name, g.handle)).join("\n");
  return `    <details class="tide-nav-group" data-group="${escapeHtml(g.handle)}" data-author="${escapeHtml(g.name)}">
      <summary class="tide-sidebar-group-title">${escapeHtml(g.name)}<span class="tide-group-count">${g.items.length}</span></summary>
${rows}
    </details>`;
}

// 控制条 —— 搜索框、样式、排列。样式和排列记在 localStorage 里，
// 读者下次来还是他上次选的样子。
function controlsHtml({ total = 0, authors = 0 } = {}) {
  const styleBtn = (id, label, on) =>
    `<button type="button" class="tide-control-btn" data-style="${id}" aria-pressed="${on ? "true" : "false"}">${label}</button>`;
  const arrBtn = (id, label) =>
    `<button type="button" class="tide-control-btn" data-arrange="${id}" aria-pressed="false">${label}</button>`;
  return `    <div class="tide-list-controls" id="tide-list-controls">
      <input type="search" id="tide-list-search" class="tide-list-search" data-tide-search placeholder="搜索标题或作者" aria-label="搜索文章标题或作者" autocomplete="off">
      <div class="tide-control-group" role="group" aria-label="展示样式">
        <span class="tide-control-label">样式</span>
        ${styleBtn("default", "默认样式", true)}
        ${styleBtn("gallery", "块状样式", false)}
      </div>
      <div class="tide-control-group" role="group" aria-label="排列方式">
        <span class="tide-control-label">排列</span>
        ${ARRANGEMENTS.map((a) => arrBtn(a.id, a.label)).join("\n        ")}
      </div>
      <p class="tide-nav-count">${total} 篇文章 · ${authors} 位作者</p>
    </div>`;
}

export function renderListPage(articles) {
  const template = readFileSync(new URL("../templates/list.html", import.meta.url), "utf8");
  const groups = groupByAuthor(articles);
  const items = groups.map(groupHtml).join("\n");
  // 搜索框搬到了控制条上（左栏只留索引），篇数统计也跟着走。
  const tools = navToolsHtml({ total: articles.length, authors: groups.length, search: false });
  const controls = controlsHtml({ total: articles.length, authors: groups.length });
  // 卡片墙 —— 默认按作者分组，跟左栏一样；读者换排列时页面上的脚本重排。
  const gallery = galleryHtml(arrangeArticles(articles, "author"));
  // 列表页自己的分享内容：还没打开文章时分享的是这个索引页。
  // 打开了一篇文章，lib/pane.mjs 会把文章页那块内容换过来。
  const listUrl = `${BLOG}/article/`;
  const listDesc = "潮汐「文章」区 —— X 上的好文，转成静态页面读。";
  const listCard = cardUrl(`${BLOG}/article`);
  const sharePanel = sharePanelHtml({
    title: "潮汐 · 文章",
    url: listUrl,
    desc: listDesc,
    img: listCard || "",
  });

  // 微信抓这些标签决定卡片长什么样 —— 宽图才会渲染成公众号那种大图卡片。
  const ogTags = [
    `<meta property="og:type" content="website">`,
    `<meta property="og:title" content="潮汐 · 文章">`,
    `<meta property="og:description" content="${escapeHtml(listDesc)}">`,
    `<meta property="og:url" content="${escapeHtml(listUrl)}">`,
    `<meta property="og:site_name" content="潮汐 · Tides">`,
    listCard ? `<meta property="og:image" content="${escapeHtml(listCard)}">` : "",
    listCard ? `<meta property="og:image:width" content="900">` : "",
    listCard ? `<meta property="og:image:height" content="383">` : "",
    `<meta name="twitter:card" content="summary_large_image">`,
    listCard ? `<meta name="twitter:image" content="${escapeHtml(listCard)}">` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return template
    .replace("{{TITLE}}", () => "潮汐 · 文章")
    .replace("{{DESCRIPTION}}", () => "潮汐「文章」区 —— X 上的好文，转成静态页面读。")
    .replace("{{OG_TAGS}}", () => ogTags)
    .replace("{{TOOLS}}", () => tools)
    .replace("{{CONTROLS}}", () => controls)
    .replace("{{GALLERY}}", () => gallery)
    .replace("{{TOPBAR}}", () => topbar("article"))
    .replace("{{FOOTER}}", () => sectionFooter("article"))
    .replace("{{ITEMS}}", () => items)
    .replace("{{NAV_EMPTY}}", () => NAV_EMPTY_HTML)
    .replace("{{THEME_SCRIPT}}", () => THEME_SCRIPT)
    .replace("{{READER_STYLE}}", () => READER_STYLE)
    .replace("{{READER_BUTTON}}", () => READER_BUTTON)
    .replace("{{READER_PANEL}}", () => READER_PANEL)
    .replace("{{READER_SCRIPT}}", () => READER_SCRIPT)
    .replace("{{SHARE_STYLE}}", () => SHARE_STYLE)
    .replace("{{SHARE_BUTTON}}", () => SHARE_BUTTON)
    .replace("{{SHARE_PANEL}}", () => sharePanel)
    .replace("{{SHARE_SCRIPT}}", () => SHARE_SCRIPT)
    .replace("{{TOC_SPY}}", () => TOC_SPY_SCRIPT)
    .replace("{{PANE_SCRIPT}}", () => PANE_SCRIPT)
    .replace("{{DIVIDER_SCRIPT}}", () => DIVIDER_SCRIPT)
    .replace("{{INDEX_SCRIPT}}", () => INDEX_SCRIPT)
    .replace("{{READING_SCRIPT}}", () => READING_SCRIPT);
}

export function renderFeed(articles) {
  const items = [...articles]
    .sort(newestFirst)
    .map((m) => {
      const link = escapeHtml(m.url);
      return `      <item>
        <title>${escapeHtml(m.title)}</title>
        <link>${link}</link>
        <guid isPermaLink="true">${link}</guid>
        <description>${escapeHtml(m.excerpt)}</description>
        <pubDate>${rfc822(m.published)}</pubDate>
      </item>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>潮汐 · 文章</title>
    <link>${BLOG}/article/</link>
    <description>潮汐「文章」区 —— X 上的好文。</description>
    <language>zh-CN</language>
    <atom:link rel="self" href="${BLOG}/article/feed.xml" />
${items}
  </channel>
</rss>
`;
}

export function renderSitemap(articles) {
  const urls = [...articles]
    .sort(newestFirst)
    .map(
      (m) => `    <url>
      <loc>${escapeHtml(m.url)}</loc>
      <lastmod>${escapeHtml((m.published || "").slice(0, 10))}</lastmod>
      <changefreq>monthly</changefreq>
      <priority>0.7</priority>
    </url>`
    )
    .join("\n");

  // 调整日志页也进站点地图 —— 它是站点的一部分，搜索引擎该看得见。
  const log = `    <url>
      <loc>${escapeHtml(CHANGELOG_URL)}</loc>
      <lastmod>${escapeHtml(changelogLastmod())}</lastmod>
      <changefreq>weekly</changefreq>
      <priority>0.5</priority>
    </url>`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
${log}
</urlset>
`;
}

// 日志页的最后修改时间 = 源文件里最新一条记录的日期。
function changelogLastmod() {
  try {
    const entries = readChangelog();
    return entries[0]?.date || "";
  } catch {
    return "";
  }
}
