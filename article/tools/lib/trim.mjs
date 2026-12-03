// 发布前裁掉正文里不该上网的部分：
//   1. 「Thread」整节 —— 推文原文的编号堆
//   2. 推销横幅标题（SUBSTACK / 推广 之类的链接横幅）
//   3. 人工标注的推销段（promo_cut）
//
// 三条规则各自算出要删的区间，最后合并再一次性删 —— 否则先删一段会让后面规则的
// 偏移全部失效。

import { stripTags } from "./text.mjs";

const HEADING = /<h([1-6])\b([^>]*)>([\s\S]*?)<\/h\1>/g;
const PARA = /<p class="p"[^>]*>([\s\S]*?)<\/p>/g;

// 链接横幅：只删标题本身，它后面的正文还要留。
const PROMO_HEADING = /substack|subscribe|read it on|推广|promo/i;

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
    if (!PROMO_HEADING.test(text)) continue;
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

  // 合并区间，从后往前删 —— 后面的偏移不受影响。
  cuts.sort((a, b) => a.start - b.start);
  let out = html;
  for (let i = cuts.length - 1; i >= 0; i--) {
    const c = cuts[i];
    out = out.slice(0, c.start) + out.slice(c.end);
  }

  return { html: out, removed };
}
