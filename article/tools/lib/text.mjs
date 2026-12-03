// HTML 与纯文本之间的小工具。全部无依赖。

// 块级标签在文本流里等于一个空格 —— 直接删掉会把两段粘在一起。
const BLOCK_TAGS =
  /<\/?(p|br|div|h[1-6]|li|ul|ol|tr|td|th|blockquote|section|figure|pre|hr)\b[^>]*>/gi;

function removeTags(html) {
  return String(html).replace(BLOCK_TAGS, " ").replace(/<[^>]*>/g, "");
}

function collapse(s) {
  return s.replace(/\s+/g, " ").trim();
}

// &amp; 必须最后解 —— 否则 "&amp;lt;" 会被解两次变成 "<"。
export function decodeEntities(s) {
  return String(s)
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&amp;/g, "&");
}

export function stripTags(html) {
  return collapse(decodeEntities(removeTags(html)));
}

// 与 stripTags 同一件事，名字上更贴近调用方的意图。
export function htmlToText(html) {
  return stripTags(html);
}

// & 必须第一个换 —— 否则会把后面换好的实体再转一遍。
export function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function readingMinutes(text) {
  const t = String(text);
  const cjk = (t.match(/[一-鿿]/g) || []).length;
  const latin = (t.match(/[A-Za-z0-9][A-Za-z0-9'’-]*/g) || []).length;
  return Math.max(1, Math.ceil(cjk / 400 + latin / 200));
}
