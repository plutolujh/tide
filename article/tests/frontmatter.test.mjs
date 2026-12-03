import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseFrontmatter } from "../tools/lib/frontmatter.mjs";

const md = readFileSync(new URL("./fixtures/sample.md", import.meta.url), "utf8");

test("parses the quoted values the x skill writes", () => {
  const { data } = parseFrontmatter(md);
  assert.equal(data.url, "https://x.com/ChrisHKAI/status/2128019785435000973");
  assert.equal(data.authorName, "Chris");
  assert.equal(data.authorUsername, "ChrisHKAI");
  assert.equal(data.authorUrl, "https://x.com/ChrisHKAI");
  assert.equal(data.coverImage, "https://pbs.twimg.com/media/HYeJL11akAA5WUk.jpg");
});

test("returns the body without the frontmatter block", () => {
  const { body } = parseFrontmatter(md);
  assert.ok(body.startsWith("\n# 如何变得自律到令人发指"));
  assert.ok(!body.includes("authorUsername"));
});

test("returns empty data and the whole input when there is no frontmatter", () => {
  const r = parseFrontmatter("# 只有正文");
  assert.deepEqual(r.data, {});
  assert.equal(r.body, "# 只有正文");
});
