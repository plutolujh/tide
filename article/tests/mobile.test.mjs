// 手机上的手感。
//
// 「支持手机模式」听起来像加个开关，其实是三件具体的事：
//
//   1. 按得到 —— 手指按不准比 44px 小的目标。分享/阅读 26px、回到顶部 38px。
//   2. 不被刘海和home条吃掉 —— iPhone 的安全区没处理过。
//   3. 按下去别有那层蓝灰高亮 —— 那是桌面时代的习惯，手机上很脏。
//
// 这些规则只在窄屏生效 —— 宽屏是鼠标点的，26px 没问题。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");
const shareCss = readFileSync(new URL("../tools/lib/share.mjs", import.meta.url), "utf8");

// 窄屏那一段（max-width: 1099px）—— 跟布局的断点一致。
const narrow = css.slice(css.indexOf("@media (max-width: 1099px)"));

test("gives the top button a touch-sized target on phones", () => {
  // 44px 是 Apple 给触摸目标的下限。38px 差得不多，但手指粗。
  // 找那个有 44px 的规则（宽屏默认是 38px，窄屏才 44px）。
  const match = css.match(/\.tide-top-btn\s*\{[^}]*width:\s*44px[^}]*\}/);
  assert.ok(match, "窄屏要把回到顶部按钮放大到 44px");
  assert.ok(/height:\s*44px/.test(match[0]), "按钮高度也要 44px");
});

test("keeps the button clear of the home indicator", () => {
  // iPhone 的底部有一条 home 条 —— 按钮压在上面就点不着了。
  // 整个样式表里找那个有 safe-area-inset-bottom 的 .tide-top-btn 规则。
  const match = css.match(/\.tide-top-btn\s*\{[^}]*safe-area-inset-bottom[^}]*\}/);
  assert.ok(match, "窄屏要给回到顶部按钮留出安全区");
  assert.ok(/bottom:\s*calc\(/.test(match[0]), "按钮底边要用 calc()");
});

test("lets the page use the safe area at the bottom", () => {
  // 刘海屏上，页面底部要能伸到 home 条后面 —— 但正文别被条压住。
  assert.ok(/safe-area-inset-bottom/.test(css), "整个样式表要认安全区");
});

test("kills the tap highlight on touch screens", () => {
  // 手机上按一下，那层半透明蓝灰高亮很脏。
  assert.ok(/-webkit-tap-highlight-color/.test(css), "要去掉点击高亮");
});

test("does not let the browser hijack the scroll on the text column", () => {
  // touch-action: manipulation —— 该滚还是滚，但双击不再放大页面，
  // 手指按住拖动也不会选中文字。
  assert.ok(/touch-action:\s*manipulation/.test(css), "滚动照旧，别让浏览器插手");
});

test("makes the share and reader buttons big enough to hit", () => {
  // 分享按钮在 share.mjs 里（内联样式表）—— 它也小。
  assert.ok(/@media \(max-width: 1099px\)/.test(shareCss), "分享样式也要管窄屏");
  assert.ok(/min-height:\s*44px/.test(shareCss), "分享按钮至少 44px 高");
  // 阅读按钮在 reader.mjs 里
  const readerCss = readFileSync(new URL("../tools/lib/reader.mjs", import.meta.url), "utf8");
  assert.ok(/@media \(max-width: 1099px\)/.test(readerCss), "阅读样式也要管窄屏");
  assert.ok(/min-height:\s*44px/.test(readerCss), "阅读按钮至少 44px 高");
});
