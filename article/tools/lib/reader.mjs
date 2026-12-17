// 阅读偏好面板 —— 主站与文章区共用的一份。
//
// 四个维度：背景（夜间/日间/护眼）、字色（标准/柔和）、字号、��文字体。
// 选择存在 localStorage 里，两个区共用同一批键 —— 在一边调过，另一边跟着变。
//
// 这几段是「片段」而不是整页：主站 index.html 是手写的静态页面，文章页是
// render.mjs 生成的，两边没有共同的构建步骤 —— 所以同一段代码要贴两处，
// article/tests/reader.test.mjs 盯着两边不许跑偏。

// 面板的样式。放进 <head> —— 文章页的安全闸会扫 body 里第三方内容，
// <style> 不在允许的标签里（见 lib/sanitize.mjs 的 ALLOWED_TAGS）。
export const READER_STYLE = `<style id="tide-reader-style">
/* 阅读偏好面板 —— 主站与文章区共用 */
.tide-reader-btn {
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
.tide-reader-btn:hover { color: var(--accent); border-color: var(--accent); }

/* 窄屏：触摸目标至少 44px。阅读按钮在顶栏里，横向空间够，只要高度达标。 */
@media (max-width: 1099px) {
  .tide-reader-btn {
    min-height: 44px;
    min-width: 44px;
    padding: 10px 16px;
  }
}

.tide-reader-panel {
  position: fixed;
  z-index: 100;
  min-width: 252px;
  padding: 14px 16px 16px;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 8px;
  box-shadow: 0 14px 44px rgba(0, 0, 0, 0.35);
  font-family: var(--font-mono);
  font-size: 11px;
}
.tide-reader-panel[hidden] { display: none; }
.tide-reader-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  margin-bottom: 10px;
}
.tide-reader-row:last-child { margin-bottom: 0; }
.tide-reader-label {
  flex: none;
  width: 32px;
  padding-top: 4px;
  color: var(--text-tertiary);
  letter-spacing: 0.12em;
}
.tide-reader-choices { display: flex; gap: 6px; flex-wrap: wrap; }
.tide-reader-choices button {
  background: none;
  border: 1px solid var(--border);
  border-radius: 3px;
  color: var(--text-secondary);
  cursor: pointer;
  font-family: inherit;
  font-size: 11px;
  padding: 3px 8px;
  transition: color var(--transition-fast), border-color var(--transition-fast),
    background var(--transition-fast);
}
.tide-reader-choices button:hover { color: var(--accent); border-color: var(--accent); }
.tide-reader-choices button.is-on {
  color: var(--accent);
  border-color: var(--accent);
  background: var(--accent-dim);
}
</style>`;

// 顶栏上的触发按钮。文章页放在 topbar 里（安全闸的扫描区间从 topbar 的
// </nav> 之后才开始，按钮在区间之外）；主站放在控制行里。
export const READER_BUTTON = `<button class="tide-reader-btn" type="button" data-reader-toggle>阅读</button>`;

// 面板本体。文章页放在页脚之后 —— 同样是为了躲开安全闸的扫描区间。
export const READER_PANEL = `<div class="tide-reader-panel" id="tide-reader-panel" hidden>
  <div class="tide-reader-row">
    <span class="tide-reader-label">背景</span>
    <div class="tide-reader-choices">
      <button type="button" data-reader-choice="theme" data-value="dark">夜间</button>
      <button type="button" data-reader-choice="theme" data-value="light">日间</button>
      <button type="button" data-reader-choice="theme" data-value="sepia">护眼</button>
    </div>
  </div>
  <div class="tide-reader-row">
    <span class="tide-reader-label">字色</span>
    <div class="tide-reader-choices">
      <button type="button" data-reader-choice="tone" data-value="normal">标准</button>
      <button type="button" data-reader-choice="tone" data-value="soft">柔和</button>
    </div>
  </div>
  <div class="tide-reader-row">
    <span class="tide-reader-label">字号</span>
    <div class="tide-reader-choices">
      <button type="button" data-reader-choice="size" data-value="normal">正常</button>
      <button type="button" data-reader-choice="size" data-value="large">大</button>
      <button type="button" data-reader-choice="size" data-value="xlarge">特大</button>
    </div>
  </div>
  <div class="tide-reader-row">
    <span class="tide-reader-label">字体</span>
    <div class="tide-reader-choices">
      <button type="button" data-reader-choice="font" data-value="cormorant">Cormorant</button>
      <button type="button" data-reader-choice="font" data-value="charter">Charter</button>
      <button type="button" data-reader-choice="font" data-value="georgia">Georgia</button>
    </div>
  </div>
</div>`;

// 脚本。放在页脚之后（文章页）/ body 末尾（主站）。
export const READER_SCRIPT = `<script id="tide-reader-script">
(function () {
  var root = document.documentElement;
  // 四个维度 → (localStorage 键, <html> 上的属性)
  var DIM = {
    theme: ['theme', 'data-theme'],
    size: ['fontSize', 'data-font-size'],
    font: ['bodyFont', 'data-font-body'],
    tone: ['textTone', 'data-text-tone']
  };
  // 正文字体：没选过时两个区各有各的默认（文章区 Charter，主站 Cormorant），
  // 所以当前值要从计算样式里读，不能只看有没有存过。
  var FONTS = ['cormorant', 'charter', 'georgia'];

  function read(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, value); } catch (e) {}
  }

  function currentFont() {
    var raw = '';
    try {
      raw = getComputedStyle(root).getPropertyValue('--font-body') || '';
    } catch (e) {}
    var first = raw.split(',')[0].replace(/["']/g, '').trim().toLowerCase();
    for (var i = 0; i < FONTS.length; i++) {
      if (first.indexOf(FONTS[i]) === 0) return FONTS[i];
    }
    return FONTS[0];
  }

  function current(kind) {
    if (kind === 'font') return currentFont();
    var attr = DIM[kind][1];
    return root.getAttribute(attr) || (kind === 'theme' ? 'dark' : 'normal');
  }

  function apply(kind, value) {
    var d = DIM[kind];
    if (!d) return;
    root.setAttribute(d[1], value);
    write(d[0], value);
    // 主站页脚有一行主题提示 —— 面板改了主题，那行字要跟上。
    var label = document.getElementById('theme-label');
    if (label && kind === 'theme') {
      // 页脚那行字显示的是「当前是什么主题」—— 面板取代了原来的一键切换，
      // 没有「点一下会变成什么」可说了。
      label.textContent = value === 'dark' ? 'Dark Mode'
        : value === 'light' ? 'Light Mode' : 'Sepia Mode';
    }
    mark();
  }

  // 把当前值标在对应的按钮上。
  function mark() {
    var buttons = document.querySelectorAll('[data-reader-choice]');
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      var on = b.getAttribute('data-value') === current(b.getAttribute('data-reader-choice'));
      if (on) b.classList.add('is-on');
      else b.classList.remove('is-on');
    }
  }

  function panel() { return document.getElementById('tide-reader-panel'); }

  function place(btn) {
    var p = panel();
    if (!p || !btn) return;
    var r = btn.getBoundingClientRect();
    p.style.top = Math.round(r.bottom + 8) + 'px';
    var left = Math.round(r.left);
    var max = window.innerWidth - p.offsetWidth - 12;
    p.style.left = Math.max(12, Math.min(left, max)) + 'px';
  }

  function open(btn) {
    var p = panel();
    if (!p) return;
    p.hidden = false;
    place(btn);
    mark();
  }

  function close() {
    var p = panel();
    if (p) p.hidden = true;
  }

  function toggle(btn) {
    var p = panel();
    if (!p) return;
    if (p.hidden) open(btn);
    else close();
  }

  // 存过的选择要盖到 <html> 上 —— 主题与字号的主题脚本也会写同样的属性，
  // 值是一样的（同一个键），所以谁先写都一样。
  function restore() {
    for (var kind in DIM) {
      if (!Object.prototype.hasOwnProperty.call(DIM, kind)) continue;
      var v = read(DIM[kind][0]);
      if (v) root.setAttribute(DIM[kind][1], v);
    }
    mark();
  }

  document.addEventListener('click', function (ev) {
    var choice = ev.target.closest ? ev.target.closest('[data-reader-choice]') : null;
    if (choice) {
      apply(choice.getAttribute('data-reader-choice'), choice.getAttribute('data-value'));
      ev.preventDefault();
      return;
    }
    var toggleBtn = ev.target.closest ? ev.target.closest('[data-reader-toggle]') : null;
    if (toggleBtn) {
      toggle(toggleBtn);
      ev.preventDefault();
      return;
    }
    var p = panel();
    if (p && !p.hidden && !ev.target.closest('.tide-reader-panel')) close();
  });

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') close();
  });

  window.addEventListener('resize', function () { close(); });

  window.tideReader = { open: open, close: close, toggle: toggle, apply: apply };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', restore);
  } else {
    restore();
  }
})();
</script>`;
