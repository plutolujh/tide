import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeManifest } from "../tools/lib/manifest.mjs";

const a = { slug: "a-11111111", title: "A", url: "https://blog.hao123456.cn/article/a-11111111/", published: "2026-12-02T14:53:48+08:00", excerpt: "x", readingMinutes: 3, cover: null, author: "A", authorUrl: null, translator: null, translatorUrl: null, source: "X", sourceUrl: "u", promo_cut: [] };
const b = { ...a, slug: "b-22222222", title: "B", published: "2026-11-01T10:00:00+08:00" };

test("adds a new article", () => {
  const m = mergeManifest(null, a);
  assert.equal(m.articles.length, 1);
  assert.equal(m.articles[0].slug, "a-11111111");
});

test("replaces an article with the same slug", () => {
  const m = mergeManifest(mergeManifest(null, a), { ...a, title: "A2" });
  assert.equal(m.articles.length, 1);
  assert.equal(m.articles[0].title, "A2");
});

test("keeps the manual promo markers when an article is republished", () => {
  const first = mergeManifest(null, { ...a, promo_cut: ["Eden"] });
  const second = mergeManifest(first, { ...a, promo_cut: [] });
  assert.deepEqual(second.articles[0].promo_cut, ["Eden"]);
});

test("sorts newest first", () => {
  const m = mergeManifest(mergeManifest(null, b), a);
  assert.deepEqual(m.articles.map((x) => x.slug), ["a-11111111", "b-22222222"]);
});
