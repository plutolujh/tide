import { test } from "node:test";
import assert from "node:assert/strict";
import { buildToc, injectAnchors } from "../tools/lib/toc.mjs";

const HEADINGS = `<section class="container" id="output">
  <h1 class="x-doc-title">文档标题</h1>
  <h1 class="h1" data-heading="true">第一章</h1>
  <h2 class="h2" id="old-1">旧标题</h2>
  <h2 class="h2">第二章</h2>
  <h3 class="h3">小节</h3>
  <h2 class="h2">第二章</h2>  <!-- 重复文字：去重后不出现 -->
  <h4 class="h4">不参与</h4>
</section>`;
const PAGE = `<!doctype html><html><head></head><body>${HEADINGS}<footer><h2>页脚里的标题</h2></footer></body></html>`;

test("buildToc extracts h1-h3 from the container only, skipping doc title and duplicates", () => {
  const t = buildToc(PAGE, "somebody-12345678");
  // 页脚里的 h2 不在 section.container 内 → 不参与；x-doc-title 跳过；重复「第二章」去重
  assert.deepEqual(t.map((x) => x.text), ["第一章", "旧标题", "第二章", "小节"]);
  assert.deepEqual(t.map((x) => x.level), [1, 2, 2, 3]);
  // 已有唯一 id 沿用，其余按 slug-序号
  assert.deepEqual(t.map((x) => x.id), ["somebody-12345678-1", "old-1", "somebody-12345678-2", "somebody-12345678-3"]);
});

test("buildToc gives heading-less pages a null toc", () => {
  assert.equal(buildToc("<section class=\"container\"><p>短文</p></section>", "s-1"), null);
});

test("injectAnchors writes ids into headings and returns the matched toc", () => {
  const { html, toc } = injectAnchors(PAGE, "somebody-12345678");
  assert.ok(html.includes('id="somebody-12345678-1"'));
  assert.ok(html.includes('id="old-1"'));   // 旧 id 保留
  assert.ok(!/id="somebody-12345678-4"/.test(html), "页脚标题没被加 id");
  assert.equal(toc[0].href, "#somebody-12345678-1");
  assert.equal(toc[1].href, "#old-1");
});

test("injectAnchors and buildToc agree on every heading they pick (one predicate, two views)", () => {
  const { toc } = injectAnchors(PAGE, "somebody-12345678");
  assert.deepEqual(toc, buildToc(PAGE, "somebody-12345678"));
});

test("a literal h2 inside a pre block does not become a TOC entry", () => {
  const page = `<!doctype html><html><head></head><body><section class="container" id="output">
  <h2 class="h2">真标题</h2>
  <pre><code><h2>示例里的假标题</h2></code></pre>
</section></body></html>`;
  assert.deepEqual(buildToc(page, "s-1").map((t) => t.text), ["真标题"]);
  const { toc } = injectAnchors(page, "s-1");
  assert.deepEqual(toc.map((t) => t.text), ["真标题"]);
  assert.ok(!injectAnchors(page, "s-1").html.includes(`id="s-1-1">示例`), "假标题不该拿到锚点");
});
