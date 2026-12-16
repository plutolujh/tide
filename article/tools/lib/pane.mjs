// 列表页与文章页共用的两栏脚本。
//
// 形制统一的关键在这里：文章页把全文装在 #tide-pane 里，列表页点开一篇文章时
// 把文章页那一段原样搬过来 —— 所以「点开看到的」和「刷新后直开文章页看到的」
// 是同一份 DOM，不是两份长得差不多的东西。
//
// 三个脚本：目录高亮（两个页面共用一份）、就地打开、分隔条拖动。

// 目录滚动高亮：IntersectionObserver 观察参与目录的标题，进视口的标题对应的
// .toc 链接加 aria-current。一份目录两份 DOM（宽屏浮动面板、窄屏折叠 details）
// —— 同 href 的链接两边都要标，只标最后查到的那份会让另一份永远不亮。
// window.tideTocSpy 暴露出来：就地打开换文章后要重跑一次。
export const TOC_SPY_SCRIPT = `<script>(function () {
  function init() {
    if (window.tideTocObserver) {
      window.tideTocObserver.disconnect();
      window.tideTocObserver = null;
    }
    var links = Array.prototype.slice.call(document.querySelectorAll('.toc a[href^="#"]'));
    if (!links.length || !('IntersectionObserver' in window)) return;
    var map = {};
    links.forEach(function (a) {
      var k = a.getAttribute('href').slice(1);
      (map[k] = map[k] || []).push(a);
    });
    window.tideTocObserver = new IntersectionObserver(function (entries) {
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
      if (el) window.tideTocObserver.observe(el);
    });
  }
  window.tideTocSpy = init;
  document.addEventListener('DOMContentLoaded', init);
})();</script>`;

// 两栏的就地打开：左栏点一篇文章，右栏取回该文章页的正文和大纲。
// 只拦宽屏（≥1100px，与侧栏同一断点）；窄屏点击仍是普通链接，行为不变。
// fetch 只取同目录下的文章页（itemPath 是相对路径），正文里若再被注入脚本也不会执行
// —— 与单篇文章页同一道 dangerousIn 闸保证过。
export const PANE_SCRIPT = `<script>(function () {
  function tideListPane() {
    // 记住本页的真实地址（replaceState 会改 location.href）——后续点击的
    // 相对链接按它解析，不再受已打开文章 URL 污染。
    var pageUrl = location.href.split('#')[0];
    var pane = document.getElementById('tide-pane');
    var list = document.querySelector('.tide-sidebar');
    if (!pane || !list) return;
    // 初始右栏的内容（列表页是说明页，文章页是那篇全文）留一份快照 ——
    // 后退键回到初始地址时原样放回去，不必再取一次。
    var initialPaneHtml = pane.innerHTML;
    // 目录高亮：两个页面共用一份实现。
    if (window.tideTocSpy) window.tideTocSpy();
    // 只在宽屏就地取回正文；窄屏点击仍是普通导航。
    if (!window.matchMedia || !window.matchMedia('(min-width: 1100px)').matches) return;
    // 「继续读」那条链的也是一篇文章，但它不是索引里的条目 —— 索引的顺序、
    // 高亮、上下篇都只算它自己那条。
    var links = function () { return Array.prototype.slice.call(list.querySelectorAll('.tide-sidebar-nav a:not(.tide-continue-link)')); };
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
    // 正文里的相对路径（封面 imgs/…）是按文章页 URL 写的；注入到另一个文档里
    // 会解析到错误的地址 —— 404 就是封面不见的原因。注入前按文章自己的 URL
    // 补全，与刷新直开文章页的表现一致。
    var absolutize = function (source, articleUrl) {
      Array.prototype.forEach.call(source.querySelectorAll('img[src]'), function (img) {
        var src = img.getAttribute('src');
        if (!src || /^[a-z]+:/i.test(src) || src[0] === '#' || src[0] === '/') return;
        try {
          img.setAttribute('src', new URL(src, articleUrl).href);
        } catch (e) {}
      });
    };
    // 文章页与列表页是同一套框架：文章页的 #tide-pane 里装的就是全文（连页脚
    // 一起），这里整段搬过去 —— 点开看到的就是刷新后看到的，一个像素都不差。
    // 跨文档搬节点用 importNode。
    var show = function (doc, articleUrl) {
      // 走之前先把上一篇的位置存下来（阅读脚本在听这个事件）。
      pane.dispatchEvent(new CustomEvent('tide:leaving'));
      clear();
      absolutize(doc.body, articleUrl);
      var src = doc.getElementById('tide-pane');
      if (src) {
        Array.prototype.slice.call(src.childNodes).forEach(function (n) {
          pane.appendChild(document.importNode(n, true));
        });
      }
      // 大纲面板在 pane 外面，切文章时 clear() 清不到它 —— 自己清，防止叠加。
      var tocHost = document.getElementById('tide-pane-toc');
      if (tocHost) while (tocHost.firstChild) tocHost.removeChild(tocHost.firstChild);
      var srcToc = doc.getElementById('tide-pane-toc');
      if (srcToc && tocHost) {
        Array.prototype.slice.call(srcToc.childNodes).forEach(function (n) {
          tocHost.appendChild(document.importNode(n, true));
        });
      }
      // 分享面板也在 pane 外面，里面装的是当前这篇文章的二维码与地址。
      // 打开别的文章时把它一起换掉 —— 不然分享出去的会是上一篇。
      // 地址、标题、封面在 inner 自己的 data-* 属性上，innerHTML 换不掉，
      // 得一个个搬过去。
      var srcShare = doc.getElementById('tide-share-panel-inner');
      var hostShare = document.getElementById('tide-share-panel-inner');
      if (srcShare && hostShare) {
        hostShare.innerHTML = srcShare.innerHTML;
        ['data-share-url', 'data-share-title', 'data-share-desc', 'data-share-img', 'data-share-img-chat']
          .forEach(function (name) {
            var v = srcShare.getAttribute(name);
            if (v === null) hostShare.removeAttribute(name);
            else hostShare.setAttribute(name, v);
          });
      }
      if (window.tideTocSpy) window.tideTocSpy();
      pane.dispatchEvent(new CustomEvent('tide:shown', { detail: { url: articleUrl } }));
    };
    var load = function (el, push) {
      var url = el.getAttribute('href');
      // 用脚本启动时的页面 URL 做基数：地址栏会改成已打开的文章，
      // 后续点击的相对链接就解析错（/article/A/B/ → 404「没能加载」）。
      var absUrl = new URL(url, pageUrl).href;
      fetch(absUrl).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text();
      }).then(function (html) {
        var doc = new DOMParser().parseFromString(html, 'text/html');
        show(doc, absUrl);
        // pushState 而不是 replaceState —— 后退键要能一篇篇退回去，
        // 而不是直接离开站点。
        if (push !== false) history.pushState({ tide: 1 }, '', absUrl);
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
      // 点的是「继续读」那条：找左栏里对应的那篇，标记它、打开它。
      var target = a;
      if (a.classList.contains('tide-continue-link')) {
        var items = links();
        for (var i = 0; i < items.length; i++) {
          if (items[i].getAttribute('href') === a.getAttribute('href')) { target = items[i]; break; }
        }
      }
      setActive(target);
      load(target);
    });

    // 后退键：回到初始地址就把右栏恢复成初始样子（列表页的说明页，
    // 或文章页自己那篇全文）；回到别的文章就把它取回来。
    window.addEventListener('popstate', function () {
      var url = location.href.split('#')[0];
      if (url === pageUrl) {
        pane.dispatchEvent(new CustomEvent('tide:leaving'));
        pane.innerHTML = initialPaneHtml;
        setActive(null);
        pane.dispatchEvent(new CustomEvent('tide:shown', { detail: { url: url } }));
        return;
      }
      var el = null;
      var items = links();
      for (var i = 0; i < items.length; i++) {
        var abs = new URL(items[i].getAttribute('href'), pageUrl).href;
        if (abs === url) { el = items[i]; break; }
      }
      if (el) setActive(el);
      fetch(url).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text();
      }).then(function (html) {
        var doc = new DOMParser().parseFromString(html, 'text/html');
        show(doc, url);
      }).catch(function () {
        window.location.href = url;
      });
    });
  }
  document.addEventListener('DOMContentLoaded', tideListPane);
})();</script>`;

// 两栏的分隔条：拖动改左栏宽度（--tide-col-left，钳制在 240px ~ 容器 70%
// 之间），单击整栏折叠/翻回（.collapsed，正文独占全宽）。同样只服务宽屏。
export const DIVIDER_SCRIPT = `<script>(function () {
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
