// 发布前裁掉正文里不该上网的部分：
//   1. 「Thread」整节 —— 推文原文的编号堆
//   2. 推销横幅标题（SUBSTACK / 推广 之类的链接横幅）
//   3. 人工标注的推销段（promo_cut）
//   4. 代码块的装饰性 SVG（mac-sign 终端图标）
//
// 四条规则各自算出要删的区间，最后合并再一次性删 —— 否则先删一段会让后面规则的
// 偏移全部失效。

import { stripTags } from "./text.mjs";

const HEADING = /<h([1-6])\b([^>]*)>([\s\S]*?)<\/h\1>/g;
const PARA = /<p class="p"[^>]*>([\s\S]*?)<\/p>/g;

// 代码块的终端图标：<span class="mac-sign"> … <svg>…</svg> … </span>
const MAC_SIGN = /<span class="mac-sign"[^>]*>[\s\S]*?<\/span>/g;

// 推销横幅：只删标题本身，它后面的正文还要留。
//
// 认的是「横幅」不是「提到推广的章节」：
//   - 只看 H1/H2（设计文档 §6①）；
//   - 标题文字里有推广词；
//   - 而且它要么整个就是一个链接（/xbook 渲染出来的横幅就是这样：
//     <h1><a href="https://substack.com/@x">READ IT ON SUBSTACK</a></h1>），
//     要么文字一开头就是推广词。
// 「Step 3) Shamelessly promote your work」这种真的章节标题要留下。
const PROMO_WORDS = /substack|subscribe|read it on|推广|promo/i;
const PROMO_STARTS = /^(read it on|subscribe|推广|promo)/i;
const LINK_BANNER = /^\s*<a\b[^>]*>[\s\S]*<\/a>\s*$/i;

function isPromoHeading(level, text, inner) {
  if (level !== "1" && level !== "2") return false;
  if (!PROMO_WORDS.test(text)) return false;
  return LINK_BANNER.test(inner) || PROMO_STARTS.test(text);
}

export function trimArticleHtml(html, opts = {}) {
  const promoCut = opts.promoCut || [];
  const cuts = [];
  const removed = [];

  // ---- 规则 1：Thread 整节 ----
  const bodyAt = html.indexOf("</body>");
  // 内容区结束点：</body> 之前最后一个 </section>（容器里可能还有嵌套的 section，
  // 所以必须取最后一个而不是第一个）。
  const contentEnd = bodyAt === -1 ? html.length : html.lastIndexOf("</section>", bodyAt);

  for (const m of html.matchAll(HEADING)) {
    const text = stripTags(m[3]).trim();
    if (text.toLowerCase() !== "thread") continue;
    const start = m.index;
    if (contentEnd <= start) continue;
    cuts.push({ start, end: contentEnd, label: "Thread 段" });
    removed.push("Thread 段");
    break;
  }

  // ---- 规则 2：推销横幅标题 ----
  for (const m of html.matchAll(HEADING)) {
    const text = stripTags(m[3]).trim();
    if (!isPromoHeading(m[1], text, m[3])) continue;
    cuts.push({ start: m.index, end: m.index + m[0].length, label: `标题「${text}」` });
    removed.push(`标题「${text}」`);
  }

  // ---- 规则 3：人工标注的推销段 ----
  if (promoCut.length) {
    for (const m of html.matchAll(PARA)) {
      const text = stripTags(m[1]);
      const hit = promoCut.find((k) => k && text.includes(k));
      if (hit === undefined) continue;
      cuts.push({ start: m.index, end: m.index + m[0].length, label: `含「${hit}」的段落` });
      removed.push(`含「${hit}」的段落`);
    }
  }

  // ---- 规则 4：代码块的装饰性 SVG ----
  //
  // /xbook 的代码块会带一个三个彩色圆点的终端图标（<span class="mac-sign"> 里
  // 内联一段 SVG）。它是我们自己的渲染器加的装饰，不是作者内容。
  //
  // 这里裁掉它，而不是给安全闸开 SVG 的口子 —— SVG 能带脚本，闸门保持严格。
  for (const m of html.matchAll(MAC_SIGN)) {
    cuts.push({ start: m.index, end: m.index + m[0].length, label: "代码块装饰 SVG" });
    removed.push("代码块装饰 SVG");
  }

  // 合并区间，从后往前删 —— 后面的偏移不受影响。
  cuts.sort((a, b) => a.start - b.start);
  let out = html;
  for (let i = cuts.length - 1; i >= 0; i--) {
    const c = cuts[i];
    out = out.slice(0, c.start) + out.slice(c.end);
  }

  return { html: out, removed };
}
