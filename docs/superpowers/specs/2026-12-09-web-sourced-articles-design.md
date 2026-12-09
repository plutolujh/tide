# 非 X 来源文章发布设计（frontmatter 为真相）

> 2026-12-09 · spec（短设计）· 分支 `feat/x-articles`（基线 main @ eb77872）

## 意图与 why

文章区（`/article/`）现在只收「从 X 抓来」的文章，发布链把**推文 id 当成了身份证**：

- `publish.mjs` 要求源目录名必须是数字，否则直接报错退出；
- `slug` 拼成 `<handle>-<id前8位>`，`published` 从 snowflake id 反推；
- 页脚右下角写死「X 原帖」；
- 左栏的作者分组只认 `x.com/…` 形状的作者链接 —— 匹配不上的文章**从侧栏里整个消失**（`groupByAuthor` 里 `continue` 掉了）。

好文章不都在 X 上：claude.com 的官方文章、个人博客、newsletter 里都有值得收的。这个设计让发布链认「文章」，不认「推文」。

## 目标

- 任何带 frontmatter 的文章（`.md` + `.html`）都能发布，来源不限 X。
- **frontmatter 是元数据的唯一真相**：标题、作者、作者链接、原文链接、发布时间。
- 现有的 23 篇文章：URL、日期、页面内容一个字都不变。
- 非 X 的文章照样出现在左栏的作者分组里。
- 页面的「原文链接」按来源显示。

## 非目标

- 不做转载授权 / 版权判断 —— 要不要发是人的决定，工具不管。
- 不做「一篇文章多个来源」。
- 不给非 X 文章做署名推断 —— 沿用既有约定：作者名只认 frontmatter 里写的，不按话题猜。
- 不给目录搬家：`~/Documents/x-to-markdown` 这个根目录现在名不副实，但 25 本书都在里面，搬家成本大于收益。记一笔，以后再说。

## 约束（继承 2026-12-03 / 2026-12-04 spec）

- 产物即源码：安全闸（`dangerousIn`）、远程图检查、本地图存在性与完整性检查，一律不变。
- 幂等：同一篇重跑，产物完全相同。
- 无新 npm 依赖；测试仍是 `node --test article/tests/*.test.mjs`。
- 不推送 `github/main` —— 那个命令等于上线。

## 方案与取舍

1. **frontmatter 为真相，目录名只兜底**（采纳）。日期、作者、原文链接都从 frontmatter 读；X 的文章用推文 id 兜底日期、目录名兜底 slug。理由：需要的数据本来就在文件里（url-to-markdown 的 frontmatter 带 `publishedAt` / `authorName` / `authorUrl` / `url` / `siteName`），不必再造第二套清单。代价：X 的分支多一条「有没有 `publishedAt`」的判断。
2. **给网页文章单开一条发布命令 / 一份清单**（否）。两套元数据规则、两套校验、两处作者分组逻辑；以后每多一个来源就多一份。
3. **在清单里加 `source` 字段，靠它决定规则**（部分采纳）。保留 `source` 字段（`X` / `Claude` / 域名），但它由**原文 URL 推出**，不是人填的 —— 人填的字段迟早和 URL 对不上。

## how（已定的部分）

| 字段 | X 来源 | 非 X 来源 |
|---|---|---|
| `published` | 推文 id 反推（**保持不变**） | frontmatter `publishedAt`；缺了就报错并说清缺什么 |
| `slug` | `<handle>-<id前8位>`（**保持不变**） | frontmatter `slug` ?? 目录名净化（小写、非字母数字转 `-`） |
| `source` | `X` | frontmatter `siteName` ?? 原文 URL 的域名 |
| `sourceUrl` | frontmatter `url` | 同左 |
| `author` | frontmatter `authorName` | 同左；缺了就报错 |
| `authorUrl` | frontmatter `authorUrl` | 同左；**可以没有** |

- **怎么判定「是不是 X 文章」**：原文 URL 的域名是 `x.com` / `twitter.com` 就是；不是就不是。另外保留「目录名是纯数字」这个旧判定作兜底。
- **`prepare()` 的检查**：目录名不是数字时不再报错，改成校验 frontmatter 里有 `publishedAt` 和 `url`，缺哪个报哪个。
- **作者分组**（`list.mjs`）：X 来源**完全不变**；其他来源按**文章来源的域名**分组。
  - **X 来源**（原文链接的域名是 `x.com` / `twitter.com`，或源目录名是纯数字）：分组键 = 作者链接里的 handle，组标题 = 组里最常见的作者名 —— **现状一字不改** ✓。
  - **非 X 来源**：分组键 = **原文链接的域名**（`claude.com` → `claude-com`），组标题 = `siteName`（`Claude`），没有 `siteName` 就用域名本身（`blog.example.com`）。同一域名来的文章 —— 不管作者是谁 —— 都在同一组 ✓。
    - 所以 claude.com 那篇 → 单独一组「Claude」；它**不**跟 @claudeai 的 X 文章并组（那是两个不同的来源）。
    - 组标题的取法要显式区分两种组：X 组按「最常见的作者名」，网页组按「siteName ?? 域名」（多个 siteName 时取最常见的那个）。
- **署名统一**（`unifyAuthorNames`）：X 的按 handle 统一（**现状不变**）；非 X 的按**作者自己的链接**（`authorUrl` 整个 URL）统一 —— 同一个人的页面地址一样就统一，没有链接就不统一（分不清是谁，宁可不动）。**不能**按域名统一：同一个域名下不同作者会长成同一个名字。
- **页脚原文链接**（`render.mjs`）：文案按来源走 —— `X` → 「X 原帖」（**现状不变**）；有 `siteName` → 「Claude 原文」；只有域名 → 「blog.example.com 原文」；都没有 → 「原文链接」。
- **JSON-LD**：`source` 的 `@type` —— X 的条目保持 `SocialMediaPosting`，非 X 的用 `CreativeWork`。
- **slug 冲突**：清单按 slug 合并；网页 slug 撞上 `<handle>-<8位数字>` 的概率实际为零，本期不做冲突检测，记一笔。
- **发布时间格式**：`publishedAt` 只有日期（`2026-12-07`）时取当天 `00:00:00+08:00`；是完整 ISO 就转成同样的 `+08:00` 墙上时钟（跟 X 的行为一致）。

## 留给实现者

- 净化规则的具体细节（小写、连续 `-`、去首尾 `-`）按现有 `slugFromDir` 的风格定。
- 错误信息的中文措辞。
- 测试落点：`meta.test.mjs`（`publishedAt` / slug / source / 作者键）、`publish.test.mjs`（非数字目录名能发布；缺 `publishedAt` 报清楚）、`list.test.mjs`（非 x.com 作者进组并显示在左栏）。
- 现有 23 篇的产物必须零变化 —— 改完跑 `publish.mjs --all`，`git diff` 里除了新增的那一篇，其余一行都不该动。
