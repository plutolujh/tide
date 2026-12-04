// 从裁剪+换肤后的产物 HTML 里抽正文标题，生成自动目录并在发布时注入锚点。
//
// 目录只认 section.container 里的 h1–h3：
//   - 文档大标题（h1.x-doc-title）跳过；
//   - 同文字标题去重（只留第一个）；
//   - 已有 id 且唯一则沿用，否则按 <slug>-<n> 分配，冲突重试到唯一。

import { stripTags } from "./text.mjs";

const HEADING = /<h([1-6])\b([^>]*)>([\s\S]*?)<\/h\1>/g;

// 容器内容：section.container 开标签起，取到 </body> 之前最后一个 </section>。
// 最后一个而不是第一个 —— 容器里可能还有嵌套的 section（trim.mjs 同一判断），
// 最后一个闭合对嵌套免疫；页脚在容器外，页脚里的标题天然不参与。
function containerOf(html) {
  const i = html.indexOf('<section class="container"');
  if (i === -1) return "";
  const end = html.lastIndexOf("</section>", html.indexOf("</body>"));
  return end <= i ? "" : html.slice(i, end);
}

// 全文每个 id 的出现次数 —— 判「唯一」用（taken 集合里装的是全部 id，成员判断没用）。
function idCounts(html) {
  const counts = new Map();
  for (const m of html.matchAll(/\bid="([^"]*)"/g)) {
    counts.set(m[1], (counts.get(m[1]) || 0) + 1);
  }
  return counts;
}

// id 分配：标签上已有 id 且全文只出现一次就直接沿用（不消耗序号）；
// 否则从 lastUsed+1 起按 <slug>-n 分配，冲突重试到唯一。
function assignId(attrs, counts, slug, lastUsed, taken) {
  const m = attrs.match(/\bid="([^"]*)"/);
  if (m && counts.get(m[1]) === 1) {
    return { id: m[1], lastUsed };
  }
  let k = lastUsed + 1;
  let id = `${slug}-${k}`;
  while (taken.has(id)) {
    k += 1;
    id = `${slug}-${k}`;
  }
  return { id, lastUsed: k };
}

export function buildToc(html, slug) {
  const slice = containerOf(html);
  const counts = idCounts(html);
  const taken = new Set(counts.keys());
  const toc = [];
  const seen = new Set();
  let n = 0;
  for (const m of slice.matchAll(HEADING)) {
    const level = Number(m[1]);
    if (level < 1 || level > 3) continue;
    if (/x-doc-title/.test(m[2])) continue;
    const text = stripTags(m[3]).trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    const { id, lastUsed: next } = assignId(m[2], counts, slug, n, taken);
    n = next;
    taken.add(id);
    toc.push({ text, level, id, href: `#${id}` });
  }
  return toc.length ? toc : null;
}

// 在容器里的标题标签上写 id，返回改后的 html 与命中的 toc。
export function injectAnchors(html, slug) {
  const start = html.indexOf('<section class="container"');
  const end = html.lastIndexOf("</section>", html.indexOf("</body>"));
  if (start === -1 || end <= start) return { html, toc: null };
  const slice = html.slice(start, end);
  const toc = [];
  const seen = new Set();
  const counts = idCounts(html);
  const taken = new Set(counts.keys());
  let n = 0;
  let out = "";
  let last = 0;
  for (const m of slice.matchAll(HEADING)) {
    const level = Number(m[1]);
    if (level < 1 || level > 3) continue;
    if (/x-doc-title/.test(m[2])) continue;
    const text = stripTags(m[3]).trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    const { id, lastUsed: next } = assignId(m[2], counts, slug, n, taken);
    n = next;
    taken.add(id);
    toc.push({ text, level, id, href: `#${id}` });
    const attrs = m[2].replace(/\s*id="[^"]*"/, "");
    out += slice.slice(last, m.index) + `<h${m[1]}${attrs} id="${id}">${m[3]}</h${m[1]}>`;
    last = m.index + m[0].length;
  }
  out += slice.slice(last);
  const html2 = html.slice(0, start) + out + html.slice(end);
  return { html: html2, toc: toc.length ? toc : null };
}
