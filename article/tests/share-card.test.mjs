import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { cardHtml, cardFoot, CARD_W, CARD_H } from "../tools/share-card.mjs";
import { CARD_VERSION } from "../tools/lib/share.mjs";

const root = new URL("../../article/", import.meta.url).pathname;
const manifest = JSON.parse(readFileSync(join(root, "articles.json"), "utf8"));

// JPEG 的宽高在 SOF 段里 —— 不用装任何库就能读出来。
function jpegSize(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i < buf.length - 1) {
    if (buf[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = buf[i + 1];
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const len = buf.readUInt16BE(i + 2);
    // SOF0..SOF15 里排掉 DHT(C4)、JPG(C8)、DAC(CC)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}

test("every published article has a share card of the right size", () => {
  for (const a of manifest.articles) {
    const p = join(root, a.slug, "share-card.jpg");
    assert.ok(existsSync(p), `${a.slug} 没有分享卡片`);
    const buf = readFileSync(p);
    const size = jpegSize(buf);
    assert.ok(size, `${a.slug} 的分享卡片不是 JPEG`);
    assert.equal(size.width, CARD_W, `${a.slug} 的卡片宽 ${size.width}`);
    assert.equal(size.height, CARD_H, `${a.slug} 的卡片高 ${size.height}`);
    // 一张画空了的暗色卡片压出来只有几 KB —— 太小的说明根本没画上东西。
    assert.ok(statSync(p).size > 8000, `${a.slug} 的卡片小得可疑`);
  }
});

test("every published page points at its own card", () => {
  for (const a of manifest.articles) {
    const page = readFileSync(join(root, a.slug, "index.html"), "utf8");
    const want = `${a.url}share-card.jpg?v=${CARD_VERSION}`;
    assert.ok(
      page.includes(`<meta property="og:image" content="${want}">`),
      `${a.slug} 的 og:image 不是它自己的卡片`
    );
    assert.ok(
      page.includes(`<meta property="og:image:width" content="${CARD_W}">`),
      `${a.slug} 缺 og:image:width`
    );
    assert.ok(
      page.includes(`<meta property="og:image:height" content="${CARD_H}">`),
      `${a.slug} 缺 og:image:height`
    );
    // 面板里那张预览图也是同一张 —— 读者看到的就是分享出去的样子。
    assert.ok(page.includes(`data-share-img="${want}"`), `${a.slug} 的面板没贴上卡片`);
  }
});

test("the list page has a card of its own", () => {
  const list = readFileSync(join(root, "index.html"), "utf8");
  const card = join(root, "share-card.jpg");
  assert.ok(existsSync(card), "列表页没有分享卡片");
  const size = jpegSize(readFileSync(card));
  assert.ok(size, "列表页的卡片不是 JPEG");
  assert.equal(size.width, CARD_W);
  assert.equal(size.height, CARD_H);
  assert.ok(
    list.includes(
      `<meta property="og:image" content="https://blog.hao123456.cn/article/share-card.jpg?v=${CARD_VERSION}">`
    ),
    "列表页的 og:image 不是它自己的卡片"
  );
});

test("the card carries the site's own colours and its own fonts", () => {
  const html = cardHtml({ title: "测试 <script>alert(1)</script> 标题", foot: ["Someone", "2026.12.16"] });
  // 首页那套配色
  assert.ok(html.includes("#0f0e0d"), "卡片底色不是首页的底色");
  assert.ok(html.includes("#e8e2d8"), "卡片字色不是首页的字色");
  assert.ok(html.includes("#d4a055"), "卡片没有主站的强调色");
  // 字体是内嵌的 —— 画卡片不靠网络
  assert.ok(html.includes("data:font/woff2;base64,"), "卡片没内嵌字体");
  assert.ok(html.includes("Cormorant Garamond"), "卡片没用到主站的标题字体");
  assert.ok(html.includes("Courier Prime"), "卡片没用到主站的等宽字体");
  // 标题里不能有能跑起来的标签
  assert.ok(html.includes("&lt;script&gt;"), "标题里的尖括号没转义");
  assert.ok(!/<h1[^>]*>[^<]*<script/i.test(html), "标题没转义");
});

test("a long title gets a smaller face, a short one keeps the big one", () => {
  const sizeOf = (title) => {
    const m = /\.title\s*\{[\s\S]*?font-size:\s*(\d+)px/.exec(cardHtml({ title }));
    assert.ok(m, "卡片里没有标题样式");
    return Number(m[1]);
  };
  const short = sizeOf("如何掌控金钱这场游戏");
  const long = sizeOf(
    "How to rewire your vrain to enjoy difficult things in 30 days (The 5 stage dopamine reset)"
  );
  assert.equal(short, 46, "短标题该用大字");
  assert.ok(long < short, "长标题该缩小");
  assert.ok(long >= 29, "长标题不该缩到看不清");
});

test("the card's bottom line is the author and the date", () => {
  assert.deepEqual(cardFoot({ author: "60 Minutes", published: "2026-12-13T00:00:00+08:00" }), [
    "60 Minutes",
    "2026.12.13",
  ]);
  assert.deepEqual(cardFoot({ author: "Dan Koe", published: "" }), ["Dan Koe"]);
  assert.deepEqual(cardFoot({}), []);
});
