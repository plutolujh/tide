// 列表页、RSS 和站点地图 —— 三个都从同一份清单生成，所以永远一致。
// 列表内容**静态内联**进 HTML，爬虫不执行 JS 也能读到全部标题和摘要。

import { readFileSync } from "node:fs";
import { escapeHtml } from "./text.mjs";
import { safeUrl } from "./sanitize.mjs";
import { THEME_SCRIPT } from "./render.mjs";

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

function itemHtml(m) {
  const bits = [];
  const authorUrl = safeUrl(m.authorUrl);
  const translatorUrl = safeUrl(m.translatorUrl);
  if (m.author) {
    bits.push(
      authorUrl
        ? `<a href="${escapeHtml(authorUrl)}" rel="noopener">${escapeHtml(m.author)}</a>`
        : escapeHtml(m.author)
    );
  }
  if (m.translator) {
    bits.push(
      translatorUrl
        ? `<a href="${escapeHtml(translatorUrl)}" rel="noopener">${escapeHtml(m.translator)}</a>`
        : escapeHtml(m.translator)
    );
  }
  const date = (m.published || "").slice(0, 10);
  if (date) bits.push(escapeHtml(date));
  if (m.readingMinutes) bits.push(`${m.readingMinutes} 分钟`);

  return `      <li class="tide-item">
        <h3 class="tide-item-title"><a href="${escapeHtml(safeUrl(itemPath(m)))}">${escapeHtml(m.title)}</a></h3>
        <p class="tide-item-meta">${bits.join(" · ")}</p>
        <p class="tide-item-excerpt">${escapeHtml(m.excerpt)}</p>
      </li>`;
}

function groupHtml(g) {
  const items = g.items.map(itemHtml).join("\n");
  return `  <section class="tide-author-group">
    <h2 id="group-${escapeHtml(g.handle)}">@${escapeHtml(g.handle)} · ${escapeHtml(g.name)}</h2>
    <ol class="tide-items">
${items}
    </ol>
  </section>`;
}

// 按作者 handle 分组（chip 链 /article/#group-<handle>）；authorUrl 缺失或不是
// x.com 形状（safeUrl 会拦掉的危险 url）→ 条目不进组。组按 handle 字母序，组内 newestFirst。
export function groupByAuthor(articles) {
  const groups = new Map();
  for (const m of articles) {
    if (!m || !m.authorUrl) continue;
    const match = String(m.authorUrl).match(/^https?:\/\/(www\.)?x\.com\/([^\/?#]+)/i);
    if (!match) continue;
    const handle = match[2].toLowerCase();
    if (!groups.has(handle)) {
      groups.set(handle, {
        handle,
        name: m.author || handle,
        url: safeUrl(m.authorUrl) || "",
        items: [],
      });
    }
    groups.get(handle).items.push(m);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, items: g.items.sort(newestFirst) }))
    .sort((x, y) => (x.handle < y.handle ? -1 : x.handle > y.handle ? 1 : 0));
}

export function renderListPage(articles) {
  const template = readFileSync(new URL("../templates/list.html", import.meta.url), "utf8");
  const items = groupByAuthor(articles).map(groupHtml).join("\n");

  return template
    .replace("{{TITLE}}", () => "潮汐 · 文章")
    .replace("{{DESCRIPTION}}", () => "潮汐「文章」区 —— X 上的好文，转成静态页面读。")
    .replace("{{ITEMS}}", () => items)
    .replace("{{THEME_SCRIPT}}", () => THEME_SCRIPT);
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

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
}
