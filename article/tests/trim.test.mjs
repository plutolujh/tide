import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { trimArticleHtml } from "../tools/lib/trim.mjs";

const html = readFileSync(new URL("./fixtures/sample.html", import.meta.url), "utf8");

test("removes the Thread section and everything after it", () => {
  const r = trimArticleHtml(html, {});
  assert.ok(!r.html.includes("Thread"));
  assert.ok(!r.html.includes("这是推文原文的编号内容"));
  assert.ok(r.html.includes("你看看下面这一幕熟不熟悉。"));
});

test("keeps the document structure intact after trimming", () => {
  const r = trimArticleHtml(html, {});
  assert.ok(r.html.trimEnd().endsWith("</html>"));
  assert.ok(r.html.includes("</body>"));
  assert.ok(r.html.includes("<section class=\"container\""));
});

test("removes a promotional banner heading but keeps the section that follows", () => {
  const withBanner = html.replace(
    "<section class=\"container\"",
    "<section class=\"container\"><h1 class=\"h1\" data-heading=\"true\"><a href=\"https://substack.com/@msclz\" title=\"READ IT ON SUBSTACK\">READ IT ON SUBSTACK</a></h1>"
  );
  const r = trimArticleHtml(withBanner, {});
  assert.ok(!r.html.includes("READ IT ON SUBSTACK"));
  assert.ok(r.html.includes("你看看下面这一幕熟不熟悉。"));
});

test("removes paragraphs matching a manual promo marker", () => {
  const withPromo = html.replace(
    "<h2 class=\"h2\" data-heading=\"true\"",
    "<p class=\"p\" style=\"color: #3f3f3f;\">最后顺带提一句，你现在可以在 Eden 上直接售卖数字产品了。</p><h2 class=\"h2\" data-heading=\"true\""
  );
  const r = trimArticleHtml(withPromo, { promoCut: ["Eden"] });
  assert.ok(!r.html.includes("Eden"));
  assert.ok(r.html.includes("你看看下面这一幕熟不熟悉。"));
});

test("reports what it removed", () => {
  const r = trimArticleHtml(html, {});
  assert.ok(r.removed.some((x) => x.includes("Thread")));
});

test("leaves a document with no Thread section alone", () => {
  const en = readFileSync(new URL("./fixtures/english.html", import.meta.url), "utf8");
  const r = trimArticleHtml(en, {});
  assert.equal(r.html, en);
  assert.deepEqual(r.removed, []);
});

test("does not break on a bare angle bracket in the body text", () => {
  const odd = html.replace("<h2 class=\"h2\" data-heading=\"true\"", "<p class=\"p\">当 A < B 时会发生什么</p><h2 class=\"h2\" data-heading=\"true\"");
  const r = trimArticleHtml(odd, {});
  assert.ok(r.html.includes("当 A < B 时会发生什么"));
  assert.ok(!r.html.includes("Thread"));
});
