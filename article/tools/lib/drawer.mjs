// 目录抽屉 —— 文章页那个「目录」按钮打开的东西。
//
// 文章页不再自带索引（左栏拆掉了）。但读者总得有个地方跳去别的文章，
// 所以顶栏上留一个「目录」按钮：点一下，从 /article/nav.json 取一份精简索引，
// 画成一个抽屉。
//
// 为什么是「点了才取」而不是「内联在页面里」：
// 内联的话每篇文章页都背着全站那份清单 —— 实测 45 篇时 4.1 KB/页，
// 平均占整页 11.7%，2000 篇时每页 160 KB。取一次则全站共用一份缓存，
// 而且文章页的体积与文章总数**完全无关**。

import { NAV_INDEX_URL } from "./nav.mjs";

// 顶栏上那个按钮。只有文章页要它 —— 列表页本来就有整份目录。
export const DRAWER_BUTTON = `<button class="tide-drawer-btn" type="button" data-drawer-toggle aria-expanded="false" aria-controls="tide-drawer">目录</button>`;

// 抽屉本体（空的 —— 内容等按钮按了才填）。
export const DRAWER_PANEL = `<div class="tide-drawer" id="tide-drawer" hidden>
  <div class="tide-drawer-panel" role="dialog" aria-label="文章目录">
    <div class="tide-drawer-head">
      <span class="tide-drawer-title">目录</span>
      <button class="tide-drawer-close" type="button" data-drawer-close aria-label="关闭目录">×</button>
    </div>
    <div class="tide-drawer-body" data-drawer-body>
      <p class="tide-drawer-status" data-drawer-status>正在取…</p>
    </div>
  </div>
</div>`;

// 样式。跟分享面板、阅读面板同一套形制（fixed 的浮层 + 卡片底）。
export const DRAWER_STYLE = `<style id="tide-drawer-style">
.tide-drawer-btn {
  background: none;
  border: 1px solid var(--border);
  border-radius: 3px;
  color: var(--text-tertiary);
  cursor: pointer;
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.16em;
  padding: 4px 10px;
  transition: color var(--transition-fast), border-color var(--transition-fast);
}
.tide-drawer-btn:hover { color: var(--accent); border-color: var(--accent); }
.tide-drawer-btn[aria-expanded="true"] { color: var(--accent); border-color: var(--accent); }

/* 抽屉：从左边滑出来，压在正文上面。 */
.tide-drawer {
  position: fixed;
  inset: 0;
  z-index: 90;
  background: rgba(0, 0, 0, 0.45);
}
.tide-drawer[hidden] { display: none; }

.tide-drawer-panel {
  position: absolute;
  top: 0;
  left: 0;
  bottom: 0;
  width: min(340px, 88vw);
  display: flex;
  flex-direction: column;
  background: var(--bg-primary);
  border-right: 1px solid var(--border);
  box-shadow: 14px 0 44px rgba(0, 0, 0, 0.35);
}

.tide-drawer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 14px 12px;
  border-bottom: 1px solid var(--border);
}
.tide-drawer-title {
  color: var(--text-tertiary);
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
}
.tide-drawer-close {
  background: none;
  border: 0;
  color: var(--text-tertiary);
  cursor: pointer;
  font-size: 20px;
  line-height: 1;
  padding: 4px 8px;
}
.tide-drawer-close:hover { color: var(--accent); }

.tide-drawer-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 8px 0 40px;
}

.tide-drawer-status {
  padding: 16px 14px;
  color: var(--text-tertiary);
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.08em;
}

.tide-drawer-group {
  padding: 0;
  margin: 0;
}
.tide-drawer-group-title {
  display: block;
  padding: 14px 14px 6px;
  color: var(--text-tertiary);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
}
.tide-drawer-group-count { margin-left: 6px; }
.tide-drawer-link {
  display: block;
  padding: 7px 14px;
  color: var(--text-secondary);
  font-family: var(--font-display);
  font-size: 15px;
  line-height: 1.45;
  text-decoration: none;
}
.tide-drawer-link:hover {
  color: var(--accent);
  background: var(--accent-dim);
}
.tide-drawer-link[aria-current="page"] {
  color: var(--accent);
  border-left: 2px solid var(--accent);
  padding-left: 12px;
}
.tide-drawer-empty {
  padding: 16px 14px;
  color: var(--text-tertiary);
  font-family: var(--font-mono);
  font-size: 11px;
}

/* 窄屏：抽屉占满宽度 —— 手指头要点得到。 */
@media (max-width: 520px) {
  .tide-drawer-panel { width: 100vw; }
  .tide-drawer-link { padding: 12px 14px; font-size: 16px; }
}

/* 触摸目标别太小 —— 手机上「目录」按钮是手指按的。 */
@media (max-width: 1099px) {
  .tide-drawer-btn {
    min-height: 44px;
    min-width: 44px;
    padding: 10px 16px;
  }
  .tide-drawer-close {
    min-width: 44px;
    min-height: 44px;
  }
}
</style>`;

// 脚本。
export const DRAWER_SCRIPT = `<script id="tide-drawer-script">
(function () {
  var INDEX_URL = ${JSON.stringify(NAV_INDEX_URL)};
  var root = document.getElementById('tide-drawer');
  var btn = document.querySelector('[data-drawer-toggle]');
  var body = document.querySelector('[data-drawer-body]');
  var closeBtn = document.querySelector('[data-drawer-close]');
  if (!root || !btn || !body) return;

  // 现在读的是哪一篇 —— 用来在抽屉里标出当前这条。
  var here = document.body.getAttribute('data-slug') || '';
  var cache = null;      // 取过的索引 —— 开着抽屉翻两次不用再取。
  var loading = null;    // 正在取的 promise —— 别连开两次就发两个请求。

  function open() {
    root.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    if (cache) { paint(cache); return; }
    if (loading) return;
    loading = fetch(INDEX_URL, { credentials: 'same-origin' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (data) {
        cache = data;
        loading = null;
        paint(data);
      })
      .catch(function (e) {
        loading = null;
        body.innerHTML = '';
        var p = document.createElement('p');
        p.className = 'tide-drawer-empty';
        p.textContent = '目录没取到 —— 点「文章」去列表页看看。';
        body.appendChild(p);
      });
  }

  function close() {
    root.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
  }

  function paint(data) {
    body.innerHTML = '';
    var groups = (data && data.groups) || [];
    if (!groups.length) {
      var empty = document.createElement('p');
      empty.className = 'tide-drawer-empty';
      empty.textContent = '还没有文章。';
      body.appendChild(empty);
      return;
    }
    groups.forEach(function (g) {
      var sec = document.createElement('section');
      sec.className = 'tide-drawer-group';
      var h = document.createElement('span');
      h.className = 'tide-drawer-group-title';
      h.appendChild(document.createTextNode(g.name || ''));
      var c = document.createElement('span');
      c.className = 'tide-drawer-group-count';
      c.textContent = String((g.items || []).length);
      h.appendChild(c);
      sec.appendChild(h);
      (g.items || []).forEach(function (it) {
        var a = document.createElement('a');
        a.className = 'tide-drawer-link';
        // 索引里带的是绝对路径（/article/<slug>/）。用相对路径的话，
        // 在「/article」这种没有末尾斜杠的地址上会解析到站点根下面去。
        a.href = it.href || ('/article/' + it.slug + '/');
        a.textContent = it.title || it.slug;
        a.setAttribute('data-slug', it.slug || '');
        if (here && here === it.slug) a.setAttribute('aria-current', 'page');
        sec.appendChild(a);
      });
      body.appendChild(sec);
    });
  }

  btn.addEventListener('click', function () {
    if (root.hidden) open(); else close();
  });
  if (closeBtn) closeBtn.addEventListener('click', close);
  // 点遮罩（面板以外的地方）也关。
  root.addEventListener('click', function (ev) {
    if (ev.target === root) close();
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && !root.hidden) close();
  });
})();
</script>`;
