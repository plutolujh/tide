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
