// 分享 —— 顶栏上的「分享」按钮与它拉起的面板。
//
// 微信朋友圈没法由网页直接发起：微信没给网页这样的接口，别的应用也没有。
// 所以能做的分三层，从「最像一键」到「最实在」：
//
//   1. 微信里：JS-SDK 把分享卡片（标题、摘要、封面）预置好，读者再点右上角
//      ··· → 分享到朋友圈。卡片是齐的，读者少点一次。
//      没有公众号凭据时接口返回 404，这一层自动降级。
//   2. 手机上：navigator.share 拉起系统的分享面板，微信就在里面。
//   3. 其它（桌面、没有系统分享的浏览器）：二维码 + 复制链接 ——
//      拿手机扫，或者复制到微信里发。
//
// 二维码在构建期生成（lib/qr.mjs），页面上没有外部请求，也没有第三方脚本；
// 微信的 JS-SDK 只在读者点了「分享」、且确实在微信里时才会被拉进来。

import { escapeHtml } from "./text.mjs";
import { qrSvg } from "./qr.mjs";

// 分享卡片那张横幅的文件名。构建期由 tools/share-card.mjs 画出来。
export const CARD_FILE = "share-card.jpg";

// 卡片图的版本号。微信按地址缓存 og:image —— 卡片改了样子，地址得跟着变，
// 它才会重新去抓。所以版本号跟着卡片走，卡片一变就往上加。
export const CARD_VERSION = "1";

/**
 * 卡片图的绝对地址（带版本号）。
 *
 * @param {string} base 文章页的地址，或文章区的目录
 * @param {string} rel  卡片文件相对于 base 的路径
 */
export function cardUrl(base, rel = CARD_FILE) {
  if (!base) return null;
  return `${String(base).replace(/\/$/, "")}/${rel}?v=${CARD_VERSION}`;
}

// 面板的样式。放进 <head> —— 正文的安全闸只放行一串白名单标签，
// <style> 与 <button> 都不在其中（见 lib/sanitize.mjs）。
export const SHARE_STYLE = `<style id="tide-share-style">
/* 分享面板 —— 与阅读面板同一套配色 */
.tide-share-btn {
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
.tide-share-btn:hover { color: var(--accent); border-color: var(--accent); }

.tide-share-panel {
  position: fixed;
  z-index: 100;
  width: 252px;
  max-height: calc(100vh - 24px);
  overflow-y: auto;
  padding: 16px;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 8px;
  box-shadow: 0 14px 44px rgba(0, 0, 0, 0.35);
  font-family: var(--font-mono);
  font-size: 11px;
  text-align: center;
}
.tide-share-panel[hidden] { display: none; }
.tide-share-card {
  display: block;
  width: 100%;
  height: auto;
  /* 先把位置占住 —— 图还没加载时面板的高度也得对，不然会掉出屏幕 */
  aspect-ratio: 900 / 383;
  object-fit: cover;
  background: var(--bg-tertiary);
  margin-bottom: 12px;
  border: 1px solid var(--border);
  border-radius: 6px;
}
.tide-share-qr-wrap {
  display: inline-block;
  padding: 8px;
  background: #ffffff;
  border: 1px solid var(--border);
  border-radius: 6px;
  line-height: 0;
}
.tide-share-qr { display: block; width: 176px; height: 176px; }
.tide-share-title {
  margin: 12px 0 4px;
  color: var(--text-primary);
  font-size: 12px;
  line-height: 1.5;
}
.tide-share-url {
  margin: 0 0 12px;
  color: var(--text-tertiary);
  font-size: 10px;
  line-height: 1.5;
  word-break: break-all;
}
.tide-share-actions { display: flex; gap: 8px; justify-content: center; }
.tide-share-act {
  background: none;
  border: 1px solid var(--border);
  border-radius: 3px;
  color: var(--text-secondary);
  cursor: pointer;
  font-family: inherit;
  font-size: 11px;
  padding: 5px 12px;
  transition: color var(--transition-fast), border-color var(--transition-fast),
    background var(--transition-fast);
}
.tide-share-act:hover { color: var(--accent); border-color: var(--accent); }
.tide-share-act[hidden] { display: none; }
.tide-share-note {
  margin: 12px 0 0;
  color: var(--text-tertiary);
  font-size: 10px;
  line-height: 1.7;
  text-align: left;
}
.tide-share-note[hidden] { display: none; }
/* 手机上扫不了自己的屏幕 —— 二维码在窄屏上让位给卡片和系统分享 */
@media (max-width: 520px) {
  .tide-share-qr-wrap { display: none; }
}

/* 窄屏：触摸目标至少 44px。分享按钮在顶栏里，横向空间够，只要高度达标。 */
@media (max-width: 1099px) {
  .tide-share-btn {
    min-height: 44px;
    min-width: 44px;
    padding: 10px 16px;
  }
}
</style>`;

// 顶栏上的触发按钮。文章页放在 topbar 里（安全闸的扫描区间从 topbar 的
// </nav> 之后才开始，按钮在区间之外）；列表页放在同一个顶栏里。
export const SHARE_BUTTON = `<button class="tide-share-btn" type="button" data-share-toggle>分享</button>`;

/**
 * 分享面板。面板里装的是「当前这篇文章」的东西 —— 卡片预览、二维码、标题、地址。
 * 列表页就地打开一篇文章时，lib/pane.mjs 会把文章页那块内容换过来，
 * 所以在列表页里分享的也是那篇文章，不是列表页自己。
 *
 * @param {{title:string, url:string, desc?:string, img?:string, imgChat?:string}} data
 *   img 是那张横幅的地址（朋友圈卡片用它），imgChat 是转发给好友时的缩略图
 *   （文章自己的封面 —— 好友那张卡是方的，照片裁成方的好看，横幅裁成方的会碎）
 */
export function sharePanelHtml(data) {
  const { title, url, desc = "", img = "", imgChat = "" } = data || {};
  const qr = qrSvg(url, { label: `《${title}》的二维码` });
  const preview = img
    ? `<img class="tide-share-card" src="${escapeHtml(img)}" alt="分享出去的样子" loading="lazy">`
    : "";
  return `<div class="tide-share-panel" id="tide-share-panel" hidden>
  <div class="tide-share-panel-inner" id="tide-share-panel-inner" data-share-url="${escapeHtml(url)}" data-share-title="${escapeHtml(title)}" data-share-desc="${escapeHtml(desc)}" data-share-img="${escapeHtml(img)}" data-share-img-chat="${escapeHtml(imgChat || img)}">
    ${preview}
    <div class="tide-share-qr-wrap">${qr}</div>
    <p class="tide-share-title">${escapeHtml(title)}</p>
    <p class="tide-share-url">${escapeHtml(url)}</p>
    <div class="tide-share-actions">
      <button class="tide-share-act" type="button" data-share-copy>复制链接</button>
      <button class="tide-share-act" type="button" data-share-native hidden>系统分享</button>
    </div>
    <p class="tide-share-note" data-share-note hidden></p>
  </div>
</div>`;
}

// 脚本。放在页脚之后（文章页）/ body 末尾（列表页）。
export const SHARE_SCRIPT = `<script id="tide-share-script">
(function () {
  function panel() { return document.getElementById('tide-share-panel'); }
  function inner() { return document.getElementById('tide-share-panel-inner'); }

  // 面板里的内容会随文章换（列表页就地打开时），所以每样东西都现读。
  function shareData() {
    var box = inner();
    if (!box) return { url: location.href.split('#')[0], title: document.title, desc: '', img: '', imgChat: '' };
    var img = box.getAttribute('data-share-img') || '';
    return {
      url: box.getAttribute('data-share-url') || location.href.split('#')[0],
      title: box.getAttribute('data-share-title') || document.title,
      desc: box.getAttribute('data-share-desc') || '',
      img: img,
      // 转发给好友的那张卡是方的 —— 用文章自己的封面当缩略图，
      // 没有封面就退回横幅。
      imgChat: box.getAttribute('data-share-img-chat') || img
    };
  }

  function isWeChat() {
    return /MicroMessenger/i.test(navigator.userAgent || '');
  }

  function note(text) {
    var el = document.querySelector('[data-share-note]');
    if (!el) return;
    if (!text) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false;
    el.textContent = text;
  }

  function place(btn) {
    var p = panel();
    if (!p || !btn) return;
    var rect = btn.getBoundingClientRect();
    var top = Math.round(rect.bottom + 8);
    // 面板比下面的空位还高（矮窗口）时往上挪 —— 别让它掉出屏幕。
    var maxTop = Math.max(12, window.innerHeight - p.offsetHeight - 12);
    p.style.top = Math.min(top, maxTop) + 'px';
    var left = Math.round(rect.left);
    var max = window.innerWidth - p.offsetWidth - 12;
    p.style.left = Math.max(12, Math.min(left, max)) + 'px';
  }

  function close() {
    var p = panel();
    if (p) p.hidden = true;
  }

  // ---- 微信 JS-SDK ------------------------------------------------------------
  //
  // 只有在微信里、而且服务端配好了公众号凭据时才有这一层。
  // 脚本按需加载：别的访客不会碰到 res.wx.qq.com。

  function loadWx() {
    return new Promise(function (resolve) {
      if (window.wx) return resolve(window.wx);
      var s = document.createElement('script');
      s.src = 'https://res.wx.qq.com/open/js/jweixin-1.6.0.js';
      s.onload = function () { resolve(window.wx || null); };
      s.onerror = function () { resolve(null); };
      document.head.appendChild(s);
    });
  }

  function configWx(wx, url) {
    return new Promise(function (resolve) {
      var settled = false;
      var done = function (ok) { if (!settled) { settled = true; resolve(ok); } };
      wx.config({
        appId: url.appId,
        timestamp: url.timestamp,
        nonceStr: url.nonceStr,
        url: url.url,
        signature: url.signature,
        jsApiList: ['updateAppMessageShareData', 'updateTimelineShareData']
      });
      wx.ready(function () { done(true); });
      wx.error(function () { done(false); });
      // 微信不回调的时候不能一直等着。
      setTimeout(function () { done(false); }, 3000);
    });
  }

  function prepareWeChat() {
    if (!isWeChat()) return;
    var pageUrl = location.href.split('#')[0];
    note('在微信里：点右上角 ··· → 分享到朋友圈');
    loadWx().then(function (wx) {
      if (!wx) return null;
      return fetch('/api/wechat/jsapi?url=' + encodeURIComponent(pageUrl))
        .then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; })
        .then(function (cfg) {
          if (!cfg || !cfg.appId) return null;
          return configWx(wx, cfg).then(function (ok) { return ok ? cfg : null; });
        });
    }).then(function (cfg) {
      if (!cfg) return;
      var d = shareData();
      // 朋友圈卡片只认标题、链接与缩略图；摘要只有转发给好友时才有。
      // 朋友圈用横幅（大图，公众号那个样式），好友用文章自己的封面（方的卡好看）。
      wx.updateAppMessageShareData({
        title: d.title, desc: d.desc, link: d.url, imgUrl: d.imgChat || d.img
      });
      wx.updateTimelineShareData({ title: d.title, link: d.url, imgUrl: d.img });
      note('卡片已经备好：点右上角 ··· → 分享到朋友圈');
    }).catch(function () {});
  }

  function prepareNative() {
    var btn = document.querySelector('[data-share-native]');
    if (!btn) return;
    if (navigator.share) btn.hidden = false;
  }

  function open(btn) {
    var p = panel();
    if (!p) return;
    p.hidden = false;
    place(btn);
    note('');
    prepareNative();
    prepareWeChat();
  }

  function toggle(btn) {
    var p = panel();
    if (!p) return;
    if (p.hidden) open(btn);
    else close();
  }

  function copy(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    // 老浏览器没有 clipboard API：用一个临时 textarea 兜底。
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      if (ok) resolve();
      else reject(new Error('copy failed'));
    });
  }

  document.addEventListener('click', function (ev) {
    var el = ev.target;
    var toggleBtn = el.closest ? el.closest('[data-share-toggle]') : null;
    if (toggleBtn) {
      toggle(toggleBtn);
      ev.preventDefault();
      return;
    }
    var copyBtn = el.closest ? el.closest('[data-share-copy]') : null;
    if (copyBtn) {
      copy(shareData().url).then(function () {
        note('链接已复制。');
      }).catch(function () {
        note('复制没成功 —— 长按上面的地址手动复制。');
      });
      ev.preventDefault();
      return;
    }
    var nativeBtn = el.closest ? el.closest('[data-share-native]') : null;
    if (nativeBtn) {
      var d = shareData();
      if (navigator.share) {
        navigator.share({ title: d.title, text: d.desc || undefined, url: d.url })
          .catch(function () {});
      }
      ev.preventDefault();
      return;
    }
    var p = panel();
    if (p && !p.hidden && !el.closest('.tide-share-panel')) close();
  });

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') close();
  });

  window.addEventListener('resize', function () { close(); });

  window.tideShare = { open: open, close: close, toggle: toggle, data: shareData };
})();
</script>`;
