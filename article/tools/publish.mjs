#!/usr/bin/env node
// 把一个 /xbook 的输出目录发布成文章区里的一篇静态页面。
//
//   node article/tools/publish.mjs <source-dir>
//   node article/tools/publish.mjs --all [<root-dir>]
//   node article/tools/publish.mjs --republish <root-dir> [<root-dir> ...]
//
// 幂等：同一篇再跑一次，结果完全相同。
// 密钥：这个工具不需要任何密钥，也不在服务器上跑 —— 逻辑全在这里，服务器只存文件。

import { createHash } from "node:crypto";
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

import { deriveMeta, bodyText, sourceKind, slugForSource } from "./lib/meta.mjs";
import { parseFrontmatter } from "./lib/frontmatter.mjs";
import { trimArticleHtml } from "./lib/trim.mjs";
import { reskin } from "./lib/reskin.mjs";
import { renderArticlePage } from "./lib/render.mjs";
import { injectAnchors } from "./lib/toc.mjs";
import { mergeManifest } from "./lib/manifest.mjs";
import { renderListPage, renderFeed, renderSitemap, groupByAuthor, unifyAuthorNames } from "./lib/list.mjs";
import { readChangelog, renderChangelogPage } from "./lib/changelog.mjs";
import { renderShareCard, cardFoot, CARD_FILE as CARD, CARD_VERSION } from "./share-card.mjs";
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

// Pass 1：把一篇源目录推导成「可发布」的全部事实（校验都在这步，未写任何文件）。
function prepare(sourceDir) {
  const htmlPath = findOne(sourceDir, ".html");
  if (!htmlPath) {
    fail(`这个目录里没有 HTML —— 先跑 /xbook 生成 HTML 再发布：${sourceDir}`);
  }
  const mdPath = findOne(sourceDir, ".md");
  if (!mdPath) {
    fail(`这个目录里没有 Markdown —— 先跑 /xbook 生成内容再发布：${sourceDir}`);
  }

  const md = readFileSync(mdPath, "utf8");
  const raw = readFileSync(htmlPath, "utf8");
  const { data } = parseFrontmatter(md);

  // 从 X 来的文章：目录名就是推文 id，发布时间、slug 都从它来。
  // 不是从 X 来的（claude.com、个人博客……）：目录名只是存放位置，
  // 日期、作者、原文链接都读 frontmatter。
  const id = sourceDir.replace(/\/+$/, "").split("/").pop();
  const kind = sourceKind({ sourceUrl: data.url, dirName: id });
  if (kind === "x" && !/^\d+$/.test(id)) {
    fail(`源目录名必须是推文 id（数字），现在是「${id}」—— /xbook 的输出目录是 <handle>/<推文id>/。`);
  }
  if (kind === "web") {
    if (!data.publishedAt) {
      fail(`这篇不是从 X 来的，frontmatter 里必须有 publishedAt（原文的发布日期）：${sourceDir}`);
    }
    if (!data.authorName) {
      fail(`这篇不是从 X 来的，frontmatter 里必须有 authorName（作者）：${sourceDir}`);
    }
    // 没有原文链接就没法分组、没法在页脚给出处 —— 文章会发布成功却谁也找不到。
    if (!data.url) {
      fail(`这篇不是从 X 来的，frontmatter 里必须有 url（原文链接）：${sourceDir}`);
    }
  }
  const slug = slugForSource({ sourceDir, data, kind });

  // 上一版的人工标注（promo_cut）要沿用 —— 重新发布不能把推销段放回来。
  const prev = readManifest()?.articles?.find((a) => a.slug === slug);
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
  // 文章目录本身也必须在发布根里面 —— slug 会变成目录名。
  if (!inside(ROOT, dir)) {
    fail(`slug 越界：${slug} —— 文章目录必须落在发布根里面。`);
  }
  for (const rel of localImgs) {
    if (!inside(dir, join(dir, rel)) || !inside(sourceDir, join(sourceDir, rel))) {
      fail(`文章引用的图片路径越界：${rel}\n只能引用 imgs/ 里的图。`);
    }
  }

  const meta = deriveMeta({ sourceDir, md, html: skinned.html, data });
  // 封面文件不在（源目录没有 imgs/）就不能给 og:image —— 否则是个 404。
  if (meta.cover && !existsSync(join(sourceDir, meta.cover))) meta.cover = null;

  return { sourceDir, slug, meta, anchored, toc, trimmed, skinned, localImgs };
}

// 分享卡片：给这篇文章画一张横幅（构建期）。画不出来不拦发布 ——
// og:image 那时退回文章自己的封面，只是卡片没有主题背景而已。
function buildShareCard({ title, foot = [] }, dir) {
  try {
    renderShareCard({ title, foot, out: join(dir, CARD) });
    return CARD;
  } catch (e) {
    console.warn(`  ! 分享卡片没画出来（${e.message}）—— og:image 退回封面`);
    return null;
  }
}

// Pass 2：一篇文章渲染成页面并落盘。图片只拷正文真正引用的。
function renderEntry(entry, allArticles) {
  const { slug, meta, anchored, toc, localImgs, sourceDir } = entry;
  const dir = join(ROOT, slug);

  // 左栏导航（GitHub Docs 形制）：全部文章按作者分组，当前文章也在列表里。
  // 组内链接用相对路径 ../<slug>/ —— 与列表页 itemPath 的原则一致，读者留在当前域。
  const navGroups = groupByAuthor(allArticles)
    .map((g) => ({
      handle: g.handle,
      name: g.name,
      items: g.items
        .filter((m) => m.slug && /^[\w-]+$/.test(m.slug))
        // 排序键（作者/来源/日期/标题）也带上 —— 页面上的重排脚本靠它们。
        .map((m) => ({
          slug: m.slug,
          title: m.title,
          href: `../${m.slug}/`,
          author: m.author,
          source: m.source,
          published: m.published,
        })),
    }))
    .filter((g) => g.items.length);

  mkdirSync(dir, { recursive: true });

  // 分享卡片：给这篇文章画一张横幅（构建期）。画不出来也不拦发布 ——
  // og:image 会退回文章自己的封面。
  meta.shareCard = buildShareCard({ title: meta.title || "", foot: cardFoot(meta) }, dir);

  const page = renderArticlePage({ html: anchored, meta, toc, groups: navGroups, total: allArticles.length });

  writeFileSync(join(dir, "index.html"), withCssVersion(page));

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
}

// 列表页、feed、sitemap、清单 —— 一份清单所有派生产物一起写。
// CSS 引用带内容哈希：CSS 一变引用自动变，浏览器/Cloudflare 立刻拿到新版，
// 发布流水线不用再手动 bump 版本号。
function cssVersion() {
  const p = join(ROOT, "assets", "tide-theme.css");
  // 沙箱测试的 ROOT 里没有 CSS（只有页面产物）——缺文件时不改写，留引用原样。
  if (!existsSync(p)) return null;
  const css = readFileSync(p);
  return createHash("md5").update(css).digest("hex").slice(0, 8);
}

function withCssVersion(html) {
  const v = cssVersion();
  return v ? html.replace(/tide-theme\.css\?v=[A-Za-z0-9]+/, `tide-theme.css?v=${v}`) : html;
}

function writeCollections(articles) {
  mkdirSync(ROOT, { recursive: true });
  writeFileSync(join(ROOT, "articles.json"), JSON.stringify({ articles }, null, 2) + "\n");
  writeFileSync(join(ROOT, "index.html"), withCssVersion(renderListPage(articles)));
  writeFileSync(join(ROOT, "feed.xml"), renderFeed(articles));
  writeFileSync(join(ROOT, "sitemap.xml"), renderSitemap(articles));
  // 列表页自己那张卡片 —— 就是首页的样子：品牌、标语、底色。
  buildShareCard({ title: "Stories & Ideas · 故事与思想", foot: ["文章"] }, ROOT);
  // 调整日志页 —— 源文件是手写的 tools/CHANGELOG.md。
  const logDir = join(ROOT, "changelog");
  mkdirSync(logDir, { recursive: true });
  writeFileSync(join(logDir, "index.html"), withCssVersion(renderChangelogPage(readChangelog())));
}

function logEntry(entry) {
  const { slug, meta, trimmed, skinned } = entry;
  console.log(`✓ ${slug}`);
  console.log(`  页面   ${join(ROOT, slug, "index.html")}`);
  console.log(`  标题   ${meta.title}`);
  console.log(`  作者   ${meta.author}${meta.translator ? `（转译 ${meta.translator}）` : ""}`);
  console.log(`  发布   ${meta.published}　${meta.readingMinutes} 分钟　${bodyText(skinned.html).length} 字`);
  console.log(`  删掉   ${trimmed.removed.length ? trimmed.removed.join("、") : "（无）"}`);
  if (skinned.unknown.length) {
    console.warn(`  ⚠ 未识别的颜色字面量：${skinned.unknown.join("、")}`);
  }
}

function publishOne(sourceDir) {
  const entry = prepare(sourceDir);
  // 单篇发布：对着已上线的清单渲染 —— 重新发布一篇时，chip 反映的是当前全集。
  const existing = readManifest();
  const merged = existing
    ? mergeManifest(existing, entry.meta).articles
    : [entry.meta];
  const articles = unifyAuthorNames(merged);
  // 页面署名用的是 entry.meta —— 清单里归一化过的名字也得落到它身上，
  // 否则列表页写「Dan Koe」、文章页写「DAN KOE」，同一个人的两个名字。
  syncAuthorNames(entry, articles);
  renderEntry(entry, articles);
  writeCollections(articles);
  logEntry(entry);
  return entry.meta;
}

// 把清单里统一过的作者名回写到待渲染的这一篇。
function syncAuthorNames(entry, articles) {
  const self = articles.find((a) => a.slug === entry.slug);
  if (self && self.author) entry.meta.author = self.author;
}

// root 下的源目录（递归找），每一篇发布一篇。
// 源根可以给多个 —— 文章来自不同流水线（X / YouTube / 网页），
// 源目录不在同一个根下。
function publishAll(rootDirs) {
  const roots = (rootDirs && rootDirs.length ? rootDirs : ["~/Documents/x-to-markdown"])
    .map((d) => resolve(d.replace("~", process.env.HOME)));
  // Pass 1 先把每篇都校验完：任一篇不合格就整体不动手，--all 不会留下半发布状态。
  const entries = [];
  for (const root of roots) {
    if (!existsSync(root)) fail(`源根不存在：${root}`);
    for (const d of sourceDirs(root)) {
      entries.push(prepare(d));
    }
  }
  if (!entries.length) fail(`没有找到可发布的文章：${roots.join("、")}`);
  // Pass 2 清单齐了再渲染：冷启动 --all 时先发布的篇也能看见后写的作者。
  let manifest = { articles: [] };
  for (const e of entries) manifest = mergeManifest(manifest, e.meta);
  const articles = unifyAuthorNames(manifest.articles);
  for (const e of entries) {
    syncAuthorNames(e, articles);
    renderEntry(e, articles);
  }
  writeCollections(articles);
  for (const e of entries) logEntry(e);
  console.log(`\n共发布 ${entries.length} 篇。`);
}

// 源目录：递归找「恰好有一个 .html 和一个 .md」的目录。
//
// 以前只扫两层（<handle>/<id>/），但文章来自不同的流水线：
// X 的在 x-to-markdown/<handle>/<id>/，YouTube 的在
// youtube-transcript/<channel>/<slug>/publish/<lang>/ —— 层级深得多。
// 只扫两层的话，YouTube 那几篇永远找不到，页面会停在旧版本上。
//
// imgs/ 跳过 —— 那是图片目录，不是源目录。
function sourceDirs(root) {
  if (!existsSync(root)) return [];
  const out = [];
  const walk = (dir, depth) => {
    // 够深了：再往下不是文章（文章都在前几层里）。
    if (depth > 6) return;
    // 一个 .html 加一个 .md —— 那就是源目录。
    if (findOne(dir, ".html") && findOne(dir, ".md")) {
      out.push(dir);
      return;
    }
    let names;
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of names) {
      if (name === "imgs" || name.startsWith(".")) continue;
      const p = join(dir, name);
      try {
        if (statSync(p).isDirectory()) walk(p, depth + 1);
      } catch {
        // 读不了的目录 —— 跳过。
      }
    }
  };
  walk(root, 0);
  return out;
}

// 只看一眼这篇会是哪个 slug —— 不做裁剪、不做校验，为了跳过没上线的源目录。
function peekSlug(sourceDir) {
  const mdPath = findOne(sourceDir, ".md");
  if (!mdPath) return null;
  try {
    const { data } = parseFrontmatter(readFileSync(mdPath, "utf8"));
    const id = sourceDir.replace(/\/+$/, "").split("/").pop();
    const kind = sourceKind({ sourceUrl: data.url, dirName: id });
    return slugForSource({ sourceDir, data, kind });
  } catch {
    return null;
  }
}

// 重新发布已经上线的那几篇 —— 不收新的来源。
// 站点改版（顶栏换了样子、样式改了）之后用这个：所有页面都跟上新版，
// 而清单里没有的文章不会因为源目录里多了文件就冒出来。
//
// 源根可以给多个：文章来自不同流水线（X / YouTube / 网页），
// 源目录不在同一个根下 —— 只扫一个根的话，另一边的文章会静默地留在旧版本上。
function republish(roots) {
  const manifest = readManifest();
  if (!manifest || !manifest.articles.length) fail("清单是空的 —— 先发布一轮。");
  const published = new Set(manifest.articles.map((a) => a.slug));

  const entries = [];
  const seen = new Set();
  for (const root of roots) {
    const dir = resolve(root);
    if (!existsSync(dir)) {
      fail(`源根不存在：${root}`);
    }
    for (const sourceDir of sourceDirs(dir)) {
      const slug = peekSlug(sourceDir);
      if (!slug || !published.has(slug) || seen.has(slug)) continue;
      seen.add(slug);
      entries.push(prepare(sourceDir));
    }
  }

  // 清单照旧 —— 这次只重画页面，不增不减文章。
  let merged = manifest;
  for (const e of entries) merged = mergeManifest(merged, e.meta);
  const articles = unifyAuthorNames(merged.articles);
  for (const e of entries) {
    syncAuthorNames(e, articles);
    renderEntry(e, articles);
  }
  writeCollections(articles);
  for (const e of entries) logEntry(e);

  // 清单里有、源目录没找到 —— 页面会停在旧版本上，站点改了什么都不知道。
  // 以前只打一行警告就放过；现在报错，退出码非零。
  const missing = [...published].filter((s) => !seen.has(s));
  if (missing.length) {
    console.error(
      `\n✖ 有 ${missing.length} 篇找不到源目录，没重画：\n` +
        missing.map((s) => `    ${s}`).join("\n") +
        `\n\n  这些文章的页面还是旧版本 —— 站点改了它们不知道。` +
        `\n  源目录在别的根下的话，把那个根也传进来：` +
        `\n    node article/tools/publish.mjs --republish <根1> <根2> ...`
    );
    process.exitCode = 1;
    return;
  }
  console.log(`\n重新发布 ${entries.length} 篇（清单里共 ${articles.length} 篇）。`);
}

const args = process.argv.slice(2);try {
  if (args[0] === "--all") {
    publishAll(args.slice(1));
  } else if (args[0] === "--republish") {
    if (!args[1]) fail("用法：node article/tools/publish.mjs --republish <root-dir> [<root-dir> ...]");
    republish(args.slice(1));
  } else if (args[0]) {
    publishOne(resolve(args[0]));
  } else {
    fail(
      "用法：node article/tools/publish.mjs <source-dir> | --all [<root-dir>...] | --republish <root-dir>..."
    );
  }
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
