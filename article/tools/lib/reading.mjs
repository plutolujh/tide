// 阅读体验 —— 进度、位置、接着读。
//
// 正文在右栏里自己滚（宽屏），浏览器的滚动条一动不动 —— 读者不知道读到
// 哪儿了，也找不回上次的位置。这份脚本补上这几件事：
//
//   · 进度条：右栏顶上一条细线，显示这篇读到百分之几；
//   · 位置：每篇读到哪儿记在本地，下次打开回到原处，左栏标一句「42%」；
//   · 接着读：左栏顶上给一条「继续读」，文末给「上一篇 / 下一篇」。
//
// 位置存百分比不存像素 —— 换个屏幕宽度、字号，百分比还能对上。

export const READING_SCRIPT = `<script>(function () {
  var STORE = 'tide-read';
  var WIDE = '(min-width: 1100px)';
  var pane = document.getElementById('tide-pane');
  var nav = document.getElementById('tide-nav-index');
  if (!pane) return;

  // ---- 读到哪儿了（本地）----

  function readStore() {
    try {
      var raw = JSON.parse(localStorage.getItem(STORE) || '{}');
      return raw && typeof raw === 'object' ? raw : {};
    } catch (e) { return {}; }
  }
  function writeStore(s) {
    try { localStorage.setItem(STORE, JSON.stringify(s)); } catch (e) {}
  }

  // 当前这篇文章：左栏里高亮的那条（点开哪篇就是哪篇）。
  function currentLink() {
    if (!nav) return null;
    var links = nav.querySelectorAll('a[data-slug]:not(.tide-continue-link)');
    for (var i = 0; i < links.length; i++) {
      if (links[i].getAttribute('aria-current') === 'true') return links[i];
    }
    return null;
  }
  function currentSlug() {
    var a = currentLink();
    return a ? (a.getAttribute('data-slug') || '') : '';
  }

  // ---- 回到顶部 ----
  //
  // 读到一半想回顶 —— 得有个一直能按的东西。文中没有「上」这个方向，
  // 光靠滚轮和拖滚动条回去要很久。
  //
  // 按钮挂在 body 上，不挂在右栏里：右栏换文章时会被清空（见 lib/pane.mjs），
  // 挂在那儿按一下它自己就没了。
  //
  // 宽屏正文在右栏里滚、窄屏整页滚 —— scroller() 分得清这两种，
  // 回顶也得滚对的那个。
  var topBtn = document.createElement('button');
  topBtn.type = 'button';
  topBtn.className = 'tide-top-btn';
  topBtn.setAttribute('aria-label', '回到顶部');
  topBtn.title = '回到顶部';
  topBtn.textContent = '\u2191';
  document.body.appendChild(topBtn);

  // 点了回顶就清掉这篇记着的位置 —— 主动回顶是「从头再读一遍」的意思。
  // 不清的话，一刷新又被拽回原来读到的地方，白按了。
  //
  // clearing 这段时间里不存位置：回顶的滚动过程一路触发 scroll 事件，
  // 存下来的会是「滚到一半」的那个位置。
  var clearing = false;
  var clearTimer = null;

  function clearPosition(slug) {
    slug = slug || currentSlug();
    if (!slug) return;
    var store = readStore();
    if (!store[slug]) return;
    delete store[slug];
    writeStore(store);
    // 左栏那条百分比和「继续读」都要跟着变。
    paintSidebar();
  }

  function scrollToTop() {
    var el = scroller();
    // 读者说了「少动效」就直接跳 —— 别替他们决定。
    var smooth = true;
    try {
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) smooth = false;
    } catch (e) {}
    if (el === pane) {
      if (el.scrollTo) el.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
      else el.scrollTop = 0;
    } else {
      window.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
    }
  }

  topBtn.addEventListener('click', function () {
    clearing = true;
    // 存位置的定时器还挂着的话，先撤掉 —— 不然它会在回顶之后
    // 把「滚到一半」的位置又存回去。
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    clearPosition(shownSlug || currentSlug());
    scrollToTop();
    // 滚到顶了就把标志放下来 —— 标志是用来拦滚动过程中的位置存储的，
    // 回到顶之后就该恢复正常的存储。
    //
    // 兜底：读者中途打断滚动（或者浏览器压根没滚），标志也得放下来，
    // 否则这篇以后都不记位置了。
    if (clearTimer) clearTimeout(clearTimer);
    var release = function () {
      if (progress() <= 0.001) {
        clearing = false;
        return;
      }
      clearTimer = setTimeout(release, 200);
    };
    clearTimer = setTimeout(release, 200);
  });

  // 按钮钉在正文列的右缘 —— 不是视口的右缘。
  //
  // 宽屏上布局是居中的（最宽 1560px），视口右边空着的地方不是正文；
  // 正文右边还有一个浮动的大纲面板。按视口定位会把按钮甩到站点外面去。
  //
  // 量一下正文容器的右缘 —— 宽屏窄屏一个规则管住：
  // 宽屏时正文列靠左，右缘就是列的右边；窄屏时正文列撑满，右缘就是版心右边。
  function placeTopBtn() {
    // 列表页刚打开时右栏里还没有正文 —— 量右栏本身。
    var el = pane.querySelector('.container') || pane.querySelector('.tide-pane-body') || pane;
    if (!el) return;
    var r = el.getBoundingClientRect();
    if (!r.width) return;
    var right = Math.round(window.innerWidth - r.right);
    // 别贴到屏幕边上 —— 至少留 16px。
    topBtn.style.right = Math.max(16, right) + 'px';
  }

  // 读过一段才出现 —— 一进页面就杵着一个按钮没有意义。
  function paintTop() {
    var on = !!shownSlug && progress() > 0.1;
    if (on !== topBtn.classList.contains('is-on')) {
      topBtn.classList.toggle('is-on', on);
      if (on) placeTopBtn();
    }
  }

  // ---- 进度条 ----

  var bar = document.createElement('div');
  bar.className = 'tide-progress';
  bar.setAttribute('aria-hidden', 'true');
  var fill = document.createElement('span');
  bar.appendChild(fill);

  function attachBar() {
    if (bar.parentNode !== pane) pane.insertBefore(bar, pane.firstChild);
  }

  // 谁在滚：宽屏是右栏，窄屏是整页。断点跟布局一致。
  function scroller() {
    if (window.matchMedia && window.matchMedia(WIDE).matches) return pane;
    return document.scrollingElement || document.documentElement;
  }
  function scrollTopOf(el) {
    return el === pane ? pane.scrollTop : (window.pageYOffset || document.documentElement.scrollTop || 0);
  }
  function progress() {
    var el = scroller();
    var h = el.scrollHeight - el.clientHeight;
    if (h <= 0) return 0;
    var p = scrollTopOf(el) / h;
    return p < 0 ? 0 : p > 1 ? 1 : p;
  }
  function paint() {
    fill.style.width = (progress() * 100).toFixed(2) + '%';
  }

  // ---- 存位置 ----

  var saveTimer = null;
  // 右栏里现在开着的是哪一篇。左栏的高亮在点开之前就换了 —— 存位置得用
  // 开着的那篇的 slug，不然上一篇的进度会记到新文章头上。
  var shownSlug = '';
  function savePosition(slug) {
    slug = slug || currentSlug();
    if (!slug) return;
    var p = progress();
    var store = readStore();
    // 收起过的那篇，别因为又读了一段就冒出来。
    var wasHidden = store[slug] && store[slug].hide;
    if (p >= 0.97) {
      // 读完了 —— 记住读完了，就不用再记位置，也不再出现在「继续读」里。
      store[slug] = { p: 100, t: Date.now(), done: 1 };
    } else if (p < 0.02) {
      return;
    } else {
      store[slug] = { p: Math.round(p * 100), t: Date.now() };
      if (wasHidden) store[slug].hide = 1;
    }
    writeStore(store);
    paintSidebar();
  }
  function scheduleSave() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(savePosition, 600);
  }

  // ---- 恢复位置 ----

  function restorePosition(slug) {
    if (!slug) return;
    var rec = readStore()[slug];
    var el = scroller();
    if (!rec || rec.done) {
      // 没读过的那篇要从头开始 —— 右栏的滚动位置是上一篇留下的，
      // 不清掉的话，读者一打开新文章就落在半截上。
      if (el === pane) pane.scrollTop = 0;
      else window.scrollTo(0, 0);
      paint();
      return;
    }
    // 内容刚搬进来，浏览器还没算过高度 —— 这时候设滚动位置会被夹成 0。
    // 等下一帧再设。
    var apply = function () {
      var sc = scroller();
      var h = sc.scrollHeight - sc.clientHeight;
      if (h <= 0) return;
      var top = h * (rec.p / 100);
      if (sc === pane) pane.scrollTop = top;
      else window.scrollTo(0, top);
      paint();
    };
    if (window.requestAnimationFrame) window.requestAnimationFrame(apply);
    else setTimeout(apply, 0);
  }

  // ---- 左栏：读到哪儿了 + 继续读 ----

  function paintSidebar() {
    var store = readStore();
    if (nav) {
      var links = nav.querySelectorAll('a[data-slug]:not(.tide-continue-link)');
      for (var i = 0; i < links.length; i++) {
        var a = links[i];
        var rec = store[a.getAttribute('data-slug')];
        if (rec && !rec.done && rec.p > 4) a.setAttribute('data-read', String(rec.p));
        else a.removeAttribute('data-read');
      }
    }
    paintContinue(store);
  }

  // 最近读过、还没读完的那一篇。
  function latestUnread(store) {
    var best = null;
    for (var k in store) {
      if (!Object.prototype.hasOwnProperty.call(store, k)) continue;
      var rec = store[k];
      if (!rec || rec.done || rec.hide) continue;
      if (!best || (rec.t || 0) > (best.rec.t || 0)) best = { slug: k, rec: rec };
    }
    return best;
  }

  function paintContinue(store) {
    if (!nav) return;
    var old = document.getElementById('tide-continue');
    var best = latestUnread(store || readStore());
    if (!best) {
      if (old) old.remove();
      return;
    }
    // 还是同一篇 —— 只更新百分比，别把按钮重建了（重建会吃掉正在点的那一下）。
    if (old && old.getAttribute('data-slug') === best.slug) {
      var pctOld = old.querySelector('.tide-continue-pct');
      if (pctOld) pctOld.textContent = best.rec.p + '%';
      return;
    }
    // 标题从左栏那条链接上取 —— 那里已经有作者归一过的名字。
    var title = best.slug;
    var links = nav.querySelectorAll('a[data-slug]:not(.tide-continue-link)');
    for (var i = 0; i < links.length; i++) {
      if (links[i].getAttribute('data-slug') === best.slug) {
        title = links[i].textContent;
        break;
      }
    }
    var el = old || document.createElement('p');
    el.className = 'tide-continue';
    el.id = 'tide-continue';
    el.setAttribute('data-slug', best.slug);
    el.innerHTML = '';
    var label = document.createElement('span');
    label.className = 'tide-continue-label';
    label.textContent = '继续读';
    var link = document.createElement('a');
    link.className = 'tide-continue-link';
    link.setAttribute('href', best.slug + '/');
    link.setAttribute('data-slug', best.slug);
    link.textContent = title;
    var pct = document.createElement('em');
    pct.className = 'tide-continue-pct';
    pct.textContent = best.rec.p + '%';
    var x = document.createElement('button');
    x.type = 'button';
    x.className = 'tide-continue-close';
    x.setAttribute('aria-label', '收起这条');
    x.title = '收起这条';
    x.textContent = '\u00d7';
    x.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      var store = readStore();
      var rec = store[best.slug];
      if (rec) { rec.hide = 1; writeStore(store); }
      // 只收起这一条 —— 位置还留着，左栏那篇文章后面仍写着百分比。
      // 换一篇读，它就指向新的那篇。
      paintContinue(store);
    });
    el.appendChild(label);
    el.appendChild(link);
    el.appendChild(pct);
    el.appendChild(x);
    if (!old) nav.insertBefore(el, nav.firstChild);
  }

  // ---- 文末：上一篇 / 下一篇 ----

  function paintNeighbours() {
    var old = pane.querySelector('.tide-article-next');
    if (old) old.remove();
    var footer = pane.querySelector('.tide-article-footer');
    var links = nav ? nav.querySelectorAll('a[data-slug]:not(.tide-continue-link)') : [];
    var i = -1;
    for (var k = 0; k < links.length; k++) {
      if (links[k].getAttribute('aria-current') === 'true') { i = k; break; }
    }
    if (i < 0 || !footer) return;
    var prev = i > 0 ? links[i - 1] : null;
    var next = i < links.length - 1 ? links[i + 1] : null;
    if (!prev && !next) return;
    var el = document.createElement('nav');
    el.className = 'tide-article-next';
    el.setAttribute('aria-label', '接着读');
    var one = function (a, label, cls) {
      if (!a) return;
      var link = document.createElement('a');
      link.className = 'tide-article-next-link ' + cls;
      link.setAttribute('href', a.getAttribute('href'));
      var cap = document.createElement('span');
      cap.className = 'tide-article-next-label';
      cap.textContent = label;
      var title = document.createElement('em');
      title.className = 'tide-article-next-title';
      title.textContent = a.textContent;
      link.appendChild(cap);
      link.appendChild(title);
      el.appendChild(link);
    };
    one(prev, '上一篇', 'is-prev');
    one(next, '下一篇', 'is-next');
    footer.parentNode.insertBefore(el, footer.nextSibling);
  }

  // ---- 一篇文章显示出来了 ----

  function onShown() {
    attachBar();
    paintNeighbours();
    paintSidebar();
    // 图片没加载时正文高度是错的 —— 按百分比恢复会偏。加载完再恢复一次。
    restorePosition(currentSlug());
    var imgs = pane.querySelectorAll('img');
    for (var i = 0; i < imgs.length; i++) {
      if (!imgs[i].complete) {
        imgs[i].addEventListener('load', function () { restorePosition(currentSlug()); });
      }
    }
    paint();
    paintTop();
  }

  // 换文章的当口，右栏的滚动位置还是上一篇的 —— 这段时间里的滚动事件
  // 不能拿去存位置（那会把上一篇的进度记到新文章头上）。
  var settling = false;

  pane.addEventListener('tide:leaving', function () {
    settling = true;
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    savePosition(shownSlug);
    shownSlug = '';
    // 上一篇的按钮状态别留给下一篇。
    topBtn.classList.remove('is-on');
  });
  pane.addEventListener('tide:shown', function () {
    settling = false;
    shownSlug = currentSlug();
    onShown();
  });

  // ---- 滚动 ----

  var onScroll = function () {
    paint();
    paintTop();
    // 回顶的那段时间里不存位置 —— 滚动的中间态不是读者读到的地方。
    if (!settling && !clearing) scheduleSave();
  };
  pane.addEventListener('scroll', onScroll);
  window.addEventListener('scroll', onScroll, { passive: true });

  // 窗口尺寸变了，正文列的宽度也跟着变 —— 按钮得重新贴一次右缘。
  window.addEventListener('resize', function () {
    if (topBtn.classList.contains('is-on')) placeTopBtn();
  });

  // ---- 起手 ----

  attachBar();
  shownSlug = currentSlug();
  onShown();
})();</script>`;
