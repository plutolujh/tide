// 分组 —— 文章按什么归堆。
//
// 住在自己的模块里，不在 list.mjs 里：列表页、卡片墙、页面上的重排脚本
// 都要用同一套规则，三处各写一份的话，过两个月就对不上了。

import { safeUrl } from "./sanitize.mjs";

// 中文按拼音排，英文还是按字母 —— 排序的名字两边（构建时、浏览器里）
// 必须用同一套规则，否则读者换一种排列，顺序就跳了。
export const LOCALE = "zh-Hans-CN-u-co-pinyin";

/** 按显示名排序：拉丁字母在前（按字母），中文在后（按拼音）。 */
export function byName(a, b) {
  const ra = scriptRank(a);
  const rb = scriptRank(b);
  if (ra !== rb) return ra - rb;
  return String(a).localeCompare(String(b), LOCALE);
}

// 带汉字的名字排在纯拉丁名字后面 —— 站上的名字是两种文字混着的，
// 读者习惯先看 A–Z，再看拼音。
// 名字前面的引号、括号、书名号不算数 —— 看的是第一个真正的字。
const LEAD_PUNCT = /^[\s"'“”‘’「」『』（）()【】《》\[\]·、,.:;!?\u2014\u2026-]+/;

function scriptRank(s) {
  const t = String(s).trim().replace(LEAD_PUNCT, "");
  return /[\u3400-\u9fff\uf900-\ufaff]/.test(t.charAt(0)) ? 1 : 0;
}

/** 新的在前。 */
export function newestFirst(x, y) {
  if (x.published === y.published) return 0;
  return x.published < y.published ? 1 : -1;
}

// 分组（chip 链 /article/#group-<handle>）：
//   · 从 X 来的文章按作者 handle 分组 —— 现状不变：作者链接不是 x.com 形状
//     （safeUrl 会拦掉的危险 url）→ 条目不进组。
//   · 其他来源的文章按**原文链接的域名**分组 —— 同一个网站来的文章都在同一组，
//     不管作者是谁。作者链接可有可无。
// 组按显示名排序，组内 newestFirst。
export function groupByAuthor(articles) {
  const groups = new Map();
  for (const m of articles) {
    if (!m) continue;
    const isX = isXArticle(m);
    const key = isX ? handleFromUrl(m.authorUrl) : domainKey(m.sourceUrl);
    if (!key) continue;
    if (!groups.has(key)) {
      groups.set(key, {
        handle: key,
        name: m.author || key,
        url: safeUrl(m.authorUrl) || "",
        isX,
        items: [],
      });
    }
    groups.get(key).items.push(m);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, name: groupName(g), items: g.items.sort(newestFirst) }))
    .sort((x, y) => byName(x.name, y.name));
}

// 按来源站点分组 —— X 的文章都归到「X」，网页文章按站点名分。
// 跟作者分组不是一回事：一个网站可以发好几篇不同作者的文章。
export function groupBySite(articles) {
  const groups = new Map();
  for (const m of articles) {
    if (!m) continue;
    const key = String(m.source || "").trim();
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, { handle: key, name: key, items: [] });
    groups.get(key).items.push(m);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, items: g.items.sort(newestFirst) }))
    .sort((x, y) => byName(x.name, y.name));
}

// 是不是 X 来的文章。清单里的 source 字段是权威的；老清单没有这个字段
// （测试里手写的条目也是），那就看作者链接是不是 x.com 形状。
function isXArticle(m) {
  if (m.source) return m.source === "X";
  return !!handleFromUrl(m.authorUrl);
}

// 网页文章的分组键：原文链接的域名，净化成 anchor 安全的字符串。
function domainKey(url) {
  const m = String(url || "").match(/^https?:\/\/([^/?#]+)/i);
  if (!m) return "";
  return m[1].toLowerCase().replace(/^www\./, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

// 组标题：X 的组是作者名（同一个 handle 的文章，作者名可能一种写法（Dan Koe）、
// 另一种写法（DAN KOE）—— 那是 X 账号的显示名，不是两个人。组标题只留一个）；
// 网页的组是站点名（siteName），没有就用域名。
function groupName(group) {
  const counts = new Map();
  for (const m of group.items) {
    const name = ((group.isX ? m.author : m.source) || "").trim();
    if (!name) continue;
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  if (!counts.size) return group.name;
  return mostCommon(counts);
}

// 出现最多的写法；并列时取较短的（正常写法优先于全大写）。
function mostCommon(counts) {
  let best = null;
  let bestCount = 0;
  for (const [name, n] of counts) {
    if (n > bestCount || (n === bestCount && best && name.length < best.length)) {
      best = name;
      bestCount = n;
    }
  }
  return best;
}

// handleFromUrl：x.com 形状的作者链接里的账号名（小写）。不是就返回 null。
export function handleFromUrl(url) {
  const m = String(url || "").match(/^https?:\/\/(www\.)?x\.com\/([^\/?#]+)/i);
  return m ? m[2].toLowerCase() : null;
}

// 把清单里同一个人的作者名统一成一个。清单、列表页、文章页署名都用它 ——
// 三处不一致的话，同一个人会在三个地方长成三个名字。
// 键：X 的按账号 handle（现状不变）；网页的按作者自己的链接 —— 同一个人的
// 页面地址一样就统一。没有作者链接就分不清是谁，宁可不动。
export function unifyAuthorNames(articles) {
  const counts = new Map();
  for (const a of articles) {
    const key = unifyKey(a);
    if (!key) continue;
    if (!counts.has(key)) counts.set(key, new Map());
    const name = (a.author || "").trim();
    if (name) counts.get(key).set(name, (counts.get(key).get(name) || 0) + 1);
  }
  const canonical = new Map();
  for (const [key, names] of counts) {
    const best = mostCommon(names);
    if (best) canonical.set(key, best);
  }
  return articles.map((a) => {
    const key = unifyKey(a);
    if (!key) return a;
    const name = canonical.get(key);
    return name && a.author !== name ? { ...a, author: name } : a;
  });
}

// 署名统一的键。
function unifyKey(a) {
  if (isXArticle(a)) return handleFromUrl(a.authorUrl);
  const u = String(a.authorUrl || "").trim();
  return u || null;
}
