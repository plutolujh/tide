import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { dangerousIn } from "../tools/lib/sanitize.mjs";
import { groupByAuthor } from "../tools/lib/list.mjs";
import { escapeHtml } from "../tools/lib/text.mjs";
import { decodeModules, modulesFromSvg } from "./helpers/qr-decode.mjs";

const root = new URL("../../article/", import.meta.url).pathname;
const manifest = JSON.parse(readFileSync(join(root, "articles.json"), "utf8"));

// 图片文件是不是完整的 —— PNG 以 IEND 收尾，JPEG 以 EOI 收尾。
function isCompleteImage(path) {
  const buf = readFileSync(path);
  if (buf.length < 16) return false;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return buf
      .subarray(buf.length - 8)
      .equals(Buffer.from([0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]));
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    return buf[buf.length - 2] === 0xff && buf[buf.length - 1] === 0xd9;
  }
  return true;
}

test("every published article page exists", () => {
  assert.ok(manifest.articles.length > 0);
  for (const a of manifest.articles) {
    assert.ok(existsSync(join(root, a.slug, "index.html")), `缺页面：${a.slug}`);
  }
});

test("every image a published page shows is present and complete", () => {
  for (const a of manifest.articles) {
    const page = readFileSync(join(root, a.slug, "index.html"), "utf8");
    const srcs = [...page.matchAll(/<img[^>]+src="([^"]+)"/g)].map((m) => m[1]);
    for (const src of srcs) {
      if (/^(https?:|data:|\/|#)/.test(src)) continue;
      const p = join(root, a.slug, src);
      assert.ok(existsSync(p), `${a.slug} 的 ${src} 不存在`);
      assert.ok(isCompleteImage(p), `${a.slug} 的 ${src} 是不完整的文件`);
    }
  }
});

// 页面上我们自己的部分：顶栏（含主题按钮）和文末页脚。第三方内容在两者之间。
function thirdPartyPart(page) {
  const start = page.indexOf("</nav>");
  const end = page.indexOf('<footer class="tide-article-footer">');
  if (start === -1 || end === -1 || end < start) return page;
  return page.slice(start + 6, end);
}

test("no published page contains anything that can execute", () => {
  for (const a of manifest.articles) {
    const page = readFileSync(join(root, a.slug, "index.html"), "utf8");
    assert.deepEqual(dangerousIn(thirdPartyPart(page)), [], `${a.slug} 里有不能上线的内容`);
  }
});

test("every paragraph marked as promo is gone from the published page", () => {
  for (const a of manifest.articles) {
    if (!a.promo_cut || !a.promo_cut.length) continue;
    const page = readFileSync(join(root, a.slug, "index.html"), "utf8");
    for (const mark of a.promo_cut) {
      assert.ok(!page.includes(mark), `${a.slug} 里还有推销内容：${mark}`);
    }
  }
});

test("every article has a teaser of a useful length", () => {
  for (const a of manifest.articles) {
    assert.ok(a.excerpt.length >= 60, `${a.slug} 的摘要只有 ${a.excerpt.length} 字`);
    assert.ok(a.excerpt.length <= 120, `${a.slug} 的摘要有 ${a.excerpt.length} 字`);
  }
});

test("the article directory holds only the manifest and the pages", () => {
  const entries = readdirSync(root);
  for (const e of entries) {
    // .DS_Store 之类的 macOS 杂物不算 —— 它们不进仓库，也不该被部署上去。
    if (e.startsWith(".")) continue;
    assert.ok(
      ["articles.json", "index.html", "feed.xml", "sitemap.xml", "share-card.jpg", "assets", "tools", "tests", "changelog"].includes(e) ||
        manifest.articles.some((a) => a.slug === e),
      `多出来的目录：${e}`
    );
  }
});

test("every published page carries a sidebar whose TOC links land on anchors", () => {
  const handlesOf = (a) => {
    const m = String(a.authorUrl || "").match(/\/x\.com\/([^\/?#]+)/i);
    return m ? m[1].toLowerCase() : null;
  };
  for (const a of manifest.articles) {
    const page = readFileSync(join(root, a.slug, "index.html"), "utf8");
    assert.ok(page.includes('<aside class="tide-sidebar">'), `${a.slug} 缺侧栏`);
    // 没有标题的文章（标题全在 trim 裁掉的 Thread 段里）合法地没有目录条目。
    const hrefs = [...page.matchAll(/<a href="(#[^"]+)" data-toc="\d">/g)].map((m) => m[1]);
    for (const href of hrefs) {
      assert.ok(page.includes(`id="${href.slice(1)}"`), `${a.slug} 的目录条目 ${href} 没有落点`);
    }
    // 侧栏导航直接链到其他作者的文章（旧的作者 chip 已随侧栏重设计去掉）。
    const own = handlesOf(a);
    for (const b of manifest.articles) {
      if (b.slug === a.slug) continue;
      const other = handlesOf(b);
      if (!other || other === own) continue;
      assert.ok(
        page.includes(`href="../${b.slug}/"`),
        `${a.slug} 的侧栏应链到 ${other} 的文章 ${b.slug}`
      );
    }
  }
});

test("the list page's nav carries a group title for every author", () => {
  const list = readFileSync(join(root, "index.html"), "utf8");
  const handles = [
    ...new Set(
      manifest.articles
        .map((a) => String(a.authorUrl || "").match(/\/x\.com\/([^\/?#]+)/i))
        .filter(Boolean)
        .map((m) => m[1].toLowerCase())
    ),
  ];
  assert.ok(handles.length >= 2, "应有多个作者组");
  // 一个组只有一个标题 —— 按组断言，不是按文章。
  // （X 来源的组标题是作者名；其他来源的组标题是站点名。）
  const groups = groupByAuthor(manifest.articles);
  assert.ok(groups.length >= 2, "应有多个分组");
  for (const g of groups) {
    assert.ok(
      list.includes(`<summary class="tide-sidebar-group-title">${escapeHtml(g.name)}`),
      `列表页缺分组标题：${g.name}`
    );
  }
});

test("every page agrees with the manifest about its own metadata", () => {
  for (const a of manifest.articles) {
    const page = readFileSync(join(root, a.slug, "index.html"), "utf8");
    assert.ok(
      page.includes(`<link rel="canonical" href="${a.url}">`),
      `${a.slug} 的 canonical 和清单对不上`
    );
    assert.ok(
      // 页面会把标题里的特殊字符转义（& < > ' "）—— 比较前先用同一个
      // escapeHtml 转义，否则含 & < > 的标题会误报（FTDA 那篇的 byline 就有 &）。
      page.includes(`<meta property="og:title" content="${escapeHtml(a.title)}">`),
      `${a.slug} 的标题和清单对不上`
    );
    assert.ok(
      // 同上：摘要也按页面的转义方式比较（& < > ' " 都转）。
      page.includes(`<meta name="description" content="${escapeHtml(a.excerpt)}">`),
      `${a.slug} 的摘要和清单对不上`
    );
  }
});

test("no published page keeps a colour the palette doesn't know", () => {
  for (const dir of readdirSync(root)) {
    const page = join(root, dir, "index.html");
    if (!existsSync(page)) continue;
    const styles = [...readFileSync(page, "utf8").matchAll(/style="([^"]*)"/g)]
      .map((m) => m[1])
      .join(";");
    const unmapped = [
      ...new Set([
        ...(styles.match(/#[0-9a-fA-F]{3,8}\b/g) || []),
        ...(styles.match(/rgba?\([^)]*\)/g) || []),
      ]),
    ];
    assert.deepEqual(unmapped, [], `${dir} 的样式里还留着没换掉的颜色`);
  }
});

test("every published page carries a share button pointing at its own address", () => {
  for (const a of manifest.articles) {
    const page = readFileSync(join(root, a.slug, "index.html"), "utf8");
    assert.ok(page.includes("data-share-toggle"), `${a.slug} 缺分享按钮`);
    assert.ok(
      page.includes(`data-share-url="${a.url}"`),
      `${a.slug} 的分享地址和清单对不上`
    );
  }
  const list = readFileSync(join(root, "index.html"), "utf8");
  assert.ok(list.includes("data-share-toggle"), "列表页缺分享按钮");
});

test("every published page's QR scans back to its own address", () => {
  // 页面上贴的二维码必须扫得出这篇文章的地址 —— 扫不出是最难发现的错，
  // 页面看上去一切正常。
  for (const a of manifest.articles) {
    const page = readFileSync(join(root, a.slug, "index.html"), "utf8");
    const svg = page.match(/<svg[^>]*class="tide-share-qr"[\s\S]*?<\/svg>/);
    assert.ok(svg, `${a.slug} 的页面里没有二维码`);
    const decoded = decodeModules(modulesFromSvg(svg[0]));
    assert.equal(decoded.text, a.url, `${a.slug} 的二维码扫出来是别的东西`);
  }
});
