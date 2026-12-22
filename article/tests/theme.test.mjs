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

test("the left column scrolls when it outgrows the viewport", () => {
  // 左栏（文章导航树）比视口高时，底部那一截既看不见也滚不到 ——
  // 限高 + 自己滚。两个页面现在共用一条规则。
  const wide = css.slice(css.indexOf("@media (min-width: 1100px)"));
  const rule = wide.match(/\.tide-layout\.two-column\s+\.tide-sidebar\s*\{([^}]*)\}/);
  assert.ok(rule, "左栏要限高");
  assert.ok(/max-height:\s*calc\(100vh\s*-\s*48px\)/.test(rule[1]), "左栏不能高过视口");
  assert.ok(/overflow-y:\s*auto/.test(rule[1]), "超出的部分要能滚");
});

test("TOC links do not shrink vertically in long outlines", () => {
  const wide = css.slice(css.indexOf("@media (min-width: 1100px)"));
  const rule = wide.match(/\.toc\s+a\s*\{([^}]*)\}/);
  assert.ok(rule, "缺少 .toc a 规则");
  assert.ok(/flex-shrink:\s*0/.test(rule[1]), "长目录里的条目不能被 flex 压扁，超出高度时应滚动");
});
