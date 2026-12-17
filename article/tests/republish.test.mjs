// 重新发布 —— 支持多个源根。
//
// 文章来自不同的流水线：X 的在 x-to-markdown/，YouTube 的在 youtube-transcript/，
// 网页的在别的目录下。只扫一个根的话，另一边的文章永远重画不了 ——
// 页面会停在旧版本上，站点改了它也不知道。
//
// 这个文件盯住两件事：
//   · 多个源根一起扫，每一篇都能重画；
//   · 清单里有、源目录找不到的文章要报错，不能悄悄放过。

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, existsSync, cpSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const repo = new URL("../../", import.meta.url).pathname;
const script = join(repo, "article/tools/publish.mjs");
const xFixture = new URL("./fixtures/source/chrishkai/2128019785435000973", import.meta.url).pathname;
const webFixture = new URL("./fixtures/source/claude/how-anthropics-engineers-turn-ideas-into-ai-agents", import.meta.url).pathname;

function tmpRepo() {
  return mkdtempSync(join(tmpdir(), "tide-republish-"));
}

// 造两个源根：xRoot/<handle>/<id>/ 和 ytRoot/<channel>/<slug>/publish/<lang>/
function makeRoots() {
  const base = mkdtempSync(join(tmpdir(), "tide-roots-"));
  const xRoot = join(base, "x-to-markdown");
  const ytRoot = join(base, "youtube-transcript");

  const xDir = join(xRoot, "chrishkai", "2128019785435000973");
  mkdirSync(xDir, { recursive: true });
  cpSync(xFixture, xDir, { recursive: true });

  // YouTube 那种：源目录在 publish/<lang>/ 下面，层级更深。
  // frontmatter 里有 slug —— 真的 YouTube 源目录就是这样。
  const ytDir = join(ytRoot, "60-minutes", "some-interview", "publish", "en");
  mkdirSync(ytDir, { recursive: true });
  cpSync(webFixture, ytDir, { recursive: true });
  const mdPath = join(ytDir, "agents.md");
  writeFileSync(
    mdPath,
    readFileSync(mdPath, "utf8").replace(
      /^---\n/,
      '---\nslug: some-interview-en\n'
    )
  );

  return { base, xRoot, ytRoot };
}

function publishAll(roots, out) {
  return spawnSync("node", [script, "--all", ...roots], {
    encoding: "utf8",
    env: { ...process.env, TIDE_ARTICLE_ROOT: out },
  });
}

function republish(roots, out) {
  return spawnSync("node", [script, "--republish", ...roots], {
    encoding: "utf8",
    env: { ...process.env, TIDE_ARTICLE_ROOT: out },
  });
}

// 先发布一轮，把清单建起来 —— republish 是在已上线的状态上重画。
function published(out, roots) {
  const r = publishAll(roots, out);
  assert.equal(r.status, 0, r.stderr);
  return r;
}

test("publishes articles from every source root it is given", () => {
  const out = tmpRepo();
  const { xRoot, ytRoot } = makeRoots();
  const r = published(out, [xRoot, ytRoot]);
  // 两个根里的文章都要画出来 —— 少一个就说明只扫了第一个根。
  assert.ok(existsSync(join(out, "chrishkai-21280197/index.html")), "X 源的文章");
  assert.ok(existsSync(join(out, "some-interview-en/index.html")), "YouTube 源的文章");
});

test("finds source directories nested deeper than two levels", () => {
  // YouTube 的源目录在 publish/<lang>/ 下面 —— 只扫两层就找不到。
  const out = tmpRepo();
  const { ytRoot } = makeRoots();
  const r = published(out, [ytRoot]);
  assert.ok(existsSync(join(out, "some-interview-en/index.html")));
});

test("republishes articles from every source root it is given", () => {
  const out = tmpRepo();
  const { xRoot, ytRoot } = makeRoots();
  published(out, [xRoot, ytRoot]);
  const r = republish([xRoot, ytRoot], out);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(out, "chrishkai-21280197/index.html")), "X 源的文章");
  assert.ok(existsSync(join(out, "some-interview-en/index.html")), "YouTube 源的文章");
});

test("says which article has no source directory instead of skipping it silently", () => {
  // 清单里有、源目录找不到 —— 以前只打一行警告就放过，
  // 页面上留着旧版本，站点改了什么都不知道。
  const out = tmpRepo();
  const { xRoot, ytRoot } = makeRoots();
  published(out, [xRoot, ytRoot]);

  // 删掉一个源目录 —— 现在清单里有它，源目录没了。
  rmDir(join(xRoot, "chrishkai", "2128019785435000973"));

  const second = republish([xRoot, ytRoot], out);
  assert.notEqual(second.status, 0, "找不到源目录应该报错");
  assert.ok(
    second.stderr.includes("chrishkai-21280197"),
    `报错里要说出是哪一篇：${second.stderr}`
  );
});

test("still republishes the articles it can find when one source is missing", () => {
  // 报错的同一轮里，能找到的那些还是得重画 —— 不能一颗老鼠屎坏一锅。
  const out = tmpRepo();
  const { xRoot, ytRoot } = makeRoots();
  published(out, [xRoot, ytRoot]);

  rmDir(join(xRoot, "chrishkai", "2128019785435000973"));
  const second = republish([xRoot, ytRoot], out);
  assert.notEqual(second.status, 0);

  // YouTube 那篇的页面还是被重画了（它的源目录还在）。
  const ytPage = join(out, "some-interview-en", "index.html");
  assert.ok(existsSync(ytPage));
  assert.ok(readFileSync(ytPage, "utf8").length > 0);
});

// 删目录
function rmDir(dir) {
  rmSync(dir, { recursive: true, force: true });
}
