# 文章区左栏增强实现计划（自动目录 + 按作者分组）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 每篇发布页左侧加自动生成的目录栏（从正文 h1–h3 抽取，锚点高亮），列表页按作者分组、文章页侧栏链回分组锚点；窄屏目录折叠为正文上方的 `<details>`。

**Architecture:** 纯静态、发布期生成。新模块 `toc.mjs` 从裁剪+换肤后的 HTML 抽取标题并注入锚点 id；`renderArticlePage` 渲染左栏（目录 + 「其他文章」作者 chip），15 行内联 IntersectionObserver 滚动高亮；`list.mjs` 把条目按作者分组。无构建步骤、无 JS 框架。

**Tech Stack:** Node 20（无依赖，`node --test`）、纯字符串正则处理 HTML（与 `trim.mjs`/`reskin.mjs` 同一手法）、CSS 追加进现成 `tide-theme.css`。

**Spec:** `docs/superpowers/specs/2026-12-04-article-sidebar-design.md`

## Global Constraints

- 产物即源码：`article/` 下全部 HTML 由 `publish.mjs` 生成，手工编辑会被覆盖；改完必须 `--all` 全量重发。
- 安全不变：正文仍过 allowlist + `safeUrl`；左栏是我们自己的 HTML，同样要能过 `dangerousIn(…)` 检查（expected []）。
- 无新 npm 依赖；无外部脚本；左栏内联 JS ≤ 15 行，与 `THEME_SCRIPT` 同款内联手法。
- 字体一致：左栏沿用 Cormorant Garamond + Courier Prime mono kicker。
- 测试命令（在仓库根）：`cd` 到 worktree 根后 `node --test article/tests/*.test.mjs`，既有 118 条 + TDD 新增全绿。
- 断点 1100px；锚点 id 格式 `<slug>-<n>`（n 从 1）；列表分组锚 `group-<handle>`（handle 取 authorUrl 的 x.com handle，小写）。

## Review Focus（spec 没写、但会咬人的输入）

1. **标题在代码段/引用里**——纯文本 作者 正文里的字面 `<h1` 已转义，不会命中；但引用块里第三个 `<div class="quote">` 若有人手改……实际由测试钉死：目录只认正文 `section.container` 里的 h1/h2/h3。
2. **重复标题文字**——同文出现两个「摘要」时，目录按序号去重（同 text 只留第一个），测试钉住。
3. **正文现有 `id=` 且唯一**——沿用旧 id 而非新 slug-id；冲突时重试到唯一（`id` 前加序号后缀再试），测试钉住。
4. **正文没有小节标题（短文）**——目录块不渲染（软回退），左栏只剩「其他文章」；测试钉住。
5. **作者没有 authorUrl**——列表页该条目不进任何组、不渲染分组头；测试钉住。

---

## Task 1: 目录抽取与锚点注入（`toc.mjs`）

**Files:**
- Create: `article/tools/lib/toc.mjs`
- Test: `article/tests/toc.test.mjs`

**Interfaces:**
- Consumes: `stripTags`（`text.mjs`，已存在）。
- Produces: `buildToc(html, slug) -> null | Array<{text, level, id, href}>`；`injectAnchors(html, slug) -> {html, toc}`（`href` = `#id`）。两者只认 `section.container` 里的 h1/h2/h3，class 含 `x-doc-title` 的标题跳过。

- [ ] **Step 1: 写失败测试**（`article/tests/toc.test.mjs`，用仓库现有测试风格 `import { test } from "node:test"` + assert）

```js
const HEADINGS = `<section class="container" id="output">
  <h1 class="x-doc-title">文档标题</h1>
  <h1 class="h1" data-heading="true">第一章</h1>
  <h2 class="h2" id="old-1">旧标题</h2>
  <h2 class="h2">第二章</h2>
  <h3 class="h3">小节</h3>
  <h2 class="h2">第二章</h2>  <!-- 重复文字：去重后不出现 -->
  <h4 class="h4">不参与</h4>
</section>`;
const PAGE = `<!doctype html><html><head></head><body>${HEADINGS}<footer><h2>页脚里的标题</h2></footer></body></html>`;
```

```js
test("buildToc extracts h1-h3 from the container only, skipping doc title and duplicates", () => {
  const t = buildToc(PAGE, "somebody-12345678");
  // 页脚里的 h2 不在 section.container 内 → 不参与；x-doc-title 跳过；重复「第二章」去重
  assert.deepEqual(t.map((x) => x.text), ["第一章", "旧标题", "第二章", "小节"]);
  assert.deepEqual(t.map((x) => x.level), [1, 2, 2, 3]);
  // 已有唯一 id 沿用，其余按 slug-序号
  assert.deepEqual(t.map((x) => x.id), ["somebody-12345678-1", "old-1", "somebody-12345678-2", "somebody-12345678-3"]);
});
test("buildToc gives heading-less pages a null toc", () => {
  assert.equal(buildToc("<section class=\"container\"><p>短文</p></section>", "s-1"), null);
});
test("injectAnchors writes ids into headings and returns the matched toc", () => {
  const { html, toc } = injectAnchors(PAGE, "somebody-12345678");
  assert.ok(html.includes('id="somebody-12345678-1"'));
  assert.ok(html.includes('id="old-1"'));   // 旧 id 保留
  assert.ok(!/id="somebody-12345678-4"/.test(html), "页脚标题没被加 id");
  assert.equal(toc[0].href, "#somebody-12345678-1");
  assert.equal(toc[1].href, "#old-1");
});
```

- [ ] **Step 2: 运行确认失败**：`cd /Users/java/tide-xarticles && node --test article/tests/toc.test.mjs`
  Expected: FAIL（模块不存在，`Cannot find module`）。

- [ ] **Step 3: 实现**（细节按测试钉住）：
  - 抽取范围：`section.container` 开标签的位置 `i`，截到**第一个** `</section>`（容器不嵌套，页脚在容器外 → 页脚标题天然不参与）；在此子串上跑 heading 正则（沿用 trim.mjs 的 `<h([1-6])\b([^>]*)>([\s\S]*?)<\/h\1>` 手法，再过滤 level 1–3）。
  - 过滤：class 含 `x-doc-title` → 跳过；level 只在 1–3；text = `stripTags(inner).trim()` 为空 → 跳过；同 text 已出现 → 跳过（去重）。
  - id 分配：按出现顺序 n 从 1；attrs 里已有 `id="…"` 且全文唯一 → 沿用；否则 `${slug}-${n}`，若被占用（已有 id 或前面条目分到的）追加 `-2`、`-3` 直到唯一。href = `#` + id。
  - `injectAnchors`：`buildToc` 后，用同一分割把 `_HEADING_RE` 逐个改成带 id 的标签（保持其余属性不变；无冲突时直接替换 `>` 之前插 `id="…" `）。

- [ ] **Step 4: 运行确认通过**（同 Step 2 命令）。
- [ ] **Step 5: 提交**：`git add article/tools/lib/toc.mjs article/tests/toc.test.mjs && git commit -m "feat: extract article toc and inject anchors at publish time"`

## Task 2: 左栏模板 + 滚动高亮（`render.mjs`）

**Files:**
- Modify: `article/tools/lib/render.mjs`（`renderArticlePage` 签名扩参 + 新增 `sidebar()`、`TOCOLLAPSE_SCRIPT`）
- Test: `article/tests/render.test.mjs`（追加，不改旧用例）

**Interfaces:**
- Consumes: `buildToc` 结果的 `{text, level, id, href}`；`others` 参数 = `Array<{handle, name, url}>`（作者分组，见 Task 3）。
- Produces: `renderArticlePage({html, meta, toc, others})`——`toc`/`others` 可缺省（旧行为不变）。

- [ ] **Step 1: 写失败测试**（render.test.mjs 追加；`meta` 复用文件里已有的 fixture）

```js
const withHeadings = `<!doctype html><html><head></head><body><section class="container" id="output">
  <h1 class="x-doc-title">文档标题</h1>
  <h1 class="h1" data-heading="true">第一章</h1>
  <h2 class="h2">第二章</h2>
</section></body></html>`;

test("renders the sidebar toc with escaped text and correct hrefs", () => {
  const h = renderArticlePage({ html: withHeadings, meta, toc: [
    { text: "第一章", level: 1, id: "m-1", href: "#m-1" },
    { text: "第二章", level: 2, id: "m-2", href: "#m-2" },
  ], others: [{ handle: "thedankoe", name: "Dan Koe", url: "https://x.com/thedankoe" }] });
  assert.ok(h.includes('<aside class="tide-sidebar">'));
  assert.ok(h.includes('href="#m-1"'));
  assert.ok(h.includes("第一章"));
  assert.ok(h.includes('href="/article/#group-thedankoe"'));
  assert.ok(h.includes("Dan Koe"));
});

test("renders the collapsed details copy above the body when a toc exists", () => {
  const h = renderArticlePage({ html: withHeadings, meta, toc: [{ text: "第一章", level: 1, id: "m-1", href: "#m-1" }] });
  assert.ok(h.includes('<details class="toc-collapse"'));
  assert.ok(h.indexOf('<details class="toc-collapse"') < h.indexOf('class="container"'));
});

test("omits the toc block when the article has no section headings", () => {
  const h = renderArticlePage({ html: base, meta, others: [] });
  assert.ok(h.includes('<aside class="tide-sidebar">'), "左栏仍在");
  assert.ok(!h.includes('class="toc"'), "但没有目录");
});

test("escapes author names in the sidebar chips", () => {
  const h = renderArticlePage({ html: base, meta, others: [{ handle: "a_b", name: "<b>x</b>", url: "#" }] });
  assert.ok(h.includes("&lt;b&gt;x&lt;/b&gt;"));
  assert.ok(!h.includes("<b>x</b>"));
});
```

- [ ] **Step 2: 运行确认失败**：`node --test article/tests/render.test.mjs`（新用例 FAIL：`renderArticlePage` 没有 toc/others 渲染；旧用例应仍过）。
- [ ] **Step 3: 实现**：
  - `renderArticlePage({html, meta, toc = null, others = []})`；沿用现有手法做两处字符串手术：topbar 注入之后立刻插 `<div class="tide-layout">`，其内先是 `<aside class="tide-sidebar">…</aside>` 再是 `<details class="toc-collapse">…</details>`（**details 放 aside 外面**——aside 在窄屏被 `display:none`，details 要在窄屏可见），footer 注入（`</body>` 替换）之前插 `</div>` —— `section.container` 与左栏同在 grid 容器，正文不动。
  - 左栏内：`toc` 非空时渲染 `<nav class="toc">`，每项 `<a href="${i.href}" data-toc="${i.level}">${escapeHtml(i.text)}</a>`（`escapeHtml` 已在 `text.mjs`，直接 import），再渲染 `<details class="toc-collapse"><summary>本文目录</summary>` 同款链接 `</details>`；`toc` 为 null 则两者都不渲染。「其他文章」nav 对 `others` 渲染 `<a href="/article/#group-${handle}">`（handle/name 同样 escapeHtml）。`details.toc-collapse` 默认 `display:none`，由 Task 4 的窄屏 CSS 打开。
  - 内联 `TOCOLLAPSE_SCRIPT`（`THEME_SCRIPT` 同款手法，包 `<script>`，≤15 行）：`IntersectionObserver`，rootMargin `-30% 0px -60% 0px`，进入的标题 id 匹配 `document.querySelector('.toc a[href="#…"]')` 加 `aria-current="true"`，其余移除。

- [ ] **Step 4: 运行确认通过**。
- [ ] **Step 5: 提交**：`git add article/tools/lib/render.mjs article/tests/render.test.mjs && git commit -m "feat: render the article sidebar with toc and scrollspy"`

## Task 3: 列表页按作者分组（`list.mjs`）

**Files:**
- Modify: `article/tools/lib/list.mjs`（新增 `groupByAuthor`，改 `renderListPage`）
- Modify: `article/tools/templates/list.html`（分组头所需结构；`{{ITEMS}}` 仍一份）
- Test: `article/tests/list.test.mjs`（追加）

**Interfaces:**
- Consumes: manifest 条目 `{author, authorUrl, title, url, published, excerpt, readingMinutes}`。
- Produces: `groupByAuthor(articles) -> Array<{handle, name, url, items}>`（handle 取 authorUrl 的 x.com 后段并 lowercase；authorUrl 缺失的条目不进组）；`renderListPage` 输出含 `<h2 id="group-<handle>">` 分组块。

- [ ] **Step 1: 写失败测试**（list.test.mjs 追加；复用文件里现有的 meta fixture）

```js
const a1 = { slug: "thedankoe-1", author: "Dan Koe", authorUrl: "https://x.com/thedankoe", title: "T1", url: "/article/thedankoe-1/", published: "2026-01-01T00:00:00+08:00", excerpt: "e", readingMinutes: 5 };
const a2 = { slug: "thedankoe-2", author: "Dan Koe", authorUrl: "https://x.com/thedankoe", title: "T2", url: "/article/thedankoe-2/", published: "2026-02-01T00:00:00+08:00", excerpt: "e", readingMinutes: 5 };
const a3 = { slug: "nolist-3", author: "Someone", authorUrl: null, title: "T3", url: "/article/nolist-3/", published: "2026-03-01T00:00:00+08:00", excerpt: "e", readingMinutes: 5 };

test("groupByAuthor groups by handle and drops articles without authorUrl", () => {
  const g = groupByAuthor([a1, a2, a3]);
  assert.equal(g.length, 1);
  assert.equal(g[0].handle, "thedankoe");
  assert.equal(g[0].name, "Dan Koe");
  assert.equal(g[0].items.length, 2);
});
test("renderListPage emits group anchors the sidebar chips link to", () => {
  const h = renderListPage([a1, a2, a3]);
  assert.ok(h.includes('<h2 id="group-thedankoe">'));
});
```

- [ ] **Step 2: 运行确认失败**。
- [ ] **Step 3: 实现**：
  - `groupByAuthor`：遍历 → handle 无 → 丢；`handle = url.replace(/^https?:\/\/(www\.)?x\.com\//i, "")`，lowercase；聚合 `Map`，name/url 取任一条目的 author/authorUrl（safeUrl 过）；组按键字母序、组内 newestFirst。
  - `renderListPage`：`itemsHtml` 按组输出——每组 `<section class="tide-author-group"><h2 class="tide-author-group-title" id="group-<handle>">@<handle> · <name></h2><ol class="tide-items">…组内条目…</ol></section>`，组间无分隔；无组可归的文章（authorUrl 缺失）不渲染。模板 `list.html` 把外层 `<ol class="tide-items">{{ITEMS}}</ol>` 改成 `<div class="tide-items">{{ITEMS}}</div>`（组自带 ol，避免 ol 套 ol）。
- [ ] **Step 4: 运行确认通过**。
- [ ] **Step 5: 提交**：`git add article/tools/lib/list.mjs article/tools/templates/list.html article/tests/list.test.mjs && git commit -m "feat: group the article list by author"`

## Task 4: `publish.mjs` 接线发布 + CSS + 已发布产物回归

**Files:**
- Modify: `article/tools/publish.mjs`（`publishOne` 调用 `injectAnchors` + 传 `toc`/`others` 给 `renderArticlePage`）
- Modify: `article/assets/tide-theme.css`（追加左栏样式）
- Test: `article/tests/publish.test.mjs`、`article/tests/published.test.mjs`（各追加一个用例）

**Interfaces:**
- Consumes: `injectAnchors`（Task 1）、`renderArticlePage({toc, others})`（Task 2）、`groupByAuthor`（Task 3）、`manifest.mjs` 的现有 `mergeManifest` 产物结构（`merged.articles`）。

- [ ] **Step 1: 写失败测试**：
  - publish.test.mjs：在现有「发布一篇到临时根」用例旁加——发布含 `section.container` + 两个标题的 fixture 后，断言 `ROOT/<slug>/index.html` 含 `id="<slug>-1"` 与 `aside class="tide-sidebar"`。
  - published.test.mjs 追加（遍历 `manifest.articles` 全部五篇：chrishkai-21280197、lotte-verheyden-21277866、hussainibarra-21274282、mscizzz-21271387、trq212-20528098）：每篇页面含 `<aside class="tide-sidebar">`；解析所有 `.toc a[href^="#"]` 的 href，断言 `page.includes('id="' + href.slice(1) + '"')`（目录链接全部有落点）；列表页 `article/index.html` 含五个 `id="group-<handle>"`（handle 与 manifest 的 authorUrl 尾段一致）。
- [ ] **Step 2: 运行确认失败**（published 用例直接红；publish 用例红）。
- [ ] **Step 3: 实现**：
  - `publishOne`：`const { html: anchored, toc } = injectAnchors(skinned.html, slug)`；安全闸顺序不变但参数换 `anchored.html`；`others = groupByAuthor((existing?.articles || []).filter(a => a.slug !== slug)).map(g => ({ handle: g.handle, name: g.name, url: g.url }))`（chip 形状，去掉 items）；`renderArticlePage({html: anchored, meta, toc, others})`。
  - CSS（tide-theme.css 追加，只动 `.tide-layout`/`.tide-sidebar`/`.toc` 作用域）：基础规则 `details.toc-collapse { display: none; }`（桌面端隐藏，窄屏由 media query 打开）；`@media (min-width: 1100px)` 里 `.tide-layout { display: grid; grid-template-columns: 220px minmax(0, 1fr); gap: 48px; align-items: start; }`，`.tide-sidebar { position: sticky; top: 24px; }`；`.toc a` 用 Courier Prime 11px uppercase kicker，`[aria-current="true"]` 加 `--accent` 左 border；缩进按 `data-toc` 层级（层级 1 无缩进，每级 +16px，封顶 2 级）。`@media (max-width: 1099px)`：`aside.tide-sidebar { display: none }`，`details.toc-collapse { display: block }`（置于正文上方）。
- [ ] **Step 4: 全量重发并回归**：`node article/tools/publish.mjs --all`（源文件在 `~/Documents/x-to-markdown/`）→ `node --test article/tests/*.test.mjs` 全绿（原有 118 + 新增）。
- [ ] **Step 5: 提交**：`git add -A && git commit -m "feat: publish articles with the sidebar and author groups"`

## Final Review 自检留痕

- spec coverage：抽取/锚点/左栏/高亮/断点/分组/软回退/其他文章 chip → Task 1–4 全覆盖；发布流程不变 → Task 4 Step 4 保住幂等性。
- 类型一致：`buildToc`→`{text,level,id,href}`（Task 1）全程沿用；`others` 形状 `{handle,name,url}`（Task 3produces / Task 2 consumes）一致。
- 比例：代码块只留接口与测试断言，实现细节以文字给方向（regex 沿用 trim.mjs 手法）。

