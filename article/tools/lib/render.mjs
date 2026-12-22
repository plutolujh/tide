// 把裁剪+换肤后的文章 HTML 组装成一个完整的页面：注入 SEO 元信息、顶部条、
// 主题脚本和文末出处。

import { escapeHtml } from "./text.mjs";
import { safeUrl } from "./sanitize.mjs";
import { sourceLabel } from "./meta.mjs";
import { TOC_SPY_SCRIPT } from "./pane.mjs";
import { READER_STYLE, READER_PANEL, READER_SCRIPT } from "./reader.mjs";
import { SHARE_STYLE, SHARE_SCRIPT, sharePanelHtml, cardUrl } from "./share.mjs";
import { topbar as siteTopbar } from "./topbar.mjs";
import { sectionFooter } from "./footer.mjs";
import { DRAWER_BUTTON, DRAWER_PANEL, DRAWER_STYLE, DRAWER_SCRIPT } from "./drawer.mjs";
import { AI_BUTTON, AI_PANEL, AI_STYLE, AI_SCRIPT } from "./ai.mjs";
import { READING_SCRIPT } from "./reading.mjs";

// 与潮汐主站同一份字体。
const FONTS = `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,300;0,400;0,500;0,600;1,300;1,400&family=Courier+Prime:ital,wght@0,400;0,700;1,400&display=swap" media="print" onload="this.media='all'">`;

// 主题脚本必须内联在 <head> 里、正文渲染之前 —— 否则浅色模式会先闪一下深色。
// 与主站用同一个 localStorage key，所以两个站的主题是联动的。
export const THEME_SCRIPT = `<script>(function () {
  var root = document.documentElement;
  var theme = localStorage.getItem('theme') || 'dark';
  root.setAttribute('data-theme', theme);
  root.setAttribute('data-font-size', localStorage.getItem('fontSize') || 'normal');
  function label(t) { return t === 'light' ? '☾ 深色' : '☀ 浅色'; }
  window.tideToggleTheme = function () {
    var next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    root.setAttribute('data-theme', next);
    localStorage.setItem('theme', next);
    var btn = document.getElementById('tide-theme-btn');
    if (btn) btn.textContent = label(next);
    return next;
  };
  document.addEventListener('DOMContentLoaded', function () {
    var btn = document.getElementById('tide-theme-btn');
    if (btn) btn.textContent = label(root.getAttribute('data-theme'));
  });
})();</script>`;

// 滚动高亮脚本住在 pane.mjs（列表页与文章页共用一份）。
export { TOC_SPY_SCRIPT as TOCOLLAPSE_SCRIPT } from "./pane.mjs";

function absoluteCover(meta) {
  if (!meta.cover) return null;
  const c = String(meta.cover);
  if (/^https?:\/\//i.test(c)) return c;
  // 相对路径只认「imgs/img-0.jpg」这种 —— 不能带 ..，也不能带协议。
  const rel = c.replace(/^\/+/, "");
  if (!/^[\w.\-/]+$/.test(rel) || rel.includes("..")) return null;
  return meta.url.replace(/\/$/, "") + "/" + rel;
}

// 分享卡片那张横幅。画不出来时是空的 —— og:image 那时退回文章自己的封面。
function absoluteShareCard(meta) {
  if (!meta.shareCard) return null;
  const c = String(meta.shareCard);
  if (/^https?:\/\//i.test(c)) return c;
  const rel = c.replace(/^\/+/, "");
  if (!/^[\w.\-/]+$/.test(rel) || rel.includes("..")) return null;
  return cardUrl(meta.url, rel);
}

function topbar(extra = "") {
  // 顶栏住在 lib/topbar.mjs —— 列表页、日志页用的是同一份。
  // 「阅读」按钮取代了原来的浅色/深色开关 —— 面板里的「背景」一行管三档
  // （夜间/日间/护眼），一个按钮换掉一个按钮。
  //
  // extra 是文章页专用的「目录」按钮 —— 文章页没有左栏索引了，读者总得有个
  // 地方跳去别的文章。列表页不用它（那边本来就有整份目录）。
  return siteTopbar("article", extra);
}

function tocLinks(toc) {
  return toc
    .map((i) => `      <a href="${i.href}" data-toc="${i.level}">${escapeHtml(i.text)}</a>`)
    .join("\n");
}

// 文末的「上一篇 / 下一篇」。
//
// 以前是从左栏 DOM 里找前后邻居 —— 文章页没有左栏了（每页都背着全站
// 那份清单太臃肿：45 篇时 4.1 KB/页，平均占整页 11.7%），那条路断了。
// 现在构建期就算好，直接写进页面（publish.mjs 的 neighboursOf）。
//
// 链接用绝对路径（/article/<slug>/）—— 文章页在 /article/<slug>/ 里，
// 相对路径 ../<slug>/ 在少一层目录的站点上会解析到站点根下面去。
function neighboursHtml(neighbours) {
  const prev = (neighbours && neighbours.prev) || null;
  const next = (neighbours && neighbours.next) || null;
  if (!prev && !next) return "";
  const one = (a, label, cls) => {
    if (!a) return "";
    return `      <a class="tide-article-next-link ${cls}" href="${escapeHtml(safeUrl(a.href))}">
        <span class="tide-article-next-label">${label}</span>
        <em class="tide-article-next-title">${escapeHtml(a.title || "")}</em>
      </a>`;
  };
  return `    <nav class="tide-article-next" aria-label="接着读">
${one(prev, "上一篇", "is-prev")}
${one(next, "下一篇", "is-next")}
    </nav>`;
}

// 文章页的两份目录：
//
//   · details —— 窄屏那份（宽屏藏起来）。
//     链接套在 .toc 里 —— 与浮动面板同一套样式，滚动高亮也认它。
//   · onPage  —— 右侧浮动大纲，与列表页同一个面板（同一个 id、同一套样式）。
//     列表页点开文章时把文章页这一段原样搬过去，所以两边必须长得一样。
//
// 文章页**不再有左栏索引**。目录改成一个按钮，按需去取 /article/nav.json。
function articleDirs({ toc = null, neighbours = null } = {}) {
  const details = toc && toc.length
    ? `<details class="toc-collapse">\n      <summary>本文目录</summary>\n      <nav class="toc">\n${tocLinks(toc)}\n      </nav>\n    </details>`
    : "";
  const onPage = `<nav class="toc tide-pane-toc" id="tide-pane-toc" aria-label="On this page">${
    toc && toc.length ? `\n${tocLinks(toc)}\n    ` : ""
  }</nav>`;
  return { details, onPage, next: neighboursHtml(neighbours) };
}

function footer(meta) {
  const bits = [];
  const authorUrl = safeUrl(meta.authorUrl);
  const translatorUrl = safeUrl(meta.translatorUrl);
  const sourceUrl = safeUrl(meta.sourceUrl);
  if (meta.author) {
    // 「原文作者」只在译文里说得通 —— 译文里作者是原作者，署名的人另有其人。
    // 原版文章里说「原文作者：X」是把作者说成在转述别人，他本人就是原作者。
    const label = meta.translator ? "原文作者" : "作者";
    bits.push(
      authorUrl
        ? `${label}：<a href="${escapeHtml(authorUrl)}" rel="noopener">${escapeHtml(meta.author)}</a>`
        : `${label}：${escapeHtml(meta.author)}`
    );
  }
  if (meta.translator) {
    bits.push(
      translatorUrl
        ? `转译：<a href="${escapeHtml(translatorUrl)}" rel="noopener">${escapeHtml(meta.translator)}</a>`
        : `转译：${escapeHtml(meta.translator)}`
    );
  }
  const date = (meta.published || "").slice(0, 10);
  const right = [];
  if (sourceUrl) {
    right.push(`<a href="${escapeHtml(sourceUrl)}" rel="noopener">${escapeHtml(sourceLabel(meta.source))}</a>`);
  }
  if (date) right.push(escapeHtml(date));
  if (meta.readingMinutes) right.push(`${meta.readingMinutes} 分钟`);

  return `<footer class="tide-article-footer">
      <p>${bits.join("　")}</p>
      ${right.length ? `<p>${right.join("　")}</p>` : ""}
    </footer>`;
}

export function renderArticlePage({ html, meta, toc = null, neighbours = null }) {
  const title = escapeHtml(meta.title || "");
  const excerpt = escapeHtml(meta.excerpt || "");
  const url = escapeHtml(meta.url || "");
  const cover = absoluteCover(meta);
  // 分享卡片优先：宽图（2.35:1）才会被微信渲染成公众号那种大图卡片。
  // 没有卡片就退回文章自己的封面。
  const shareCard = absoluteShareCard(meta);
  const shareImage = shareCard || cover;

  const ld = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: meta.title,
    description: meta.excerpt,
    author: {
      "@type": "Person",
      name: meta.author || "",
      ...(safeUrl(meta.authorUrl) ? { url: safeUrl(meta.authorUrl) } : {}),
    },
    // 转译平台：X（设计文档 §6②）；别的来源是普通网页文章。
    ...(meta.source
      ? {
          source: {
            "@type": meta.source === "X" ? "SocialMediaPosting" : "CreativeWork",
            name: meta.source,
            url: safeUrl(meta.sourceUrl) || "",
          },
        }
      : {}),
    datePublished: meta.published,
    dateModified: meta.published,
    mainEntityOfPage: meta.url,
    publisher: { "@type": "Organization", name: "潮汐 · Tides" },
    ...(cover ? { image: cover } : {}),
  };
  // < 在 JSON 里换成 <，免得标题里的内容提前关掉 script 标签。
  const ldJson = JSON.stringify(ld).replace(/</g, "\\u003c");

  const head = [
    `<title>${title}</title>`,
    `<meta name="description" content="${excerpt}">`,
    `<meta name="author" content="${escapeHtml(meta.author || "")}">`,
    `<link rel="canonical" href="${url}">`,
    `<meta property="og:title" content="${title}">`,
    `<meta property="og:description" content="${excerpt}">`,
    `<meta property="og:type" content="article">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:site_name" content="潮汐 · Tides">`,
    shareImage ? `<meta property="og:image" content="${escapeHtml(shareImage)}">` : "",
    shareImage ? `<meta property="og:image:width" content="900">` : "",
    shareImage ? `<meta property="og:image:height" content="383">` : "",
    `<meta name="twitter:card" content="summary_large_image">`,
    shareImage ? `<meta name="twitter:image" content="${escapeHtml(shareImage)}">` : "",
    `<meta http-equiv="Cache-Control" content="no-cache">`,
    `<link rel="stylesheet" href="/article/assets/tide-theme.css?v=20261204f">`,
    FONTS,
    `<script type="application/ld+json">${ldJson}</script>`,
    THEME_SCRIPT,
    READER_STYLE,
    SHARE_STYLE,
    DRAWER_STYLE,
    AI_STYLE,
    TOC_SPY_SCRIPT,
  ]
    .filter(Boolean)
    .join("\n    ");

  let out = html;

  // 源文档自带 title / description / author —— 换成我们自己的，不能并存。
  out = out
    .replace(/<title>[\s\S]*?<\/title>\s*/i, "")
    .replace(/<meta\s+name=["']description["'][^>]*>\s*/i, "")
    .replace(/<meta\s+name=["']author["'][^>]*>\s*/i, "");

  out = out.replace("</head>", () => `    ${head}\n  </head>`);

  const { details, onPage, next } = articleDirs({ toc, neighbours });

  // 源文档的 body 自带 max-width: 720px 内联样式 —— 会夹住整个网格，正文列只剩
  // 356px。剥掉宽度类声明（留字体），让 .tide-layout 的宽度生效。
  // 行高也要剥：它只在这一个页面生效的话，同一篇文章在列表页右栏里（继承
  // 主题的 normal）和刷新后（继承 1.85）会长得不一样 —— 封面下多 6px、页脚每行高 7px。
  // body 上加一个类：窄屏要靠它区分「列表页」（右栏收起）与「文章页」（右栏是正文）。
  out = out.replace(/<body\b([^>]*)>/, (m, attrs) => {
    const cleaned = attrs.replace(/\s*style="([^"]*)"/, (s, style) => {
      const kept = style
        .replace(/max-width:\s*[^;]+;?/g, "")
        .replace(/line-height:\s*[^;]+;?/g, "")
        .replace(/(^|;)\s*padding:\s*[^;]+;?/g, "$1")
        .replace(/(^|;)\s*margin:\s*[^;]+;?/g, "$1")
        .replace(/;;/g, ";")
        .replace(/\s{2,}/g, " ")
        .replace(/^;\s*/, "")
        .trim();
      return kept ? ` style="${kept}"` : "";
    });
    const withClass = /\bclass=/.test(cleaned)
      ? cleaned.replace(/\bclass="([^"]*)"/, 'class="$1 tide-article-page"')
      : `${cleaned} class="tide-article-page"`;
    // 单栏：没有左栏了，正文自己占一列。
    // 全文仍装在 #tide-pane 里 —— 列表页点开文章时把这一段原样搬过去，
    // 点开与刷新看到的是同一份 DOM。
    //
    // 顶栏上多一个「目录」按钮 —— 文章页没有索引了，读者得有个地方跳去别的文章。
    //
    // 这篇的 slug 写在 body 上 —— 阅读脚本靠它认出「现在读的是哪一篇」，
    // 抽屉靠它标出当前那一条。以前是从左栏里那条高亮的链接取的，
    // 左栏拆了就没了。
    return `<body${withClass} data-slug="${escapeHtml(meta.slug || "")}">\n  ${topbar(`${DRAWER_BUTTON}\n      ${AI_BUTTON}`)}\n  <div class="tide-layout tide-article-layout">\n    <section class="tide-pane" id="tide-pane" aria-live="polite">\n      <div class="tide-pane-body">${details}`;
  });

  // 面板与它们的脚本放在页脚之后 —— 页脚之前那一段是安全闸的扫描区间，
  // 面板里的 <button> 落在那里会被当成第三方内容拦下来。
  //
  // 分享面板装的是这篇文章自己的东西：标题、地址、二维码、封面。
  // 列表页就地打开一篇文章时，lib/pane.mjs 会把文章页那块内容换过去。
  const sharePanel = sharePanelHtml({
    title: meta.title || "",
    url: meta.url || "",
    desc: meta.excerpt || "",
    img: shareImage || "",
    imgChat: cover || shareImage || "",
  });

  // 文章页**不**带 pane / divider 脚本：那两个脚本一个要左栏、一个要分隔条，
  // 文章页都没有（单栏了）。带着只是白占体积 —— 每页 3 KB gzip。
  //
  // 列表页点开文章时搬的是 #tide-pane 里那一段，不是脚本 —— 所以不影响。
  out = out.replace(
    "</body>",
    () =>
      `      ${footer(meta)}\n      ${next}\n      </div>\n    </section>\n  </div>\n  ${sectionFooter("article")}\n  ${onPage}\n  ${READER_PANEL}\n  ${READER_SCRIPT}\n  ${sharePanel}\n  ${SHARE_SCRIPT}\n  ${DRAWER_PANEL}\n  ${DRAWER_SCRIPT}\n  ${AI_PANEL}\n  ${AI_SCRIPT}\n  ${READING_SCRIPT}\n</body>`
  );

  out = out.replace(/<html\b([^>]*)>/, (m, attrs) =>
    /\blang=/.test(attrs) ? m : `<html lang="zh-CN"${attrs}>`
  );

  return out;
}
