// 列表页、RSS 和站点地图 —— 三个都从同一份清单生成，所以永远一致。
// 列表内容**静态内联**进 HTML，爬虫不执行 JS 也能读到全部标题和摘要。

import { readFileSync } from "node:fs";
import { escapeHtml } from "./text.mjs";
import { safeUrl } from "./sanitize.mjs";
import { THEME_SCRIPT } from "./render.mjs";

const BLOG = "https://blog.hao123456.cn";
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// 首页双栏：左栏点一篇文章，右栏就地取回该文章页的正文和大纲。
// 只拦宽屏（≥1100px，与文章页侧栏同一断点）；窄屏点击仍是普通链接，行为不变。
// fetch 只取同目录下的文章页（itemPath 是相对路径），正文里若再被注入脚本也不会执行
// —— 与单篇文章页同一道 dangerousIn 闸保证过。
const PANE_SCRIPT = `<script>(function () {
  function tideListPane() {
    // 记住列表页的真实地址（replaceState 会改 location.href）——后续点击
    // 的相对链接按它解析，不再受已打开文章 URL 污染。
    var pageUrl = location.href.split('#')[0];
    var pane = document.getElementById('tide-pane');
    var list = document.querySelector('.tide-sidebar');
    if (!pane || !list) return;
    if (!window.matchMedia || !window.matchMedia('(min-width: 1100px)').matches) return;
    var links = function () { return Array.prototype.slice.call(list.querySelectorAll('.tide-sidebar-nav a')); };
    var clear = function () { while (pane.firstChild) pane.removeChild(pane.firstChild); };
    var placeholder = function () {
      var p = document.createElement('p');
      p.className = 'tide-pane-placeholder';
      p.textContent = '← 在左边选一篇文章';
      return p;
    };
    var setActive = function (el) {
      links().forEach(function (a) {
        if (a === el) a.setAttribute('aria-current', 'true');
        else a.removeAttribute('aria-current');
      });
    };
    // 大纲从取回文章的 h1–h3 生成；这些标题在发布时已有锚点（injectAnchors），
    // id 保留在右栏文档里，# 链接可直接跳转。
    function tideListPaneOutline(article) {
      var heads = article.querySelectorAll('h1,h2,h3');
      if (!heads.length) return null;
      var nav = document.createElement('nav');
      nav.className = 'toc pane-toc';
      Array.prototype.forEach.call(heads, function (h) {
        if (h.classList.contains('x-doc-title')) return; // 文档大标题不当大纲条目
        var a = document.createElement('a');
        a.href = '#' + h.id;
        a.textContent = h.textContent;
        a.setAttribute('data-toc', h.tagName[1]);
        nav.appendChild(a);
      });
      return nav;
    }
    var spy = function () {
      // 大纲面板在 #tide-pane-toc 宿主里（页面级浮动），不在 pane 内 —— 查文档全体。
      var tocLinks = Array.prototype.slice.call(document.querySelectorAll('#tide-pane-toc .pane-toc a[href^="#"]'));
      if (!tocLinks.length || !('IntersectionObserver' in window)) return;
      var map = {};
      tocLinks.forEach(function (a) {
        var k = a.getAttribute('href').slice(1);
        (map[k] = map[k] || []).push(a);
      });
      var obs = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          var group = map[entries[i].target.id];
          if (!group || !entries[i].isIntersecting) continue;
          tocLinks.forEach(function (p) { p.removeAttribute('aria-current'); });
          group.forEach(function (a) { a.setAttribute('aria-current', 'true'); });
        }
      }, { rootMargin: '-30% 0px -60% 0px' });
      tocLinks.forEach(function (a) {
        var el = document.getElementById(a.getAttribute('href').slice(1));
        if (el) obs.observe(el);
      });
    };
    // 正文里的相对路径（封面 imgs/…）是按文章页 URL 写的；注入到列表页文档
    // （URL 是 /article/）会解析到错误的地址 —— 404 就是封面不见的原因。
    // 注入前按文章自己的 URL 补全，与刷新直开文章页的表现一致。
    var absolutize = function (source, articleUrl) {
      Array.prototype.forEach.call(source.querySelectorAll('img[src]'), function (img) {
        var src = img.getAttribute('src');
        if (!src || /^[a-z]+:/i.test(src) || src[0] === '#' || src[0] === '/') return;
        try {
          img.setAttribute('src', new URL(src, articleUrl).href);
        } catch (e) {}
      });
    };
    var show = function (html, titleText, articleUrl) {
      clear();
      var doc = new DOMParser().parseFromString(html, 'text/html');
      // 封面区块（x-cover）在 .container 之外 —— 只搬 container 会永远丢封面。
      // 一并搬进右栏，跨文档节点用 importNode；absolutize 覆盖正文全部 img。
      var source = doc.body.querySelector('.container') || doc.body;
      absolutize(doc.body, articleUrl);
      var toc = tideListPaneOutline(source);
      var tocHost = document.getElementById('tide-pane-toc');
      // 宿主在 pane 外面，切文章时 clear() 清不到它 —— 自己清，防止大纲叠加。
      if (tocHost) while (tocHost.firstChild) tocHost.removeChild(tocHost.firstChild);
      if (toc && tocHost) tocHost.appendChild(toc);
      // 大纲区固定，正文包进 .tide-pane-body 自己滚 —— 两者互不遮挡。
      var body = document.createElement('div');
      body.className = 'tide-pane-body';
      // 标题与署名在文章页 body 顶层（.container 之外）——直接用原文的
      // <h1 class="x-doc-title">（34px/800 内联自带），点开与刷新后元素完全一致。
      var docTitle = doc.body.querySelector('.x-doc-title');
      if (docTitle) {
        body.appendChild(document.importNode(docTitle, true));
        var byline = doc.body.querySelector('.x-byline');
        if (byline) body.appendChild(document.importNode(byline, true));
      } else {
        var title = document.createElement('h2');
        title.className = 'pane-title';
        title.textContent = titleText || source.querySelector('title')?.textContent || '';
        body.appendChild(title);
      }
      var cover = doc.body.querySelector('.x-cover');
      if (cover) body.appendChild(document.importNode(cover, true));
      while (source.firstChild) body.appendChild(source.firstChild);
      // 页面级顶栏已在 <body> 顶部（与文章页同款），右栏不再重复搬 ——
      // 之前搬了一份，顶栏在页面上出现两遍。
      pane.appendChild(body);
      spy();
    };
    var load = function (el) {
      var url = el.getAttribute('href');
      // 用脚本启动时的页面 URL 做基数：replaceState 会把文档 URL 改成已打开
      // 的文章，后续点击的相对链接就解析错（/article/A/B/ → 404「没能加载」）。
      var absUrl = new URL(url, pageUrl).href;
      fetch(absUrl).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text();
      }).then(function (html) {
        show(html, el.textContent, absUrl);
        history.replaceState(null, '', absUrl);
      }).catch(function () {
        clear();
        pane.appendChild(placeholder());
        var p = document.createElement('p');
        p.textContent = '这篇文章没能加载出来。';
        pane.appendChild(p);
      });
    };
    list.addEventListener('click', function (ev) {
      var a = ev.target.closest ? ev.target.closest('.tide-sidebar-nav a') : null;
      if (!a) return;
      ev.preventDefault();
      setActive(a);
      load(a);
    });
  }
  document.addEventListener('DOMContentLoaded', tideListPane);
})();</script>`;

// 首页两栏的分隔条：拖动改左栏宽度（--tide-col-left，钳制在 240px ~ 容器 70%
// 之间），单击整栏折叠/翻回（.collapsed，正文独占全宽）。同样只服务宽屏。
const DIVIDER_SCRIPT = `<script>(function () {
  function tideListDivider() {
    var divider = document.getElementById('tide-divider');
    var layout = document.querySelector('.tide-layout.two-column');
    if (!divider || !layout) return;
    if (!window.matchMedia || !window.matchMedia('(min-width: 1100px)').matches) return;
    var MIN = 240, MAX_RATIO = 0.7, dragging = false, moved = false, startX = 0;
    var clamp = function (px) {
      var max = Math.round(layout.clientWidth * MAX_RATIO);
      return Math.max(MIN, Math.min(max, px));
    };
    function onMove(ev) {
      if (!dragging) return;
      if (Math.abs(ev.clientX - startX) > 5) moved = true;
      if (moved && !layout.classList.contains('collapsed')) {
        var rect = layout.getBoundingClientRect();
        layout.style.setProperty('--tide-col-left', clamp(ev.clientX - rect.left) + 'px');
      }
    }
    function onUp() {
      dragging = false;
      document.body.style.cursor = '';
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      // 没拖动过就是点击：左栏整栏折叠/翻回，正文独占全宽。
      if (!moved) layout.classList.toggle('collapsed');
    }
    divider.addEventListener('mousedown', function (ev) {
      ev.preventDefault();
      dragging = true; moved = false; startX = ev.clientX;
      document.body.style.cursor = 'col-resize';
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    });
  }
  document.addEventListener('DOMContentLoaded', tideListDivider);
})();</script>`;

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

function groupHtml(g) {
  const rows = g.items.map(linkHtml).join("\n");
  return `    <p class="tide-sidebar-group-title">${escapeHtml(g.name)}</p>
${rows}`;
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
    .map((g) => ({ ...g, name: groupName(g), items: g.items.sort(newestFirst) }))
    .sort((x, y) => (x.handle < y.handle ? -1 : x.handle > y.handle ? 1 : 0));
}

// 同一个 handle 的文章，作者名可能一种写法（Dan Koe）、另一种写法（DAN KOE）——
// 那是 X 账号的显示名，不是两个人。组标题只留一个：取出现最多的写法，
// 次数相同时取较短的（正常写法优先于全大写）。
function groupName(group) {
  const counts = new Map();
  for (const m of group.items) {
    const name = (m.author || "").trim();
    if (!name) continue;
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  if (!counts.size) return group.name;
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

// 把清单里同一个 handle 的作者名统一成一个。清单、列表页、文章页署名都用它 ——
// 三处不一致的话，同一个人会在三个地方长成三个名字。
export function unifyAuthorNames(articles) {
  const counts = new Map();
  for (const a of articles) {
    const handle = handleFromUrl(a.authorUrl);
    if (!handle) continue;
    if (!counts.has(handle)) counts.set(handle, new Map());
    const name = (a.author || "").trim();
    if (name) counts.get(handle).set(name, (counts.get(handle).get(name) || 0) + 1);
  }
  const canonical = new Map();
  for (const [handle, names] of counts) {
    let best = null;
    let bestCount = 0;
    for (const [name, n] of names) {
      if (n > bestCount || (n === bestCount && best && name.length < best.length)) {
        best = name;
        bestCount = n;
      }
    }
    if (best) canonical.set(handle, best);
  }
  return articles.map((a) => {
    const handle = handleFromUrl(a.authorUrl);
    if (!handle) return a;
    const name = canonical.get(handle);
    return name && a.author !== name ? { ...a, author: name } : a;
  });
}

export function renderListPage(articles) {
  const template = readFileSync(new URL("../templates/list.html", import.meta.url), "utf8");
  const items = groupByAuthor(articles).map(groupHtml).join("\n");

  return template
    .replace("{{TITLE}}", () => "潮汐 · 文章")
    .replace("{{DESCRIPTION}}", () => "潮汐「文章」区 —— X 上的好文，转成静态页面读。")
    .replace("{{ITEMS}}", () => items)
    .replace("{{THEME_SCRIPT}}", () => THEME_SCRIPT)
    .replace("{{PANE_SCRIPT}}", () => PANE_SCRIPT)
    .replace("{{DIVIDER_SCRIPT}}", () => DIVIDER_SCRIPT);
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
