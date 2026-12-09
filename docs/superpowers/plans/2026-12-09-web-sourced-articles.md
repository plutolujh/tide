# 非 X 来源文章发布 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 `/article/` 能发布不从 X 抓来的文章（claude.com、博客、newsletter），元数据一律从 frontmatter 读；X 来源的一切行为一个字都不变。

**Architecture:** frontmatter 成为元数据的唯一真相：发布日期、slug、来源名、作者都从 frontmatter 读，X 的文章用推文 id 兜底日期、用目录名兜底 slug。作者分组分两套：X 来源仍按 handle 分组（现状不动），其他来源按**文章来源的域名**分组。

**Tech Stack:** Node（`node --test`，零新依赖）、纯静态产物（`article/` 下 HTML 由 `publish.mjs` 重生成）。

**Spec:** `docs/superpowers/specs/2026-12-09-web-sourced-articles-design.md`

## Global Constraints

- 产物即源码：`article/` 下所有 HTML 由 `publish.mjs` 重生成，手工编辑会被覆盖。
- 安全闸不变：正文继续过 allowlist + `safeUrl`（`dangerousIn` 期望 `[]`）；远程图片一律不许上线。
- 幂等：同一篇重跑，`article/<slug>/index.html` 字节相同。
- 现有 23 篇 X 文章：URL、日期、页面内容**一个字节都不许变**（改完跑 `publish.mjs --all`，`git diff` 里这 23 个目录必须为空）。
- 无新 npm 依赖；测试命令固定为 `node --test article/tests/*.test.mjs`。
- 不推送 `github/main` —— 那个命令等于上线，须用户明确授权。
- 错误信息用中文，且要说清**缺了哪个字段**。

## Review Focus

- 一篇网页文章的 `publishedAt` 是完整 ISO（带 `Z` 或别的时区）→ 必须转成和 X 文章一样的 `+08:00` 墙上时钟，不能原样透传。
- 网页文章缺 `publishedAt` → 报错必须点名 `publishedAt`，不能是笼统的「发布失败」。
- 网页文章缺 `authorName` → 报错必须点名 `authorName`。
- 两篇**作者不同**的文章来自同一个域名 → 必须在**同一组**里（按域名分组，不是按作者）。
- 网页文章的作者链接不是 `x.com`（甚至没有作者链接）→ 文章**不许**从左栏消失。

---

## File Structure

| 文件 | 职责 | 本次改动 |
|---|---|---|
| `article/tools/lib/meta.mjs` | 从 frontmatter 推导发布一篇所需的全部元数据 | 新增来源判定、网页 slug / 日期 / 来源名、页脚文案 |
| `article/tools/lib/list.mjs` | 列表页渲染 + 作者分组 + 署名统一 | 分组键分两套（X 按 handle，网页按域名） |
| `article/tools/lib/render.mjs` | 文章页渲染 | 页脚原文链接文案 + JSON-LD 的 source 类型 |
| `article/tools/publish.mjs` | CLI：校验 → 渲染 → 落盘 | 源目录名不再必须是数字；改查 frontmatter |
| `article/tests/fixtures/source/claude/how-anthropics-engineers-turn-ideas-into-ai-agents/` | 网页文章的测试源目录 | 新建（`.md` + `.html`，无 imgs） |

---

### Task 1: 元数据层认网页来源

**Files:**
- Modify: `article/tools/lib/meta.mjs`
- Test: `article/tests/meta.test.mjs`

**Interfaces:**
- Consumes: `parseFrontmatter(md)`（同文件已有）、`slugFromDir`、`publishedFromTweetId`（同文件已有，行为不变）。
- Produces:
  - `sourceKind({ sourceUrl, dirName }) → "x" | "web"` —— `sourceUrl` 域名是 `x.com`/`twitter.com` → `"x"`；否则 `dirName` 是纯数字 → `"x"`；否则 `"web"`。
  - `slugForSource({ sourceDir, data, kind }) → string` —— `"x"` 时**原样**调 `slugFromDir(sourceDir)`；`"web"` 时取 `data.slug`，没有就把目录名净化成 slug（小写、非字母数字转 `-`、连续 `-` 压成一个、去首尾 `-`）。
  - `publishedForSource({ sourceDir, data, kind }) → string` —— `"x"` 时**原样**调 `publishedFromTweetId(目录名)`；`"web"` 时读 `data.publishedAt`：只有日期（`2026-12-07`）→ `2026-12-07T00:00:00+08:00`；完整 ISO → 转成同一个 `+08:00` 墙上时钟（`2026-12-07T01:42:09Z` → `2026-12-07T09:42:09+08:00`）；**缺这个字段就抛 Error，消息里点名 `publishedAt`**。
  - `sourceNameFor({ data, kind }) → string` —— `"x"` → `"X"`；`"web"` → `data.siteName`，没有就取 `data.url` 的域名。
  - `sourceLabel(source) → string` —— `"X"` → `"X 原帖"`；其他 → `"<source> 原文"`（`"Claude 原文"`、`"blog.example.com 原文"`）；`source` 为空 → `"原文链接"`。
  - `deriveMeta({ sourceDir, md, html, data })` —— 新增可选参数 `data`（已解析的 frontmatter；不传就自己解析）。内部改用上面四个函数；`slug` / `published` / `source` 三处按 `kind` 分流，其余字段（`title`、`author`、`authorUrl`、`excerpt`、`readingMinutes`、`cover`、`sourceUrl`）行为不变。

- [ ] **Step 1: 写失败的测试**（加在 `article/tests/meta.test.mjs` 末尾）

```js
import { sourceKind, slugForSource, publishedForSource, sourceNameFor, sourceLabel } from "../tools/lib/meta.mjs";

// 目录名不是数字、原文链接不是 x.com —— 网页来源
const webDir = "/Users/java/Documents/x-to-markdown/claude/how-anthropics-engineers-turn-ideas-into-ai-agents";
const webData = {
  url: "https://claude.com/resources/articles/how-anthropics-engineers-turn-ideas-into-ai-agents",
  authorName: "Anthropic",
  authorUsername: "claudeai",
  authorUrl: "https://x.com/claudeai",
  siteName: "Claude",
  publishedAt: "2026-12-07",
};

test("an x.com url means an X source even when the directory is not a tweet id", () => {
  assert.equal(sourceKind({ sourceUrl: "https://x.com/chrishkai/status/2128019785435000973", dirName: "2128019785435000973" }), "x");
  assert.equal(sourceKind({ sourceUrl: "https://x.com/chrishkai/status/2128019785435000973", dirName: "some-folder" }), "x");
  assert.equal(sourceKind({ sourceUrl: "https://twitter.com/a/status/1", dirName: "1" }), "x");
});

test("a numeric directory name means an X source even without a url", () => {
  assert.equal(sourceKind({ sourceUrl: null, dirName: "2128019785435000973" }), "x");
});

test("anything else is a web source", () => {
  assert.equal(sourceKind({ sourceUrl: "https://claude.com/resources/articles/x", dirName: "x" }), "web");
  assert.equal(sourceKind({ sourceUrl: null, dirName: "x" }), "web");
});

test("builds the slug of a web article from the frontmatter or the directory name", () => {
  assert.equal(slugForSource({ sourceDir: webDir, data: webData, kind: "web" }), "how-anthropics-engineers-turn-ideas-into-ai-agents");
  assert.equal(slugForSource({ sourceDir: webDir, data: { ...webData, slug: "custom-slug" }, kind: "web" }), "custom-slug");
});

test("slugifies a directory name that is not already a slug", () => {
  assert.equal(slugForSource({ sourceDir: "/x/My Article_2026", data: {}, kind: "web" }), "my-article-2026");
});

test("leaves the slug of an X article exactly as it was", () => {
  assert.equal(slugForSource({ sourceDir: "/Users/java/Documents/x-to-markdown/chrishkai/2128019785435000973", data: {}, kind: "x" }), "chrishkai-21280197");
});

test("takes the published date of a web article from the frontmatter", () => {
  assert.equal(publishedForSource({ sourceDir: webDir, data: webData, kind: "web" }), "2026-12-07T00:00:00+08:00");
});

test("converts a full iso published date to Beijing time", () => {
  assert.equal(publishedForSource({ sourceDir: webDir, data: { ...webData, publishedAt: "2026-12-07T01:42:09Z" }, kind: "web" }), "2026-12-07T09:42:09+08:00");
});

test("names the missing field when a web article has no published date", () => {
  assert.throws(() => publishedForSource({ sourceDir: webDir, data: {}, kind: "web" }), /publishedAt/);
});

test("names the source after the site for a web article, and after X for a tweet", () => {
  assert.equal(sourceNameFor({ data: webData, kind: "web" }), "Claude");
  assert.equal(sourceNameFor({ data: { url: "https://blog.example.com/post" }, kind: "web" }), "blog.example.com");
  assert.equal(sourceNameFor({ data: {}, kind: "x" }), "X");
});

test("writes the source link label per source", () => {
  assert.equal(sourceLabel("X"), "X 原帖");
  assert.equal(sourceLabel("Claude"), "Claude 原文");
  assert.equal(sourceLabel("blog.example.com"), "blog.example.com 原文");
  assert.equal(sourceLabel(""), "原文链接");
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test article/tests/meta.test.mjs`
Expected: FAIL —— `SyntaxError: The requested module '../tools/lib/meta.mjs' does not provide an export named 'sourceKind'`（导出的五个函数还不存在）。

- [ ] **Step 3: 实现**

在 `article/tools/lib/meta.mjs` 里加：

```js
// 原文链接的域名 —— x.com / twitter.com 就是 X 来的。
export function sourceKind({ sourceUrl, dirName }) {
  const host = hostOf(sourceUrl);
  if (host === "x.com" || host === "twitter.com") return "x";
  if (/^\d+$/.test(String(dirName || ""))) return "x";
  return "web";
}

// 域名：小写，去掉 www.。
function hostOf(url) {
  const m = String(url || "").match(/^https?:\/\/([^/?#]+)/i);
  if (!m) return "";
  return m[1].toLowerCase().replace(/^www\./, "");
}
```

再加 `slugForSource` / `publishedForSource` / `sourceNameFor` / `sourceLabel`，签名与上面「Produces」一致。

`slugForSource` 的净化：`String(dirName).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")` —— 目录名「My Article_2026」→「my-article-2026」。

`publishedForSource` 的 `"web"` 分支：`publishedAt` 缺 → `throw new Error("这篇不是从 X 来的，frontmatter 里必须有 publishedAt（原文的发布日期）。")`；只有日期 → `${publishedAt}T00:00:00+08:00`；完整 ISO → `new Date(publishedAt)` 转北京时间墙上时钟，格式化成 `YYYY-MM-DDTHH:mm:ss+08:00`（与 `publishedFromTweetId` 的输出格式一致）。

`sourceLabel`：见「Produces」。

`deriveMeta` 改成 `deriveMeta({ sourceDir, md, html, data = null })`：`data` 是已解析的 frontmatter（不传就自己 `parseFrontmatter(md).data` ✓）。内部按 `kind` 分流三处：

- `slug` → `slugForSource({ sourceDir, data: fm, kind })` ✓（`url` 字段用同一个 slug ✓，算一次用两处 ✓）
- `published` → `publishedForSource({ sourceDir, data: fm, kind })` ✓
- `source` → `sourceNameFor({ data: fm, kind })` ✓

其余字段（`title`、`author`、`authorUrl`、`translator`、`excerpt`、`readingMinutes`、`cover`、`sourceUrl`）的取值**一个字都不改** ✓ —— `sourceUrl` 仍是 `fm.url || null` ✓。

- [ ] **Step 4: 跑测试确认通过**

Run: `node --test article/tests/meta.test.mjs`
Expected: PASS —— 既有 24 条 + 新增 11 条全绿。

- [ ] **Step 5: 提交**

```bash
git add article/tools/lib/meta.mjs article/tests/meta.test.mjs
git commit -m "Read a web article's date, slug and source from its frontmatter"
```

---

### Task 2: 发布命令接受非数字目录名

**Files:**
- Modify: `article/tools/publish.mjs`
- Create: `article/tests/fixtures/source/claude/how-anthropics-engineers-turn-ideas-into-ai-agents/agents.md`
- Create: `article/tests/fixtures/source/claude/how-anthropics-engineers-turn-ideas-into-ai-agents/agents.html`
- Test: `article/tests/publish.test.mjs`

**Interfaces:**
- Consumes: Task 1 的 `sourceKind` / `slugForSource` / `publishedForSource` / `sourceNameFor`（`article/tools/lib/meta.mjs`）、`parseFrontmatter`（`article/tools/lib/frontmatter.mjs`）。
- Produces: `prepare(sourceDir)` 里的两处改动 —— 源目录名的数字检查改成「是 X 来源才要求推文 id」，slug 改由 `slugForSource` 给；`deriveMeta` 多传一个 `data` 参数。

- [ ] **Step 1: 建网页文章的测试源目录**

`article/tests/fixtures/source/claude/how-anthropics-engineers-turn-ideas-into-ai-agents/agents.md`：

```markdown
---
title: "How Anthropic's engineers turn ideas into AI agents"
url: "https://claude.com/resources/articles/how-anthropics-engineers-turn-ideas-into-ai-agents"
authorName: "Anthropic"
authorUsername: "claudeai"
authorUrl: "https://x.com/claudeai"
siteName: "Claude"
publishedAt: "2026-12-07"
---

# How Anthropic's engineers turn ideas into AI agents

Today, an enterprise team can build a working agent prototype in days. Getting that prototype into production takes much longer.

Building agents is a new discipline, and many enterprises are still building this operational muscle.
```

`agents.html`：照着 `article/tests/fixtures/source/chrishkai/2128019785435000973/dan-koe.html` 的结构写（同样的 `<!doctype html>`、`<head>`、`<body>`、`<section class="container">`、`<p class="p">`），内容换成上面这篇的两段话，标题换成 `How Anthropic's engineers turn ideas into AI agents`，**不放 `<section class="x-cover">`，不放任何 `<img>`**（这个 fixture 不测图片）。

- [ ] **Step 2: 写失败的测试**（加在 `article/tests/publish.test.mjs` 末尾）

```js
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
```

- [ ] **Step 3: 跑测试确认失败**

Run: `node --test article/tests/publish.test.mjs`
Expected: FAIL —— 「publishes an article that did not come from X」这条失败，stderr 是 `源目录名必须是推文 id（数字）…`。

- [ ] **Step 4: 实现**

在 `article/tools/publish.mjs`：

1. import 加上 `sourceKind, slugForSource` 和 `parseFrontmatter`：

```js
import { slugFromDir, deriveMeta, bodyText, sourceKind, slugForSource } from "./lib/meta.mjs";
import { parseFrontmatter } from "./lib/frontmatter.mjs";
```

2. `prepare()` 里，把「目录名必须是推文 id」那段检查换成：

```js
  const md = readFileSync(mdPath, "utf8");
  const { data } = parseFrontmatter(md);
  const id = sourceDir.replace(/\/+$/, "").split("/").pop();
  const kind = sourceKind({ sourceUrl: data.url, dirName: id });
  if (kind === "x" && !/^\d+$/.test(id)) {
    fail(`源目录名必须是推文 id（数字），现在是「${id}」—— /xbook 的输出目录是 <handle>/<推文id>/。`);
  }
  if (kind === "web") {
    if (!data.publishedAt) fail(`这篇不是从 X 来的，frontmatter 里必须有 publishedAt（原文的发布日期）：${sourceDir}`);
    if (!data.authorName) fail(`这篇不是从 X 来的，frontmatter 里必须有 authorName（作者）：${sourceDir}`);
  }
  const slug = slugForSource({ sourceDir, data, kind });
```

（原来的 `const md = readFileSync(...)` 和 `const slug = slugFromDir(sourceDir)` 两行被上面替换掉；`slugFromDir` 如果没有别的地方用就从 import 里删掉。）

3. `deriveMeta` 调用处多传 `data`：

```js
  const meta = deriveMeta({ sourceDir, md, html: skinned.html, data });
```

- [ ] **Step 5: 跑测试确认通过**

Run: `node --test article/tests/publish.test.mjs`
Expected: PASS —— 既有 17 条 + 新增 3 条全绿。（既有那条「fails when the source directory is not named after a tweet id」必须仍然绿：它的 fixture 是 x.com 来源，目录名不是数字 → `kind === "x"` → 报错里仍有「推文 id」✓。）

- [ ] **Step 6: 跑全量测试**

Run: `node --test article/tests/*.test.mjs`
Expected: PASS，fail 0。

- [ ] **Step 7: 提交**

```bash
git add article/tools/publish.mjs article/tests/publish.test.mjs article/tests/fixtures/source/claude
git commit -m "Publish articles that did not come from X"
```

---

### Task 3: 作者分组 —— X 按 handle，网页按域名

**Files:**
- Modify: `article/tools/lib/list.mjs`
- Test: `article/tests/list.test.mjs`

**Interfaces:**
- Consumes: 清单里的 `Meta` 字段 `source`（`"X"` 或站点名/域名）、`sourceUrl`、`author`、`authorUrl`。
- Produces:
  - `groupByAuthor(articles)` —— group 的字段**形状不变**（`handle` / `name` / `url` / `items` ✓），只是两类的填法不同：X 来源的 `handle` 是作者 handle、`name` 是最常见的作者名（**现状不变** ✓）；网页来源的 `handle` 是**原文域名净化后的键**（`claude-com` ✓）、`name` 是最常见的 `source`（`Claude` ✓）。
  - `unifyAuthorNames(articles)` —— X 来源按 handle 统一（**现状不变**）；网页来源按**作者自己的链接**（`authorUrl` 整个 URL）统一；没有 `authorUrl` 就不统一。

- [ ] **Step 1: 写失败的测试**（加在 `article/tests/list.test.mjs` 末尾）

```js
import { groupByAuthor, unifyAuthorNames } from "../tools/lib/list.mjs";

const webArticle = {
  slug: "how-anthropics-engineers-turn-ideas-into-ai-agents",
  title: "How Anthropic's engineers turn ideas into AI agents",
  author: "Anthropic",
  authorUrl: "https://x.com/claudeai",
  source: "Claude",
  sourceUrl: "https://claude.com/resources/articles/how-anthropics-engineers-turn-ideas-into-ai-agents",
  published: "2026-12-07T00:00:00+08:00",
};

test("groups web articles by the domain they came from", () => {
  const groups = groupByAuthor([webArticle, { ...webArticle, slug: "b", author: "Someone Else", sourceUrl: "https://claude.com/other" }]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].items.length, 2);
});

test("names a web group after the site", () => {
  const groups = groupByAuthor([webArticle]);
  assert.equal(groups[0].name, "Claude");
});

test("falls back to the domain when the site has no name", () => {
  const groups = groupByAuthor([{ ...webArticle, source: "blog.example.com", sourceUrl: "https://blog.example.com/post" }]);
  assert.equal(groups[0].name, "blog.example.com");
});

test("keeps X articles grouped by their handle", () => {
  const groups = groupByAuthor([
    { slug: "a", author: "Dan Koe", authorUrl: "https://x.com/thedankoe", source: "X", sourceUrl: "https://x.com/thedankoe/status/1" },
    { slug: "b", author: "Dan Koe", authorUrl: "https://x.com/thedankoe", source: "X", sourceUrl: "https://x.com/thedankoe/status/2" },
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].handle, "thedankoe");
  assert.equal(groups[0].name, "Dan Koe");
});

test("keeps a web article in the sidebar even when its author has no x.com link", () => {
  const groups = groupByAuthor([{ ...webArticle, authorUrl: null }]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].items.length, 1);
});

test("unifies a web author's spelling by their own link, not by the domain", () => {
  const articles = unifyAuthorNames([
    { slug: "a", author: "Anthropic", authorUrl: "https://example.com/team", source: "Claude" },
    { slug: "b", author: "anthropic", authorUrl: "https://example.com/team", source: "Claude" },
    { slug: "c", author: "Someone Else", authorUrl: "https://example.com/other", source: "Claude" },
  ]);
  assert.equal(articles[0].author, "Anthropic");
  assert.equal(articles[2].author, "Someone Else");
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test article/tests/list.test.mjs`
Expected: FAIL —— 前三条失败（网页文章现在一个组都进不去：`groupByAuthor` 只认 x.com 的作者链接）。

- [ ] **Step 3: 实现**

在 `article/tools/lib/list.mjs`：

1. 加两个内部函数：

```js
// 网页文章的分组键：原文链接的域名，净化成 anchor 安全的字符串。
function domainKey(url) {
  const m = String(url || "").match(/^https?:\/\/([^/?#]+)/i);
  if (!m) return "";
  return m[1].toLowerCase().replace(/^www\./, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
```

2. `groupByAuthor` 改成：分组键两分 —— X 来源用 `handleFromUrl(m.authorUrl)`（**现状不变** ✓：作者链接不是 x.com 形状就不进组 ✓），网页来源用 `domainKey(m.sourceUrl)`（作者链接可有可无 ✓，域名缺失才不进组 ✓）。group 的形状不变（`handle` / `name` / `url` / `items` ✓），额外带一个 `isX` 布尔，给 `groupName` 决定标题怎么取 ✓。

   关键的一处是这个兜底（现有测试里的条目没有 `source` 字段 ✓，没有它那些条目会走网页分支、老测试会红 ✓）：

```js
// 是不是 X 来的文章。清单里的 source 字段是权威的；老清单没有这个字段
// （测试里手写的条目也是），那就看作者链接是不是 x.com 形状。
function isXArticle(m) {
  if (m.source) return m.source === "X";
  return !!handleFromUrl(m.authorUrl);
}
```

3. `groupName(group)` 分两种：X 组按**最常见的作者名**（**现状一字不改** ✓）；网页组按**组里最常见的 `source`**（`"Claude"` ✓），取法跟现在「最常见、并列取较短的」一致 ✓。改法是在 `groupName` 开头加一句 `if (!group.isX) { …按 source 统计… }`，其余不动 ✓。

4. `unifyAuthorNames`：键的取法跟 `groupByAuthor` 一致 —— X 来源按 handle（**行为不变** ✓，只是把 `handleFromUrl` 换成 `isXArticle(m) ? handleFromUrl(m.authorUrl) : m.authorUrl`）；网页来源按 `authorUrl` 整个 URL 分组，组内取最常见的作者名 ✓；没有 `authorUrl` 的条目跳过 ✓。

- [ ] **Step 4: 跑测试确认通过**

Run: `node --test article/tests/list.test.mjs`
Expected: PASS —— 既有条目 + 新增 6 条全绿。

- [ ] **Step 5: 跑全量测试**

Run: `node --test article/tests/*.test.mjs`
Expected: PASS，fail 0。

- [ ] **Step 6: 提交**

```bash
git add article/tools/lib/list.mjs article/tests/list.test.mjs
git commit -m "Group web articles by the site they came from"
```

---

### Task 4: 页脚原文链接与 JSON-LD 按来源

**Files:**
- Modify: `article/tools/lib/render.mjs`
- Test: `article/tests/render.test.mjs`

**Interfaces:**
- Consumes: Task 1 的 `sourceLabel(source)`（`article/tools/lib/meta.mjs`）；`meta.source`（`"X"` / `"Claude"` / 域名）、`meta.sourceUrl`。
- Produces: `renderArticlePage({ html, meta, toc, groups, total })` 产出的页脚链接文案走 `sourceLabel(meta.source)`；JSON-LD 里 `source.@type` 在 `meta.source === "X"` 时是 `SocialMediaPosting`，否则是 `CreativeWork`。

- [ ] **Step 1: 写失败的测试**（加在 `article/tests/render.test.mjs` 末尾）

```js
test("labels the source link by where the article came from", () => {
  const x = renderArticlePage({ html: base, meta });
  assert.ok(x.includes("X 原帖"), "X 来源还是「X 原帖」");
  const web = renderArticlePage({ html: base, meta: { ...meta, source: "Claude", sourceUrl: "https://claude.com/a" } });
  assert.ok(web.includes("Claude 原文"), web.slice(0, 400));
  assert.ok(!web.includes("X 原帖"), "网页来源不该说「X 原帖」");
});

test("types the structured data source by where the article came from", () => {
  const web = renderArticlePage({ html: base, meta: { ...meta, source: "Claude", sourceUrl: "https://claude.com/a" } });
  assert.ok(web.includes("CreativeWork"), web.slice(0, 600));
  assert.ok(!web.includes("SocialMediaPosting"), "网页来源不是社交媒体帖");
});
```

（`meta` 和 `base` 用这个文件里已有的那两个常量 ✓ —— 上面已有 `const meta = {...}` ✓ 和 `const base = ...` ✓，直接复用 ✓，别再另造一个残缺的 meta ✓。）

（`renderArticlePage` 的 `meta` 缺字段时不能炸 ✓ —— 现有实现对空值有兜底 ✓，照现有写法调用即可 ✓。）

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test article/tests/render.test.mjs`
Expected: FAIL —— 页脚现在写死「X 原帖」✓，JSON-LD 写死 `SocialMediaPosting` ✓。

- [ ] **Step 3: 实现**

在 `article/tools/lib/render.mjs`：

1. import 加上 `sourceLabel`（`import { sourceLabel } from "./meta.mjs";` —— 若该文件已有 meta 的 import ✓，并进去 ✓）。

2. `footer(meta)` 里：

```js
  if (sourceUrl) {
    right.push(`<a href="${escapeHtml(sourceUrl)}" rel="noopener">${escapeHtml(sourceLabel(meta.source))}</a>`);
  }
```

3. JSON-LD 的 `source`：

```js
    ...(meta.source
      ? {
          source: {
            "@type": meta.source === "X" ? "SocialMediaPosting" : "CreativeWork",
            name: meta.source,
            url: safeUrl(meta.sourceUrl) || "",
          },
        }
      : {}),
```

（`url` 的兜底：非 X 且没有 `sourceUrl` 时用 `""` ✓，不要留 `"https://x.com"` ✓ —— 那是 X 的兜底 ✓。）

- [ ] **Step 4: 跑测试确认通过**

Run: `node --test article/tests/render.test.mjs`
Expected: PASS。

- [ ] **Step 5: 跑全量测试**

Run: `node --test article/tests/*.test.mjs`
Expected: PASS，fail 0。

- [ ] **Step 6: 提交**

```bash
git add article/tools/lib/render.mjs article/tests/render.test.mjs
git commit -m "Label the source link by where the article came from"
```

---

### Task 5: 全量发布真实的那一篇，现有 23 篇零 diff

**Files:**
- Modify（生成物）: `article/index.html`、`article/articles.json`、`article/feed.xml`、`article/sitemap.xml`、`article/how-anthropics-engineers-turn-ideas-into-ai-agents/**`

**Interfaces:**
- Consumes: Task 1–4 的全部改动；`~/Documents/x-to-markdown/claude/how-anthropics-engineers-turn-ideas-into-ai-agents/`（已经 /xbook 生成的 `.md` + `.html` + `imgs/` ✓）。
- Produces: `article/` 下 24 篇的产物；清单里多一条 `source: "Claude"` 的记录。

- [ ] **Step 1: 全量发布**

Run: `node article/tools/publish.mjs --all`
Expected: 打印 `共发布 24 篇。` ✓，`article/how-anthropics-engineers-turn-ideas-into-ai-agents/index.html` 存在 ✓。

- [ ] **Step 2: 确认现有 23 篇一个字节都没变**

Run: `git status --porcelain article/`
Expected: 改动只有 `article/index.html`、`article/articles.json`、`article/feed.xml`、`article/sitemap.xml` 和新增的 `article/how-anthropics-engineers-turn-ideas-into-ai-agents/` —— **已有 slug 的目录一个都不许出现在清单里** ✓。

若某个已有 slug 的目录被改了：`git diff --stat article/<那个 slug>/` 看差异，**改回**（`git checkout -- article/<那个 slug>/`），然后找出是哪条规则动了它 —— 多半是组标题或署名统一的规则漏了「X 来源」的分支 ✓。

- [ ] **Step 3: 看新文章的关键字段**

Run: `python3 -c "import json;d=json.load(open('article/articles.json'));a=[x for x in d['articles'] if x['slug']=='how-anthropics-engineers-turn-ideas-into-ai-agents'][0];print(json.dumps(a,ensure_ascii=False,indent=2))"`
Expected: `published` = `2026-12-07T00:00:00+08:00` ✓，`source` = `Claude` ✓，`author` = `Anthropic` ✓，`authorUrl` = `https://x.com/claudeai` ✓，`url` = `https://blog.hao123456.cn/article/how-anthropics-engineers-turn-ideas-into-ai-agents/` ✓。

- [ ] **Step 4: 确认左栏里它在自己的一组**

Run: `grep -o 'data-group="[^"]*" data-author="[^"]*"' article/index.html | sort -u`
Expected: 多出一行 `data-group="claude-com" data-author="Claude"` ✓；X 的那些组一字不变 ✓。

- [ ] **Step 5: 确认页脚文案**

Run: `grep -o "Claude 原文" article/how-anthropics-engineers-turn-ideas-into-ai-agents/index.html | head -1`
Expected: 打出 `Claude 原文` ✓。

- [ ] **Step 6: 跑全量测试**

Run: `node --test article/tests/*.test.mjs`
Expected: PASS，fail 0。

- [ ] **Step 7: 提交**

```bash
git add article/
git commit -m "Publish Anthropic's guide to building AI agents"
```

**到此为止不要推送。** `git push github HEAD:main` = 上线，须用户明确授权后才执行 ✓。
