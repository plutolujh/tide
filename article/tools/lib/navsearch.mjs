// 左栏的搜索框与统计。
//
// 左栏就是全部文章（现在 40 篇、13 个作者组），只会越来越长。
// 搜索框管「找得到」，统计管「有多少」，作者分组可折叠管「能收起」。
//
// 索引页（/article/）的搜索框搬到了控制条上 —— 那里还有样式和排列，
// 块状样式下左栏根本不在。搜索的行为写在 lib/index.mjs 里，
// 两个地方（控制条上的框、文章页左栏里的框）共用同一段脚本。

// 搜索框 + 篇数统计。total 是文章总数，authors 是作者组数。
// search: false 时不出东西 —— 索引页的搜索框和统计都在控制条上，
// 左栏只留文章索引。
export function navToolsHtml({ total = 0, authors = 0, search = true } = {}) {
  if (!search) return "";
  const n = Number(total) || 0;
  const a = Number(authors) || 0;
  const box = `      <input type="search" id="tide-nav-search" class="tide-nav-search" data-tide-search placeholder="搜索标题或作者" aria-label="搜索文章标题或作者" autocomplete="off">`;
  return `    <div class="tide-nav-tools">
${box}
      <p class="tide-nav-count">${n} 篇文章 · ${a} 位作者</p>
    </div>`;
}

// 空结果提示（默认藏着，搜不到才出现）。
export const NAV_EMPTY_HTML = `    <p class="tide-nav-empty" id="tide-nav-empty" hidden>没有匹配的文章</p>`;
