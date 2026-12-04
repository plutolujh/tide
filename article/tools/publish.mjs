#!/usr/bin/env node
// 把一个 /xbook 的输出目录发布成文章区里的一篇静态页面。
//
//   node article/tools/publish.mjs <source-dir>
//   node article/tools/publish.mjs --all [<root-dir>]
//
// 幂等：同一篇再跑一次，结果完全相同。
// 密钥：这个工具不需要任何密钥，也不在服务器上跑 —— 逻辑全在这里，服务器只存文件。

import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  readdirSync,
  rmSync,
  cpSync,
  copyFileSync,
  statSync,
} from "node:fs";
import { join, resolve, extname, dirname, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { slugFromDir, deriveMeta, bodyText } from "./lib/meta.mjs";
import { trimArticleHtml } from "./lib/trim.mjs";
import { reskin } from "./lib/reskin.mjs";
import { renderArticlePage } from "./lib/render.mjs";
import { injectAnchors } from "./lib/toc.mjs";
import { mergeManifest } from "./lib/manifest.mjs";
import { renderListPage, renderFeed, renderSitemap, groupByAuthor } from "./lib/list.mjs";
import { dangerousIn } from "./lib/sanitize.mjs";

// 输出根：默认是仓库里的 article/。TIDE_ARTICLE_ROOT 只是给测试用的开关。
const ROOT = process.env.TIDE_ARTICLE_ROOT
  ? resolve(process.env.TIDE_ARTICLE_ROOT)
  : fileURLToPath(new URL("../../article/", import.meta.url));

function fail(message) {
  const e = new Error(message);
  e.expected = true;
  throw e;
}

// 目录里恰好有一个这种扩展名的文件 —— `.html.bak-2026…` 不算（扩展名是 .bak-2026…）。
function findOne(dir, ext) {
  const files = readdirSync(dir).filter((f) => extname(f) === ext);
  if (files.length !== 1) return null;
  return join(dir, files[0]);
}

// child 是不是在 parent 里面（parent 自己也算）。
function inside(parent, child) {
  const p = resolve(parent);
  const c = resolve(child);
  return c === p || c.startsWith(p + sep);
}

// 图片文件是不是完整的 —— 下载到一半的 PNG 在浏览器里是裂图。
// PNG 以 IEND 收尾，JPEG 以 EOI 收尾；认不出来的格式不拦。
function isCompleteImage(path) {
  const buf = readFileSync(path);
  if (buf.length < 16) return false;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    const iend = Buffer.from([0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
    return buf.subarray(buf.length - 8).equals(iend);
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    return buf[buf.length - 2] === 0xff && buf[buf.length - 1] === 0xd9;
  }
  return true;
}

function readManifest() {
  const p = join(ROOT, "articles.json");
  if (!existsSync(p)) return null;
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return null;
  }
}

function publishOne(sourceDir) {
  const htmlPath = findOne(sourceDir, ".html");
  if (!htmlPath) {
    fail(`这个目录里没有 HTML —— 先跑 /xbook 生成 HTML 再发布：${sourceDir}`);
  }
  const mdPath = findOne(sourceDir, ".md");
  if (!mdPath) {
    fail(`这个目录里没有 Markdown —— 先跑 /xbook 生成内容再发布：${sourceDir}`);
  }

  // 目录名就是推文 id：发布时间、slug 都从它来。
  const id = sourceDir.replace(/\/+$/, "").split("/").pop();
  if (!/^\d+$/.test(id)) {
    fail(`源目录名必须是推文 id（数字），现在是「${id}」—— /xbook 的输出目录是 <handle>/<推文id>/。`);
  }

  const md = readFileSync(mdPath, "utf8");
  const raw = readFileSync(htmlPath, "utf8");

  const slug = slugFromDir(sourceDir);

  // 上一版的人工标注（promo_cut）要沿用 —— 重新发布不能把推销段放回来。
  const existing = readManifest();
  const prev = existing?.articles?.find((a) => a.slug === slug);
  const promoCut = prev?.promo_cut || [];

  const trimmed = trimArticleHtml(raw, { promoCut });
  const skinned = reskin(trimmed.html);
  // 标题在发布这一刻打上锚点（本产物即源码：页面上不再有依赖 JS 的目录）。
  const { html: anchored, toc } = injectAnchors(skinned.html, slug);

  // 安全闸：正文是别人写的，页面和潮汐主站同源（同源的 localStorage 里有同步令牌），
  // 所以能执行的东西一律不上线。检查必须在写任何文件之前。
  const dangerous = dangerousIn(anchored);
  if (dangerous.length) {
    fail(
      `正文里有不能上线的内容：\n  ${dangerous.join("\n  ")}\n` +
        `这是第三方内容 —— 先看一遍来源，或者在 /xbook 那一步把它去掉。`
    );
  }

  // 远程图检查必须在写任何文件之前 —— 否则会留下半发布的文章。
  const remote = [
    ...new Set([...skinned.html.matchAll(/src=["'](https?:\/\/[^"']+)["']/g)].map((m) => m[1])),
  ];
  if (remote.length) {
    fail(
      `文章里还有远程图片（图片本地化没做），不能发布：\n  ${remote.join("\n  ")}\n` +
        `重跑 /xbook 让它把图片下到 imgs/ 再来。`
    );
  }

  // 本地图片必须真的在 —— 发布出去的页面不能有坏图。
  // 源目录根本没有 imgs/ 时跳过检查：那篇本来就没有图（见计划里 trq212 的约定）。
  const srcImgs = join(sourceDir, "imgs");
  const localImgs = [
    ...new Set(
      [...skinned.html.matchAll(/src=["']([^"']+)["']/g)]
        .map((m) => m[1])
        .filter((s) => !/^(https?:|data:|\/|#)/.test(s))
    ),
  ];
  if (existsSync(srcImgs)) {
    const missing = localImgs.filter((rel) => !existsSync(join(sourceDir, rel)));
    if (missing.length) {
      fail(
        `文章引用的图片在源目录里不存在：\n  ${missing.join("\n  ")}\n重跑 /xbook。`
      );
    }
    // 下载到一半的图片也会变成裂图 —— 一样不能上线。
    const broken = localImgs.filter(
      (rel) => existsSync(join(sourceDir, rel)) && !isCompleteImage(join(sourceDir, rel))
    );
    if (broken.length) {
      fail(
        `文章引用的图片不完整（下载到一半的？）：\n  ${broken.join("\n  ")}\n重跑 /xbook 让它重新下载。`
      );
    }
  }

  // 图片路径必须留在文章目录里。带 .. 的路径能把文件写到输出目录外面去 ——
  // 那是文章目录之外的地方，甚至是仓库之外。检查在写任何文件之前做。
  const dir = join(ROOT, slug);
  for (const rel of localImgs) {
    if (!inside(dir, join(dir, rel)) || !inside(sourceDir, join(sourceDir, rel))) {
      fail(`文章引用的图片路径越界：${rel}\n只能引用 imgs/ 里的图。`);
    }
  }

  const meta = deriveMeta({ sourceDir, md, html: skinned.html });
  // 封面文件不在（源目录没有 imgs/）就不能给 og:image —— 否则是个 404。
  if (meta.cover && !existsSync(join(sourceDir, meta.cover))) meta.cover = null;

  // 「其他文章」chip：清单里其余文章按作者分组，每组一个 chip 链到列表页分组锚。
  const others = groupByAuthor(
    (existing?.articles || []).filter((a) => a.slug !== slug)
  ).map((g) => ({ handle: g.handle, name: g.name, url: g.url }));

  const page = renderArticlePage({ html: anchored, meta, toc, others });

  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), page);

  // 只拷正文真正引用的图。/xbook 的输出目录里会留下前几轮跑的孤儿文件
  // （同一张图两个文件名之类），它们不该跟着上线。
  rmSync(join(dir, "imgs"), { recursive: true, force: true });
  for (const rel of localImgs) {
    const from = resolve(sourceDir, rel);
    const to = resolve(dir, rel);
    if (!inside(sourceDir, from) || !inside(dir, to)) continue;
    if (!existsSync(from)) continue;
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(from, to);
  }

  const merged = mergeManifest(existing, meta);
  mkdirSync(ROOT, { recursive: true });
  writeFileSync(join(ROOT, "articles.json"), JSON.stringify(merged, null, 2) + "\n");
  writeFileSync(join(ROOT, "index.html"), renderListPage(merged.articles));
  writeFileSync(join(ROOT, "feed.xml"), renderFeed(merged.articles));
  writeFileSync(join(ROOT, "sitemap.xml"), renderSitemap(merged.articles));

  const chars = bodyText(skinned.html).length;
  console.log(`✓ ${slug}`);
  console.log(`  页面   ${join(dir, "index.html")}`);
  console.log(`  标题   ${meta.title}`);
  console.log(`  作者   ${meta.author}${meta.translator ? `（转译 ${meta.translator}）` : ""}`);
  console.log(`  发布   ${meta.published}　${meta.readingMinutes} 分钟　${chars} 字`);
  console.log(`  删掉   ${trimmed.removed.length ? trimmed.removed.join("、") : "（无）"}`);
  if (skinned.unknown.length) {
    console.warn(`  ⚠ 未识别的颜色字面量：${skinned.unknown.join("、")}`);
  }
  return meta;
}

// root 下的 <handle>/<id>/ 目录，只要里面有 .html 就发布一篇。
function publishAll(rootDir) {
  const root = resolve(rootDir || "~/Documents/x-to-markdown".replace("~", process.env.HOME));
  let n = 0;
  for (const handle of readdirSync(root)) {
    const hp = join(root, handle);
    if (!statSync(hp).isDirectory()) continue;
    for (const id of readdirSync(hp)) {
      const d = join(hp, id);
      if (!statSync(d).isDirectory()) continue;
      if (!findOne(d, ".html")) continue;
      publishOne(d);
      n++;
    }
  }
  if (!n) fail(`没有找到可发布的文章：${root}`);
  console.log(`\n共发布 ${n} 篇。`);
}

const args = process.argv.slice(2);
try {
  if (args[0] === "--all") {
    publishAll(args[1]);
  } else if (args[0]) {
    publishOne(resolve(args[0]));
  } else {
    fail("用法：node article/tools/publish.mjs <source-dir> | --all [<root-dir>]");
  }
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
