import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, existsSync, cpSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const repo = new URL("../../", import.meta.url).pathname;
const script = join(repo, "article/tools/publish.mjs");
const fixture = new URL("./fixtures/source/chrishkai/2128019785435000973", import.meta.url).pathname;

// 一个空的临时输出根
function tmpRepo() {
  return mkdtempSync(join(tmpdir(), "tide-article-"));
}

// 跑一次 CLI，返回 spawnSync 的结果对象
function publish(src, out) {
  return spawnSync("node", [script, src], {
    encoding: "utf8",
    env: { ...process.env, TIDE_ARTICLE_ROOT: out },
  });
}

test("writes the article page, the list page, the feed, the sitemap and the manifest", () => {
  const out = tmpRepo();
  const r = publish(fixture, out);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(out, "chrishkai-21280197/index.html")));
  assert.ok(existsSync(join(out, "index.html")));
  assert.ok(existsSync(join(out, "feed.xml")));
  assert.ok(existsSync(join(out, "sitemap.xml")));
  assert.ok(existsSync(join(out, "articles.json")));
  assert.ok(r.stdout.includes("chrishkai-21280197"));
});

test("copies the images next to the article page", () => {
  const out = tmpRepo();
  publish(fixture, out);
  assert.ok(existsSync(join(out, "chrishkai-21280197/imgs/img-0.jpg")));
});

test("copies only the images the article actually references", () => {
  const out = tmpRepo();
  const src = join(mkdtempSync(join(tmpdir(), "tide-")), "chrishkai", "2128019785435000973");
  cpSync(fixture, src, { recursive: true });
  writeFileSync(join(src, "imgs", "leftover.jpg"), "junk from an earlier run");
  const r = publish(src, out);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(out, "chrishkai-21280197/imgs/img-0.jpg")));
  assert.ok(!existsSync(join(out, "chrishkai-21280197/imgs/leftover.jpg")));
});

test("is idempotent", () => {
  const out = tmpRepo();
  publish(fixture, out);
  const first = readFileSync(join(out, "chrishkai-21280197/index.html"), "utf8");
  publish(fixture, out);
  assert.equal(readFileSync(join(out, "chrishkai-21280197/index.html"), "utf8"), first);
});

test("fails when the source has no html", () => {
  const out = tmpRepo();
  const empty = mkdtempSync(join(tmpdir(), "tide-"));
  const r = publish(empty, out);
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("xbook"));
});

test("fails when the article still references a remote image", () => {
  const out = tmpRepo();
  const src = join(mkdtempSync(join(tmpdir(), "tide-")), "chrishkai", "2128019785435000973");
  cpSync(fixture, src, { recursive: true });
  const htmlPath = join(src, "dan-koe.html");
  const html = readFileSync(htmlPath, "utf8").replace("imgs/img-0.jpg", "https://pbs.twimg.com/media/X.jpg");
  writeFileSync(htmlPath, html);
  const r = publish(src, out);
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("pbs.twimg.com"));
});

test("fails when the source directory is not named after a tweet id", () => {
  const out = tmpRepo();
  const src = mkdtempSync(join(tmpdir(), "tide-"));
  cpSync(fixture, src, { recursive: true });
  const r = publish(src, out);
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("推文 id"), r.stderr);
});

test("fails when a local image the article references is missing", () => {
  const out = tmpRepo();
  const src = join(mkdtempSync(join(tmpdir(), "tide-")), "chrishkai", "2128019785435000973");
  cpSync(fixture, src, { recursive: true });
  rmSync(join(src, "imgs", "img-1.jpg"), { force: true });
  const r = publish(src, out);
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("img-1.jpg"), r.stderr);
});

test("publishes an article that has no images directory", () => {
  const out = tmpRepo();
  const src = join(mkdtempSync(join(tmpdir(), "tide-")), "chrishkai", "2128019785435000973");
  cpSync(fixture, src, { recursive: true });
  rmSync(join(src, "imgs"), { recursive: true, force: true });
  const r = publish(src, out);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(out, "chrishkai-21280197/index.html")));
  const page = readFileSync(join(out, "chrishkai-21280197/index.html"), "utf8");
  // 分享卡片是用 Chrome 画的 —— 画出来了就得有 og:image（哪怕文章自己没封面），
  // 画不出来（机器上没有 Chrome）就不该有。
  const card = join(out, "chrishkai-21280197/share-card.jpg");
  assert.equal(
    page.includes("og:image"),
    existsSync(card),
    "有没有 og:image 得看卡片画出来没有"
  );
});

test("refuses to publish a body that can execute, and writes nothing", () => {
  const out = tmpRepo();
  const src = join(mkdtempSync(join(tmpdir(), "tide-")), "chrishkai", "2128019785435000973");
  cpSync(fixture, src, { recursive: true });
  const htmlPath = join(src, "dan-koe.html");
  const html = readFileSync(htmlPath, "utf8").replace("</body>", "<script>alert(1)</script></body>");
  writeFileSync(htmlPath, html);
  const r = publish(src, out);
  assert.notEqual(r.status, 0, "有脚本的正文不能发布");
  assert.ok(r.stderr.includes("script"), r.stderr);
  assert.ok(!existsSync(join(out, "chrishkai-21280197/index.html")), "不该留下半发布的文章");
});

test("refuses to copy an image from outside the article directory", () => {
  const root = mkdtempSync(join(tmpdir(), "tide-"));
  // 源目录比输出目录深一层 —— 这样同一个相对路径在源侧和输出侧落在不同的地方。
  const src = join(root, "a", "b", "2128019785435000973");
  cpSync(fixture, src, { recursive: true });
  writeFileSync(join(root, "a", "escape.txt"), "SOURCE");
  const htmlPath = join(src, "dan-koe.html");
  const html = readFileSync(htmlPath, "utf8").replace("</body>", '<img src="../../escape.txt"></body>');
  writeFileSync(htmlPath, html);
  const out = join(root, "out");
  const r = publish(src, out);
  assert.notEqual(r.status, 0, "越界的图片路径不能发布");
  assert.ok(r.stderr.includes("escape.txt"), r.stderr);
  assert.ok(!existsSync(join(root, "escape.txt")), "不能写到输出目录外面");
  assert.ok(!existsSync(join(out, "b-21280197/index.html")), "不该留下半发布的文章");
});

test("gives every heading a publish-time anchor", () => {
  const out = tmpRepo();
  // chrishkai 原稿的标题都住在 trim 会整节裁掉的 Thread 段里 —— 在副本里补两个
  // 标题，验证「有标题就有发布时锚点」。
  const src = join(mkdtempSync(join(tmpdir(), "tide-")), "chrishkai", "2128019785435000973");
  cpSync(fixture, src, { recursive: true });
  const htmlPath = join(src, "dan-koe.html");
  const original = readFileSync(htmlPath, "utf8");
  const patched = original.replace(
    '<section class="container"',
    '<section class="container"><h2 class="h2">深度阅读</h2><h3 class="h3">要点</h3>'
  );
  assert.ok(patched !== original, "fixture 里找不到 section.container");
  writeFileSync(htmlPath, patched);
  const r = publish(src, out);
  assert.equal(r.status, 0, r.stderr);
  const page = readFileSync(join(out, "chrishkai-21280197/index.html"), "utf8");
  assert.ok(page.includes('id="chrishkai-21280197-1"'), "标题要有发布时锚点，目录才有落点");
  assert.ok(page.includes("<h3"), "补的 h3 标题要在");
  assert.ok(page.includes("tide-drawer-btn"), "顶栏上有「目录」按钮");
});

test("refuses to publish an image file that is truncated", () => {
  const out = tmpRepo();
  const src = join(mkdtempSync(join(tmpdir(), "tide-")), "chrishkai", "2128019785435000973");
  cpSync(fixture, src, { recursive: true });
  // 一个下载到一半的 PNG：有 PNG 的头，没有结尾。
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from("not really the rest of the file", "utf8"),
  ]);
  writeFileSync(join(src, "imgs", "img-0.jpg"), png);
  const r = publish(src, out);
  assert.notEqual(r.status, 0, "坏图不能上线");
  assert.ok(r.stderr.includes("img-0.jpg"), r.stderr);
  assert.ok(!existsSync(join(out, "chrishkai-21280197/index.html")), "不该留下半发布的文章");
});

test("a cold --all run writes a shared index and gives each article its neighbours", () => {
  const out = tmpRepo();
  const srcRoot = mkdtempSync(join(tmpdir(), "tide-src-"));
  // 两篇不同作者的文章放进同一个源根，走 --all 冷跑一遍。
  const a = join(srcRoot, "chrishkai", "2128019785435000973");
  cpSync(fixture, a, { recursive: true });
  const b = join(srcRoot, "secondauthor", "888888888888888888");
  cpSync(fixture, b, { recursive: true });
  const bHtml = join(b, "dan-koe.html");
  writeFileSync(
    bHtml,
    readFileSync(bHtml, "utf8").replace(/原文作者：Dan Koe（@thedankoe）/g, "原文作者：第二作者（@secondauthor）")
  );
  const r = spawnSync("node", [script, "--all", srcRoot], {
    encoding: "utf8",
    env: { ...process.env, TIDE_ARTICLE_ROOT: out },
  });
  assert.equal(r.status, 0, r.stderr);

  // 一份索引，全站共用 —— 文章页顶栏那个「目录」抽屉按需来取它。
  const idx = JSON.parse(readFileSync(join(out, "nav.json"), "utf8"));
  assert.equal(idx.total, 2, "索引里有两篇");
  const slugs = idx.groups.flatMap((g) => g.items.map((i) => i.slug));
  assert.deepEqual(slugs.sort(), ["chrishkai-21280197", "secondauthor-88888888"]);

  // 文章页自己不带索引 —— 只带一个按需取它的按钮。
  const pageA = readFileSync(join(out, "chrishkai-21280197/index.html"), "utf8");
  const pageB = readFileSync(join(out, "secondauthor-88888888/index.html"), "utf8");
  assert.ok(!pageA.includes('<nav class="tide-sidebar-nav"'), "文章页没有左栏导航");
  assert.ok(pageA.includes("tide-drawer-btn"), "文章页有「目录」按钮");
  assert.ok(pageA.includes("/article/nav.json"), "抽屉知道去哪儿取索引");

  // 上下篇是构建期算好的，写在页面里。
  assert.ok(pageA.includes("/article/secondauthor-88888888/"), "先发布的那篇链到另一篇");
  assert.ok(pageB.includes("/article/chrishkai-21280197/"), "后发布的那篇也链到另一篇");
});

const webFixture = new URL("./fixtures/source/claude/how-anthropics-engineers-turn-ideas-into-ai-agents", import.meta.url).pathname;

test("publishes an article that did not come from X", () => {
  const out = tmpRepo();
  const r = publish(webFixture, out);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(out, "how-anthropics-engineers-turn-ideas-into-ai-agents/index.html")));
  const manifest = JSON.parse(readFileSync(join(out, "articles.json"), "utf8"));
  const a = manifest.articles[0];
  assert.equal(a.published, "2026-12-07T00:00:00+08:00");
  assert.equal(a.source, "Claude");
  assert.equal(a.author, "Anthropic");
});

test("names the missing field when a web article has no published date", () => {
  const out = tmpRepo();
  const src = join(mkdtempSync(join(tmpdir(), "tide-")), "claude", "no-date");
  cpSync(webFixture, src, { recursive: true });
  const md = readFileSync(join(src, "agents.md"), "utf8").replace(/^publishedAt:.*$/m, "");
  writeFileSync(join(src, "agents.md"), md);
  const r = publish(src, out);
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("publishedAt"), r.stderr);
});

test("names the missing field when a web article has no author", () => {
  const out = tmpRepo();
  const src = join(mkdtempSync(join(tmpdir(), "tide-")), "claude", "no-author");
  cpSync(webFixture, src, { recursive: true });
  const md = readFileSync(join(src, "agents.md"), "utf8").replace(/^authorName:.*$/m, "");
  writeFileSync(join(src, "agents.md"), md);
  const r = publish(src, out);
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("authorName"), r.stderr);
});

test("a web article in a tweet-id-named directory keeps its own date", () => {
  const out = tmpRepo();
  const src = join(mkdtempSync(join(tmpdir(), "tide-")), "claude", "2128019785435000973");
  cpSync(webFixture, src, { recursive: true });
  const r = publish(src, out);
  assert.equal(r.status, 0, r.stderr);
  const manifest = JSON.parse(readFileSync(join(out, "articles.json"), "utf8"));
  assert.equal(manifest.articles[0].published, "2026-12-07T00:00:00+08:00");
});

test("keeps a web article inside the publish root even when its slug tries to escape", () => {
  const out = tmpRepo();
  const src = join(mkdtempSync(join(tmpdir(), "tide-")), "claude", "escaping");
  cpSync(webFixture, src, { recursive: true });
  const md = readFileSync(join(src, "agents.md"), "utf8").replace(
    /^publishedAt:.*$/m,
    'publishedAt: "2026-12-07"\nslug: "../../pwned"'
  );
  writeFileSync(join(src, "agents.md"), md);
  const r = publish(src, out);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(out, "pwned/index.html")), "文章应该落在发布根里面");
  assert.ok(!existsSync(join(out, "../../pwned")), "不能写到发布根外面去");
});

test("names the missing field when a web article has no original url", () => {
  const out = tmpRepo();
  const src = join(mkdtempSync(join(tmpdir(), "tide-")), "claude", "no-url");
  cpSync(webFixture, src, { recursive: true });
  const md = readFileSync(join(src, "agents.md"), "utf8").replace(/^url:.*$/m, "");
  writeFileSync(join(src, "agents.md"), md);
  const r = publish(src, out);
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("url"), r.stderr);
});

test("a web article's author comes from the frontmatter, not from a byline in the body", () => {
  const out = tmpRepo();
  const src = join(mkdtempSync(join(tmpdir(), "tide-")), "claude", "byline");
  cpSync(webFixture, src, { recursive: true });
  const html = readFileSync(join(src, "agents.html"), "utf8").replace(
    "<p class=\"p\"",
    "<p class=\"p\">原文作者：Someone Else（@someone）</p><p class=\"p\""
  );
  writeFileSync(join(src, "agents.html"), html);
  const r = publish(src, out);
  assert.equal(r.status, 0, r.stderr);
  const manifest = JSON.parse(readFileSync(join(out, "articles.json"), "utf8"));
  assert.equal(manifest.articles[0].author, "Anthropic");
  assert.equal(manifest.articles[0].authorUrl, "https://x.com/claudeai");
});
