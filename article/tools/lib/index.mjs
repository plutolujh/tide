// 索引页的行为 —— 样式、排列、搜索。
//
// 三件事：
//   · 样式：默认样式（两栏）还是块状样式（卡片墙）。记在 localStorage 里。
//   · 排列：作者 / 来源 / 时间 / 标题。也记在 localStorage 里。
//   · 搜索：左栏和卡片墙一起筛。
//
// 换排列时脚本不重建文章节点，只把它们挪到新的组里 —— 排序键写在
// 元素的 data-* 上（构建时算好），所以不需要另外带一份 JSON 数据。
//
// 构建时的那份规则（arrangeArticles）和这里的重排必须一模一样，
// 否则读者换一种排列，顺序会跳。

import { groupByAuthor, groupBySite, newestFirst, byName, LOCALE } from "./group.mjs";
import { escapeHtml } from "./text.mjs";

/**
 * 每篇文章身上带的那几个排序键 —— 页面上的重排脚本靠它们把文章挪来挪去，
 * 不用另外塞一份 JSON 数据过去。
 *
 * @param {object} m 文章
 * @param {string} groupName 作者组名（按作者排列时用）
 * @param {string} handle 分组键（X 的账号名 / 网页文章的域名）
 */
export function articleDataAttrs(m, groupName = "", handle = "") {
  return [
    `data-slug="${escapeHtml(m.slug || "")}"`,
    `data-title="${escapeHtml(m.title || "")}"`,
    `data-handle="${escapeHtml(handle)}"`,
    `data-author="${escapeHtml(groupName || m.author || "")}"`,
    `data-site="${escapeHtml(m.source || "")}"`,
    `data-date="${escapeHtml(m.published || "")}"`,
  ].join(" ");
}

// 四种排列。id 会写进 URL 和 localStorage，别随便改。
export const ARRANGEMENTS = [
  { id: "author", label: "作者" },
  { id: "site", label: "来源" },
  { id: "date", label: "时间" },
  { id: "title", label: "标题" },
];

export const DEFAULT_ARRANGEMENT = "author";

/**
 * 按某种排列把文章分组（构建时用）。
 *
 * @param {object[]} articles 清单里的文章
 * @param {string} mode author | site | date | title
 * @returns {{key:string, name:string, items:object[]}[]}
 */
export function arrangeArticles(articles, mode = DEFAULT_ARRANGEMENT) {
  const list = (articles || []).filter(Boolean);
  if (mode === "author") return groupByAuthor(list);
  if (mode === "site") return groupBySite(list);
  if (mode === "date") {
    return [{ key: "", name: "", items: [...list].sort(newestFirst) }];
  }
  if (mode === "title") {
    return [
      {
        key: "",
        name: "",
        items: [...list].sort((a, b) => byName(a.title || "", b.title || "")),
      },
    ];
  }
  throw new Error(`不认识的排列方式：${mode}`);
}

// 页面上的脚本。列表页和文章页共用一份 —— 文章页的左栏也是这份索引，
// 读者在列表页选了「按标题」，进文章页左栏也跟着换。
export const INDEX_SCRIPT = `<script>
(function () {
  var LOCALE = ${JSON.stringify(LOCALE)};
  var STYLE_KEY = 'tide-list-style';
  var ARRANGE_KEY = 'tide-list-arrange';

  var nav = document.getElementById('tide-nav-index');
  var gallery = document.getElementById('tide-gallery');
  var controls = document.getElementById('tide-list-controls');
  var layout = document.getElementById('tide-default-layout');
  var empty = document.getElementById('tide-nav-empty');
  var groups = nav ? nav.querySelectorAll('.tide-nav-group') : [];

  function read(key, fallback) {
    try { return localStorage.getItem(key) || fallback; } catch (e) { return fallback; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, value); } catch (e) {}
  }
  var LEAD_PUNCT = /^[\s"'“”‘’「」『』（）()【】《》\[\]·、,.:;!?\u2014\u2026-]+/;
  function scriptRank(s) {
    var t = String(s).trim().replace(LEAD_PUNCT, "");
    return /[\u3400-\u9fff\uf900-\ufaff]/.test(t.charAt(0)) ? 1 : 0;
  }
  function byName(a, b) {
    // 拉丁字母在前，中文按拼音在后 —— 跟构建时同一套规则。
    var ra = scriptRank(a);
    var rb = scriptRank(b);
    if (ra !== rb) return ra - rb;
    return String(a).localeCompare(String(b), LOCALE);
  }

  // ---- 折叠状态（老功能，从 navsearch 搬过来的）----

  function readCollapsed() {
    try {
      var raw = JSON.parse(localStorage.getItem('tide-nav-collapsed') || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch (e) { return []; }
  }
  function writeCollapsed() {
    var ids = [];
    if (nav) {
      Array.prototype.slice.call(nav.querySelectorAll('.tide-nav-group')).forEach(function (g) {
        if (g.getAttribute('data-collapsed') === '1') ids.push(g.getAttribute('data-group'));
      });
    }
    try { localStorage.setItem('tide-nav-collapsed', JSON.stringify(ids)); } catch (e) {}
  }
  function applyCollapsed() {
    groups = nav ? nav.querySelectorAll('.tide-nav-group') : [];
    var collapsed = readCollapsed();
    groups.forEach(function (g) {
      var id = g.getAttribute('data-group');
      if (collapsed.indexOf(id) !== -1) g.setAttribute('data-collapsed', '1');
      else g.removeAttribute('data-collapsed');
      if (g.getAttribute('data-current') === '1') { g.open = true; return; }
      g.open = g.getAttribute('data-collapsed') !== '1';
    });
  }

  // ---- 分组与排序（跟构建时同一套规则）----

  function groupKey(el, mode) {
    if (mode === 'author') return el.getAttribute('data-handle') || '';
    if (mode === 'site') return el.getAttribute('data-site') || '';
    return '';
  }
  function groupName(el, mode) {
    if (mode === 'author') return el.getAttribute('data-author') || '';
    if (mode === 'site') return el.getAttribute('data-site') || '';
    return '';
  }
  function sortedItems(items, mode) {
    if (mode === 'title') {
      return items.slice().sort(function (a, b) {
        return byName(a.getAttribute('data-title') || '', b.getAttribute('data-title') || '');
      });
    }
    return items.slice().sort(function (a, b) {
      var da = a.getAttribute('data-date') || '';
      var db = b.getAttribute('data-date') || '';
      if (da === db) return 0;
      return da < db ? 1 : -1;
    });
  }
  function groupElements(elements, mode) {
    var map = {};
    var order = [];
    elements.forEach(function (el) {
      var key = groupKey(el, mode);
      if (!map[key]) {
        map[key] = { key: key, name: groupName(el, mode), items: [] };
        order.push(key);
      }
      map[key].items.push(el);
    });
    var out = order.map(function (key) {
      return { key: key, name: map[key].name, items: sortedItems(map[key].items, mode) };
    });
    out.sort(function (a, b) { return byName(a.name, b.name); });
    return out;
  }

  // ---- 左栏重排 ----

  function rebuildNav(mode) {
    if (!nav) return;
    var links = Array.prototype.slice.call(nav.querySelectorAll('a[data-slug]'));
    if (!links.length) return;
    var list = groupElements(links, mode);
    Array.prototype.slice.call(nav.querySelectorAll('details.tide-nav-group')).forEach(function (d) {
      d.remove();
    });
    list.forEach(function (g) {
      var d = document.createElement('details');
      d.className = 'tide-nav-group';
      d.setAttribute('data-group', g.key);
      d.setAttribute('data-author', g.name);
      var s = document.createElement('summary');
      s.className = 'tide-sidebar-group-title';
      s.appendChild(document.createTextNode(g.name));
      var c = document.createElement('span');
      c.className = 'tide-group-count';
      c.textContent = String(g.items.length);
      s.appendChild(c);
      d.appendChild(s);
      var current = false;
      g.items.forEach(function (el) {
        d.appendChild(el);
        if (el.getAttribute('aria-current') === 'true') current = true;
      });
      if (current) { d.setAttribute('data-current', '1'); d.open = true; }
      if (empty) nav.insertBefore(d, empty);
      else nav.appendChild(d);
    });
    applyCollapsed();
  }

  // ---- 卡片墙重排 ----

  function rebuildGallery(mode) {
    if (!gallery) return;
    var cards = Array.prototype.slice.call(gallery.querySelectorAll('.tide-card[data-slug]'));
    if (!cards.length) return;
    var list = groupElements(cards, mode);
    Array.prototype.slice.call(gallery.querySelectorAll('.tide-gallery-group')).forEach(function (s) {
      s.remove();
    });
    list.forEach(function (g) {
      var sec = document.createElement('section');
      sec.className = 'tide-gallery-group';
      sec.setAttribute('data-group', g.key);
      if (g.name) {
        var h = document.createElement('h2');
        h.className = 'tide-gallery-group-title';
        h.appendChild(document.createTextNode(g.name));
        var c = document.createElement('span');
        c.className = 'tide-gallery-group-count';
        c.textContent = String(g.items.length);
        h.appendChild(c);
        sec.appendChild(h);
      }
      var grid = document.createElement('div');
      grid.className = 'tide-gallery-cards';
      g.items.forEach(function (el) { grid.appendChild(el); });
      sec.appendChild(grid);
      gallery.appendChild(sec);
    });
  }

  // ---- 搜索 ----

  var query = '';

  function applyFilter() {
    var q = query.trim().toLowerCase();
    if (nav) {
      var hits = 0;
      Array.prototype.slice.call(nav.querySelectorAll('.tide-nav-group')).forEach(function (g) {
        var author = (g.getAttribute('data-author') || '').toLowerCase();
        var authorHit = q !== '' && author.indexOf(q) !== -1;
        var shown = 0;
        Array.prototype.slice.call(g.querySelectorAll('a[data-slug]')).forEach(function (a) {
          var text = (a.textContent || '').toLowerCase();
          // 作者名要按**每条链接自己**的 data-author 找，不能只看组名 ——
          // 组名按排列来：按作者排列时组名是作者名，按来源/时间/标题
          // 排列时整个左栏就一个组、组名是空的。只看组名的话，换了排列
          // 搜作者名就一个都搜不到。
          var own = (a.getAttribute('data-author') || '').toLowerCase();
          var ownHit = q !== '' && own.indexOf(q) !== -1;
          var ok = q === '' || authorHit || ownHit || text.indexOf(q) !== -1;
          a.hidden = !ok;
          if (ok) shown++;
        });
        if (q === '') {
          g.hidden = false;
        } else if (shown > 0) {
          g.hidden = false;
          g.open = true;
        } else {
          g.hidden = true;
        }
        hits += shown;
      });
      if (empty) empty.hidden = !(q !== '' && hits === 0);
    }
    if (gallery) {
      Array.prototype.slice.call(gallery.querySelectorAll('.tide-card[data-slug]')).forEach(function (c) {
        var text = (c.getAttribute('data-title') || '').toLowerCase();
        var author = (c.getAttribute('data-author') || '').toLowerCase();
        c.hidden = !(q === '' || text.indexOf(q) !== -1 || author.indexOf(q) !== -1);
      });
      Array.prototype.slice.call(gallery.querySelectorAll('.tide-gallery-group')).forEach(function (s) {
        var visible = s.querySelectorAll('.tide-card[data-slug]:not([hidden])').length;
        s.hidden = q !== '' && visible === 0;
      });
    }
  }

  // ---- 样式 ----

  function applyStyle(style) {
    if (!controls) return;
    if (layout) layout.hidden = style !== 'default';
    if (gallery) gallery.hidden = style !== 'gallery';
    Array.prototype.slice.call(controls.querySelectorAll('[data-style]')).forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-style') === style ? 'true' : 'false');
    });
  }

  // ---- 排列 ----

  function applyArrange(mode) {
    // 左栏在文章页也有 —— 那里没有控制条，但排列照样要跟着走。
    rebuildNav(mode);
    rebuildGallery(mode);
    if (controls) {
      Array.prototype.slice.call(controls.querySelectorAll('[data-arrange]')).forEach(function (b) {
        b.setAttribute('aria-pressed', b.getAttribute('data-arrange') === mode ? 'true' : 'false');
      });
    }
    applyFilter();
  }

  // ---- 接线 ----

  if (nav) {
    nav.addEventListener('click', function (ev) {
      var summary = ev.target && ev.target.closest ? ev.target.closest('summary') : null;
      if (!summary) return;
      var group = summary.parentElement;
      if (!group || !group.classList.contains('tide-nav-group')) return;
      setTimeout(function () {
        if (group.open) group.removeAttribute('data-collapsed');
        else group.setAttribute('data-collapsed', '1');
        writeCollapsed();
      }, 0);
    });
  }

  Array.prototype.slice.call(document.querySelectorAll('[data-tide-search]')).forEach(function (input) {
    input.addEventListener('input', function () {
      query = input.value;
      // 两个搜索框（控制条上的、左栏里的）共用一个查询词。
      Array.prototype.slice.call(document.querySelectorAll('[data-tide-search]')).forEach(function (other) {
        if (other !== input && other.value !== input.value) other.value = input.value;
      });
      applyFilter();
    });
  });

  if (controls) {
    controls.addEventListener('click', function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest('button') : null;
      if (!btn) return;
      var style = btn.getAttribute('data-style');
      if (style) {
        write(STYLE_KEY, style);
        applyStyle(style);
        return;
      }
      var mode = btn.getAttribute('data-arrange');
      if (mode) {
        write(ARRANGE_KEY, mode);
        applyArrange(mode);
      }
    });
  }

  // ---- 起手 ----

  var style = read(STYLE_KEY, 'default');
  var mode = read(ARRANGE_KEY, 'author');
  applyStyle(style);
  applyArrange(mode);
  applyCollapsed();
})();
</script>`;
