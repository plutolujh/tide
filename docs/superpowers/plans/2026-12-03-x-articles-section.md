# 潮汐「文章」区（/article/）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `/xbook` 生成的 X 文章，作为静态页面发布到 `blog.hao123456.cn/article/`，用潮汐的配色和明暗主题，并从潮汐首页能点进去。

**Architecture:** 文章页是 `/xbook` 产出的 HTML 经过「裁剪 → 换肤 → 注入」得到的独立文档，放在仓库的 `article/` 目录里；列表页、RSS、sitemap 由同一个工具从 `article/articles.json` 生成。仓库里只存最终产物（产物即源码，不存在陈旧构建）。部署走仓库既有的规矩：推 GitHub → GitHub Actions → rsync 到 VPS；`article/` 由新工作流 `deploy-article.yml` 独家拥有，潮汐首页 `index.html` 仍由 `deploy-server.yml` 拥有，两者不碰同一个路径。

**Tech Stack:** 纯 Node ESM（`.mjs`，无 TypeScript、无构建步骤）；测试用 Node 内置 `node:test` + `node:assert/strict`；**不新增任何 npm 依赖**（仓库现在只有 express）。CI：GitHub Actions + rsync over ssh，复用现有 `tideenv` 环境变量与 `DEPLOY_SSH_KEY` / `SSH_KNOWN_HOSTS`。

**Spec:** `docs/superpowers/specs/2026-12-03-x-articles-section-design.md`（本计划实施的设计文档；任务 1 会把它复制进仓库）。原始出处 `~/Documents/tide-articles/DESIGN.md`。

## Global Constraints

每一条都是本计划的硬约束，隐含在每个任务里：

- **工作目录**：`~/tide-xarticles`（worktree，分支 `feat/x-articles`，从 `github/main` = 90444b6 起）。所有路径相对于它。
- **不新增 npm 依赖**。测试用 `node --test article/tests/*.test.mjs`（Node 20+ 内置；本地 node 26，CI 的 ubuntu-latest 自带 node 20）。
- **不碰** `posts.json`、`sources.json`、`sync-all.js`、`sync-server.js`、`lib/`、`providers/`、`deploy/`。文章区是**旁挂**的。
- **canonical 与绝对 URL 一律用 `https://blog.hao123456.cn/article/...`**。潮汐首页的导航链接用**相对路径** `/article/`（读者留在当前域，`localStorage` 同源，主题互通才成立）。
- **日期一律 Asia/Shanghai（+08:00）**。`published` = X 推文发出时刻，由 snowflake 反解：`(id >> 22) + 1288834974657`（UTC 毫秒）。
- **slug 规则**：`<源目录的 handle 小写、下划线换连字符>-<推文 id 前 8 位>`。例：`chrishkai-21280197`、`lotte-verheyden-21277866`、`mscizzz-21271387`。
- **主题 token 沿用潮汐的名字**：`--bg-primary` `--bg-secondary` `--bg-tertiary` `--text-primary` `--text-secondary` `--text-tertiary` `--accent` `--accent-dim` `--border` `--border-light`，外加文章区新增两个 `--code-ink` `--on-accent`。深色是默认（`:root` 给深色值），浅色由 `[data-theme="light"]` 覆盖。
- **颜色字面量替换表是封闭的**，照抄设计文档 §4.3 的 15 行；替换必须**属性感知**（`background: #ffffff` 与 `color: #fff` 是不同的目标）。替换后必须报出任何**未被识别**的颜色字面量。
- **`index.html` 归 `deploy-server.yml` 独家拥有**。新工作流只 rsync `article/`，绝不把 `index.html` 放进 rsync 源列表。改首页必须走 `deploy-server.yml` 的 `paths` 触发。
- **不发布 PDF**。PDF 留在本地给 Koodo Reader 用；线上只有 HTML。
- **绝不打印任何密钥**。本方案不需要 Supabase 密钥，也不需要在服务器上跑构建脚本。

## Review Focus

设计文档没有明说、但真实使用中最容易咬人的五类输入，各由一个测试钉住：

1. **标题里有 `&`、`<`、`"`** —— 标题要进 `<title>`、`og:title`、JSON-LD、列表页 `<h3>` 和 RSS `<title>` 五处，每一处都要转义，否则页面会坏。→ Task 5、Task 6
2. **同一 slug 二次发布**（重跑 `/xbook` 后正文变了）—— 清单要覆盖更新，但**人工标注的 `promo_cut` 不能被覆盖**，否则推销段又回来了。→ Task 6
3. **文章没有图片**（源目录没有 `imgs/`）—— 不能崩，而且不该给出 `og:image`（给了就是坏链接）。→ Task 2、Task 5
4. **正文里有裸 `<` 或 `&`**（比如「A < B」被写进段落）—— 裁剪和摘要不能因此把 HTML 切坏或吐出乱码。→ Task 1、Task 3
5. **北京时间跨日** —— snowflake 给的是 UTC，转 +08:00 可能跨到第二天；`published` 用哪个日期会直接影响列表页排序和 RSS 的 `pubDate`。→ Task 2、Task 6

## 文件结构

```
article/
├── assets/tide-theme.css      文章页与列表页共用的主题（手写，提交）
├── tools/
│   ├── publish.mjs            CLI 入口，编排下面所有模块
│   ├── lib/
│   │   ├── frontmatter.mjs    解析 x 技能写的 frontmatter
│   │   ├── text.mjs           标签剥离、实体解码、纯文本、阅读时长
│   │   ├── meta.mjs           slug / 日期 / 标题 / 作者 / 摘要 / 封面
│   │   ├── trim.mjs           裁掉 Thread 堆和推销段
│   │   ├── reskin.mjs         颜色字面量 → 潮汐 token
│   │   ├── render.mjs         组装文章页
│   │   ├── manifest.mjs       articles.json 读写与合并
│   │   └── list.mjs           列表页 / RSS / sitemap
│   └── templates/list.html    列表页模板
├── tests/                     node:test 测试 + fixtures/
├── index.html                 列表页（生成物）
├── feed.xml                   RSS（生成物）
├── sitemap.xml                站点地图（生成物）
├── articles.json              元数据清单（生成物）
└── <slug>/index.html + imgs/  文章页与图片（生成物）
```

---

### Task 1: 仓库骨架 + 源文件解析

**Files:**
- Create: `docs/superpowers/specs/2026-12-03-x-articles-section-design.md`（从 `~/Documents/tide-articles/DESIGN.md` 复制，让设计和计划一起进仓库）
- Create: `article/tools/lib/frontmatter.mjs`
- Create: `article/tools/lib/text.mjs`
- Create: `article/tests/frontmatter.test.mjs`
- Create: `article/tests/text.test.mjs`
- Create: `article/tests/fixtures/sample.md`
- Create: `article/tests/fixtures/sample.html`

**Interfaces:**
- Consumes: 无
- Produces:
  - `parseFrontmatter(md: string) -> { data: Record<string, string>, body: string }`
  - `stripTags(html: string) -> string`
  - `decodeEntities(s: string) -> string`
  - `escapeHtml(s: string) -> string`
  - `htmlToText(html: string) -> string`
  - `readingMinutes(text: string) -> number`

`sample.md` 是真实文章 `~/Documents/x-to-markdown/chrishkai/2128019785435000973/dan-koe.md` 的**前半部分**（frontmatter 原样保留 + 正文开头几个段落），`sample.html` 是对应 `dan-koe.html` 的**结构片段**（`<h1 class="x-doc-title">`、`<p class="x-byline">`、`<section class="x-cover">`、`<section class="container">` 里的 `<p class="p">`、`<blockquote class="blockquote">`、一个 `<h2 class="h2" data-heading="true">Thread</h2>` 和它后面的 `<h3 class="h3">`）。片段必须保留真实的内联样式写法（`style="... color: #3f3f3f; ..."`），因为后面的换肤测试依赖它。

- [ ] **Step 1: 写失败的测试**

`article/tests/frontmatter.test.mjs`：

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseFrontmatter } from "../tools/lib/frontmatter.mjs";

const md = readFileSync(new URL("./fixtures/sample.md", import.meta.url), "utf8");

test("parses the quoted values the x skill writes", () => {
  const { data } = parseFrontmatter(md);
  assert.equal(data.url, "https://x.com/ChrisHKAI/status/2128019785435000973");
  assert.equal(data.authorName, "Chris");
  assert.equal(data.authorUsername, "ChrisHKAI");
  assert.equal(data.authorUrl, "https://x.com/ChrisHKAI");
  assert.equal(data.coverImage, "https://pbs.twimg.com/media/HYeJL11akAA5WUk.jpg");
});

test("returns the body without the frontmatter block", () => {
  const { body } = parseFrontmatter(md);
  assert.ok(body.startsWith("\n# 如何变得自律到令人发指"));
  assert.ok(!body.includes("authorUsername"));
});

test("returns empty data and the whole input when there is no frontmatter", () => {
  const r = parseFrontmatter("# 只有正文");
  assert.deepEqual(r.data, {});
  assert.equal(r.body, "# 只有正文");
});
```

`article/tests/text.test.mjs`：

```js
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
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `node --test article/tests/*.test.mjs`
Expected: FAIL，报 `Cannot find module '.../frontmatter.mjs'`（模块还不存在）

- [ ] **Step 3: 实现 `frontmatter.mjs`**

```js
export function parseFrontmatter(md) {
  const m = md.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return { data: {}, body: md };
  const data = {};
  for (const line of m[1].split("\n")) {
    const kv = line.match(/^(\w+):\s*(.*)$/);
    if (!kv) continue;
    data[kv[1]] = kv[2].trim().replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");
  }
  return { data, body: md.slice(m[0].length) };
}
```

- [ ] **Step 4: 实现 `text.mjs`**

`stripTags` 先把 `<br>` 和 `</p>` 之类换成空格再剥标签，避免两段粘在一起；`decodeEntities` 处理 `&amp; &lt; &gt; &quot; &#39; &nbsp;` 和数字实体；`escapeHtml` 把 `& < > " '` 换成实体（**顺序要紧：`&` 必须第一个换**，否则会把后面换好的实体再转一遍）。`htmlToText` = `decodeEntities(stripTags(html))` 后把连续空白压成一个空格。`readingMinutes(text)` = `Math.max(1, Math.ceil(cjkCount / 400 + latinWordCount / 200))`，其中 cjkCount 数 `/[一-鿿]/g` 的命中数，latinWordCount 数 `/[A-Za-z0-9][A-Za-z0-9'’-]*/g` 的命中数。

- [ ] **Step 5: 跑测试，确认通过**

Run: `node --test article/tests/*.test.mjs`
Expected: PASS，全部 9 个断言组通过

- [ ] **Step 6: 提交**

```bash
git add docs/superpowers/specs article/tools/lib/frontmatter.mjs article/tools/lib/text.mjs article/tests
git commit -m "feat(article): parse source frontmatter and derive plain text"
```

---

### Task 2: 推导文章元数据

**Files:**
- Create: `article/tools/lib/meta.mjs`
- Create: `article/tests/meta.test.mjs`
- Create: `article/tests/fixtures/english.html`（一篇英文文章的 HTML 片段：没有「原文作者：」那一行，正文里也没有 Thread 段）

**Interfaces:**
- Consumes: `parseFrontmatter`（Task 1）、`stripTags` / `decodeEntities` / `readingMinutes`（Task 1）
- Produces:
  - `slugFromDir(sourceDir: string) -> string`
  - `publishedFromTweetId(id: string) -> string` —— 形如 `2026-12-02T14:53:48+08:00`
  - `titleFromHtml(html: string) -> string`
  - `titleFromMarkdown(md: string) -> string | null` —— 正文里第一个 `# ` 标题（设计文档 §4.8 第 2 条）
  - `authorInfo(html: string, frontmatter: Record<string, string>) -> { author, authorUrl, translator, translatorUrl }`
  - `excerptFromHtml(html: string) -> string`
  - `coverFromHtml(html: string) -> string | null` —— 相对路径（如 `imgs/img-0.jpg`），没有封面返回 `null`
  - `deriveMeta({ sourceDir, md, html }) -> Meta`

`Meta` 的字段（**这就是 `articles.json` 每条的形状**）：

```js
{
  slug, title, url,
  author, authorUrl, translator, translatorUrl,
  source: "X", sourceUrl,
  published, excerpt, readingMinutes, cover,
  promo_cut: string[]      // 人工标注的推销标记，首次写入后不再被覆盖
}
```

- [ ] **Step 1: 写失败的测试**

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { slugFromDir, publishedFromTweetId, titleFromHtml, titleFromMarkdown, authorInfo, excerptFromHtml, coverFromHtml } from "../tools/lib/meta.mjs";

const html = readFileSync(new URL("./fixtures/sample.html", import.meta.url), "utf8");
const en = readFileSync(new URL("./fixtures/english.html", import.meta.url), "utf8");
const md = readFileSync(new URL("./fixtures/sample.md", import.meta.url), "utf8");
const fm = {
  url: "https://x.com/ChrisHKAI/status/2128019785435000973",
  author: "Chris (@ChrisHKAI)",
  authorName: "Chris",
  authorUsername: "ChrisHKAI",
  authorUrl: "https://x.com/ChrisHKAI",
  coverImage: "https://pbs.twimg.com/media/HYeJL11akAA5WUk.jpg",
};

test("builds the slug from the directory handle and the tweet id", () => {
  assert.equal(slugFromDir("/Users/java/Documents/x-to-markdown/chrishkai/2128019785435000973"), "chrishkai-21280197");
});

test("lowercases the handle and turns underscores into hyphens", () => {
  assert.equal(slugFromDir("/Users/java/Documents/x-to-markdown/mscIzzz/2127138717294883261"), "mscizzz-21271387");
  assert.equal(slugFromDir("/Users/java/Documents/x-to-markdown/lotte_verheyden/2127786615129206801"), "lotte-verheyden-21277866");
});

test("turns the tweet id into a Beijing-time timestamp", () => {
  assert.equal(publishedFromTweetId("2128019785435000973"), "2026-12-02T14:53:48+08:00");
});

test("rolls the date over when Beijing time crosses midnight", () => {
  // UTC 2026-11-29T20:32Z 是北京时间 2026-11-30 的凌晨 —— 日期必须用北京的那个
  assert.equal(publishedFromTweetId("2127138717294883261"), "2026-11-30T04:32:45+08:00");
});

test("reads the title from the doc-title heading", () => {
  assert.equal(titleFromHtml(html), "如何变得自律到令人发指 － Dan Koe 中文翻译");
});

test("reads the title from the first markdown heading, and both sources agree", () => {
  assert.equal(titleFromMarkdown(md), "如何变得自律到令人发指 － Dan Koe 中文翻译");
  assert.equal(titleFromMarkdown(md), titleFromHtml(html));
});

test("returns null when the markdown has no heading", () => {
  assert.equal(titleFromMarkdown("没有标题的一篇"), null);
});

test("credits the original author when the body names one", () => {
  const a = authorInfo(html, fm);
  assert.equal(a.author, "Dan Koe");
  assert.equal(a.authorUrl, "https://x.com/thedankoe");
  assert.equal(a.translator, "Chris (@ChrisHKAI)");
  assert.equal(a.translatorUrl, "https://x.com/ChrisHKAI");
});

test("credits the posting account when the body names no original author", () => {
  const a = authorInfo(en, { ...fm, authorName: "Hussain", authorUsername: "HussainIbarra", authorUrl: "https://x.com/HussainIbarra" });
  assert.equal(a.author, "Hussain");
  assert.equal(a.authorUrl, "https://x.com/HussainIbarra");
  assert.equal(a.translator, null);
});

test("takes the excerpt from the first real paragraph, skipping the byline and the quote", () => {
  const e = excerptFromHtml(html);
  assert.ok(e.startsWith("你看看下面这一幕熟不熟悉。"), e);
});

test("cuts the excerpt at a sentence boundary within 120 characters", () => {
  const e = excerptFromHtml(en);
  assert.ok(e.length <= 120, e.length);
  assert.ok(e.length > 20);
});

test("finds the cover image in the cover section", () => {
  assert.equal(coverFromHtml(html), "imgs/img-0.jpg");
  assert.equal(coverFromHtml(en), null);
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `node --test article/tests/*.test.mjs`
Expected: FAIL，`Cannot find module '.../meta.mjs'`

- [ ] **Step 3: 实现 `meta.mjs`**

要点：

- `slugFromDir`：取路径最后两段，`handle.toLowerCase().replace(/_/g, "-")` + `-` + `id.slice(0, 8)`。
- `publishedFromTweetId`：`new Date((BigInt(id) >> 22n) + 1288834974657n)` 取 UTC 时间，再 `toLocaleString` 不可靠 —— 直接用 `Date` 的 UTC getter 加 8 小时拼成 `YYYY-MM-DDTHH:mm:ss+08:00`（**带秒**，RSS 的 `pubDate` 也要带秒）。
- `titleFromMarkdown`：在 frontmatter 之后的正文里找第一行 `^# (.+)$`，返回标题文本；没有则 `null`。
- `titleFromHtml`：匹配 `<h1 class="x-doc-title"[^>]*>([\s\S]*?)</h1>`，取内层文本再 `decodeEntities`。
- `deriveMeta` 的 `title`：**优先 `titleFromMarkdown`，没有则退回 `titleFromHtml`**（设计文档 §4.8 第 2 条；两者在真实产物里一致）。
- `authorInfo`：先在纯文本里找 `原文作者：(.+?)（@(\w+)）`；找到则 `author` = 名字、`authorUrl` = `https://x.com/<handle>`、`translator` = frontmatter 的 `author`、`translatorUrl` = frontmatter 的 `authorUrl`；找不到则 `author` = frontmatter 的 `authorName`、`authorUrl` = frontmatter 的 `authorUrl`、`translator` = `null`。
- `excerptFromHtml`：取 `<section class="container">` 里的块级元素顺序，跳过开头的 `<blockquote>` 和以「原文作者：」开头的 `<p class="p">`，取第一个剩下的 `<p class="p">` 的纯文本；截到 120 字，再回退到最后一个句末标点（`。！？」）—— 若 120 字内没有句末标点，就按原样截断。
- `coverFromHtml`：匹配 `<section class="x-cover"[\s\S]*?<img src="([^"]+)"`，返回 `src`；`src` 是远程 URL 时仍原样返回（Task 7 会拒绝发布远程图，所以这里返回的应是本地化后的相对路径）。

- [ ] **Step 4: 跑测试，确认通过**

Run: `node --test article/tests/*.test.mjs`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add article/tools/lib/meta.mjs article/tests
git commit -m "feat(article): derive slug, date, title, author and excerpt from a source article"
```

---

### Task 3: 裁剪正文（Thread 堆和推销段）

**Files:**
- Create: `article/tools/lib/trim.mjs`
- Create: `article/tests/trim.test.mjs`

**Interfaces:**
- Consumes: `stripTags`（Task 1）
- Produces: `trimArticleHtml(html: string, opts: { promoCut?: string[] }) -> { html: string, removed: string[] }`

**规则（设计文档 §6① 的可执行形式）：**

1. **Thread 整节**：标题文本（剥标签后）等于 `Thread` 的标题元素，连同它之后**所有**内容一起删掉，直到文档内容区结束。内容区结束点 = `</body>` 之前最后一个 `</section>` 的位置（`section.container` 的闭合标签；容器里可能还有嵌套的 `<section>`，所以必须取**最后一个**而不是第一个）。
2. **推销横幅标题**：标题文本（剥标签后）含有 `SUBSTACK`、`SUBSCRIBE`、`READ IT ON`、`推广`、`PROMO`（**忽略大小写**）的标题元素，**只删标题本身**，不动它后面的内容 —— 这些是链接横幅（形如 `<h1 class="h1"><a href="…" title="READ IT ON SUBSTACK">READ IT ON SUBSTACK</a></h1>`），不是章节。
3. **人工标注的段落**：`opts.promoCut` 里的每个标记，删掉所有文本含该标记的 `<p class="p">`（连同元素本身）。
4. `removed` 返回被删内容的简短描述（每项一句，如 `Thread 段`、`标题「READ IT ON SUBSTACK」`、`含「Eden」的段落`），供发布报告打印。

> **命名**：这个函数的选项叫 `promoCut`（JS 惯例），落盘到 `articles.json` 的字段叫 `promo_cut`（JSON 惯例，设计文档 §4.8 用的是这个名字）。两者的映射在 Task 7 的 CLI 里做一次，不要在模块之间传递。

- [ ] **Step 1: 写失败的测试**

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { trimArticleHtml } from "../tools/lib/trim.mjs";

const html = readFileSync(new URL("./fixtures/sample.html", import.meta.url), "utf8");

test("removes the Thread section and everything after it", () => {
  const r = trimArticleHtml(html, {});
  assert.ok(!r.html.includes("Thread"));
  assert.ok(!r.html.includes("这是推文原文的编号内容"));
  assert.ok(r.html.includes("你看看下面这一幕熟不熟悉。"));
});

test("keeps the document structure intact after trimming", () => {
  const r = trimArticleHtml(html, {});
  assert.ok(r.html.trimEnd().endsWith("</html>"));
  assert.ok(r.html.includes("</body>"));
  assert.ok(r.html.includes("<section class=\"container\""));
});

test("removes a promotional banner heading but keeps the section that follows", () => {
  const withBanner = html.replace(
    "<section class=\"container\"",
    "<section class=\"container\"><h1 class=\"h1\" data-heading=\"true\"><a href=\"https://substack.com/@msclz\" title=\"READ IT ON SUBSTACK\">READ IT ON SUBSTACK</a></h1>"
  );
  const r = trimArticleHtml(withBanner, {});
  assert.ok(!r.html.includes("READ IT ON SUBSTACK"));
  assert.ok(r.html.includes("你看看下面这一幕熟不熟悉。"));
});

test("removes paragraphs matching a manual promo marker", () => {
  const withPromo = html.replace(
    "<h2 class=\"h2\" data-heading=\"true\"",
    "<p class=\"p\" style=\"color: #3f3f3f;\">最后顺带提一句，你现在可以在 Eden 上直接售卖数字产品了。</p><h2 class=\"h2\" data-heading=\"true\""
  );
  const r = trimArticleHtml(withPromo, { promoCut: ["Eden"] });
  assert.ok(!r.html.includes("Eden"));
  assert.ok(r.html.includes("你看看下面这一幕熟不熟悉。"));
});

test("reports what it removed", () => {
  const r = trimArticleHtml(html, {});
  assert.ok(r.removed.some((x) => x.includes("Thread")));
});

test("leaves a document with no Thread section alone", () => {
  const en = readFileSync(new URL("./fixtures/english.html", import.meta.url), "utf8");
  const r = trimArticleHtml(en, {});
  assert.equal(r.html, en);
  assert.deepEqual(r.removed, []);
});

test("does not break on a bare angle bracket in the body text", () => {
  const odd = html.replace("<h2 class=\"h2\" data-heading=\"true\"", "<p class=\"p\">当 A < B 时会发生什么</p><h2 class=\"h2\" data-heading=\"true\">Thread</h2>");
  const r = trimArticleHtml(odd, {});
  assert.ok(r.html.includes("当 A < B 时会发生什么"));
  assert.ok(!r.html.includes("Thread"));
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `node --test article/tests/*.test.mjs`
Expected: FAIL，`Cannot find module '.../trim.mjs'`

- [ ] **Step 3: 实现 `trim.mjs`**

要点：

- 标题正则：`/<h([1-6])\b([^>]*)>([\s\S]*?)<\/h\1>/g`，逐个取出：层级、属性、内层 HTML（**内层是第 3 组**）。
- 段落正则：`/<p class="p"[^>]*>([\s\S]*?)<\/p>/g` —— **内层是第 1 组**；漏了这个组，`stripTags(m[1])` 会拿到 undefined，推销段一条也删不掉。标题文本 = `decodeEntities(stripTags(inner))`。
- 「删 Thread 段」：找到文本等于 `Thread` 的标题的起始下标 `start`；内容区结束点 = `html.lastIndexOf("</section>", html.indexOf("</body>"))`；删除 `html.slice(start, contentEnd)`。
- 「删横幅标题」：文本命中推销关键词的标题，删除该元素的**整段匹配**（从 `<h1` 到对应的 `</h1>`）。
- 「删人工标注段落」：段落正则 `/<p\b[^>]*class="p"[^>]*>[\s\S]*?<\/p>/g`，文本含标记的整段删除。
- 三类规则**各自独立计算删除区间，最后合并区间再一次性删除**（否则先删 Thread 会让后面规则的偏移失效）。做法：先收集所有要删的 `[start, end)` 区间，按 start 排序、合并重叠，再从后往前删。

- [ ] **Step 4: 跑测试，确认通过**

Run: `node --test article/tests/*.test.mjs`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add article/tools/lib/trim.mjs article/tests/trim.test.mjs
git commit -m "feat(article): drop the tweet dump and promotional sections before publishing"
```

---

### Task 4: 换肤（颜色字面量 → 潮汐 token）

**Files:**
- Create: `article/tools/lib/reskin.mjs`
- Create: `article/tests/reskin.test.mjs`

**Interfaces:**
- Consumes: 无
- Produces: `reskin(html: string) -> { html: string, unknown: string[] }`

**替换表（照抄设计文档 §4.3，15 行，一字不改）：**

| 字面量 | 替换成 |
|---|---|
| `color: #3f3f3f` | `color: var(--text-primary)` |
| `color: #777` | `color: var(--text-tertiary)` |
| `color: #576b95` | `color: var(--accent)` |
| `color: #d14` | `color: var(--code-ink)` |
| `color: #fff` | `color: var(--on-accent)` |
| `color: #0F4C81` | `color: var(--accent)` |
| `background: #ffffff` | `background: var(--bg-primary)` |
| `background: #f7f7f7` | `background: var(--bg-secondary)` |
| `background: #0F4C81` | `background: var(--accent)` |
| `background: rgba(27, 31, 35, 0.05)` | `background: var(--bg-secondary)` |
| `background: rgba(0, 0, 0, 0.05)` | `background: var(--bg-secondary)` |
| `border-left: 4px solid #0F4C81` | `border-left: 4px solid var(--accent)` |
| `border-left: 3px solid #0F4C81` | `border-left: 3px solid var(--accent)` |
| `border-bottom: 2px solid #0F4C81` | `border-bottom: 2px solid var(--accent)` |
| `border: 1px solid #dfdfdf` | `border: 1px solid var(--border)` |

另外两条**限定在元素内**的替换（不能全局替换）：

- `<body ... style="...">` 里的 `max-width: 860px` → `max-width: 720px`
- `<section class="container" ... style="...">` 里的 `font-size: 16px` → `font-size: 17px`（容器的 16px 会盖掉 body 的 17px；只改 container 这一处，不要全局改 `font-size: 16px` —— 有文章在别处也用 16px）

`unknown` = 替换完成后，HTML 里**仍然存在**的 `#rrggbb` / `#rgb` / `rgba(...)` 字面量（排除我们自己写进 `tide-theme.css` 的那些 —— CSS 不在本函数里，所以这里只需扫 HTML 本身）。这会把技能换主题后出现的新颜色暴露出来。

- [ ] **Step 1: 写失败的测试**

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { reskin } from "../tools/lib/reskin.mjs";

const html = readFileSync(new URL("./fixtures/sample.html", import.meta.url), "utf8");

test("rewrites the body text colour to a tide token", () => {
  const r = reskin(html);
  assert.ok(r.html.includes("color: var(--text-primary)"));
  assert.ok(!r.html.includes("#3f3f3f"));
});

test("keeps the accent background and its text as a pair", () => {
  const r = reskin(html);
  assert.ok(r.html.includes("background: var(--accent)"));
  assert.ok(r.html.includes("color: var(--on-accent)"));
});

test("narrows the body to 720px", () => {
  const r = reskin(html);
  assert.ok(r.html.includes("max-width: 720px"));
  assert.ok(!r.html.includes("max-width: 860px"));
});

test("raises the container's body size to 17px", () => {
  const r = reskin(html);
  assert.ok(/<section class="container"[^>]*style="[^"]*font-size: 17px/.test(r.html));
});

test("reports colour literals it does not know", () => {
  const r = reskin(html.replace("</section>", "<p class=\"p\" style=\"color: #123456;\">x</p></section>"));
  assert.ok(r.unknown.includes("#123456"), JSON.stringify(r.unknown));
});

test("finds nothing unknown in a clean article", () => {
  const r = reskin(html);
  assert.deepEqual(r.unknown, []);
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `node --test article/tests/*.test.mjs`
Expected: FAIL，`Cannot find module '.../reskin.mjs'`

- [ ] **Step 3: 实现 `reskin.mjs`**

要点：

- 替换表是**有序数组**，每项 `{ from, to }`，按顺序做 `html.split(from).join(to)`。顺序有意义：`color: #fff` 必须排在 `color: #ffffff` 之前 —— 表里没有 `#ffffff` 作为 color 的项，所以实际不冲突，但仍然按表序执行。
- `max-width` 与 `font-size` 的两条限定替换：先取出 `<body ...>` 和 `<section class="container" ...>` 的整个标签，改它 `style` 属性里的值，再把标签放回去。
- 收集 `unknown`：替换后用 `/#[0-9a-fA-F]{3,8}\b/g` 和 `/rgba?\([^)]*\)/g` 扫一遍 HTML，取命中集合；`#fff` 这种三位色要注意 `\b` 边界。

- [ ] **Step 4: 跑测试，确认通过**

Run: `node --test article/tests/*.test.mjs`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add article/tools/lib/reskin.mjs article/tests/reskin.test.mjs
git commit -m "feat(article): reskin the generated html to the tide palette"
```

---

### Task 5: 主题 CSS + 文章页组装

**Files:**
- Create: `article/assets/tide-theme.css`
- Create: `article/tools/lib/render.mjs`
- Create: `article/tests/render.test.mjs`
- Create: `article/tests/theme.test.mjs`

**Interfaces:**
- Consumes: `Meta`（Task 2）、`escapeHtml`（Task 1）
- Produces: `renderArticlePage({ html: string, meta: Meta }) -> string`

**`article/assets/tide-theme.css` 的内容**（手写，一个文件，文章页和列表页共用）：

```css
/* 潮汐文章区主题 —— token 名字与主站 index.html 完全一致 */
:root {
  --bg-primary: #0f0e0d;
  --bg-secondary: #1a1816;
  --bg-tertiary: #242220;
  --text-primary: #e8e2d8;
  --text-secondary: #9a9288;
  --text-tertiary: #5a5650;
  --accent: #d4a055;
  --accent-dim: rgba(212, 160, 85, 0.12);
  --border: #2a2724;
  --border-light: #383530;
  --code-ink: #e08a5d;
  --on-accent: #0f0e0d;
  --font-display: 'Cormorant Garamond', Georgia, serif;
  --font-mono: 'Courier Prime', 'Courier New', monospace;
  --font-size-base: 1;
}
[data-theme="light"] {
  --bg-primary: #f5f0e8;
  --bg-secondary: #ebe5db;
  --bg-tertiary: #e0d9cc;
  --text-primary: #1e1a16;
  --text-secondary: #5c5650;
  --text-tertiary: #9a9590;
  --accent: #9b6238;
  --accent-dim: rgba(155, 98, 56, 0.1);
  --border: #d4cdc2;
  --border-light: #e0d9cc;
  --code-ink: #a83a2c;
  --on-accent: #f5f0e8;
}
[data-font-size="large"] { --font-size-base: 1.15; }
[data-font-size="xlarge"] { --font-size-base: 1.3; }
```

再加文章区自己的规则：`.tide-topbar`（顶部条）、`code, pre, pre code { font-family: var(--font-mono) !important; }`、`.tide-topbar` 的 hover 颜色用 `var(--accent)`、以及给 `body` 的 `font-size: calc(17px * var(--font-size-base, 1))`（配合 `localStorage.fontSize`）。

**`renderArticlePage` 做的事**：

1. 在 `</head>` 前插入：`<title>`、`<meta name="description">`、`<link rel="canonical" href="{meta.url}">`、`og:title` `og:description` `og:type=article` `og:url` `og:image`、`twitter:card=summary_large_image`、`<link rel="stylesheet" href="/article/assets/tide-theme.css">`、Google Fonts 链接（Cormorant Garamond + Courier Prime）、`application/ld+json` 的 Article。
2. 在 `<body ...>` 标签之后插入顶部条 `<nav class="tide-topbar">…</nav>`（`← 潮汐 · Tides` / `文章` / 主题按钮）。
2b. 在 `</body>` 之前插入文末出处 `<footer class="tide-article-footer">`：原文作者、转译者、X 原帖、日期、阅读时长。
2c. **替换**源文档自带的 `<title>`、`<meta name="description">`、`<meta name="author">` —— /xbook 的产物本来就有这三个，叠加会让浏览器用错的那一个。
2d. 给 `<html>` 补 `lang="zh-CN"`（源文档没有）。
3. 在 `</head>` 前插入主题脚本（内联，**必须在正文渲染前执行**）：读 `localStorage.theme`（默认 `dark`）设置 `<html data-theme>`，读 `localStorage.fontSize` 设置 `<html data-font-size>`，定义全局 `tideToggleTheme()` 切换并写回**同一个 key**；按钮文案在 `DOMContentLoaded` 时按当前主题设置。
4. 所有插入的文本都要 HTML 转义（标题、摘要、作者名都可能是用户内容）。

- [ ] **Step 1: 写失败的测试**

`article/tests/render.test.mjs`：

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderArticlePage } from "../tools/lib/render.mjs";

const meta = {
  slug: "chrishkai-21280197",
  title: "如何变得自律到令人发指",
  url: "https://blog.hao123456.cn/article/chrishkai-21280197/",
  author: "Dan Koe",
  authorUrl: "https://x.com/thedankoe",
  translator: "Chris (@ChrisHKAI)",
  translatorUrl: "https://x.com/ChrisHKAI",
  source: "X",
  sourceUrl: "https://x.com/ChrisHKAI/status/2128019785435000973",
  published: "2026-12-02T14:53:48+08:00",
  excerpt: "你看看下面这一幕熟不熟悉。",
  readingMinutes: 7,
  cover: "imgs/img-0.jpg",
  promo_cut: [],
};

const base = "<!doctype html><html><head><title>x</title></head><body><div id=\"output\"><p>正文</p></div></body></html>";

test("sets the canonical url to the blog subdomain", () => {
  const h = renderArticlePage({ html: base, meta });
  assert.ok(h.includes('<link rel="canonical" href="https://blog.hao123456.cn/article/chrishkai-21280197/">'));
});

test("writes the description and og tags into the head", () => {
  const h = renderArticlePage({ html: base, meta });
  assert.ok(h.includes('<meta name="description" content="你看看下面这一幕熟不熟悉。">'));
  assert.ok(h.includes('<meta property="og:url" content="https://blog.hao123456.cn/article/chrishkai-21280197/">'));
  assert.ok(h.includes('<meta property="og:image" content="https://blog.hao123456.cn/article/chrishkai-21280197/imgs/img-0.jpg">'));
});

test("emits an Article json-ld block", () => {
  const h = renderArticlePage({ html: base, meta });
  const m = h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(m, "no json-ld block");
  const ld = JSON.parse(m[1]);
  assert.equal(ld["@type"], "Article");
  assert.equal(ld.headline, meta.title);
  assert.equal(ld.author.name, "Dan Koe");
  assert.equal(ld.datePublished, meta.published);
  assert.equal(ld.mainEntityOfPage, meta.url);
});

test("omits the image when the article has no cover", () => {
  const h = renderArticlePage({ html: base, meta: { ...meta, cover: null } });
  assert.ok(!h.includes("og:image"));
});

test("adds the top bar with the section link and the theme toggle", () => {
  const h = renderArticlePage({ html: base, meta });
  assert.ok(h.includes('<a href="/article/"'), h.slice(0, 400));
  assert.ok(h.includes("tideToggleTheme"));
});

test("links the shared theme stylesheet", () => {
  const h = renderArticlePage({ html: base, meta });
  assert.ok(h.includes('<link rel="stylesheet" href="/article/assets/tide-theme.css">'));
});

test("inlines the theme script inside the head so it runs before the body renders", () => {
  const h = renderArticlePage({ html: base, meta });
  assert.ok(h.indexOf("localStorage.getItem('theme')") < h.indexOf("</head>"));
});

test("escapes a title that contains markup characters", () => {
  const h = renderArticlePage({ html: base, meta: { ...meta, title: "A & B <c> \"d\"" } });
  assert.ok(!h.includes('<title>A & B <c> "d"</title>'));
  assert.ok(h.includes("A &amp; B &lt;c&gt;"));
});
```

`article/tests/theme.test.mjs`：

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../assets/tide-theme.css", import.meta.url), "utf8");

test("defines the tide tokens for both themes", () => {
  assert.ok(css.includes("--bg-primary: #0f0e0d"));
  assert.ok(css.includes("--text-primary: #e8e2d8"));
  assert.ok(css.includes("--accent: #d4a055"));
  const light = css.slice(css.indexOf('[data-theme="light"]'));
  assert.ok(light.includes("--bg-primary: #f5f0e8"));
  assert.ok(light.includes("--accent: #9b6238"));
});

test("gives code blocks the tide monospace font", () => {
  assert.ok(css.includes("var(--font-mono)"));
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `node --test article/tests/*.test.mjs`
Expected: FAIL，`Cannot find module '.../render.mjs'` 和找不到 `tide-theme.css`

- [ ] **Step 3: 实现 `render.mjs` 并写好 `tide-theme.css`**

- [ ] **Step 4: 跑测试，确认通过**

Run: `node --test article/tests/*.test.mjs`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add article/assets/tide-theme.css article/tools/lib/render.mjs article/tests/render.test.mjs article/tests/theme.test.mjs
git commit -m "feat(article): render the article page with tide theme, top bar and seo metadata"
```

---

### Task 6: 清单 + 列表页 + RSS + sitemap

**Files:**
- Create: `article/tools/lib/manifest.mjs`
- Create: `article/tools/lib/list.mjs`
- Create: `article/tools/templates/list.html`
- Create: `article/tests/manifest.test.mjs`
- Create: `article/tests/list.test.mjs`

**Interfaces:**
- Consumes: `Meta`（Task 2）、`escapeHtml`（Task 1）
- Produces:
  - `mergeManifest(existing: Manifest | null, entry: Meta) -> Manifest`
  - `renderListPage(articles: Meta[]) -> string`
  - `renderFeed(articles: Meta[]) -> string`
  - `renderSitemap(articles: Meta[]) -> string`

`Manifest` 形状：`{ "articles": Meta[] }`，按 `published` 降序排列。

**`mergeManifest` 的两条规则：**

- 同 slug 的条目被**新条目覆盖**；但如果**新条目的 `promo_cut` 是空数组**，而旧条目有标注，就**沿用旧的标注**（人工标注不能因为重新发布而丢失）。新条目带标注时用新条目的。
- 新 slug 追加；结果按 `published` 降序。

**`renderListPage`** 读 `article/tools/templates/list.html` 模板，把 `{{ITEMS}}` 换成每篇文章的 `<li>`，把 `{{THEME_SCRIPT}}` 换成主题脚本。列表每项包含：标题（链到文章页）、作者（原文作者 + 转译者，各带链接）、日期（北京时间 `2026-12-02`）、阅读时长（`7 分钟`）、摘要。**列表内容静态内联进 HTML**，不运行时 fetch。

**`renderFeed`** 输出 RSS 2.0：`<atom:link rel="self" href="https://blog.hao123456.cn/article/feed.xml">`，每个 `<item>` 含 `<title>` `<link>`（绝对 canonical URL）`<guid isPermaLink="true">`（同 link）`<description>`（摘要，转义）`<pubDate>`（RFC 822，`Wed, 02 Dec 2026 14:53:48 +0800`）。

**`renderSitemap`** 输出 `<urlset>`，每个 `<url>` 含 `<loc>`（绝对 canonical URL）`<lastmod>`（`2026-12-02`）`<changefreq>monthly</changefreq><priority>0.7</priority>`。

- [ ] **Step 1: 写失败的测试**

`article/tests/manifest.test.mjs`：

```js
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
```

`article/tests/list.test.mjs`：

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderListPage, renderFeed, renderSitemap } from "../tools/lib/list.mjs";

const a = { slug: "chrishkai-21280197", title: "如何变得自律", url: "https://blog.hao123456.cn/article/chrishkai-21280197/", published: "2026-12-02T14:53:48+08:00", excerpt: "你看看下面这一幕熟不熟悉。", readingMinutes: 7, cover: "imgs/img-0.jpg", author: "Dan Koe", authorUrl: "https://x.com/thedankoe", translator: "Chris (@ChrisHKAI)", translatorUrl: "https://x.com/ChrisHKAI", source: "X", sourceUrl: "u", promo_cut: [] };
const b = { ...a, slug: "old-11111111", title: "旧文章", url: "https://blog.hao123456.cn/article/old-11111111/", published: "2026-05-08T17:56:00+08:00" };

test("lists every title in the static html", () => {
  const h = renderListPage([a, b]);
  assert.ok(h.includes("如何变得自律"));
  assert.ok(h.includes("旧文章"));
  assert.ok(h.includes(a.url));
});

test("lists newest first", () => {
  const h = renderListPage([a, b]);
  assert.ok(h.indexOf("如何变得自律") < h.indexOf("旧文章"));
});

test("shows the author, the translator, the date and the reading time", () => {
  const h = renderListPage([a]);
  assert.ok(h.includes("Dan Koe"));
  assert.ok(h.includes("Chris (@ChrisHKAI)"));
  assert.ok(h.includes("2026-12-02"));
  assert.ok(h.includes("7 分钟"));
});

test("writes an rss item per article with a +0800 pubDate", () => {
  const x = renderFeed([a]);
  assert.ok(x.includes("<pubDate>Wed, 02 Dec 2026 14:53:48 +0800</pubDate>"));
  assert.ok(x.includes(a.url));
  assert.ok(x.includes('<atom:link rel="self" href="https://blog.hao123456.cn/article/feed.xml"'));
});

test("lists every article url in the sitemap", () => {
  const s = renderSitemap([a, b]);
  assert.ok(s.includes(`<loc>${a.url}</loc>`));
  assert.ok(s.includes(`<loc>${b.url}</loc>`));
});

test("escapes a title that contains markup characters in the list and the feed", () => {
  const tricky = { ...a, title: "A & B <c> \"d\"" };
  for (const out of [renderListPage([tricky]), renderFeed([tricky])]) {
    assert.ok(out.includes("A &amp; B &lt;c&gt; &quot;d&quot;"), out.slice(0, 300));
    assert.ok(!out.includes("<c>"));
  }
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `node --test article/tests/*.test.mjs`
Expected: FAIL，`Cannot find module '.../manifest.mjs'`

- [ ] **Step 3: 实现 `manifest.mjs`、`list.mjs` 和 `templates/list.html`**

列表页模板照抄潮汐的观感：`body` 用 `var(--bg-primary)` / `var(--text-primary)`，容器最大宽度 680px，标题用 `var(--font-display)`，每条之间用 `var(--border)` 分隔，hover 用 `var(--accent)`。顶部有一个 `← 潮汐 · Tides` 的回站链接。

- [ ] **Step 4: 跑测试，确认通过**

Run: `node --test article/tests/*.test.mjs`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add article/tools/lib/manifest.mjs article/tools/lib/list.mjs article/tools/templates/list.html article/tests/manifest.test.mjs article/tests/list.test.mjs
git commit -m "feat(article): build the section index, rss feed and sitemap from the manifest"
```

---

### Task 7: 发布 CLI

**Files:**
- Create: `article/tools/publish.mjs`
- Create: `article/tests/publish.test.mjs`
- Create: `article/tests/fixtures/source/chrishkai/2128019785435000973/`（一个最小的源目录：内含 `dan-koe.md`、`dan-koe.html`、`imgs/img-0.jpg`）

> fixture 必须保留 **`<handle>/<id>` 两层目录** —— `slugFromDir` 取路径最后两段，缺了 handle 这一层，slug 就成了 `source-21280197`，测试里断言的 `chrishkai-21280197` 就不成立。

**Interfaces:**
- Consumes: Task 2 / 3 / 4 / 5 / 6 的全部模块
- Produces: CLI

```
node article/tools/publish.mjs <source-dir>          # 发布一篇
node article/tools/publish.mjs --all [<root-dir>]    # 发布 root 下全部 <handle>/<id> 目录
```

`<source-dir>` 是一个 `/xbook` 的输出目录，例如 `~/Documents/x-to-markdown/chrishkai/2128019785435000973`。
`--all` 的 `<root-dir>` 省略时默认 `~/Documents/x-to-markdown`；扫描 `<root>/<handle>/<id>/` 三层，找到含 `.html` 的目录就发布一篇。

**CLI 的行为（按顺序）：**

1. 在 `<source-dir>` 里找**唯一一个** `.html`；找不到 → 打印「先跑 /xbook 生成 HTML」并以退出码 1 结束。找不到 `.md` 同理。
2. 读 `.md` 拿到 frontmatter，读 `.html` 拿到正文。
3. `deriveMeta` 得出元数据；`slug` 作为输出目录名。**如果 `meta.cover` 指向的文件在源目录里不存在（源目录没有 `imgs/`），把 `cover` 置为 `null`** —— 否则 og:image 会指向一个 404。
4. 从 `article/articles.json` 读旧清单，合并新条目（`mergeManifest`）。
5. `trimArticleHtml(html, { promoCut: 旧条目?.promo_cut ?? [] })` → 裁剪。
6. `reskin(裁剪后的 html)` → 换肤；**若 `unknown` 非空，打印警告**（不阻断，但要显眼）。
7. `renderArticlePage` → 文章页。
8. 写 `article/<slug>/index.html`，拷 `imgs/` → `article/<slug>/imgs/`。
9. 若文章里还剩远程图片（`src="http..."`）→ **报错并以退出码 1 结束**，提示重跑 `/xbook`。
10. 用合并后的清单重新生成 `article/index.html`、`article/feed.xml`、`article/sitemap.xml`、`article/articles.json`。
11. 打印报告：slug、发布路径、删掉了哪些推销内容、有没有未识别的颜色、阅读时长、字数。

**CLI 的位置约定**：输出根固定为**仓库根**下的 `article/`（用 `new URL("../../", import.meta.url)` 从 `article/tools/publish.mjs` 反推仓库根），所以在仓库里任何位置调用都写到同一个地方。

- [ ] **Step 1: 写失败的测试**

```js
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
```

（测试里用一个临时目录作为输出根，通过 `TIDE_ARTICLE_ROOT` 环境变量覆盖默认的仓库内 `article/` —— **这是给测试用的开关，生产默认值是仓库内的 `article/`**。）

```js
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
  const src = mkdtempSync(join(tmpdir(), "tide-"));
  cpSync(fixture, src, { recursive: true });
  const htmlPath = join(src, "dan-koe.html");
  const html = readFileSync(htmlPath, "utf8").replace("imgs/img-0.jpg", "https://pbs.twimg.com/media/X.jpg");
  writeFileSync(htmlPath, html);
  const r = publish(src, out);
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("pbs.twimg.com"));
});

test("publishes an article that has no images directory", () => {
  const out = tmpRepo();
  const src = mkdtempSync(join(tmpdir(), "tide-"));
  cpSync(fixture, src, { recursive: true });
  rmSync(join(src, "imgs"), { recursive: true, force: true });
  const r = publish(src, out);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(out, "chrishkai-21280197/index.html")));
  assert.ok(!readFileSync(join(out, "chrishkai-21280197/index.html"), "utf8").includes("og:image"));
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `node --test article/tests/*.test.mjs`
Expected: FAIL，`Cannot find module '.../publish.mjs'`

- [ ] **Step 3: 实现 `publish.mjs`**

- [ ] **Step 4: 跑测试，确认通过**

Run: `node --test article/tests/*.test.mjs`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add article/tools/publish.mjs article/tests/publish.test.mjs article/tests/fixtures
git commit -m "feat(article): add the publish command that stages one article into the section"
```

---

### Task 8: 潮汐首页接入

**Files:**
- Modify: `index.html`（仓库根，主站外壳）
- Create: `article/tests/homepage.test.mjs`

**Interfaces:**
- Consumes: 无
- Produces: 无（只是主站多一个入口）

**改动只有两处：**

1. 在 `<style>` 块里加 `.site-nav` 的规则（照抄设计文档 §4.6 的三条 CSS，一字不改）。
2. 把三处**字节完全相同**的 `.site-header` 片段做一次全局替换，替换后的片段在 `</p>`（tagline）之后插入：

```html
<nav class="site-nav"><a href="/article/">文章</a><a href="/article/feed.xml">RSS</a></nav>
```

替换的源串（必须精确匹配，三处一字不差）：

```
<p class="site-tagline">Stories &amp; Ideas · 故事与思想</p></div>
```

替换次数必须**正好是 3**（三处渲染头部：有帖子 / 空 / 报错）。少于 3 说明页面结构变了，要停下来问；多于 3 说明有别的地方也匹配了。

**同时在 `<head>` 里加一行：**

```html
<link rel="alternate" type="application/rss+xml" title="潮汐 · 文章" href="/article/feed.xml">
```

- [ ] **Step 1: 写失败的测试**

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");

test("adds the article section link to the site header", () => {
  assert.ok(html.includes('<nav class="site-nav"><a href="/article/">文章</a><a href="/article/feed.xml">RSS</a></nav>'));
});

test("adds the link in all three header render sites", () => {
  const n = html.split('<nav class="site-nav">').length - 1;
  assert.equal(n, 3);
});

test("keeps the site title and tagline intact", () => {
  assert.ok(html.includes("潮汐 <span>·</span> Tides"));
  assert.ok(html.includes("Stories &amp; Ideas · 故事与思想"));
});

test("still reads the sync token from localStorage", () => {
  assert.ok(html.includes("localStorage.getItem('syncToken')"));
});

test("still reads the theme from localStorage", () => {
  assert.ok(html.includes("localStorage.getItem('theme')"));
});
```

> 「still reads the sync token from localStorage」这条不是形式主义：`deploy-server.yml` 有一个 CI 闸门，用正则检查 `index.html` 里**没有**硬编码的 sync token fallback、**有** `localStorage.getItem('syncToken')`。改首页时把这个搞坏了，部署会被 CI 拦下，但本地测试先发现更省事。

- [ ] **Step 2: 跑测试，确认失败**

Run: `node --test article/tests/*.test.mjs`
Expected: FAIL，`assert.ok(html.includes('<nav class="site-nav">...'))` 不成立

- [ ] **Step 3: 改 `index.html`**

用脚本做替换（不要手敲三处）：

```bash
node -e '
const fs = require("fs");
const p = "index.html";
let s = fs.readFileSync(p, "utf8");
const from = `<p class="site-tagline">Stories &amp; Ideas · 故事与思想</p></div>`;
const to = `<p class="site-tagline">Stories &amp; Ideas · 故事与思想</p><nav class="site-nav"><a href="/article/">文章</a><a href="/article/feed.xml">RSS</a></nav></div>`;
const n = s.split(from).length - 1;
if (n !== 3) { console.error("expected 3 header sites, found " + n); process.exit(1); }
s = s.split(from).join(to);
s = s.replace("</head>", `<link rel="alternate" type="application/rss+xml" title="潮汐 · 文章" href="/article/feed.xml"></head>`);
const css = `\n.site-nav { margin-top: 18px; display: flex; gap: 20px; font-family: var(--font-mono); font-size: 10px; letter-spacing: 0.2em; text-transform: uppercase; }\n.site-nav a { color: var(--text-tertiary); transition: color var(--transition-fast); }\n.site-nav a:hover { color: var(--accent); }\n`;
s = s.replace("    .site-header {", css + "    .site-header {");
fs.writeFileSync(p, s);
console.log("patched");
'
```

- [ ] **Step 4: 跑测试，确认通过**

Run: `node --test article/tests/*.test.mjs`
Expected: PASS，全部 5 条通过

**手动确认**（本地起个静态服务器看一眼）：

```bash
python3 -m http.server 8899 &
```

打开 `http://localhost:8899/` —— 标题下方出现「文章 RSS」一行，样式与旁边的 `.site-meta` 一致（等宽、小字、宽字距）。**检查完记得关掉这个服务器进程。**

- [ ] **Step 5: 提交**

```bash
git add index.html article/tests/homepage.test.mjs
git commit -m "feat(article): link the new section from the tide home page"
```

---

### Task 9: CI 部署工作流

**Files:**
- Create: `.github/workflows/deploy-article.yml`
- Create: `article/tests/workflow.test.mjs`

**Interfaces:**
- Consumes: 无
- Produces: 无

**工作流内容（照抄 `deploy-server.yml` 的骨架）：**

```yaml
name: Deploy Article

on:
  push:
    branches: [main]
    paths:
      - 'article/**'
      - '.github/workflows/deploy-article.yml'
  workflow_dispatch:

# Never race two deploys onto the same directory
concurrency:
  group: tide-deploy-article
  cancel-in-progress: false

jobs:
  deploy:
    name: Build check and deploy the article section to VPS
    runs-on: ubuntu-latest
    environment: tideenv
    permissions:
      contents: read

    env:
      VPS_HOST: ${{ vars.VPS_HOST }}
      VPS_USER: ${{ vars.VPS_USER }}
      VPS_DEPLOY_PATH: ${{ vars.VPS_DEPLOY_PATH }}
      DEPLOY_SSH_KEY: ${{ secrets.DEPLOY_SSH_KEY }}
      SSH_KNOWN_HOSTS: ${{ secrets.SSH_KNOWN_HOSTS }}

    steps:
      - name: Checkout
        uses: actions/checkout@v4

      - name: Setup Node
        uses: actions/setup-node@v4
        with:
          node-version: '20'

      - name: Run tests
        run: node --test article/tests/*.test.mjs

      - name: Prepare SSH
        run: |
          mkdir -p ~/.ssh
          printf '%s\n' "$DEPLOY_SSH_KEY" > ~/.ssh/deploy_key
          chmod 600 ~/.ssh/deploy_key
          printf '%s\n' "$SSH_KNOWN_HOSTS" > ~/.ssh/known_hosts
          chmod 644 ~/.ssh/known_hosts

      # article/ only. index.html belongs to deploy-server.yml -- two
      # workflows writing the same path would be a race with no winner.
      - name: Deploy the article section
        run: |
          RSYNC_RSH="ssh -i ~/.ssh/deploy_key -o StrictHostKeyChecking=yes -o UserKnownHostsFile=~/.ssh/known_hosts"
          ssh -i ~/.ssh/deploy_key -o StrictHostKeyChecking=yes -o UserKnownHostsFile=~/.ssh/known_hosts \
            "$VPS_USER@$VPS_HOST" "mkdir -p $VPS_DEPLOY_PATH/article"
          rsync -az --checksum --delete -e "$RSYNC_RSH" \
            article/ "$VPS_USER@$VPS_HOST:$VPS_DEPLOY_PATH/article/"
```

**注意：`--delete` 是对的** —— 从仓库里删掉一篇文章，线上也会消失。但它意味着**仓库里的 `article/` 必须是线上想要的完整状态**，所以 Task 10 必须把 5 篇全部提交，不能只提交一部分。

- [ ] **Step 1: 写失败的测试**

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const yml = readFileSync(new URL("../../.github/workflows/deploy-article.yml", import.meta.url), "utf8");

test("ships only the article directory", () => {
  assert.ok(yml.includes('article/ "$VPS_USER@$VPS_HOST:$VPS_DEPLOY_PATH/article/"'));
  assert.ok(!yml.includes("index.html"));
});

test("reuses the existing secrets and environment variables", () => {
  for (const k of ["DEPLOY_SSH_KEY", "SSH_KNOWN_HOSTS", "VPS_HOST", "VPS_USER", "VPS_DEPLOY_PATH"]) {
    assert.ok(yml.includes(k), k);
  }
  assert.ok(yml.includes("environment: tideenv"));
});

test("has its own concurrency group so it cannot race the server deploy", () => {
  assert.ok(yml.includes("group: tide-deploy-article"));
});

test("runs the tests before deploying", () => {
  assert.ok(yml.indexOf("node --test article/tests/*.test.mjs") < yml.indexOf("rsync"));
});
```

- [ ] **Step 2: 跑测试，确认失败**

Run: `node --test article/tests/*.test.mjs`
Expected: FAIL，找不到 `deploy-article.yml`

- [ ] **Step 3: 写工作流文件**

- [ ] **Step 4: 跑测试，确认通过**

Run: `node --test article/tests/*.test.mjs`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add .github/workflows/deploy-article.yml article/tests/workflow.test.mjs
git commit -m "ci(article): deploy the article section to the vps"
```

---

### Task 10: 补发 5 篇并提交

**Files:**
- Create（生成物）: `article/<slug>/index.html`、`article/<slug>/imgs/`、`article/index.html`、`article/feed.xml`、`article/sitemap.xml`、`article/articles.json`

**Interfaces:**
- Consumes: Task 7 的 CLI
- Produces: 线上可见的 5 篇文章

**步骤：**

- [ ] **Step 1: 先把 `trq212` 那篇的产物重做一遍**

那篇的 `imgs/` 里有重复文件（`img-1.jpg` 和 `img-1.png` 并存），而且还有一个没被本地化的 `pbs.twimg.com` 外链。重新跑一次：

```bash
cd ~/Documents && bun /Users/java/.claude/skills/baoyu-danger-x-to-markdown/scripts/main.ts https://x.com/trq212/status/2052809885763747935
bun /Users/java/x-koodo-book.mjs "<新生成的 .md 路径>" --font charter
```

- [ ] **Step 2: 一次性发布全部 5 篇**

```bash
cd ~/tide-xarticles
node article/tools/publish.mjs --all ~/Documents/x-to-markdown
```

预期输出：5 篇的 slug、发布路径、每篇删掉的推销内容、每篇的阅读时长。

- [ ] **Step 3: 核对结果**

```bash
ls article/
cat article/articles.json | head -40
grep -c '<item>' article/feed.xml
grep -c '<url>' article/sitemap.xml
```

Expected: `article/` 下有 5 个 slug 目录 + 4 个共享文件；`articles.json` 有 5 条；feed 有 5 个 `<item>`；sitemap 有 5 个 `<url>`。

**再逐篇确认没有远程图片残留：**

```bash
grep -rn 'src="http' article/*/index.html
```

Expected: 无输出（有输出就说明那篇的产物不干净，重跑 `/xbook`）。

- [ ] **Step 4: 本地预览**

```bash
python3 -m http.server 8899 &
```

依次打开：
- `http://localhost:8899/article/` —— 列表页，5 篇，深色
- `http://localhost:8899/article/chrishkai-21280197/` —— 文章页，深色，顶部条可点，主题切换按钮能切浅色
- `http://localhost:8899/` —— 潮汐首页，标题下方有「文章 RSS」

**检查完关掉服务器进程。**

- [ ] **Step 5: 提交**

```bash
git add article/
git commit -m "feat(article): publish the first five x articles"
```

- [ ] **Step 6: 告诉用户下一步**

**推 `main` = 直接部署到生产。** 在用户明确同意之前不要推。推的时候用：

```bash
git push github feat/x-articles:main
```

（`github` 远端的 `main` 就是线上在部署的分支；`origin` 指向同一个仓库但 `origin/main` 是旧状态，所以要用 `github` 远端。）

---

## 完成后还剩什么（不在本计划内）

- **Search Console**：提交 `https://blog.hao123456.cn/article/sitemap.xml`。`robots.txt` 被 Cloudflare 托管，`Sitemap:` 行加不进去。
- **`/xbook` 联动**：给 `~/.claude/commands/xbook.md` 加 `--publish` 开关，跑完自动调 `publish.mjs`。这要改 agent 配置，需要用户单独授权。
- **canonical 的另一半**：`hao123456.cn/article/…` 也能访问（同一个 web root）。文章页的 canonical 已经指向 blog 子域，SEO 上够；但如果要彻底消除重复，可以让主域 301 到 blog 子域 —— 那要改 nginx（归 `deploy-server.yml` 管）。
- **旧分支**：`feat/articles-section`（那套取消的中英配对方案）原样留着，删除不可逆，需要用户单独确认。
