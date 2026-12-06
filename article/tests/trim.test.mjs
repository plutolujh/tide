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

test("keeps a real section heading that happens to talk about promoting", () => {
  const withSection = html.replace(
    "<h2 class=\"h2\" data-heading=\"true\"",
    "<h2 class=\"h2\" data-heading=\"true\">Step 3) Shamelessly promote your work</h2>"
  );
  const r = trimArticleHtml(withSection, {});
  assert.ok(
    r.html.includes("Step 3) Shamelessly promote your work"),
    "真的章节标题不该被当成推销横幅删掉"
  );
});

test("removes a plain-text banner heading that starts with a promo word", () => {
  const withBanner = html.replace(
    "<section class=\"container\"",
    "<section class=\"container\"><h1 class=\"h1\">SUBSCRIBE ON SUBSTACK RIGHT NOW</h1>"
  );
  const r = trimArticleHtml(withBanner, {});
  assert.ok(!r.html.includes("SUBSCRIBE ON SUBSTACK RIGHT NOW"));
});

test("keeps a deep heading that mentions a promo word", () => {
  const withDeep = html.replace(
    "<section class=\"container\"",
    "<section class=\"container\"><h3 class=\"h3\"><a href=\"https://substack.com/@x\">READ IT ON SUBSTACK</a></h3>"
  );
  const r = trimArticleHtml(withDeep, {});
  assert.ok(r.html.includes("READ IT ON SUBSTACK"), "规则只管 H1/H2");
});

test("removes the decorative mac-sign svg the code renderer adds", () => {
  // /xbook 的代码块会带上三个彩色圆点的终端图标（内联 SVG）。它是我们自己的
  // 渲染器加的装饰，不是作者内容 —— 裁掉它，而不是给安全闸开 SVG 的口子。
  const macSign = html.replace(
    "<section class=\"container\"",
    "<section class=\"container\"><span class=\"mac-sign\" style=\"display: flex; padding: 10px 14px 0;\"><svg xmlns=\"http://www.w3.org/2000/svg\" width=\"45px\" height=\"13px\" viewBox=\"0 0 450 130\"><ellipse cx=\"50\" cy=\"65\" rx=\"50\" ry=\"52\" fill=\"rgb(237,108,96)\"/><ellipse cx=\"225\" cy=\"65\" rx=\"50\" ry=\"52\" fill=\"rgb(247,193,81)\"/><ellipse cx=\"400\" cy=\"65\" rx=\"50\" ry=\"52\" fill=\"rgb(100,200,86)\"/></svg></span>"
  );
  const r = trimArticleHtml(macSign, {});
  assert.ok(!r.html.includes("<svg"), "装饰性 SVG 要被裁掉");
  assert.ok(!r.html.includes("<ellipse"), "SVG 里的图元也要一起裁掉");
  assert.ok(!r.html.includes("mac-sign"), "包着它的 span 也不该留");
  assert.ok(r.html.includes("你看看下面这一幕熟不熟悉。"), "正文不受影响");
  assert.ok(r.removed.some((x) => x.includes("SVG")), "要报告裁掉了什么");
});

test("removes every mac-sign svg, not just the first", () => {
  const two = html.replace(
    "<section class=\"container\"",
    "<section class=\"container\"><span class=\"mac-sign\"><svg><ellipse cx=\"1\" cy=\"1\" rx=\"1\" ry=\"1\"/></svg></span>"
  ).replace(
    "<h2 class=\"h2\" data-heading=\"true\"",
    "<span class=\"mac-sign\"><svg><ellipse cx=\"2\" cy=\"2\" rx=\"1\" ry=\"1\"/></svg></span><h2 class=\"h2\" data-heading=\"true\""
  );
  const r = trimArticleHtml(two, {});
  assert.ok(!r.html.includes("<svg"), "每个代码块的图标都要裁掉");
});
