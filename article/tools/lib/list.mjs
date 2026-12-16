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
import { sectionFooter } from "./footer.mjs";
import { CHANGELOG_URL, readChangelog } from "./changelog.mjs";

import { navToolsHtml, NAV_EMPTY_HTML, NAV_SEARCH_SCRIPT } from "./navsearch.mjs";

const BLOG = "https://blog.hao123456.cn";
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function newestFirst(x, y) {
  if (x.published === y.published) return 0;
  return x.published < y.published ? 1 : -1;
}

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

// 与文章页侧栏同款 markup：链接直接是 nav 的子节点，href 用相对路径
// （/article/ 基准下的 <slug>/），读者在哪个域就留在哪个域。
function linkHtml(m) {
  const href = m.slug ? `${m.slug}/` : itemPath(m).replace(/^\/article\//, "");
  return `      <a href="${escapeHtml(safeUrl(href))}" rel="noopener">${escapeHtml(m.title)}</a>`;
}

// 作者分组是可折叠的 <details> —— 组多了以后（现在 13 组）标题行本身
// 就占掉半屏，点作者名才展开。summary 里带着这一组有几篇，
// 收起时也还看得见规模。
function groupHtml(g) {
  const rows = g.items.map(linkHtml).join("\n");
  return `    <details class="tide-nav-group" data-group="${escapeHtml(g.handle)}" data-author="${escapeHtml(g.name)}">
      <summary class="tide-sidebar-group-title">${escapeHtml(g.name)}<span class="tide-group-count">${g.items.length}</span></summary>
${rows}
    </details>`;
}

// 分组（chip 链 /article/#group-<handle>）：
//   · 从 X 来的文章按作者 handle 分组 —— 现状不变：作者链接不是 x.com 形状
//     （safeUrl 会拦掉的危险 url）→ 条目不进组。
//   · 其他来源的文章按**原文链接的域名**分组 —— 同一个网站来的文章都在同一组，
//     不管作者是谁。作者链接可有可无。
// 组按键字母序，组内 newestFirst。
export function groupByAuthor(articles) {
  const groups = new Map();
  for (const m of articles) {
    if (!m) continue;
    const isX = isXArticle(m);
    const key = isX ? handleFromUrl(m.authorUrl) : domainKey(m.sourceUrl);
    if (!key) continue;
    if (!groups.has(key)) {
      groups.set(key, {
        handle: key,
        name: m.author || key,
        url: safeUrl(m.authorUrl) || "",
        isX,
        items: [],
      });
    }
    groups.get(key).items.push(m);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, name: groupName(g), items: g.items.sort(newestFirst) }))
    .sort((x, y) => (x.handle < y.handle ? -1 : x.handle > y.handle ? 1 : 0));
}

// 是不是 X 来的文章。清单里的 source 字段是权威的；老清单没有这个字段
// （测试里手写的条目也是），那就看作者链接是不是 x.com 形状。
function isXArticle(m) {
  if (m.source) return m.source === "X";
  return !!handleFromUrl(m.authorUrl);
}

// 网页文章的分组键：原文链接的域名，净化成 anchor 安全的字符串。
function domainKey(url) {
  const m = String(url || "").match(/^https?:\/\/([^/?#]+)/i);
  if (!m) return "";
  return m[1].toLowerCase().replace(/^www\./, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

// 组标题：X 的组是作者名（同一个 handle 的文章，作者名可能一种写法（Dan Koe）、
// 另一种写法（DAN KOE）—— 那是 X 账号的显示名，不是两个人。组标题只留一个）；
// 网页的组是站点名（siteName），没有就用域名。
function groupName(group) {
  const counts = new Map();
  for (const m of group.items) {
    const name = ((group.isX ? m.author : m.source) || "").trim();
    if (!name) continue;
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  if (!counts.size) return group.name;
  return mostCommon(counts);
}

// 出现最多的写法；并列时取较短的（正常写法优先于全大写）。
function mostCommon(counts) {
  let best = null;
  let bestCount = 0;
  for (const [name, n] of counts) {
    if (n > bestCount || (n === bestCount && best && name.length < best.length)) {
      best = name;
      bestCount = n;
    }
  }
  return best;
}

// handleFromUrl：x.com 形状的作者链接里的账号名（小写）。不是就返回 null。
export function handleFromUrl(url) {
  const m = String(url || "").match(/^https?:\/\/(www\.)?x\.com\/([^\/?#]+)/i);
  return m ? m[2].toLowerCase() : null;
}

// 把清单里同一个人的作者名统一成一个。清单、列表页、文章页署名都用它 ——
// 三处不一致的话，同一个人会在三个地方长成三个名字。
// 键：X 的按账号 handle（现状不变）；网页的按作者自己的链接 —— 同一个人的
// 页面地址一样就统一。没有作者链接就分不清是谁，宁可不动。
export function unifyAuthorNames(articles) {
  const counts = new Map();
  for (const a of articles) {
    const key = unifyKey(a);
    if (!key) continue;
    if (!counts.has(key)) counts.set(key, new Map());
    const name = (a.author || "").trim();
    if (name) counts.get(key).set(name, (counts.get(key).get(name) || 0) + 1);
  }
  const canonical = new Map();
  for (const [key, names] of counts) {
    const best = mostCommon(names);
    if (best) canonical.set(key, best);
  }
  return articles.map((a) => {
    const key = unifyKey(a);
    if (!key) return a;
    const name = canonical.get(key);
    return name && a.author !== name ? { ...a, author: name } : a;
  });
}

// 署名统一的键。
function unifyKey(a) {
  if (isXArticle(a)) return handleFromUrl(a.authorUrl);
  const u = String(a.authorUrl || "").trim();
  return u || null;
}

export function renderListPage(articles) {
  const template = readFileSync(new URL("../templates/list.html", import.meta.url), "utf8");
  const groups = groupByAuthor(articles);
  const items = groups.map(groupHtml).join("\n");
  const tools = navToolsHtml({ total: articles.length, authors: groups.length });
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
    .replace("{{NAV_SEARCH_SCRIPT}}", () => NAV_SEARCH_SCRIPT);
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
