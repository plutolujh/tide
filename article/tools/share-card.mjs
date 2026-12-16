// 分享卡片 —— 每篇文章配一张 900×383 的横幅。
//
// 微信抓 og:image 时自己决定卡片长什么样：宽图（2.35:1）会渲染成公众号那种
// 「大图在上、标题在下」的样式；窄图只会变成聊天窗口角落里一个不起眼的小方块。
// 所以这里给每篇文章画一张横幅 —— 底色、噪点、字样都是首页那套，卡片和首页
// 是同一张脸。
//
// 画图用无头 Chrome 截图，构建期跑一次，产物（一张 JPEG）直接进仓库。
// 站点运行时不需要 Chrome：og:image 只是指向那张图。

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { CARD_FILE, CARD_VERSION } from "./lib/share.mjs";

// Chrome 在哪儿 —— mac 上是.app，Linux 上是 /usr/bin/google-chrome。
// 找不到就画不了卡片（发布流程会退回封面，不拦发布）。
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);

function chromePath() {
  for (const p of CHROME_CANDIDATES) if (existsSync(p)) return p;
  throw new Error("找不到 Chrome，画不了分享卡片");
}

export const CARD_W = 900;
export const CARD_H = 383;
export { CARD_FILE, CARD_VERSION };

// 字体内嵌进卡片（base64）—— 卡片是一张自足的 HTML：不用等网络，
// 也不依赖生成时机器上的路径。字体文件在 tools/share-card-fonts/，
// 抓法见 tools/fetch-card-fonts.mjs，许可证是 SIL OFL。
const FONT_DIR = new URL("./share-card-fonts/", import.meta.url);

const RANGE_LATIN =
  "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD";
const RANGE_LATIN_EXT =
  "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF";

let fontCssCache = null;
function fontCss() {
  if (fontCssCache) return fontCssCache;
  const face = (family, file, weight, range) => {
    const b64 = readFileSync(new URL(file, FONT_DIR)).toString("base64");
    return `@font-face {
  font-family: '${family}';
  font-style: normal;
  font-weight: ${weight};
  font-display: block;
  src: url(data:font/woff2;base64,${b64}) format('woff2');
  unicode-range: ${range};
}`;
  };
  fontCssCache = [
    face("Cormorant Garamond", "cormorant-garamond-300-latin.woff2", 300, RANGE_LATIN),
    face("Cormorant Garamond", "cormorant-garamond-300-latin-ext.woff2", 300, RANGE_LATIN_EXT),
    face("Courier Prime", "courier-prime-400-latin.woff2", 400, RANGE_LATIN),
    face("Courier Prime", "courier-prime-400-latin-ext.woff2", 400, RANGE_LATIN_EXT),
  ].join("\n");
  return fontCssCache;
}

// 首页那层噪点 —— 和 index.html / tide-theme.css 里的一模一样。
const NOISE =
  "data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noise)'/%3E%3C/svg%3E";

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// 标题有多长，决定字号多大 —— 免得长标题被裁成三行还剩半句。
// 汉字按两个字宽算（一个汉字的宽度约等于两个拉丁字母）。
function titleWidth(s) {
  let w = 0;
  for (const ch of String(s || "")) {
    w += /[⺀-鿿豈-﫿＀-￯]/.test(ch) ? 2 : 1;
  }
  return w;
}

function titleSize(s) {
  const w = titleWidth(s);
  if (w <= 60) return 46;
  if (w <= 100) return 40;
  if (w <= 150) return 34;
  return 29;
}

/**
 * 卡片的样子。
 *
 * @param {{title?:string, foot?:string[]}} data title 是文章标题，foot 是
 *   卡片底部那行小字（作者、日期之类），按顺序排。
 * @returns {string} 一整页 HTML，交给无头 Chrome 截图
 */
export function cardHtml({ title = "", foot = [] } = {}) {
  const footHtml = foot
    .filter(Boolean)
    .map((f) => `<span>${esc(f)}</span>`)
    .join(" <i>·</i> ");
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<style>
${fontCss()}
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: ${CARD_W}px; height: ${CARD_H}px; overflow: hidden; }
  body {
    position: relative;
    background: #0f0e0d;
    color: #e8e2d8;
    font-family: 'Cormorant Garamond', 'Songti SC', Georgia, serif;
    -webkit-font-smoothing: antialiased;
  }
  body::before {
    content: '';
    position: absolute;
    inset: 0;
    background-image: url("${NOISE}");
    opacity: 0.025;
  }
  .card {
    position: relative;
    width: ${CARD_W}px;
    height: ${CARD_H}px;
    padding: 50px 60px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 16px;
    font-family: 'Courier Prime', 'Courier New', monospace;
    font-size: 11px;
    letter-spacing: 0.22em;
    text-transform: uppercase;
    color: #5a5650;
  }
  .brand b { font-weight: 400; }
  .brand i { font-style: italic; color: #d4a055; }
  .brand::after { content: ''; display: block; width: 44px; height: 1px; background: #2a2724; }
  .title {
    /* 不许被 flex 压扁 —— 压扁了行数变少，标题下半截会被裁掉 */
    flex: 0 0 auto;
    font-weight: 300;
    font-size: ${titleSize(title)}px;
    line-height: 1.14;
    letter-spacing: -0.015em;
    color: #e8e2d8;
    max-width: 780px;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .foot {
    display: flex;
    align-items: center;
    gap: 12px;
    font-family: 'Courier Prime', 'Courier New', monospace;
    font-size: 11px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: #5a5650;
  }
  .foot span { color: #9a9288; }
  .foot i { font-style: normal; color: #383530; }
</style></head>
<body>
  <div class="card">
    <div class="brand"><b>潮汐</b> <i>·</i> <b>Tides</b></div>
    <h1 class="title">${esc(title)}</h1>
    <div class="foot">${footHtml}</div>
  </div>
</body></html>`;
}

/**
 * 画一张卡片，写到 out（JPEG）。
 *
 * @param {{title?:string, foot?:string[], out:string}} data out 是目标路径
 * @returns {string} out
 */
export function renderShareCard({ title = "", foot = [], out }) {
  const tmpHtml = out.replace(/\.jpg$/i, ".card.html");
  const tmpPng = out.replace(/\.jpg$/i, ".card.png");
  writeFileSync(tmpHtml, cardHtml({ title, foot }));
  try {
    execFileSync(
      chromePath(),
      [
        "--headless",
        "--disable-gpu",
        "--hide-scrollbars",
        // 让 Google Fonts 有时间到货 —— 排版要在字体到位后才算准
        "--virtual-time-budget=8000",
        `--window-size=${CARD_W},${CARD_H}`,
        `--screenshot=${tmpPng}`,
        `file://${tmpHtml}`,
      ],
      { stdio: "ignore", timeout: 120000 }
    );
    // Chrome 只吐 PNG；转成 JPEG —— 微信、Twitter 都更认，也小得多
    execFileSync(
      "sips",
      ["-s", "format", "jpeg", "-s", "formatOptions", "80", tmpPng, "--out", out],
      { stdio: "ignore", timeout: 60000 }
    );
  } finally {
    rmSync(tmpHtml, { force: true });
    rmSync(tmpPng, { force: true });
  }
  return out;
}

/**
 * 卡片底部那行小字：作者 + 日期。
 *
 * @param {{author?:string, published?:string}} meta
 * @returns {string[]}
 */
export function cardFoot(meta) {
  const out = [];
  if (meta.author) out.push(meta.author);
  const d = String(meta.published || "").slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) out.push(d.replace(/-/g, "."));
  return out;
}
