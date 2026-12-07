import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");

test("defines the tide tokens for both themes", () => {
  assert.ok(css.includes("--bg-primary: #0f0e0d"));
  assert.ok(css.includes("--text-primary: #e8e2d8"));
  assert.ok(css.includes("--accent: #d4a055"));
  const light = css.slice(css.indexOf('[data-theme="light"]'));
  assert.ok(light.includes("--bg-primary: #f5f0e8"));
  assert.ok(light.includes("--accent: #9b6238"));
});

test("gives code blocks the tide monospace font", () => {
  assert.ok(css.includes("var(--font-mono)"));
});

test("scales the base font size for the large and xlarge settings", () => {
  assert.ok(css.includes('[data-font-size="large"]'));
  assert.ok(css.includes('[data-font-size="xlarge"]'));
});

test("lays the noise overlay over the page like the main site does", () => {
  assert.ok(css.includes("body::before"), "文章区要和主站一样有噪声遮罩");
  assert.ok(css.includes("feTurbulence"));
  assert.ok(css.includes("opacity: 0.025"));
});

test("the article page's left column scrolls when it outgrows the viewport", () => {
  // 文章页的左栏比列表页长（多一组当前文章的章节目录），撑到 1186px 高，
  // 超过常见视口的 931px。它是 position:sticky + overflow:visible，
  // 于是底部那一截既看不见也滚不到 —— 刷新后目录像是被截断了。
  // 列表页的左栏早就有 max-height + overflow-y，文章页要一样。
  const wide = css.slice(css.indexOf("@media (min-width: 1100px)"));
  const rule = wide.match(/\.tide-layout:not\(\.two-column\)\s+aside\.tide-sidebar\s*\{([^}]*)\}/);
  assert.ok(rule, "文章页左栏要有一条自己的规则");
  assert.ok(/max-height:\s*calc\(100vh\s*-\s*48px\)/.test(rule[1]), "左栏不能高过视口");
  assert.ok(/overflow-y:\s*auto/.test(rule[1]), "超出的部分要能滚");
});
