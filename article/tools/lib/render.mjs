// 把裁剪+换肤后的文章 HTML 组装成一个完整的页面：注入 SEO 元信息、顶部条、
// 主题脚本和文末出处。

import { escapeHtml } from "./text.mjs";
import { safeUrl } from "./sanitize.mjs";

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

// 滚动高亮：IntersectionObserver 观察参与目录的标题，进视口的标题对应的
// .toc 链接加 aria-current。与 THEME_SCRIPT 同款内联手法；无 JS 时目录仍是纯链接列表。
// 一份目录两份 DOM（宽屏 sticky aside、窄屏折叠 details）—— 同 href 的链接
// 两边都要标，只标最后查到的那份会让宽屏可视那份永远不亮。
export const TOCOLLAPSE_SCRIPT = `<script>(function () {
  function init() {
    var links = Array.prototype.slice.call(document.querySelectorAll('.toc a[href^="#"]'));
    if (!links.length || !('IntersectionObserver' in window)) return;
    var map = {};
    links.forEach(function (a) {
      var k = a.getAttribute('href').slice(1);
      (map[k] = map[k] || []).push(a);
    });
    var obs = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        var group = map[entries[i].target.id];
        if (!group || !entries[i].isIntersecting) continue;
        document.querySelectorAll('.toc a[aria-current]').forEach(function (p) {
          p.removeAttribute('aria-current');
        });
        group.forEach(function (a) { a.setAttribute('aria-current', 'true'); });
      }
    }, { rootMargin: '-30% 0px -60% 0px' });
    links.forEach(function (a) {
      var el = document.getElementById(a.getAttribute('href').slice(1));
      if (el) obs.observe(el);
    });
  }
  document.addEventListener('DOMContentLoaded', init);
})();</script>`;

function absoluteCover(meta) {
  if (!meta.cover) return null;
  const c = String(meta.cover);
  if (/^https?:\/\//i.test(c)) return c;
  // 相对路径只认「imgs/img-0.jpg」这种 —— 不能带 ..，也不能带协议。
  const rel = c.replace(/^\/+/, "");
  if (!/^[\w.\-/]+$/.test(rel) || rel.includes("..")) return null;
  return meta.url.replace(/\/$/, "") + "/" + rel;
}

function topbar() {
  return `<nav class="tide-topbar">
      <a href="/">← 潮汐 · Tides</a>
      <a href="/article/">文章</a>
      <span class="tide-topbar-spacer"></span>
      <button class="tide-theme-btn" id="tide-theme-btn" type="button" onclick="tideToggleTheme()">☀ 浅色</button>
    </nav>`;
}

function tocLinks(toc) {
  return toc
    .map((i) => `      <a href="${i.href}" data-toc="${i.level}">${escapeHtml(i.text)}</a>`)
    .join("\n");
}

function sidebar({ toc = null, others = [] } = {}) {
  const nav = toc && toc.length
    ? `<nav class="toc">\n${tocLinks(toc)}\n    </nav>`
    : "";
  const othersHtml = others.length
    ? `<nav class="others">\n${others
        .map((o) => `      <a href="/article/#group-${escapeHtml(o.handle)}">${escapeHtml(o.name)}</a>`)
        .join("\n")}\n    </nav>`
    : "";
  const aside = `<aside class="tide-sidebar">\n${nav}\n${othersHtml}\n    </aside>`;
  // details 是 aside 的兄弟（不在 aside 内）：窄屏 aside 被 display:none，
  // details 要在窄屏可见，所以两份目录分别放。
  const details = nav
    ? `<details class="toc-collapse">\n      <summary>本文目录</summary>\n${tocLinks(toc)}\n    </details>`
    : "";
  return { aside, details };
}

function footer(meta) {
  const bits = [];
  const authorUrl = safeUrl(meta.authorUrl);
  const translatorUrl = safeUrl(meta.translatorUrl);
  const sourceUrl = safeUrl(meta.sourceUrl);
  if (meta.author) {
    bits.push(
      authorUrl
        ? `原文作者：<a href="${escapeHtml(authorUrl)}" rel="noopener">${escapeHtml(meta.author)}</a>`
        : `原文作者：${escapeHtml(meta.author)}`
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
    right.push(`<a href="${escapeHtml(sourceUrl)}" rel="noopener">X 原帖</a>`);
  }
  if (date) right.push(escapeHtml(date));
  if (meta.readingMinutes) right.push(`${meta.readingMinutes} 分钟`);

  return `<footer class="tide-article-footer">
      <p>${bits.join("　")}</p>
      ${right.length ? `<p>${right.join("　")}</p>` : ""}
    </footer>`;
}

export function renderArticlePage({ html, meta, toc = null, others = [] }) {
  const title = escapeHtml(meta.title || "");
  const excerpt = escapeHtml(meta.excerpt || "");
  const url = escapeHtml(meta.url || "");
  const cover = absoluteCover(meta);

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
    // 转译平台：X（设计文档 §6②）。
    ...(meta.source
      ? {
          source: {
            "@type": "SocialMediaPosting",
            name: meta.source,
            url: safeUrl(meta.sourceUrl) || "https://x.com",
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
    cover ? `<meta property="og:image" content="${escapeHtml(cover)}">` : "",
    `<meta name="twitter:card" content="summary_large_image">`,
    `<link rel="stylesheet" href="/article/assets/tide-theme.css">`,
    FONTS,
    `<script type="application/ld+json">${ldJson}</script>`,
    THEME_SCRIPT,
    TOCOLLAPSE_SCRIPT,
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

  const { aside, details } = sidebar({ toc, others });

  out = out.replace(/<body\b[^>]*>/, (m) => `${m}\n  ${topbar()}\n  <div class="tide-layout">${aside}${details}`);

  out = out.replace("</body>", () => `  </div>\n  ${footer(meta)}\n  </body>`);

  out = out.replace(/<html\b([^>]*)>/, (m, attrs) =>
    /\blang=/.test(attrs) ? m : `<html lang="zh-CN"${attrs}>`
  );

  return out;
}
