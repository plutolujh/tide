// 卡片墙 —— 每一篇文章一块。
//
// 卡片和左栏的链接指向同一篇文章，也带着同一套排序键（data-*）——
// 读者换排列时，页面上的脚本把卡片挪到新的组里，节点不重建。

import { escapeHtml } from "./text.mjs";
import { safeUrl } from "./sanitize.mjs";

// 封面图：相对路径是相对于文章自己的目录（imgs/img-0.jpg），
// 卡片墙在 /article/ 下，所以要拼上 slug。远程地址原样用。
function coverUrl(m) {
  const c = String(m.cover || "").trim();
  if (!c) return "";
  if (/^https?:\/\//i.test(c)) return c;
  const rel = c.replace(/^\/+/, "");
  if (!/^[\w.\-/]+$/.test(rel) || rel.includes("..")) return "";
  const slug = String(m.slug || "").replace(/[^\w-]/g, "");
  if (!slug) return "";
  return `${slug}/${rel}`;
}

// 元信息：作者 · 日期 · 时长。
function metaText(m) {
  const bits = [];
  if (m.author) bits.push(escapeHtml(m.author));
  const date = String(m.published || "").slice(0, 10).replace(/-/g, ".");
  if (date) bits.push(date);
  if (m.readingMinutes) bits.push(`${m.readingMinutes} 分钟`);
  if (m.words) bits.push(`${m.words.toLocaleString("en-US")} 字`);
  return bits.join(" · ");
}

/**
 * 一张卡片。
 *
 * @param {object} m 清单里的一篇文章
 * @param {string} groupName 作者组名（按作者排列时用）
 * @param {string} handle 分组键（X 的账号名 / 网页文章的域名）
 */
export function cardHtml(m, groupName = "", handle = "") {
  const href = m.slug ? `${m.slug}/` : m.url;
  const cover = coverUrl(m);
  const attrs = [
    `data-slug="${escapeHtml(m.slug || "")}"`,
    `data-title="${escapeHtml(m.title || "")}"`,
    `data-handle="${escapeHtml(handle)}"`,
    `data-author="${escapeHtml(groupName || m.author || "")}"`,
    `data-site="${escapeHtml(m.source || "")}"`,
    `data-date="${escapeHtml(m.published || "")}"`,
  ].join(" ");
  return `      <a class="tide-card" href="${escapeHtml(safeUrl(href))}" rel="noopener" ${attrs}>
        ${
          cover
            ? `<span class="tide-card-cover"><img src="${escapeHtml(cover)}" alt="" loading="lazy" decoding="async"></span>`
            : ""
        }
        <span class="tide-card-body">
          <span class="tide-card-title">${escapeHtml(m.title)}</span>
          <span class="tide-card-excerpt">${escapeHtml(m.excerpt || "")}</span>
          <span class="tide-card-meta">${metaText(m)}</span>
        </span>
      </a>`;
}

/**
 * 整面卡片墙。
 *
 * @param {{key:string, name:string, items:object[]}[]} groups
 */
export function galleryHtml(groups) {
  return groups
    .map(
      (g) => `    <section class="tide-gallery-group" data-group="${escapeHtml(g.key)}" data-author="${escapeHtml(g.name)}">
      <h2 class="tide-gallery-group-title">${escapeHtml(g.name)}<span class="tide-gallery-group-count">${g.items.length}</span></h2>
      <div class="tide-gallery-cards">
${g.items.map((m) => cardHtml(m, g.name, g.handle)).join("\n")}
      </div>
    </section>`
    )
    .join("\n");
}
