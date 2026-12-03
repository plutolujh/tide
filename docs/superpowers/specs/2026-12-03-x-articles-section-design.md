# 潮汐「文章」区 — 设计文档

日期：2026-12-03
状态：待批准
相关：`~/Documents/x-to-markdown/`（文章源）、`~/tide`（潮汐仓库）、`/var/www/tide`（线上 web root）

> **本设计取代** `~/tide/docs/superpowers/specs/2026-12-01-articles-section-design.md`
> （2026-12-01 的「百万点击好文分享专区」，分支 `feat/articles-section`）。**该方案已取消。**
> 取消的理由：它要求人工挑文、人工翻译、逐句配对（`articles/lib/pairing.py` 543 行 + 三篇已归一化的
> 源文章）。而现在 **X 链接 → PDF + HTML 已经是一键的了**（`/xbook`），发布不再需要人工成本，
> 所以不做那套配对工作，直接把 `/xbook` 的产物发出去。

---

## 1. 意图与为什么

现在的链路：X 文章 → `/xbook` → 本地 HTML + PDF → 导入 Koodo Reader（**私有**，reader.hao123456.cn 后面有 nginx basic auth）。

缺的是**公开**的那一段：同一个服务器上已经有 `blog.hao123456.cn`（站名「潮汐 Tides」），把 `/xbook` 生成的文章挂上去，让不认识的人能读、能被搜索引擎收录、给站带来流量。

Koodo 里的书库保持私有，两条链路互不影响。

发布是 **`/xbook` 流水线的下游**，不是另一套写作系统 —— 这是整个设计的前提。

## 2. 目标 / 非目标 / 反目标

**目标**
- X 文章在潮汐上有稳定的公开 URL，陌生人可直接访问
- 正文保持 `/xbook` 现有的排版（Charter 正文 + 本地图片 + 代码块高亮），颜色改成潮汐的配色
- 潮汐首页有入口走到文章区（站内链接，爬虫也需要）
- 文章页与潮汐**共用明暗主题**（同源 localStorage，同一个 key）
- 有 RSS 和 sitemap，搜索引擎和订阅者都能发现
- 发布可重复：一条命令，幂等，能批量补发已有的 5 篇

**非目标**
- 不改 Koodo Reader，不动 reader.hao123456.cn 的认证
- 不动潮汐的 Supabase 数据模型、`blog_posts` 表、`sources.json`、同步脚本
- 不做多用户 / 账号系统（那是 reader 站的事）
- 不做评论、点赞、文章搜索
- 不做中英逐句对照、难句注解（那是被取消的旧方案）

**反目标（做成这些算失败）**
- 文章页在潮汐的深色站点里看起来像外来的、点进来像断掉了一样
- 发布要手工 ssh、绕过 CI
- 私人的、随手存的文章意外出现在公网（发布必须显式触发）
- 改动了 `posts.json` / SPA 路由 / 同步逻辑的任何一行（专区必须是**旁挂**的）

## 3. 约束（已核实的事实）

| 事实 | 出处 | 影响 |
|---|---|---|
| 潮汐仓库 `~/tide`，**在部署的是 `github/main`**（90444b6），它带 `deploy-server.yml`、`deploy/nginx/`，其 `index.html` 与线上字节数完全一致（105048） | `git ls-tree github/main` | 新工作从 `github/main` 起分支 |
| `deploy-server.yml` 自称「站点外壳的唯一所有者」，**独家 ship `index.html`** | 工作流头注释 | 潮汐首页的改动必须走 git → CI，不能 scp |
| 部署规矩是「本地改 → 推 GitHub → CI 部署」 | 旧 spec 明确把手动 scp 列为**已否决**方案 | 全流程遵守，不用 scp |
| nginx：`root /var/www/tide; index index.html;` + `location / { try_files $uri $uri/ =404; }` | `~/tide-harden/deploy/nginx/hao123456.cn` | **`/article/` 和 `/article/<slug>/` 自动伺服，不用改 nginx** |
| nginx 的 deny 规则只挡根级文件名（`package.json`/`sources.json`/…）和 `node_modules`/`logs`/`docs`/`providers`/`lib`/`deploy` | 同上 | 碰不到 `/article/` |
| nginx 文件头写着「Managed by .github/workflows/deploy-server.yml. Do not edit on the VPS by hand」 | 同上 | 连 nginx 都归 CI 管，不在 VPS 上手改 |
| `hao123456.cn` 与 `blog.hao123456.cn` 是两个 server 块，**规则完全相同、同一个 web root** | 同上 | 两域字节一致；canonical 只取一个，另一个用 canonical 指过去 |
| 潮汐是**前端 hash 路由**：`goTo(p)` → `window.location.hash = p` | `index.html:449` | 文章地址是 `#/post/<uuid>`，**hash 内容不被搜索引擎收录** → 静态页是唯一可收录形态 |
| 主题：`localStorage.theme`（默认 `dark`），作用于 `<html data-theme>`；浅色规则是 `[data-theme="light"]` | `index.html:146,290,30` | 同源文章页读同一个 key → 主题互通 |
| 其他 localStorage key：`fontSize`（normal/large/xlarge）、`titleLang`、`contentLang`、`groupFilter`、`tides_read` | `index.html:144-155` | 文章页可顺带尊重 `fontSize` |
| 潮汐 token：`--bg-primary` `#0f0e0d`／`--bg-secondary` `#1a1816`／`--text-primary` `#e8e2d8`／`--text-tertiary` `#5a5650`／`--accent` `#d4a055`／`--border` `#2a2724`；浅色 `#f5f0e8`/`#ebe5db`/`#1e1a16`/`#9a9590`/`#9b6238`/`#d4cdc2`；字体 Cormorant Garamond + Courier Prime；容器宽 680px | `index.html:11-41,54` | 文章页沿用**同一套 token 名字** |
| 潮汐首页 HTML 有 **3 处**渲染 `.site-header`（有帖子/空/报错），三处**字节完全相同** | `index.html:473,477,560` | 加导航 = 一次全局字符串替换，校验替换次数 == 3 |
| `robots.txt` 是 **Cloudflare 托管版**：`User-agent: *` → `Allow: /`（搜索爬虫放行），但屏蔽了一批 AI 爬虫；origin 的 robots.txt 被顶掉 | `curl https://blog.hao123456.cn/robots.txt` | 加不了 `Sitemap:` 行 → sitemap 靠 Search Console 提交 + 站内链接 |
| Cloudflare 在前面，`cf-cache-status: DYNAMIC`（不缓存） | 响应头 | 新路径自动穿过 CDN，不用额外配置 |
| 文章源 frontmatter：`url` `requestedUrl` `author` `authorName` `authorUsername` `authorUrl` `tweetCount` `coverImage`。**没有 title、没有日期** | `~/Documents/x-to-markdown/chrishkai/2128019785435000973/dan-koe.md` | 标题取正文第一个 `# `；日期从目录名（推文 snowflake id）反解 |
| 目录结构 `<handle 小写>/<推文id>/` | `~/Documents/x-to-markdown/` | slug = `<目录 handle>-<推文id 前8位>`（用目录名，不是 frontmatter 里大小写不一致的 handle） |
| snowflake 反解 `(id >> 22) + 1288834974657` | 已用 5 个 id 验证，误差 0 | 发布时间精确到分钟，不用猜 |
| 技能输出**没有任何 `<style>` 块**，所有样式写在元素的 `style="..."` 里，颜色写死 | 5 篇已有文章 | 换肤靠**属性感知的字面量替换**，不是样式表覆盖 |
| 全部 5 篇的颜色字面量只有 9 种；`color: #fff` 与 `background: #0F4C81` 每篇数量严格 1:1 | 扫描结果 | 替换表封闭、可核对（见 §5.3） |
| 封面图在每篇里都是 `imgs/img-0.jpg`（封面段插在正文最前，本地化按文档顺序编号） | 5 篇扫描 | `og:image` 直接指向它 |
| `trq212` 那篇的 `imgs/` 有重复文件（`img-1.jpg` 与 `img-1.png`），且还有一个没本地化的 `pbs.twimg.com` 外链 | 扫描结果 | 发布前要重新生成，别直接用旧产物 |
| 5 篇的 `.html`/`.pdf`/图片都已就绪（合计 31 张图） | `~/Documents/x-to-markdown/` | 可以一次性补发 |
| CI runner（ubuntu-latest）自带 node 20+；本地 node v26.5.1 / bun 1.3.12 | `node --version` | 构建工具用**纯 Node ESM**，不依赖 bun 特有 API |

## 4. 设计

### 4.1 URL 与仓库里的文件

```
https://blog.hao123456.cn/article/                    ← 列表页
https://blog.hao123456.cn/article/chrishkai-21280197/  ← 文章正文
https://blog.hao123456.cn/article/feed.xml             ← RSS
https://blog.hao123456.cn/article/sitemap.xml          ← 站点地图
https://blog.hao123456.cn/article/articles.json        ← 元数据清单
```

仓库里（`~/tide` 新分支 `feat/x-articles`，从 `github/main` 起）：

```
article/
├── index.html              ← 列表页（生成物）
├── feed.xml                ← RSS（生成物）
├── sitemap.xml             ← 站点地图（生成物）
├── articles.json           ← 元数据清单（生成物，工具读它来合并）
├── assets/tide-theme.css   ← 文章页与列表页共用的主题（手写，提交）
├── tools/publish.mjs       ← 发布工具（提交）
└── <slug>/
    ├── index.html          ← 文章页（生成物）
    └── imgs/               ← 图片（生成物）
```

外加 `index.html`（潮汐首页，改一行导航）和 `.github/workflows/deploy-article.yml`（新工作流）。

`<slug>` = `<目录 handle>-<推文id 前8位>`，例如 `chrishkai-21280197`。纯 ASCII、稳定（改标题不会改 URL）、天然唯一。

**仓库里只放最终产物**，不放中间态 —— 产物即源码，不存在「改了 md 忘了重新构建」这类陈旧问题，CI 因此不需要 `--check` 那一步。

### 4.2 文章页

以 `/xbook` 生成的 HTML 为基底，注入四样东西：

1. **`<head>` SEO 元信息** —— `<title>`、`<meta name="description">`、`<link rel="canonical" href="https://blog.hao123456.cn/article/<slug>/">`、`og:title`/`og:description`/`og:type=article`/`og:url`/`og:image`（绝对 URL，指向 `imgs/img-0.jpg`）、`twitter:card=summary_large_image`、一段 `application/ld+json` 的 `Article`（`author` = 原文作者、`datePublished` = 北京时间）。注入在 `</head>` 之前。
2. **顶部条** —— `← 潮汐 · Tides`（回首页）／`文章`（回列表页）／主题切换按钮。样式照抄潮汐的 `.site-meta`。
3. **换肤** —— 见 §4.3。
4. **主题切换脚本**（~10 行，内联在 `<head>`，正文渲染前执行，避免浅色模式闪一下深色）：

   ```js
   const t = localStorage.getItem('theme') || 'dark';
   document.documentElement.setAttribute('data-theme', t);
   // 切换时写回同一个 key
   localStorage.setItem('theme', next);
   ```

   同 origin、同 key —— 读者在潮汐切浅色，进文章页就是浅色；在文章页切回深色，回潮汐也是深色。**这就是「融入」的机制。** 同时尊重 `fontSize`（normal/large/xlarge → 正文基准字号 17/19.5/22px）。

### 4.3 换肤：颜色字面量 → 潮汐 token

内联样式优先级高于样式表，所以不能靠样式表覆盖。好在调色板是封闭的：

| 出现的声明 | 用途 | 替换成 | 深色 | 浅色 |
|---|---|---|---|---|
| `color: #3f3f3f` | 正文 | `var(--text-primary)` | `#e8e2d8` | `#1e1a16` |
| `color: #777` | 次要文字 / byline | `var(--text-tertiary)` | `#5a5650` | `#9a9590` |
| `color: #576b95` | 链接 | `var(--accent)` | `#d4a055` | `#9b6238` |
| `color: #d14` | 行内代码字色 | `var(--code-ink)` | `#e08a5d` | `#a83a2c` |
| `color: #fff` | 强调底上的字 | `var(--on-accent)` | `#0f0e0d` | `#f5f0e8` |
| `color: #0F4C81` | 强调色文字 | `var(--accent)` | `#d4a055` | `#9b6238` |
| `background: #ffffff` | body 底色 | `var(--bg-primary)` | `#0f0e0d` | `#f5f0e8` |
| `background: #f7f7f7` | 引用 / 代码底色 | `var(--bg-secondary)` | `#1a1816` | `#ebe5db` |
| `background: #0F4C81` | h2 底色 | `var(--accent)` | `#d4a055` | `#9b6238` |
| `background: rgba(27, 31, 35, 0.05)` | 行内代码底色 | `var(--bg-secondary)` | 同上 | 同上 |
| `background: rgba(0, 0, 0, 0.05)` | 代码块底色 | `var(--bg-secondary)` | 同上 | 同上 |
| `border-left: 4px solid #0F4C81` | 引用左边框 | `var(--accent)` | 同上 | 同上 |
| `border-left: 3px solid #0F4C81` | 引用左边框 | `var(--accent)` | 同上 | 同上 |
| `border-bottom: 2px solid #0F4C81` | h2 下边框 | `var(--accent)` | 同上 | 同上 |
| `border: 1px solid #dfdfdf` | 表格边框 | `var(--border)` | `#2a2724` | `#d4cdc2` |

替换是**属性感知**的：`background: #ffffff` 和 `color: #fff` 走不同变量，不能把 `#ffffff` 和 `#fff` 当同一个东西换。

变量定义放在共享的 `article/assets/tide-theme.css`：`:root` 给深色值（跟潮汐默认一致），`[data-theme="light"]` 给浅色值。文章页和列表页都 `<link>` 它（浏览器缓存一次）。`--code-ink`、`--on-accent` 是潮汐没有、新加的两个。

另外两处替换：`max-width: 860px` → `720px`（body 内联样式里；860px 在 17px Charter 下每行约 100 拉丁字符，偏宽）；代码字体用 `code, pre { font-family: 'Courier Prime', ui-monospace, Menlo, monospace !important; }`（Courier Prime 是潮汐已在用的等宽字体，文章页加载同一份 Google Fonts 链接；文档大标题用 Cormorant Garamond）。这一处 `!important` 是值得的：它要压过可能的内联声明。

**发布工具要统计未被识别的颜色字面量并报出来**，不能默默放过 —— 将来技能换主题、出现表外的新颜色时替换会漏。

### 4.4 列表页 `article/index.html`

潮汐风格的静态页：同一套 token、容器宽 680px、噪声遮罩、金色强调。结构是「潮汐 · 文章 / Stories & Ideas」标题 + 列表，每条含标题、作者（原文作者 + X 账号）、日期（北京时间）、阅读时长、约 120 字摘要。

**列表内容在发布时静态内联进 HTML**（不是运行时 fetch）—— 爬虫不执行 JS 也能读到全部标题和摘要。

### 4.5 RSS + sitemap

RSS 2.0：每篇一个 `<item>`，`<link>` 指向 `https://blog.hao123456.cn/article/<slug>/`，`<description>` 是摘要，`<pubDate>` 按 RFC 822 用北京时间（`+0800`）；`<guid>` 用文章 canonical URL，`<atom:link rel="self">` 指向 `https://blog.hao123456.cn/article/feed.xml`。

sitemap：每篇一个 `<url>`，`lastmod` 用同一个日期，`changefreq=monthly`，`priority=0.7`。放在 `/article/sitemap.xml`（不改被加固过的 `deploy-server.yml`，新工作流自己 ship）—— sitemap 放哪儿都行，Search Console 提交那个 URL 即可。

### 4.6 潮汐首页的接入

首页渲染头部的地方有 3 处（`index.html` 473/477/560），但三处的 `.site-header` 块**字节完全相同**，所以改动是**一次全局字符串替换**：

```html
…<p class="site-tagline">Stories &amp; Ideas · 故事与思想</p><nav class="site-nav"><a href="/article/">文章</a><a href="/article/feed.xml">RSS</a></nav></div>
```

配套 CSS（照抄 `.site-meta` 的观感：等宽、10px、字距 0.2em、全大写、三级文字色）：

```css
.site-nav { margin-top: 18px; display: flex; gap: 20px; font-family: var(--font-mono); font-size: 10px; letter-spacing: 0.2em; text-transform: uppercase; }
.site-nav a { color: var(--text-tertiary); transition: color var(--transition-fast); }
.site-nav a:hover { color: var(--accent); }
```

**链接用相对路径 `/article/`** —— 读者在哪个域就留在哪个域，`localStorage` 同源，主题互通不受影响；canonical 负责 SEO。

`<head>` 里加一行 `<link rel="alternate" type="application/rss+xml" title="潮汐 · 文章" href="/article/feed.xml">`。

这是潮汐首页**唯一**的改动：不碰 Supabase、不碰 `posts.json`、不碰 `sources.json`、不碰同步脚本。

### 4.7 部署（CI）

新增 `.github/workflows/deploy-article.yml`：

- `on: push` 到 `main`，`paths: ['article/**', 'article/tools/**', '.github/workflows/deploy-article.yml']`
- `concurrency: { group: tide-deploy-article, cancel-in-progress: false }` —— 不与 `tide-deploy-server` 抢同一个目录
- 复用已有的 `DEPLOY_SSH_KEY` / `SSH_KNOWN_HOSTS` / `VPS_HOST` / `VPS_USER` / `VPS_DEPLOY_PATH` 和 `environment: tideenv`，**不新增任何密钥**
- 只 rsync `article/` → `$VPS_DEPLOY_PATH/article/`，**不碰 `index.html`**（那是 `deploy-server.yml` 独家拥有的，见其工作流注释）
- 不复用 `sync.yml` 那个 job —— 它每次都跑 AI 同步，推一次代码就烧一次额度

首页 `index.html` 的导航改动走 `deploy-server.yml`（它的 `paths` 已包含 `index.html`），两个工作流碰不同的路径，不会打架。

**推送即上线** —— 推 `main` 会自动部署到生产，所以 push 之前一定先确认。

### 4.8 发布工具

`article/tools/publish.mjs`（纯 Node ESM，`node` 和 `bun` 都能跑）：

```
node article/tools/publish.mjs ~/Documents/x-to-markdown/<user>/<id>
node article/tools/publish.mjs --all     # 批量补发全部 5 篇
```

单篇步骤：

1. 从目录名取推文 id → 反解发布时间（UTC）→ 转北京时间；读 frontmatter 取 X 账号、handle、封面、原链接；从正文抽原文作者名
2. 标题 = 正文第一个 `# ` 标题（与 `/xbook` 的取值规则一致）
3. **按 §6① 的规则裁正文**：自动删 `## Thread` 整节 + 推销标题整节；再按 `articles.json` 里该篇的 `promo_cut` 人工标注切掉零散推销段
4. 摘要 = 裁剪后正文的前 ~120 字，断在句号处；**起点跳过开头的「原文作者：X」行和紧随的引用推文块**（从第一段真正的内容开始）
5. 阅读时长 = `CJK字数/400 + 拉丁词数/200`（按裁剪后的正文算），向上取整，最小 1
6. 读同目录 `/xbook` 产出的 `.html` 和 `imgs/`；封面 = `section.x-cover` 里第一张 `<img>` 的 `src`
7. 换肤重写（§4.3 的表）+ 报出未识别的颜色字面量
8. 注入 head 元信息、顶部条、主题 CSS 引用、内联主题脚本 → 写出 `article/<slug>/index.html`，图片拷到 `article/<slug>/imgs/`
9. 读 `article/articles.json` → 合并这一条（按 slug 去重，**同 slug 覆盖**；`promo_cut` 这类人工标注**不覆盖**，只在首次写入）
10. 用合并后的 `articles.json` 重新生成列表页、`feed.xml`、`sitemap.xml`
11. 提交（推送由人决定）

幂等：同一篇再跑一次结果相同。

**密钥**：这个方案不需要 Supabase 密钥，也不需要在服务器上跑任何构建脚本 —— 全部逻辑在 Mac 上，服务器只存文件。

### 4.9 存量 5 篇

`~/Documents/x-to-markdown/` 下 5 篇的 HTML/PDF/图片都已就绪（合计 31 张图），`--all` 一次补发。其中 `trq212` 那篇（2026-05-08）有重复图片和一个没本地化的外链，**发布前重新跑一遍 `/xbook`** 拿到干净的产物。

## 5. 与被取消的旧方案的关系

| | 旧方案（已取消） | 本方案 |
|---|---|---|
| URL | `/articles/` | `/article/` |
| 内容 | 人工挑的 3 篇，中英逐句配对 + 难句注解 | `/xbook` 自动生成的 X 文章 |
| 人工成本 | 每篇要翻译 + 配对 + 注解 | 零 |
| 构建 | Python `markdown` + `pairing.py` 543 行 | Node 脚本 + 字面量替换 |
| 部署 | 计划中的 `deploy-articles.yml` | 新的 `deploy-article.yml`（同一模式） |

旧分支 `feat/articles-section`（`~/tide` 当前签出的分支）**原样留着不动** —— 里面的 `articles/` 目录、Python 工具、三篇源文章都在那个分支上，不合进新分支就不会有任何影响。是否删掉那个分支，等新方案上线稳定后再说（删除是不可逆的，需要单独确认）。

## 6. 已定（2026-12-03 拍板）

**① 正文取舍 —— 只删 Thread 堆和推销段，保留署名与引用块**

删除规则分两类，可靠性不同：

- **自动删**：`## Thread` 整节（从该标题到下一个同级 `##` 或文末）—— 那是原始推文堆，对读者没有价值。另外删掉标题里含 `SUBSCRIBE` / `READ IT ON` / `推广` / `PROMO` 的 H1/H2 整节（mscIzzz 那篇的 `# [SUBSCRIBE ON SUBSTACK RIGHT NOW]` 就是这种）。
- **人工标注**：零散的推销段落（Dan Koe 那篇讲 Eden 的那段）没有可识别的标记，自动删会误伤。做法是每篇在 `articles.json` 里记一个 `promo_cut`（被删段落的起止标记），发布时按标注切掉。文章内容固定，重跑 `/xbook` 结果一致，标注可以复用。

开头那段「原文作者：X（@handle）」+ 引用推文块**保留** —— 那是读者判断内容可靠性的线索。

**② 署名 —— 两个都写**

正文顶部的 byline 显示：`原文作者 <原文作者名> · 翻译/转录 <X 账号> (@handle)`，两个名字各自链到对应的 X 主页。JSON-LD 的 `author` 写**原文作者**，`source` 写 X（转译平台）。原文作者名从正文里那句「原文作者：X（@handle）」抽；没有这句的，退化成只写 X 账号。

**③ 日期 —— X 转帖时间，北京时间**

`published` = X 帖子发出的时刻。推文 id 是 snowflake，`(id >> 22) + 1288834974657` 得到 UTC 毫秒，精确到分钟、零猜测。列表页、RSS `pubDate`、JSON-LD `datePublished` 一律按 **Asia/Shanghai（UTC+8）** 显示；RSS 的 `pubDate` 按 RFC 822 格式用 `+0800` 时区。

**④ canonical —— `blog.hao123456.cn`**

`canonical`、`og:url`、RSS 的 `self` link、sitemap 的 `<loc>` 全部用 `https://blog.hao123456.cn/article/...`。潮汐首页的导航链接用**相对路径** `/article/`，所以从 `hao123456.cn` 进来的读者仍留在自己那个域上（`localStorage` 同源，主题互通不受影响），那边的内容由 canonical 指向 blog 子域。

## 7. 留给实现的部分

- `article/tools/publish.mjs`（读源 → 算元数据 → 换肤 → 注入 → 生成列表/feed/sitemap）
- `article/assets/tide-theme.css`
- 潮汐 `index.html` 的一次全局字符串替换 + 一条 CSS
- `.github/workflows/deploy-article.yml`
- 5 篇存量文章补发（`trq212` 先重跑 `/xbook`）
- Search Console 提交 `https://blog.hao123456.cn/article/sitemap.xml`

## 8. 明确不做的事

- 不做多用户账号系统（读者站那边的事）
- 不改 Koodo Reader 任何代码
- 不动潮汐的 Supabase 表结构、`posts.json`、`sources.json`、同步管线
- 不做中英配对、难句注解（旧方案）
- 不给文章做评论、点赞、搜索
- 不在 VPS 上手改 nginx（归 CI 管）
