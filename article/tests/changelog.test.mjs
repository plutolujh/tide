import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { parseChangelog, renderChangelogPage, readChangelog } from "../tools/lib/changelog.mjs";

const root = new URL("../../article/", import.meta.url).pathname;
const page = join(root, "changelog", "index.html");

test("a heading is a date and a title", () => {
  const entries = parseChangelog("## 2026-12-16 · 分享卡片改成站点自己的样子\n");
  assert.equal(entries.length, 1);
  assert.equal(entries[0].date, "2026-12-16");
  assert.equal(entries[0].title, "分享卡片改成站点自己的样子");
});

test("bullets and paragraphs are both kept", () => {
  const entries = parseChangelog(
    ["## 2026-12-16 · 标题", "", "- 第一条", "- 第二条", "", "一段说明。", ""].join("\n")
  );
  assert.deepEqual(entries[0].items, [
    { type: "li", text: "第一条" },
    { type: "li", text: "第二条" },
    { type: "p", text: "一段说明。" },
  ]);
});

test("the file's own header is not a record", () => {
  const entries = parseChangelog("# 调整日志\n\n写给改这个文件的人看的话。\n\n## 2026-12-16 · 标题\n");
  assert.equal(entries.length, 1);
  assert.equal(entries[0].items.length, 0);
});

test("a heading without a date is an error, not a silent drop", () => {
  assert.throws(() => parseChangelog("## 标题\n"), /标题得写成/);
});

test("records must be in reverse chronological order", () => {
  assert.throws(
    () => parseChangelog("## 2026-12-01 · 早\n\n## 2026-12-16 · 晚\n"),
    /倒着排/
  );
});

test("the newest record comes first in the source file", () => {
  const entries = readChangelog();
  assert.ok(entries.length >= 10, "日志条数太少");
  for (let i = 1; i < entries.length; i++) {
    assert.ok(entries[i - 1].date >= entries[i].date, "日志没按时间倒着排");
  }
});

test("markup inside an entry is escaped, not executed", () => {
  const html = renderChangelogPage([
    { date: "2026-12-16", title: "标题 <script>alert(1)</script>", items: [{ type: "li", text: "<img onerror=1>" }] },
  ]);
  assert.ok(!html.includes("<script>alert(1)</script>"));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(html.includes("&lt;img onerror=1&gt;"));
});

test("bold and code are rendered", () => {
  const html = renderChangelogPage([
    { date: "2026-12-16", title: "标题", items: [{ type: "li", text: "**重点** 和 `代码`" }] },
  ]);
  assert.ok(html.includes("<strong>重点</strong>"));
  assert.ok(html.includes("<code>代码</code>"));
});

test("the changelog page is published", () => {
  assert.ok(existsSync(page), "缺 article/changelog/index.html");
  const html = readFileSync(page, "utf8");
  assert.ok(html.includes("<h1 class=\"tide-changelog-title\">调整日志</h1>"), "缺标题");
  assert.ok(html.includes('aria-current="page"'), "页脚没标出当前页");
  assert.ok(html.includes('href="/article/changelog/"'), "页脚缺日志链接");
  assert.ok(
    html.includes('<link rel="canonical" href="https://blog.hao123456.cn/article/changelog/">'),
    "缺 canonical"
  );
  assert.ok(html.includes('property="og:image"'), "缺 og:image");
});

test("every record in the source file is on the page", () => {
  const html = readFileSync(page, "utf8");
  for (const e of readChangelog()) {
    assert.ok(html.includes(`datetime="${e.date}"`), `页面上缺 ${e.date}`);
    assert.ok(html.includes(e.title), `页面上缺标题：${e.title}`);
  }
});

test("every page links to the changelog from the footer, not the nav", () => {
  const manifest = JSON.parse(readFileSync(join(root, "articles.json"), "utf8"));
  for (const a of manifest.articles) {
    const p = readFileSync(join(root, a.slug, "index.html"), "utf8");
    assert.ok(p.includes('href="/article/changelog/"'), `${a.slug} 的页脚缺日志链接`);
    const nav = p.slice(p.indexOf('<nav class="tide-topbar">'), p.indexOf("</nav>"));
    assert.ok(!nav.includes("/article/changelog/"), `${a.slug} 的顶栏不该有日志链接`);
  }
  const list = readFileSync(join(root, "index.html"), "utf8");
  assert.ok(list.includes('href="/article/changelog/"'), "列表页缺日志链接");
  const listNav = list.slice(list.indexOf('<nav class="tide-topbar">'), list.indexOf("</nav>"));
  assert.ok(!listNav.includes("/article/changelog/"), "列表页顶栏不该有日志链接");
});

test("the sitemap lists the changelog", () => {
  const sitemap = readFileSync(join(root, "sitemap.xml"), "utf8");
  assert.ok(sitemap.includes("https://blog.hao123456.cn/article/changelog/"), "站点地图缺日志页");
});
