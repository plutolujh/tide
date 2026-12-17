// 目录 —— 文章索引。
//
// 目录住在列表页。但文章页的读者也得能跳去别的文章，所以这里做两件事：
//
//   · buildNavIndex：一份精简的索引，给文章页那个「目录」抽屉用。
//     文章页自己**不带**目录 —— 带了就是全站那份清单，每页都得背着
//     （实测 45 篇时 4.1 KB/页，平均占整页 11.7%）。读者点一下按钮，
//     抽屉才去取这份索引。取一次，浏览器缓存着。
//
//   · neighboursOf：构建期算好「上一篇/下一篇」。
//     以前是从左栏 DOM 里找前后邻居 —— 左栏没了就断了。

import { groupByAuthor, newestFirst } from "./group.mjs";

// 文章区在站点根下的路径。抽屉里的链接用它拼绝对路径 ——
// 相对路径在「列表页 URL 末尾没有斜杠」时会解析到站点根下面去
//（/article 下的 slug/ 会变成 /slug/）。
export const ARTICLE_BASE = "/article/";

// 抽屉去哪儿取索引。绝对路径 —— 顶栏的链接也是绝对的，两边一致。
export const NAV_INDEX_URL = ARTICLE_BASE + "nav.json";

/**
 * 精简的索引 —— 抽屉要的东西，不多不少。
 *
 * @param {object[]} articles 清单里的全部文章
 * @returns {string} JSON
 */
export function buildNavIndex(articles) {
  const list = (articles || []).filter(Boolean);
  const groups = groupByAuthor(list);
  return JSON.stringify({
    total: list.length,
    groups: groups.map((g) => ({
      key: g.handle,
      name: g.name,
      items: g.items.map((m) => ({
        slug: m.slug || "",
        title: m.title || "",
        date: (m.published || "").slice(0, 10),
        // 绝对路径：抽屉在 /article/<slug>/ 里，相对路径会解析到 /article/ 根上，
        // 点下去是 404。列表页的链接是相对的（读者留在当前域），那边另有办法。
        href: ARTICLE_BASE + (m.slug || "") + "/",
      })),
    })),
  });
}

/**
 * 上一篇 / 下一篇。
 *
 * 顺序按时间（新的在前）—— 这跟 feed.xml、sitemap.xml 一个顺序。
 * 「上一篇」是这份列表里的上一条（更新的一篇），「下一篇」是下一条（更旧的一篇）
 * —— 跟顺着 feed 往下读是一个方向。
 *
 * @param {object[]} articles 清单里的全部文章
 * @param {string} slug 当前这篇的 slug
 * @returns {{prev: object|null, next: object|null}}
 */
export function neighboursOf(articles, slug) {
  const list = [...(articles || [])].filter(Boolean).sort(newestFirst);
  const i = list.findIndex((m) => m.slug === slug);
  if (i < 0) return { prev: null, next: null };
  const one = (m) =>
    m ? { slug: m.slug, title: m.title, href: ARTICLE_BASE + m.slug + "/" } : null;
  // newestFirst 是降序 —— list[i-1] 更新（列表里的上一条），list[i+1] 更旧（下一条）。
  return { prev: one(list[i - 1]), next: one(list[i + 1]) };
}
