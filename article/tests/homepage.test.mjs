import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");

test("adds the article section link to the site header", () => {
  assert.ok(
    html.includes(
      '<nav class="site-nav"><a href="/article/">文章</a><a href="/article/feed.xml">RSS</a><a href="/article/changelog/">日志</a></nav>'
    )
  );
});

test("adds the link in all three header render sites", () => {
  const n = html.split('<nav class="site-nav">').length - 1;
  assert.equal(n, 3);
});

test("keeps the site title and tagline intact", () => {
  assert.ok(html.includes("潮汐 <span>·</span> Tides"));
  assert.ok(html.includes("Stories &amp; Ideas · 故事与思想"));
});

test("still reads the sync token from localStorage", () => {
  assert.ok(html.includes("localStorage.getItem('syncToken')"));
});

test("still reads the theme from localStorage", () => {
  assert.ok(html.includes("localStorage.getItem('theme')"));
});
