import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dangerousIn, isDangerousUrl, safeUrl } from "../tools/lib/sanitize.mjs";

const fixture = new URL(
  "./fixtures/source/chrishkai/2128019785435000973/dan-koe.html",
  import.meta.url
).pathname;

test("flags a script tag", () => {
  const d = dangerousIn('<p>hi</p><script>alert(1)</script>');
  assert.ok(d.some((x) => x.includes("script")), JSON.stringify(d));
});

test("flags an event handler attribute", () => {
  const d = dangerousIn('<img src="x.jpg" onerror="alert(1)">');
  assert.ok(d.some((x) => /onerror/.test(x)), JSON.stringify(d));
});

test("flags a javascript: url in href", () => {
  const d = dangerousIn('<a href="javascript:alert(1)">x</a>');
  assert.ok(d.length > 0, JSON.stringify(d));
});

test("flags a javascript url that hides behind an entity", () => {
  assert.ok(dangerousIn('<a href="javascript&#58;alert(1)">x</a>').length > 0);
  assert.ok(dangerousIn('<a href="javascript&colon;alert(1)">x</a>').length > 0);
  assert.ok(dangerousIn('<a href="  JAVA\tSCRIPT:alert(1)">x</a>').length > 0);
});

test("flags the tags that can execute or repaint the page", () => {
  for (const html of [
    "<iframe src=x></iframe>",
    "<object data=x></object>",
    "<embed src=x>",
    "<style>body{display:none}</style>",
    "<svg onload=alert(1)></svg>",
    "<math><mtext>x</mtext></math>",
    "<base href='//evil.example/'>",
    "<form action=x><input name=y></form>",
    '<meta http-equiv="refresh" content="0;url=//evil.example/">',
    '<link rel="stylesheet" href="//evil.example/x.css">',
  ]) {
    assert.ok(dangerousIn(html).length > 0, `没拦住：${html}`);
  }
});

test("finds nothing dangerous in a real article", () => {
  const html = readFileSync(fixture, "utf8");
  assert.deepEqual(dangerousIn(html), []);
});

test("finds nothing dangerous in ordinary markup", () => {
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>标题</title></head><body><div><h1 class="x-doc-title">标题</h1>
<p class="p">正文里有 <strong>粗体</strong> 和 <a href="https://x.com/a">链接</a>。</p>
<table><thead><tr><th>a</th></tr></thead><tbody><tr><td>b</td></tr></tbody></table>
<img src="imgs/img-0.jpg" alt=""></div></body></html>`;
  assert.deepEqual(dangerousIn(html), []);
});

test("knows which url schemes are dangerous", () => {
  assert.ok(isDangerousUrl("javascript:alert(1)"));
  assert.ok(isDangerousUrl("data:text/html,<script>"));
  assert.ok(isDangerousUrl("vbscript:msgbox"));
  assert.ok(!isDangerousUrl("https://x.com/a"));
  assert.ok(!isDangerousUrl("/article/a/"));
  assert.ok(!isDangerousUrl("imgs/img-0.jpg"));
});

test("safeUrl keeps http(s) and site-relative paths", () => {
  assert.equal(safeUrl("https://x.com/thedankoe"), "https://x.com/thedankoe");
  assert.equal(safeUrl("/article/chrishkai-21280197/"), "/article/chrishkai-21280197/");
  assert.equal(safeUrl("imgs/img-0.jpg"), "imgs/img-0.jpg");
});

test("safeUrl drops everything that can execute", () => {
  assert.equal(safeUrl("javascript:alert(1)"), "");
  assert.equal(safeUrl("data:text/html,<script>"), "");
  assert.equal(safeUrl("//evil.example/"), "");
  assert.equal(safeUrl(""), "");
});

test("allows an inline raster image", () => {
  assert.deepEqual(dangerousIn('<img src="data:image/png;base64,iVBORw0KGgo=" alt="">'), []);
});

test("does not allow an inline svg image", () => {
  assert.ok(dangerousIn('<img src="data:image/svg+xml;base64,PHN2Zz4=" alt="">').length > 0);
});
