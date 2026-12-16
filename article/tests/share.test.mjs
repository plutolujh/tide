// 分享按钮 —— 页面上的那一块，以及它指向的东西是不是对的。
//
// 分享给微信朋友圈这件事，网页能做的只有三件：把卡片预置好（JS-SDK）、
// 拉起系统分享面板（navigator.share）、给个二维码让人扫。三件都得在。
// 面板里的二维码必须是**当前这篇文章**的地址 —— 在列表页就地打开一篇文章时
// 分享的也是那篇，不是列表页。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderArticlePage } from "../tools/lib/render.mjs";
import { renderListPage } from "../tools/lib/list.mjs";
import { SHARE_STYLE, SHARE_BUTTON, SHARE_SCRIPT, sharePanelHtml } from "../tools/lib/share.mjs";
import { dangerousIn } from "../tools/lib/sanitize.mjs";
import { decodeModules, modulesFromSvg } from "./helpers/qr-decode.mjs";

const meta = {
  slug: "chrishkai-21280197",
  title: "如何变得自律到令人发指",
  url: "https://blog.hao123456.cn/article/chrishkai-21280197/",
  author: "Dan Koe",
  authorUrl: "https://x.com/thedankoe",
  translator: null,
  translatorUrl: null,
  source: "X",
  sourceUrl: "https://x.com/ChrisHKAI/status/2128019785435000973",
  published: "2026-12-02T14:53:48+08:00",
  excerpt: "你看看下面这一幕熟不熟悉。",
  readingMinutes: 7,
  cover: "imgs/cover.jpg",
  promo_cut: [],
};

const base =
  "<!doctype html><html><head><title>x</title></head><body><div id=\"output\"><p>正文</p></div></body></html>";

// 安全闸扫的是「顶栏 </nav> 之后、页脚之前」这一段（见 tests/published.test.mjs）。
function scannedRegion(page) {
  const from = page.indexOf("</nav>");
  const to = page.indexOf('<footer class="tide-article-footer">');
  return page.slice(from, to);
}

test("the article page carries the share button, panel, style and script", () => {
  const page = renderArticlePage({ html: base, meta });
  assert.ok(page.includes(SHARE_BUTTON), "顶栏要有「分享」按钮");
  assert.ok(page.includes(SHARE_STYLE), "面板的样式要带在页面里");
  assert.ok(page.includes(SHARE_SCRIPT), "面板的脚本要带在页面里");
  assert.ok(page.includes('id="tide-share-panel"'), "面板本身要带在页面里");
});

test("the share style sits in the head, so it applies before the body renders", () => {
  const page = renderArticlePage({ html: base, meta });
  const head = page.slice(0, page.indexOf("</head>"));
  assert.ok(head.includes(SHARE_STYLE), "样式要放进 <head>");
});

test("the share button sits in the topbar, before the scanned region starts", () => {
  const page = renderArticlePage({ html: base, meta });
  assert.ok(page.indexOf(SHARE_BUTTON) < page.indexOf("</nav>"), "按钮在顶栏里");
});

test("the share panel stays out of the scanned body region", () => {
  // <svg> 不在安全闸的白名单里 —— 二维码要是落在正文区间里，
  // 这一页就发不出去。
  const page = renderArticlePage({ html: base, meta });
  const region = scannedRegion(page);
  assert.ok(!region.includes("tide-share-panel"), "分享面板不能落在扫描区间里");
  assert.ok(!region.includes("<svg"), "二维码不能落在扫描区间里");
  assert.deepEqual(dangerousIn(region), [], "扫描区间里不能有不能上线的内容");
});

test("the share panel points at the article's own address", () => {
  const page = renderArticlePage({ html: base, meta });
  assert.ok(
    page.includes(`data-share-url="${meta.url}"`),
    "面板里要有这篇文章的地址"
  );
  assert.ok(page.includes(`data-share-title="${meta.title}"`), "面板里要有标题");
});

test("the QR in the panel scans back to the article's address", () => {
  const page = renderArticlePage({ html: base, meta });
  // 面板里的二维码是一段 SVG。把它抠出来读回矩阵 ——
  // 页面上贴的二维码和地址对不上是最难发现的错。
  const svg = page.match(/<svg[^>]*class="tide-share-qr"[\s\S]*?<\/svg>/);
  assert.ok(svg, "面板里要有二维码");
  const decoded = decodeModules(modulesFromSvg(svg[0]));
  assert.equal(decoded.text, meta.url);
});

test("the list page carries the same share button and panel", () => {
  const page = renderListPage([]);
  assert.ok(page.includes(SHARE_BUTTON));
  assert.ok(page.includes(SHARE_STYLE));
  assert.ok(page.includes(SHARE_SCRIPT));
  assert.ok(page.includes('id="tide-share-panel"'));
  assert.ok(page.includes('data-share-url="https://blog.hao123456.cn/article/"'),
    "列表页分享的是索引页本身");
});

test("the list page swaps the share panel when an article opens in place", () => {
  const pane = readFileSync(new URL("../tools/lib/pane.mjs", import.meta.url), "utf8");
  assert.ok(
    pane.includes("tide-share-panel-inner"),
    "就地打开文章时要把分享面板一起换掉"
  );
  // 面板的地址、标题在 inner 自己的 data-* 属性上 —— 只换 innerHTML 换不掉，
  // 得连属性一起搬。
  for (const attr of ["data-share-url", "data-share-title", "data-share-desc", "data-share-img"]) {
    assert.ok(pane.includes(attr), `${attr} 要一起搬过去`);
  }
});

test("the share script covers the three ways out", () => {
  // 微信（JS-SDK 预置卡片）、系统分享面板、二维码 + 复制链接。
  assert.ok(SHARE_SCRIPT.includes("updateTimelineShareData"), "要有朋友圈卡片的接口");
  assert.ok(SHARE_SCRIPT.includes("navigator.share"), "要有系统分享");
  assert.ok(SHARE_SCRIPT.includes("data-share-copy"), "要有复制链接");
  assert.ok(SHARE_SCRIPT.includes("MicroMessenger"), "要认得出微信");
  // 微信的脚本按需加载：别的访客不该碰 res.wx.qq.com。
  assert.ok(SHARE_SCRIPT.includes("res.wx.qq.com/open/js/jweixin"), "要按需加载 JS-SDK");
});

test("the panel never lets the address out of the site's own domain", () => {
  const page = renderArticlePage({ html: base, meta });
  const urls = [...page.matchAll(/data-share-url="([^"]*)"/g)].map((m) => m[1]);
  assert.ok(urls.length > 0);
  for (const u of urls) {
    assert.ok(/^https:\/\/blog\.hao123456\.cn\//.test(u), `地址不该指向站外：${u}`);
  }
});

test("an address that does not fit a QR is refused loudly", () => {
  assert.throws(
    () => sharePanelHtml({ title: "x", url: "https://example.com/" + "a".repeat(400) }),
    /太长/
  );
});
