// 左栏导航的搜索框与统计 —— 列表页和文章页共用同一份左栏，
// 所以这两样也必须长得一样、行为一样。
//
// 左栏就是全部文章（现在 23 篇、13 个作者组），只会越来越长。
// 搜索框管「找得到」，统计管「有多少」，作者分组可折叠管「能收起」。

// 搜索框 + 篇数统计。total 是文章总数，authors 是作者组数。
export function navToolsHtml({ total = 0, authors = 0 } = {}) {
  const n = Number(total) || 0;
  const a = Number(authors) || 0;
  return `    <div class="tide-nav-tools">
      <input type="search" id="tide-nav-search" class="tide-nav-search" placeholder="搜索标题或作者" aria-label="搜索文章标题或作者" autocomplete="off">
      <p class="tide-nav-count">${n} 篇文章 · ${a} 位作者</p>
    </div>`;
}

// 空结果提示（默认藏着，搜不到才出现）。
export const NAV_EMPTY_HTML = `    <p class="tide-nav-empty" id="tide-nav-empty" hidden>没有匹配的文章</p>`;

// 搜索 + 折叠的脚本。两个页面共用一份。
//
// 折叠状态记在 localStorage 里 —— 读者收起「Addy Osmani」那 5 篇之后点进一篇文章，
// 回到列表页时那 5 篇还该是收着的；不然这个功能等于每次都要重新收一遍。
export const NAV_SEARCH_SCRIPT = `<script>
(function () {
  var input = document.getElementById('tide-nav-search');
  var nav = document.getElementById('tide-nav-index');
  if (!input || !nav) return;
  var groups = Array.prototype.slice.call(nav.querySelectorAll('.tide-nav-group'));
  var empty = document.getElementById('tide-nav-empty');
  var KEY = 'tide-nav-collapsed';

  function readCollapsed() {
    try {
      var raw = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch (e) {
      return [];
    }
  }

  function writeCollapsed() {
    var ids = [];
    groups.forEach(function (g) {
      if (g.getAttribute('data-collapsed') === '1') ids.push(g.getAttribute('data-group'));
    });
    try { localStorage.setItem(KEY, JSON.stringify(ids)); } catch (e) {}
  }

  // 初始状态：读者收起过的组保持收起；当前文章所在的组永远展开
  // （不然读者在文章页上找不到自己在哪一篇）。
  var collapsed = readCollapsed();
  groups.forEach(function (g) {
    var id = g.getAttribute('data-group');
    if (collapsed.indexOf(id) !== -1) g.setAttribute('data-collapsed', '1');
    if (g.getAttribute('data-current') === '1') {
      g.open = true;
      return;
    }
    g.open = g.getAttribute('data-collapsed') !== '1';
  });

  // 折叠状态跟着 summary 的点击走。details 的 toggle 事件是异步派发的，
  // 搜索也会改 open —— 所以这里读「点击之后」的 open，而不是监听 toggle。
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

  input.addEventListener('input', function () {
    var q = input.value.trim().toLowerCase();
    var hits = 0;
    groups.forEach(function (g) {
      var author = (g.getAttribute('data-author') || '').toLowerCase();
      var authorHit = q !== '' && author.indexOf(q) !== -1;
      var links = Array.prototype.slice.call(g.querySelectorAll('a'));
      var shown = 0;
      links.forEach(function (a) {
        var text = (a.textContent || '').toLowerCase();
        var ok = q === '' || authorHit || text.indexOf(q) !== -1;
        a.hidden = !ok;
        if (ok) shown++;
      });
      if (q === '') {
        g.hidden = false;
        g.open = g.getAttribute('data-current') === '1' || g.getAttribute('data-collapsed') !== '1';
      } else if (shown > 0) {
        g.hidden = false;
        g.open = true;   // 命中的组要展开，否则命中项藏在折起来的地方看不见
      } else {
        g.hidden = true;
      }
      hits += shown;
    });
    if (empty) empty.hidden = !(q !== '' && hits === 0);
  });
})();
</script>`;
