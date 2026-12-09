import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { reskin } from "../tools/lib/reskin.mjs";

const html = readFileSync(new URL("./fixtures/sample.html", import.meta.url), "utf8");

test("rewrites the body text colour to a tide token", () => {
  const r = reskin(html);
  assert.ok(r.html.includes("color: var(--text-primary)"));
  assert.ok(!r.html.includes("#3f3f3f"));
});

test("keeps the accent background and its text as a pair", () => {
  const r = reskin(html);
  assert.ok(r.html.includes("background: var(--accent)"));
  assert.ok(r.html.includes("color: var(--on-accent)"));
});

test("narrows the body to 720px", () => {
  const r = reskin(html);
  assert.ok(r.html.includes("max-width: 720px"));
  assert.ok(!r.html.includes("max-width: 860px"));
});

test("raises the container's body size to 17px", () => {
  const r = reskin(html);
  assert.ok(/<section class="container"[^>]*style="[^"]*font-size: 17px/.test(r.html));
});

test("reports colour literals it does not know", () => {
  const r = reskin(html.replace("</section>", "<p class=\"p\" style=\"color: #123456;\">x</p></section>"));
  assert.ok(r.unknown.includes("#123456"), JSON.stringify(r.unknown));
});

test("finds nothing unknown in a clean article", () => {
  const r = reskin(html);
  assert.deepEqual(r.unknown, []);
});

test("drops the declarations that carry a colour it cannot map", () => {
  const r = reskin('<pre class="hljs" style="color: #24292e; background: #fff; font-size: 90%;"></pre>');
  assert.ok(!r.html.includes("#24292e"), r.html);
  assert.ok(!r.html.includes("#fff"), r.html);
  assert.ok(r.html.includes("font-size: 90%"), "别的声明要留着：" + r.html);
});

test("still reports the colours it dropped", () => {
  const r = reskin('<pre class="hljs" style="background: #fff;"></pre>');
  assert.ok(r.unknown.includes("#fff"), JSON.stringify(r.unknown));
});
