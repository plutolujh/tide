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
import { join, resolve, extname, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { slugFromDir, deriveMeta, bodyText } from "./lib/meta.mjs";
import { trimArticleHtml } from "./lib/trim.mjs";
import { reskin } from "./lib/reskin.mjs";
import { renderArticlePage } from "./lib/render.mjs";
import { mergeManifest } from "./lib/manifest.mjs";
import { renderListPage, renderFeed, renderSitemap } from "./lib/list.mjs";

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
  }

  const meta = deriveMeta({ sourceDir, md, html: skinned.html });
  // 封面文件不在（源目录没有 imgs/）就不能给 og:image —— 否则是个 404。
  if (meta.cover && !existsSync(join(sourceDir, meta.cover))) meta.cover = null;

  const page = renderArticlePage({ html: skinned.html, meta });

  const dir = join(ROOT, slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), page);

  // 只拷正文真正引用的图。/xbook 的输出目录里会留下前几轮跑的孤儿文件
  // （同一张图两个文件名之类），它们不该跟着上线。
  rmSync(join(dir, "imgs"), { recursive: true, force: true });
  for (const rel of localImgs) {
    const from = join(sourceDir, rel);
    if (!existsSync(from)) continue;
    const to = join(dir, rel);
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
