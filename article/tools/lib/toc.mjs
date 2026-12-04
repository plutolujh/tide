// 从裁剪+换肤后的产物 HTML 里抽正文标题，生成自动目录并在发布时注入锚点。
//
// 目录只认 section.container 里的 h1–h3：
//   - 文档大标题（h1.x-doc-title）跳过；
//   - 同文字标题去重（只留第一个）；
//   - 落在 pre/code 块里的「标题」是示例文字，不算标题；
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

// 落在 pre/code 里的字面标题是示例文字，不参与目录。
function insideCode(slice, index) {
  for (const m of slice.matchAll(/<(pre|code)\b[^>]*>[\s\S]*?<\/\1>/gi)) {
    if (index >= m.index && index < m.index + m[0].length) return true;
  }
  return false;
}

// 一次扫描抽出容器内的标题事实（位置、层级、属性、内文）。
function collectHeadings(slice) {
  const heads = [];
  for (const m of slice.matchAll(HEADING)) {
    if (insideCode(slice, m.index)) continue;
    heads.push({ m, level: Number(m[1]), attrs: m[2], inner: m[3] });
  }
  return heads;
}

// 挑选谓词的家：层级、文档大标题、文字去重、id 分配 —— buildToc 与 injectAnchors
// 共用这一份，免得两份拷贝各自漂移。返回命中的标题（含正则匹配 m，用于改写原文）。
function pickHeadings(slice, fullHtml, slug) {
  const counts = idCounts(fullHtml);
  const taken = new Set(counts.keys());
  const seen = new Set();
  const picked = [];
  let n = 0;
  for (const h of collectHeadings(slice)) {
    if (h.level < 1 || h.level > 3) continue;
    if (/x-doc-title/.test(h.attrs)) continue;
    const text = stripTags(h.inner).trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    const { id, lastUsed: next } = assignId(h.attrs, counts, slug, n, taken);
    n = next;
    taken.add(id);
    picked.push({ ...h, text, id });
  }
  return picked;
}

function toTocEntry(p) {
  return { text: p.text, level: p.level, id: p.id, href: `#${p.id}` };
}

export function buildToc(html, slug) {
  const slice = containerOf(html);
  if (!slice) return null;
  const picked = pickHeadings(slice, html, slug);
  return picked.length ? picked.map(toTocEntry) : null;
}

// 在容器里的标题标签上写 id，返回改后的 html 与命中的 toc。
export function injectAnchors(html, slug) {
  const start = html.indexOf('<section class="container"');
  const end = html.lastIndexOf("</section>", html.indexOf("</body>"));
  if (start === -1 || end <= start) return { html, toc: null };
  const slice = html.slice(start, end);
  const picked = pickHeadings(slice, html, slug);
  if (!picked.length) return { html, toc: null };
  let out = "";
  let last = 0;
  for (const p of picked) {
    const attrs = p.attrs.replace(/\s*id="[^"]*"/, "");
    out += slice.slice(last, p.m.index) + `<h${p.m[1]}${attrs} id="${p.id}">${p.inner}</h${p.m[1]}>`;
    last = p.m.index + p.m[0].length;
  }
  out += slice.slice(last);
  return { html: html.slice(0, start) + out + html.slice(end), toc: picked.map(toTocEntry) };
}
