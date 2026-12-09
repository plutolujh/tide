import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { slugFromDir, publishedFromTweetId, titleFromHtml, titleFromMarkdown, authorInfo, excerptFromHtml, coverFromHtml, sourceKind, slugForSource, publishedForSource, sourceNameFor, sourceLabel } from "../tools/lib/meta.mjs";

const html = readFileSync(new URL("./fixtures/sample.html", import.meta.url), "utf8");
const en = readFileSync(new URL("./fixtures/english.html", import.meta.url), "utf8");
const md = readFileSync(new URL("./fixtures/sample.md", import.meta.url), "utf8");
const fm = {
  url: "https://x.com/ChrisHKAI/status/2128019785435000973",
  author: "Chris (@ChrisHKAI)",
  authorName: "Chris",
  authorUsername: "ChrisHKAI",
  authorUrl: "https://x.com/ChrisHKAI",
  coverImage: "https://pbs.twimg.com/media/HYeJL11akAA5WUk.jpg",
};

test("builds the slug from the directory handle and the tweet id", () => {
  assert.equal(slugFromDir("/Users/java/Documents/x-to-markdown/chrishkai/2128019785435000973"), "chrishkai-21280197");
});

test("lowercases the handle and turns underscores into hyphens", () => {
  assert.equal(slugFromDir("/Users/java/Documents/x-to-markdown/mscIzzz/2127138717294883261"), "mscizzz-21271387");
  assert.equal(slugFromDir("/Users/java/Documents/x-to-markdown/lotte_verheyden/2127786615129206801"), "lotte-verheyden-21277866");
});

test("turns the tweet id into a Beijing-time timestamp", () => {
  assert.equal(publishedFromTweetId("2128019785435000973"), "2026-12-02T14:53:48+08:00");
});

test("rolls the date over when Beijing time crosses midnight", () => {
  // UTC 2026-11-29T20:32Z 是北京时间 2026-11-30 的凌晨 —— 日期必须用北京的那个
  assert.equal(publishedFromTweetId("2127138717294883261"), "2026-11-30T04:32:45+08:00");
});

test("reads the title from the doc-title heading", () => {
  assert.equal(titleFromHtml(html), "如何变得自律到令人发指 － Dan Koe 中文翻译");
});

test("reads the title from the first markdown heading, and both sources agree", () => {
  assert.equal(titleFromMarkdown(md), "如何变得自律到令人发指 － Dan Koe 中文翻译");
  assert.equal(titleFromMarkdown(md), titleFromHtml(html));
});

test("returns null when the markdown has no heading", () => {
  assert.equal(titleFromMarkdown("没有标题的一篇"), null);
});

test("credits the original author when the body names one", () => {
  const a = authorInfo(html, fm);
  assert.equal(a.author, "Dan Koe");
  assert.equal(a.authorUrl, "https://x.com/thedankoe");
  assert.equal(a.translator, "Chris (@ChrisHKAI)");
  assert.equal(a.translatorUrl, "https://x.com/ChrisHKAI");
});

test("credits the posting account when the body names no original author", () => {
  const a = authorInfo(en, { ...fm, authorName: "Hussain", authorUsername: "HussainIbarra", authorUrl: "https://x.com/HussainIbarra" });
  assert.equal(a.author, "Hussain");
  assert.equal(a.authorUrl, "https://x.com/HussainIbarra");
  assert.equal(a.translator, null);
});

test("credits the original author when the body writes 「作者：」 instead of 「原文作者：」", () => {
  // 译文有两种署名写法。只认「原文作者：」的话，另一篇译文的作者会被错标成译者。
  const translated = html.replace("原文作者：", "作者：");
  const a = authorInfo(translated, fm);
  assert.equal(a.author, "Dan Koe");
  assert.equal(a.authorUrl, "https://x.com/thedankoe");
  assert.equal(a.translator, "Chris (@ChrisHKAI)");
});

test("takes the excerpt from the first real paragraph, skipping the byline and the quote", () => {
  const e = excerptFromHtml(html);
  assert.ok(e.startsWith("你看看下面这一幕熟不熟悉。"), e);
});

test("cuts the excerpt at a sentence boundary within 120 characters", () => {
  const e = excerptFromHtml(en);
  assert.ok(e.length <= 120, e.length);
  assert.ok(e.length > 20);
});

test("finds the cover image in the cover section", () => {
  assert.equal(coverFromHtml(html), "imgs/img-0.jpg");
  assert.equal(coverFromHtml(en), null);
});

test("takes the excerpt from the first list item when the body is a list, not paragraphs", () => {
  // 这类文章（一份编号清单）正文里没有 <p class="p"> —— 只找段落的话，
  // 摘要会落到文末作者的签名（「Written by your friend, …」）上。
  const li = (t) => `<li class="listitem">${t}</li>`;
  const list = `<html><body><section class="container"><ol class="ol">${li(
    "1. Move to a big city. Don’t have to live there forever, but being in NYC or SF even for a short while will pay you back like crazy in your 30s."
  )}${li("2. Be a YouTuber. You’re young, your unfair advantage is how you film.")}</ol><p class="p">Written by your friend,</p></section></body></html>`;
  const e = excerptFromHtml(list);
  assert.ok(e.startsWith("Move to a big city"), e);
  assert.ok(!/Written by your friend/.test(e), e);
});

test("drops the list enumerator from the excerpt", () => {
  // 渲染器把「1.」写进了列表项的文本里 —— 摘要开头不该带着序号。
  const li = (t) => `<li class="listitem">${t}</li>`;
  const list = `<html><body><section class="container"><ol class="ol">${li(
    "1. Move to a big city. Don’t have to live there forever, but being in NYC or SF even for a short while will pay you back like crazy in your 30s."
  )}</ol></section></body></html>`;
  const e = excerptFromHtml(list);
  assert.ok(e.startsWith("Move to a big city"), e);
  assert.ok(!/^\d+[.)]/.test(e), e);
});

test("joins short paragraphs so the excerpt is a useful length", () => {
  const p = (t) => `<p class="p">${t}</p>`;
  const para = "这是一段不长不短的中文段落，用来凑长度。";
  const many = `<html><body><section class="container">${p(para)}${p(para)}${p(para)}${p(para)}${p(para)}${p(para)}</section></body></html>`;
  const e = excerptFromHtml(many);
  assert.ok(e.length >= 100, `摘要只有 ${e.length} 字：${e}`);
  assert.ok(e.length <= 120, e.length);
});

test("does not cut a word in half when there is no sentence boundary", () => {
  const p = (t) => `<p class="p">${t}</p>`;
  const long = "wonderlands ".repeat(20);
  const many = `<html><body><section class="container">${p(long)}${p(long)}</section></body></html>`;
  const e = excerptFromHtml(many);
  assert.ok(e.length <= 120, e.length);
  assert.ok(e.endsWith("wonderlands"), `切在了半个词上：${e.slice(-16)}`);
});

test("puts a space between two latin paragraphs", () => {
  const p = (t) => `<p class="p">${t}</p>`;
  const many = `<html><body><section class="container">${p("First part ends here.")}${p("Second part starts here.")}</section></body></html>`;
  const e = excerptFromHtml(many);
  assert.ok(e.includes("here. Second"), e);
});

test("does not run two chinese paragraphs together", () => {
  // 中文段落末尾没有标点，直接拼起来会粘成「……哑巴英语阶段刷推特……」，
  // 读起来是一句病句。中文之间要有分隔。
  const p = (t) => `<p class="p">${t}</p>`;
  const many = `<html><body><section class="container">${p("两个多月前，我的英语还停留在典型的哑巴英语阶段")}${p("刷推特、读文章能看懂，真要张嘴说话就磕磕绊绊。")}</section></body></html>`;
  const e = excerptFromHtml(many);
  assert.ok(!/阶段刷/.test(e), `两段粘在一起了：${e}`);
});

test("keeps a chinese excerpt long enough to be a teaser", () => {
  // 摘要要 60 字以上才算一段能读的引子。中文句子短，容易在 40 多字就断掉，
  // 那时要继续往后取段，而不是就此收工。
  const p = (t) => `<p class="p">${t}</p>`;
  const para = "两个多月前，我的英语还停留在典型的哑巴英语阶段。";
  const many = `<html><body><section class="container">${p(para)}${p(para)}${p(para)}${p(para)}${p(para)}${p(para)}</section></body></html>`;
  const e = excerptFromHtml(many);
  assert.ok(e.length >= 60, `摘要只有 ${e.length} 字：${e}`);
  assert.ok(e.length <= 120, e.length);
});

test("refuses a source directory whose parent is not a plain handle", () => {
  assert.throws(
    () => slugFromDir("/tmp/not a handle/2128019785435000973"),
    /handle|目录名/,
    "账号名会变成目录名和 url，必须是干净的一串"
  );
});

test("rolls the date over to Beijing time", () => {
  // UTC 的 11 月 30 日 23:30 是北京时间的 12 月 1 日早上 7:30。
  assert.equal(publishedFromTweetId("2127545710801846272"), "2026-12-01T07:30:00+08:00");
  // UTC 的 12 月 1 日 16:59 是北京时间的 12 月 2 日零点。
  assert.equal(publishedFromTweetId("2127809947759542272"), "2026-12-02T00:59:59+08:00");
});

// 目录名不是数字、原文链接不是 x.com —— 网页来源
const webDir = "/Users/java/Documents/x-to-markdown/claude/how-anthropics-engineers-turn-ideas-into-ai-agents";
const webData = {
  url: "https://claude.com/resources/articles/how-anthropics-engineers-turn-ideas-into-ai-agents",
  authorName: "Anthropic",
  authorUsername: "claudeai",
  authorUrl: "https://x.com/claudeai",
  siteName: "Claude",
  publishedAt: "2026-12-07",
};

test("an x.com url means an X source even when the directory is not a tweet id", () => {
  assert.equal(sourceKind({ sourceUrl: "https://x.com/chrishkai/status/2128019785435000973", dirName: "2128019785435000973" }), "x");
  assert.equal(sourceKind({ sourceUrl: "https://x.com/chrishkai/status/2128019785435000973", dirName: "some-folder" }), "x");
  assert.equal(sourceKind({ sourceUrl: "https://twitter.com/a/status/1", dirName: "1" }), "x");
});

test("a numeric directory name means an X source even without a url", () => {
  assert.equal(sourceKind({ sourceUrl: null, dirName: "2128019785435000973" }), "x");
});

test("anything else is a web source", () => {
  assert.equal(sourceKind({ sourceUrl: "https://claude.com/resources/articles/x", dirName: "x" }), "web");
  assert.equal(sourceKind({ sourceUrl: null, dirName: "x" }), "web");
});

test("builds the slug of a web article from the frontmatter or the directory name", () => {
  assert.equal(slugForSource({ sourceDir: webDir, data: webData, kind: "web" }), "how-anthropics-engineers-turn-ideas-into-ai-agents");
  assert.equal(slugForSource({ sourceDir: webDir, data: { ...webData, slug: "custom-slug" }, kind: "web" }), "custom-slug");
});

test("slugifies a directory name that is not already a slug", () => {
  assert.equal(slugForSource({ sourceDir: "/x/My Article_2026", data: {}, kind: "web" }), "my-article-2026");
});

test("leaves the slug of an X article exactly as it was", () => {
  assert.equal(slugForSource({ sourceDir: "/Users/java/Documents/x-to-markdown/chrishkai/2128019785435000973", data: {}, kind: "x" }), "chrishkai-21280197");
});

test("takes the published date of a web article from the frontmatter", () => {
  assert.equal(publishedForSource({ sourceDir: webDir, data: webData, kind: "web" }), "2026-12-07T00:00:00+08:00");
});

test("converts a full iso published date to Beijing time", () => {
  assert.equal(publishedForSource({ sourceDir: webDir, data: { ...webData, publishedAt: "2026-12-07T01:42:09Z" }, kind: "web" }), "2026-12-07T09:42:09+08:00");
});

test("names the missing field when a web article has no published date", () => {
  assert.throws(() => publishedForSource({ sourceDir: webDir, data: {}, kind: "web" }), /publishedAt/);
});

test("names the source after the site for a web article, and after X for a tweet", () => {
  assert.equal(sourceNameFor({ data: webData, kind: "web" }), "Claude");
  assert.equal(sourceNameFor({ data: { url: "https://blog.example.com/post" }, kind: "web" }), "blog.example.com");
  assert.equal(sourceNameFor({ data: {}, kind: "x" }), "X");
});

test("writes the source link label per source", () => {
  assert.equal(sourceLabel("X"), "X 原帖");
  assert.equal(sourceLabel("Claude"), "Claude 原文");
  assert.equal(sourceLabel("blog.example.com"), "blog.example.com 原文");
  assert.equal(sourceLabel(""), "原文链接");
});

test("a non-x url is a web source even when the directory looks like a tweet id", () => {
  assert.equal(sourceKind({ sourceUrl: "https://claude.com/resources/articles/x", dirName: "2128019785435000973" }), "web");
});

test("sanitizes a slug from the frontmatter so it cannot escape the article directory", () => {
  assert.equal(slugForSource({ sourceDir: webDir, data: { ...webData, slug: "../../pwned" }, kind: "web" }), "pwned");
  assert.equal(slugForSource({ sourceDir: webDir, data: { ...webData, slug: "My Slug" }, kind: "web" }), "my-slug");
  assert.equal(slugForSource({ sourceDir: webDir, data: { ...webData, slug: "../index.html" }, kind: "web" }), "index-html");
});

test("refuses to make a slug when neither the frontmatter nor the directory name gives one", () => {
  assert.throws(() => slugForSource({ sourceDir: "/tmp/中文目录", data: { ...webData, slug: "   " }, kind: "web" }), /slug/);
});
