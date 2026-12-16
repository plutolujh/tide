// 调整日志 —— 把 CHANGELOG.md 渲染成一页。
//
// 源文件是手写的 markdown，但只认一小段：标题、列表、粗体、行内代码、段落。
// 不引 markdown 依赖 —— 这个站点一个前端依赖都没有，构建也是纯 Node，
// 为了几行格式去引一整套解析器不值当。
//
// 格式：
//
//   ## 2026-12-16 · 分享卡片改成站点自己的样子
//
//   - 每篇文章配一张 900×383 的横幅
//   - 转发给好友那张卡改用文章自己的封面
//
//   ## 2026-12-09 · 左栏加了搜索
//
//   一段说明。

import { readFileSync } from "node:fs";
import { escapeHtml } from "./text.mjs";
import { topbar } from "./topbar.mjs";
import { sectionFooter } from "./footer.mjs";
import { READER_STYLE, READER_PANEL, READER_SCRIPT } from "./reader.mjs";
import { SHARE_STYLE, SHARE_SCRIPT, sharePanelHtml, cardUrl } from "./share.mjs";
import { THEME_SCRIPT } from "./render.mjs";

const SOURCE = new URL("../CHANGELOG.md", import.meta.url);
const TEMPLATE = new URL("../templates/changelog.html", import.meta.url);
const BLOG = "https://blog.hao123456.cn";
export const CHANGELOG_URL = `${BLOG}/article/changelog/`;

// 行内的 **粗体** 和 `代码`。
function inline(text) {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");
}

/**
 * 解析 CHANGELOG.md。
 *
 * @param {string} md
 * @returns {{date:string, title:string, items:{type:string, text:string}[]}[]}
 */
export function parseChangelog(md) {
  const entries = [];
  let cur = null;
  let para = [];

  const flushPara = () => {
    if (!para.length) return;
    // 第一条记录之前的段落是文件抬头 —— 写给改这个文件的人看的，不上页面。
    if (cur) cur.items.push({ type: "p", text: para.join(" ") });
    para = [];
  };

  for (const raw of String(md).split("\n")) {
    const line = raw.trim();
    if (!line) {
      flushPara();
      continue;
    }
    if (line.startsWith("# ")) continue; // 页面标题，源文件里写着方便人读
    if (line.startsWith("## ")) {
      flushPara();
      const head = line.slice(3).trim();
      const m = head.match(/^(\d{4}-\d{2}-\d{2})\s*[·—-]\s*(.+)$/);
      if (!m) {
        throw new Error(`CHANGELOG.md：标题得写成「## 2026-12-16 · 标题」，这一行不对：${head}`);
      }
      cur = { date: m[1], title: m[2].trim(), items: [] };
      entries.push(cur);
      continue;
    }
    if (line.startsWith("- ")) {
      flushPara();
      if (!cur) throw new Error("CHANGELOG.md：列表项出现在任何一条记录之前");
      cur.items.push({ type: "li", text: line.slice(2).trim() });
      continue;
    }
    para.push(line);
  }
  flushPara();

  if (!entries.length) throw new Error("CHANGELOG.md：一条记录都没有");
  // 日期倒着排 —— 新的在上面。
  for (let i = 1; i < entries.length; i++) {
    if (entries[i - 1].date < entries[i].date) {
      throw new Error(
        `CHANGELOG.md：记录没有按时间倒着排（${entries[i - 1].date} 在 ${entries[i].date} 后面）`
      );
    }
  }
  return entries;
}

/** 读源文件。 */
export function readChangelog(path = SOURCE) {
  return parseChangelog(readFileSync(path, "utf8"));
}

function entryHtml(entry) {
  const body = entry.items
    .map((it) =>
      it.type === "li"
        ? `      <li>${inline(it.text)}</li>`
        : `      <p class="tide-changelog-text">${inline(it.text)}</p>`
    )
    .join("\n");
  return `    <li class="tide-changelog-entry">
      <h2><time class="tide-changelog-date" datetime="${entry.date}">${entry.date}</time>${inline(
        entry.title
      )}</h2>
      <ul>
${body}
      </ul>
    </li>`;
}

/**
 * 渲染成整页。
 *
 * @param {{date:string, title:string, items:object[]}[]} entries
 * @returns {string}
 */
export function renderChangelogPage(entries) {
  const template = readFileSync(TEMPLATE, "utf8");
  const title = "调整日志 · 潮汐 · 文章";
  const desc = "这个网站改过什么 —— 每次调整的时间和内容。";
  const card = cardUrl(`${BLOG}/article`);

  // 微信抓这些标签决定卡片长什么样 —— 宽图才会渲染成公众号那种大图卡片。
  const ogTags = [
    `<meta property="og:type" content="website">`,
    `<meta property="og:title" content="${escapeHtml(title)}">`,
    `<meta property="og:description" content="${escapeHtml(desc)}">`,
    `<meta property="og:url" content="${escapeHtml(CHANGELOG_URL)}">`,
    `<meta property="og:site_name" content="潮汐 · Tides">`,
    card ? `<meta property="og:image" content="${escapeHtml(card)}">` : "",
    card ? `<meta property="og:image:width" content="900">` : "",
    card ? `<meta property="og:image:height" content="383">` : "",
    `<meta name="twitter:card" content="summary_large_image">`,
    card ? `<meta name="twitter:image" content="${escapeHtml(card)}">` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const sharePanel = sharePanelHtml({
    title: "调整日志",
    url: CHANGELOG_URL,
    desc,
    img: card || "",
  });

  return template
    .replace("{{TITLE}}", () => title)
    .replace("{{DESCRIPTION}}", () => desc)
    .replace("{{OG_TAGS}}", () => ogTags)
    .replace("{{TOPBAR}}", () => topbar("changelog"))
    .replace("{{FOOTER}}", () => sectionFooter("changelog"))
    .replace("{{ENTRIES}}", () => entries.map(entryHtml).join("\n"))
    .replace("{{THEME_SCRIPT}}", () => THEME_SCRIPT)
    .replace("{{READER_STYLE}}", () => READER_STYLE)
    .replace("{{READER_PANEL}}", () => READER_PANEL)
    .replace("{{READER_SCRIPT}}", () => READER_SCRIPT)
    .replace("{{SHARE_STYLE}}", () => SHARE_STYLE)
    .replace("{{SHARE_PANEL}}", () => sharePanel)
    .replace("{{SHARE_SCRIPT}}", () => SHARE_SCRIPT);
}
