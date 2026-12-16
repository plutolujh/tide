// 从 /xbook 的产物（.md + .html）里推导发布一篇所需的全部元数据。
//
// html 参数传的是**裁剪后**的正文（见计划 Task 1 的 ruling）：阅读时长按裁剪后的
// 正文算，摘要也从裁剪后的第一段真正的内容开始。

import { parseFrontmatter } from "./frontmatter.mjs";
import { stripTags, htmlToText, readingMinutes } from "./text.mjs";

const BLOG = "https://blog.hao123456.cn";
const SNOWFLAKE_EPOCH = 1288834974657n;

// 源目录名就是推文 id。
function tweetIdFromDir(sourceDir) {
  return sourceDir.replace(/\/+$/, "").split("/").pop();
}

export function slugFromDir(sourceDir) {
  const parts = sourceDir.replace(/\/+$/, "").split("/");
  const id = parts[parts.length - 1];
  const handle = parts[parts.length - 2] || "";
  // 账号名会变成目录名和 url —— 只能是干净的一串。
  if (!/^[A-Za-z0-9_-]+$/.test(handle)) {
    throw new Error(`账号目录名不合法：${handle} —— 只能是字母、数字、下划线和连字符。`);
  }
  return `${handle.toLowerCase().replace(/_/g, "-")}-${id.slice(0, 8)}`;
}

// Twitter snowflake 的高位是毫秒时间戳。转成北京时间的墙上时钟。
export function publishedFromTweetId(id) {
  if (!/^\d+$/.test(String(id))) {
    throw new Error(`不是合法的推文 id: ${id}`);
  }
  const ms = Number((BigInt(id) >> 22n) + SNOWFLAKE_EPOCH);
  return new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 19) + "+08:00";
}

// 域名：小写，去掉 www.。
function hostOf(url) {
  const m = String(url || "").match(/^https?:\/\/([^/?#]+)/i);
  if (!m) return "";
  return m[1].toLowerCase().replace(/^www\./, "");
}

// 这篇文章是哪来的：「x」= 从 X 抓的，「web」= 从别的网站来的。
// 原文链接是 x.com / twitter.com 的，是 X 来的；目录名是纯数字（推文 id）的，
// 也是 X 来的 —— 那是 /xbook 的老约定。
export function sourceKind({ sourceUrl, dirName }) {
  const host = hostOf(sourceUrl);
  // 有原文链接就以链接为准：非 x.com / twitter.com 的一律是网页文章 ——
  // 哪怕目录名长得像推文 id，也不能按推文去推日期。
  if (host) return host === "x.com" || host === "twitter.com" ? "x" : "web";
  // 没有链接只能看目录名：/xbook 的输出目录是 <handle>/<推文id>/。
  return /^\d+$/.test(String(dirName || "")) ? "x" : "web";
}

// slug：X 的还是 <handle>-<推文id前8位>；网页的用 frontmatter 里写的，
// 没有就把目录名净化成 slug（小写、非字母数字转 -、去首尾 -）。
// 净化是必须的：slug 会变成输出目录名，不净化的话 "../../x" 就能把文件
// 写到 article/ 外面去。
export function slugForSource({ sourceDir, data, kind }) {
  if (kind === "x") return slugFromDir(sourceDir);
  const fromFrontmatter = slugify(data && data.slug);
  if (fromFrontmatter) return fromFrontmatter;
  const dirName = sourceDir.replace(/\/+$/, "").split("/").pop();
  const fromDir = slugify(dirName);
  if (!fromDir) {
    throw new Error(
      `这篇不是从 X 来的，frontmatter 里必须有 slug（英文小写、数字、连字符），` +
        `目录名「${dirName}」也用不了：${sourceDir}`
    );
  }
  return fromDir;
}

// slug 净化：只留小写字母、数字、连字符，其余一律转成连字符。
function slugify(raw) {
  return String(raw == null ? "" : raw)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// 发布时间：X 的从推文 id 反推；网页的读 frontmatter 的 publishedAt。
// 只有日期就取当天零点；是完整 ISO 就转成北京时间的墙上时钟 ——
// 格式跟推文 id 反推出来的一样。
export function publishedForSource({ sourceDir, data, kind }) {
  if (kind === "x") return publishedFromTweetId(tweetIdFromDir(sourceDir));
  const raw = String((data && data.publishedAt) || "").trim();
  if (!raw) {
    throw new Error("这篇不是从 X 来的，frontmatter 里必须有 publishedAt（原文的发布日期）。");
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return `${raw}T00:00:00+08:00`;
  const t = new Date(raw);
  if (Number.isNaN(t.getTime())) {
    throw new Error(`publishedAt 不是合法的日期：${raw}`);
  }
  return new Date(t.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 19) + "+08:00";
}

// 来源的名字：X 的就叫「X」；网页的叫站点名（siteName），没有就用域名。
export function sourceNameFor({ data, kind }) {
  if (kind === "x") return "X";
  if (data && data.siteName) return String(data.siteName).trim();
  return hostOf(data && data.url);
}

// 页脚那个原文链接的文案。
export function sourceLabel(source) {
  const s = String(source || "").trim();
  if (!s) return "原文链接";
  if (s === "X") return "X 原帖";
  return `${s} 原文`;
}

export function titleFromHtml(html) {
  const m = html.match(/<h1 class="x-doc-title"[^>]*>([\s\S]*?)<\/h1>/);
  return m ? stripTags(m[1]) : "";
}

export function titleFromMarkdown(md) {
  const m = md.match(/^#\s+(.+)$/m);
  return m ? m[1].trim() : null;
}

export function authorInfo(html, frontmatter, kind = "x") {
  // 网页文章不做正文署名推断 —— 作者名只认 frontmatter 里写的。
  // 正文里的「原文作者：X（@handle）」是 X 译文那条约定，不该改掉别人
  // 自己写在 frontmatter 里的署名。
  if (kind === "web") {
    return {
      author: frontmatter.authorName || frontmatter.author || "",
      authorUrl: frontmatter.authorUrl || null,
      translator: null,
      translatorUrl: null,
    };
  }
  // 译文有两种署名写法：「原文作者：X（@handle）」和「作者：X（@handle）」。
  // 两种都要认 —— 否则译文的作者会被错标成译者。
  const m = stripTags(html).match(/(?:原文作者|作者)：(.+?)\s*（@(\w+)）/);
  if (m) {
    return {
      author: m[1].trim(),
      authorUrl: `https://x.com/${m[2]}`,
      translator: frontmatter.author || null,
      translatorUrl: frontmatter.authorUrl || null,
    };
  }
  return {
    author: frontmatter.authorName || frontmatter.author || "",
    authorUrl: frontmatter.authorUrl || null,
    translator: null,
    translatorUrl: null,
  };
}

// 正文区（section.container）的内容。
function containerOf(html) {
  const i = html.indexOf('<section class="container"');
  if (i === -1) return html;
  return html.slice(i);
}

// 正文的纯文本 —— 读时长和字数都按它算。
export function bodyText(html) {
  return htmlToText(containerOf(html));
}

// 摘要：从正文区里第一个真正的段落开始 —— 跳过引用推文的 blockquote，
// 跳过「原文作者：…」那一行。一段不够长就接着接下一段，凑到约 120 字。
//
// 有些文章正文是一份编号清单，后面才跟几段作者的签名 —— 只找段落的话，
// 摘要会落到文末的签名上（「Written by your friend, …」）。所以先看正文的
// 第一个内容块是什么：是列表就取列表项，是段落就取段落。
export function excerptFromHtml(html) {
  const c = containerOf(html).replace(/<blockquote\b[\s\S]*?<\/blockquote>/g, "");
  const ps = [...c.matchAll(/<p class="p"[^>]*>([\s\S]*?)<\/p>/g)];
  const lis = [...c.matchAll(/<li class="listitem"[^>]*>([\s\S]*?)<\/li>/g)];
  const firstPara = ps.length ? ps[0].index : Infinity;
  const firstItem = lis.length ? lis[0].index : Infinity;
  const candidates = firstItem < firstPara ? lis : ps;
  const parts = [];
  for (const m of candidates) {
    const text = stripTags(m[1]);
    if (!text) continue;
    if (text.startsWith("原文作者：")) continue;
    parts.push(dropEnumerator(text));
    const joined = joinParts(parts);
    // 取够长度就收工（cutAtSentence 会在句末断开）。
    if (joined.length >= TARGET_EXCERPT) break;
    // 段都用完了就到此为止 —— 短也只能这么短。
    if (parts.length >= candidates.length) break;
  }
  if (!parts.length) return "";
  return cutAtSentence(joinParts(parts));
}

// 渲染器把「1.」写进了列表项的文本里 —— 摘要开头不该带着序号。
function dropEnumerator(text) {
  return text.replace(/^\s*\d+[.)]\s*/, "");
}

// 摘要的目标长度。中文的句子比英文短，一段常常只有二十几个字 —— 只取一段
// 会得到一句太短的引子，所以要连着取几段。
const TARGET_EXCERPT = 100;

// 摘要的下限。断在句末后只剩几十个字的话，这一段当引子太短。
const MIN_EXCERPT = 60;

// 两段之间：拉丁文之间补一个空格，中文之间补一个句号。
// 中文段落末尾常常没有标点（原文如此），直接拼起来会粘成
// 「……哑巴英语阶段刷推特、读文章能看懂」这样的病句。
function joinParts(parts) {
  let out = "";
  for (const p of parts) {
    if (out) {
      if (/[A-Za-z0-9.!?;:,)\]]$/.test(out) && /^[A-Za-z0-9]/.test(p)) out += " ";
      else if (/[。！？；：]$/.test(out)) out += "";
      else out += "。";
    }
    out += p;
  }
  return out;
}

// 最多 120 字，尽量断在句末标点上；没有句号就断在词中间（空格），
// 别切出半个词来。
function cutAtSentence(text, max = 120) {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  for (let i = head.length - 1; i >= 0; i--) {
    if (/[。！？.!?]/.test(head[i])) {
      const cut = head.slice(0, i + 1);
      // 断在句末却只剩几十个字 —— 那一小段当引子不够看。
      // 宁可断在词中间（下一句的前半截），也要凑够长度。
      if (cut.length >= MIN_EXCERPT) return cut;
      break;
    }
  }
  const at = head.lastIndexOf(" ");
  if (at > 0) return head.slice(0, at);
  return head;
}

export function coverFromHtml(html) {
  const m = html.match(/<section class="x-cover"[\s\S]*?<img[^>]+src="([^"]+)"/);
  return m ? m[1] : null;
}

export function deriveMeta({ sourceDir, md, html, data = null }) {
  const fm = data ?? parseFrontmatter(md).data;
  const kind = sourceKind({ sourceUrl: fm.url, dirName: tweetIdFromDir(sourceDir) });
  const slug = slugForSource({ sourceDir, data: fm, kind });
  const title = titleFromMarkdown(md) ?? titleFromHtml(html);
  const { author, authorUrl, translator, translatorUrl } = authorInfo(html, fm, kind);

  return {
    slug,
    title,
    url: `${BLOG}/article/${slug}/`,
    author,
    authorUrl,
    translator,
    translatorUrl,
    source: sourceNameFor({ data: fm, kind }),
    sourceUrl: fm.url || null,
    published: publishedForSource({ sourceDir, data: fm, kind }),
    excerpt: excerptFromHtml(html),
    readingMinutes: readingMinutes(bodyText(html)),
    words: bodyText(html).length,
    cover: coverFromHtml(html),
    promo_cut: [],
  };
}
