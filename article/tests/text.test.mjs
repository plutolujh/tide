import { test } from "node:test";
import assert from "node:assert/strict";
import { stripTags, decodeEntities, escapeHtml, htmlToText, readingMinutes } from "../tools/lib/text.mjs";

test("strips tags and decodes entities", () => {
  assert.equal(stripTags("<p>a &amp; b</p>"), "a & b");
  assert.equal(decodeEntities("&lt;tag&gt; &quot;q&quot; &#39;s&#39;"), "<tag> \"q\" 's'");
});

test("escapes the five characters that break markup", () => {
  assert.equal(escapeHtml('A & B <c> "d" \'e\''), "A &amp; B &lt;c&gt; &quot;d&quot; &#39;e&#39;");
});

test("leaves a bare ampersand alone rather than mangling it", () => {
  assert.equal(stripTags("<p>A &lt; B &amp; C & D</p>"), "A < B & C & D");
});

test("counts CJK characters for reading time", () => {
  assert.equal(readingMinutes("中".repeat(800)), 2);
});

test("counts latin words for reading time", () => {
  assert.equal(readingMinutes("word ".repeat(400)), 2);
});

test("never returns less than one minute", () => {
  assert.equal(readingMinutes(""), 1);
});

test("htmlToText turns block markup into spaced text", () => {
  assert.equal(htmlToText("<p>第一段</p><p>第二段</p>"), "第一段 第二段");
});
