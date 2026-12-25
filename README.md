# 潮汐 · Tides

A bilingual (English/Chinese) blog that automatically syncs Hacker News top stories, generates AI summaries, and displays them with language and theme switching.

---

## 功能特点

- **每日自动抓取** Hacker News Top 5 热榜文章
- **双语标题** — 英文原文 + 中文翻译
- **AI 摘要** — 英文 + 中文双语内容摘要（MiniMax-M2.7）
- **原文链接** — 保留原始文章 URL
- **语言切换** — 中文 / EN / All 三种显示模式
- **深浅主题** — Dark Mode / Light Mode
- **去重机制** — 按标题或 URL 检测已存在的文章

---

## 项目结构

```
tide/
├── index.html           # 前端页面（纯静态）
├── sync-all.js          # 文章同步脚本（Node.js，多来源）
├── sync-server.js       # /api/sync 触发服务（Express，127.0.0.1:3001）
├── lib/env.js           # 密钥加载器（process.env → /etc/tide/tide.env → ./.env）
├── providers/           # AI provider（当前只有 MiniMax）
├── sources.json         # 抓取源配置
├── article/             # 「文章」区（静态页面，生成后提交）
│   ├── tools/           #   生成工具、模板、日志源文件
│   └── tests/           #   部署前的测试
├── deploy/              # nginx vhost 与 systemd unit
└── .github/workflows/   # CI：同步发布、服务端配置部署
```

**不纳入版本控制的本地文件**（见 `.gitignore`）：`.env`、`.mcp.json`、
`anthropicApi.md`、`PROJECT_SUMMARY.md`、`start.sh`、`start-server.sh`、
`sync-hn.js`、`sync-hn.mjs`、`logs/`。其中 `start.sh` / `start-server.sh`
只用于本地起服务，绝不能上传到 VPS —— 它们会抢占 80 端口，和 nginx 冲突。

---

## 环境配置

密钥**不在仓库里**，也不在 web 根目录里。`lib/env.js` 按下面的顺序查找，
前面的优先级更高：

1. `process.env` —— systemd 的 `EnvironmentFile=`、CI 的环境变量
2. `$TIDE_ENV_FILE` —— 显式指定路径
3. `/etc/tide/tide.env` —— 生产环境（0640 root:www-data）
4. `./.env` —— 本地开发

内容：

```env
SUPABASE_URL=https://你的项目.supabase.co
SUPABASE_KEY=你的anon_key
MINIMAX_API_KEY=你的MiniMax_API_key
SYNC_TOKEN=你的同步触发口令
```

> 生产环境的密钥文件放在 `/etc/tide/tide.env`，在 nginx 的 document root
> 之外，web 服务器永远读不到它。

### 微信分享（可选）

文章页顶栏的「分享」按钮有三层：微信里用 JS-SDK 把分享卡片预置好，手机上
拉起系统分享面板，其它地方给二维码加复制链接。前两层里只有微信那一层需要
公众号凭据 —— 没有它，微信里的分享会退回到「点右上角 ··· → 分享到朋友圈」
的提示，二维码那一层照常工作。

配上凭据需要三件事：

1. 公众号后台拿 AppID 与 Secret，填进 `/etc/tide/tide.env`：

   ```env
   WECHAT_APPID=wx1234567890abcdef
   WECHAT_SECRET=你的appsecret
   ```

2. 把 `blog.hao123456.cn` 加进公众号后台的「JS 接口安全域名」，并把后台给的
   `MP_verify_XXXX.txt` 放到站点根目录（`/var/www/tide/MP_verify_XXXX.txt`）。

3. 重启 `blog-sync-server`（`systemctl restart blog-sync-server`）。

配好之后 `/api/wechat/jsapi` 会返回签名；没配的时候它返回 404，页面自动
降级，其它功能不受影响。

### 文章页 AI 助手（可选，Gemini）

文章页顶栏的「AI」按钮会调用 `POST /api/ai/ask`，由服务端从本地读取该文章正文并转发给 Gemini API，带按 IP 的每分钟 / 每日限流。

在 GitHub Environment `tideenv`（或本地 `.env` / 服务器 `/etc/tide/tide.env`）里配置：

```env
GEMINI_API_KEY=你的Gemini_API_Key
# 可选：默认 gemini-3.5-flash-lite
GEMINI_MODEL=gemini-3.5-flash-lite
# 可选：VPS 无法直连 Google 时可填自定义代理根地址
GEMINI_BASE_URL=https://generativelanguage.googleapis.com
```

未配置 `GEMINI_API_KEY` 时 `/api/ai/ask` 返回 503 并给出友好提示，不影响正常阅读。

---

## 使用方法

### 同步文章（手动）

```bash
# 默认抓 5 条，全部来源
node sync-all.js

# 指定数量
node sync-all.js 3
node sync-all.js 10

# 只抓某一个来源
node sync-all.js 5 --source=hn
node sync-all.js 5 --source=tc

# 定时循环（每小时自动运行）
node sync-all.js 5 --loop=1

# 每 6 小时运行一次
node sync-all.js 5 --loop=6
```

### 本地预览前端

```bash
# Python 简易服务器
python3 -m http.server 8888

# 或用 npx
npx serve .
```

然后打开 http://localhost:8888

---

## 数据库 Schema

`blog_posts` 表字段：

| 字段 | 类型 | 说明 |
|------|------|------|
| `title_en` | text | 英文标题 |
| `title_zh` | text | 中文标题 |
| `content_en` | text | 英文摘要 |
| `content_zh` | text | 中文摘要 |
| `original_url` | text | 原始文章链接 |
| `category_id` | uuid | 分类 ID |
| `created_at` | timestamp | 创建时间 |

---

## 定时任务（Crontab）

生产环境由 GitHub Actions（`.github/workflows/sync.yml`）每 3 小时跑一次，
不再在 VPS 上留 crontab 副本。

本地若需要定时：

```bash
crontab -e

# 每天早上8点运行
0 8 * * * cd /path/to/tide && /usr/bin/node sync-all.js 5 >> /tmp/sync-all.log 2>&1

# 每6小时运行一次
0 */6 * * * cd /path/to/tide && /usr/bin/node sync-all.js 5 >> /tmp/sync-all.log 2>&1
```

---

## API 调用流程

```
HN Algolia API → Jina AI (提取文章内容)
                    ↓
              MiniMax-M2.7 (生成英文摘要)
                    ↓
              MiniMax-M2.7 (翻译成中文)
                    ↓
              Supabase (写入数据库)
```

---

## 前端功能

- **语言切换**：中文 / EN / All
- **主题切换**：Dark Mode / Light Mode
- **记忆偏好**：localStorage 保存用户选择
- **Read Original**：点击跳转到原始文章

---

## 技术栈

- **前端**：纯 HTML/CSS/JS（无框架）
- **数据库**：Supabase
- **AI**：MiniMax-M2.7 (Anthropic API 兼容格式)
- **内容提取**：Jina AI (r.jina.ai)
- **HN 数据**：Algolia HN API

---

## 文章区

`article/` 是「文章」区：索引页、每篇文章一个目录、RSS、站点地图、样式表，
外加一页**调整日志**。

页面是**生成后提交**的 —— `article/tools/publish.mjs` 从 `/xbook` 的输出目录
生成页面，生成物连同工具一起进仓库，部署时直接 rsync 上去（服务器上不跑
构建）。

```bash
# 发布一篇
node article/tools/publish.mjs <source-dir>

# 重新发布已经上线的那几篇 —— 改了站点样式之后用。
# 只重画清单里有的文章，源目录里新出现的文件不会顺手发布。
#
# 源根可以给多个：文章来自不同流水线（X / YouTube / 网页），
# 源目录不在同一个根下。只给一个根的话，另一边的文章会留在旧版本上，
# 而工具会报错说清楚是哪几篇找不到源目录。
node article/tools/publish.mjs --republish ~/Documents/x-to-markdown ~/Documents/youtube-transcript

# 改完站点，跑一遍测试（部署流水线跑的是同一条命令）
node --test article/tests/*.test.mjs
```

### 调整日志

站点每次改动，都要在 `article/tools/CHANGELOG.md` 里加一条 —— 那个文件是
手写的，渲染成 <https://blog.hao123456.cn/article/changelog/>。

````markdown
## 2026-12-16 · 分享卡片改成站点自己的样子

- 每篇文章配一张 900×383 的横幅
- 转发给好友那张卡改用文章自己的封面
````

规则：

- 日期倒着排 —— 新的一条写在最上面；
- 只记**站点的改动**：功能、版式、修掉的问题。**发文章不算**；
- 解析器只认上面这一小段格式（标题 + `-` 列表 + 段落）。写错了构建会
  报错，不会悄悄少一条。

改完站点样式，重新发布一遍，页面上的「日志」就会跟着更新。

### 样式与排列

文章区有两种摆法，页面上的「样式」按钮切换：

- **默认样式** —— 两栏：左边是文章索引（按作者分组），右边是就地打开的文章；
- **块状样式** —— 整面卡片墙，一篇文章一块（封面、摘要、作者、日期、时长字数），
  点卡片直接进文章页。

「排列」按钮换的是分组方式：**作者** / **来源** / **发布时间** / **标题字母**
（中文按拼音）。样式和排列记在浏览器 localStorage 里（`tide-list-style`、
`tide-list-arrange`），文章页的左栏也跟着换。

规则写在三个地方，改一处要三处一起改：

| 文件 | 管什么 |
| --- | --- |
| `article/tools/lib/group.mjs` | 分组规则：谁算一组、组叫什么、怎么排序 |
| `article/tools/lib/index.mjs` | 四种排列的定义、页面上的重排脚本 |
| `article/tools/lib/gallery.mjs` | 卡片和卡片墙的 HTML |

构建时算好的顺序（`arrangeArticles`）和浏览器里重排的顺序必须一致 —— 排序键
写在每篇文章的 `data-*` 上，两边用同一套规则。

### 读到哪儿

正文在右栏里自己滚，浏览器的滚动条一动不动 —— 阅读的事都得自己记着：

- **进度条** —— 右栏顶上的一条细线（窄屏钉在视口顶上）
- **记住位置** —— 每篇读到百分之几记在 localStorage 的 `tide-read` 里；存的是百分比，
  不是像素，换个屏幕宽度也找得回来；读到 97% 就算读完
- **接着读** —— 左栏顶上「继续读」一条，左栏链接行尾写着读到百分之几；点那条右边的
  × 就收起它（位置还留着，换一篇读它就指向新的那篇）
- **上一篇 / 下一篇** —— 文末两块，按当下选的排列走
- **后退键** —— 右栏里打开文章走的是 `pushState`，后退能退回上一篇，位置一起回来

| 文件 | 管什么 |
| --- | --- |
| `article/tools/lib/reading.mjs` | 进度条、位置记忆、接着读、上下篇 |
| `article/tools/lib/pane.mjs` | 右栏换页、`pushState` / `popstate`、换页前后的两个事件 |

右栏换页前后会发两个事件 —— `tide:leaving`（要走的那篇）和 `tide:shown`
（已经打开的那篇）。阅读脚本靠这两个事件知道该把位置存给谁：点开下一篇之前，
左栏的高亮已经换成新文章了，存位置得用开着的那篇。

## Horizon 每日精选

Horizon（AI 资讯聚合管线）每天跑完一轮后，把当天选中的条目推到这个站点的
**「Horizon 精选」** 分类下。跟其他来源不同，Horizon 的条目不再走 Jina 抓正文 +
minimax 翻译那一套 —— Horizon 自己已经产出了中英双语的标题和正文摘要，这里直接落库。

### 数据怎么流

```
Horizon 管线                    tide 仓库                       Supabase
────────────                    ────────                       ────────
collect → analyze               .github/workflows/              blog_posts
  → select → enrich             horizon-feed.yml                (category_id =
    ↓                             ↓                               d4e5f6a7-…「Horizon 精选」)
enriched_items.json  ────────→  horizon/feed.json  ────────→  upsertBlogPost()
  (MCP run store)                 (CI 提交进仓库)                  ↓
                                                                    posts.json
                                                              → VPS → 站点
```

### 组成部分

| 文件 | 管什么 |
| --- | --- |
| `horizon/export_tide_feed.py` | 跑 Horizon 管线，把 `enriched_items.json` 转成 tide 能吃的 JSON |
| `horizon/prepare_ci_config.py` | 基于 Horizon 的 `config.github.json` 生成 CI 用的 `config.json`，把 AI 换成 minimax |
| `.github/workflows/horizon-feed.yml` | 每天 22:30 UTC 跑一次 Horizon，产出并提交 `horizon/feed.json` |
| `sync-all.js` 的 `syncHorizonFeed()` | 读 `horizon/feed.json`，逐条写进 Supabase |
| `sources.json` 的 `horizon` 分组 | 新分类的 categoryId 和来源定义 |

### 用哪个模型

Horizon 用 **minimax**（`MiniMax-M2.7`，走 OpenAI 兼容接口
`https://api.minimaxi.com/v1`），跟 tide 自己的同步是同一个模型、同一个密钥。
兜底是 **gemini**（`gemini-3.6-flash`）—— Horizon 在 401/402/403/429/5xx 或者
返回空的时候会自己切到下一个。

`tideenv` 里存的是 `GEMINI_API_KEY`，但 Horizon 的 gemini provider 读的是
`GOOGLE_API_KEY`，所以 workflow 里做了一次改名映射。

Horizon 自带的 `data/config.github.json` 里写的是 deepseek，而 `tideenv`
根本没有 `DEEPSEEK_API_KEY` —— 直接拿来用会在第一次 AI 调用就挂掉。
`prepare_ci_config.py` 就是干这个的：保留上游的来源列表、profile 设置和阈值，
只把 `ai` 那一段换掉。

```
ai.provider          minimax
ai.model             MiniMax-M2.7
ai.base_url          https://api.minimaxi.com/v1
ai.api_key_env       MINIMAX_API_KEY
ai.provider_chain    minimax,gemini
ai.languages         ["zh", "en"]
```

想换地区端点或模型：

```bash
HORIZON_MINIMAX_BASE_URL=https://api.minimax.io/v1 \
HORIZON_MINIMAX_MODEL=MiniMax-M3.1-Flash \
  python3 horizon/prepare_ci_config.py /path/to/Horizon
```

### 关键约定

- **逐条推送，不推整篇日报**。Horizon 的 Markdown 日报是一天一份，而 tide 的
  `blog_posts` 是一行一篇。走逐条，每条精选在站点上就是一篇独立文章。
- **中英双语**。导出时固定请求 `en` + `zh` 两种语言，两侧的标题和正文分别落到
  `title_en`/`title_zh`、`content_en`/`content_zh`，站点现有的语言切换直接生效。
- **幂等**。`upsertBlogPost()` 按 `title_en` 或 `original_url` 去重，同一天重复跑
  不会插重复条目。
- **过期保护**。`HORIZON_FEED_MAX_AGE_HOURS`（默认 48 小时）以内才算数。Horizon
  某天 CI 挂了，站点不会把前天的精选再推一遍。
- **不重复消耗 AI 额度**。Horizon 的正文已经是 AI 摘要，tide 这边跳过 Jina 抓取和
  minimax 翻译，只在文末补一行 Horizon 的评分。

### 本地试跑

```bash
# 只看导出结果（需要 Horizon 的 data/config.json）
HORIZON_PATH=/path/to/Horizon \
  uv run --project /path/to/Horizon python horizon/export_tide_feed.py \
    --hours 24 --output horizon/feed.json

# 单独重跑某一次已有的 run（不重新跑管线）
HORIZON_PATH=/path/to/Horizon \
  uv run --project /path/to/Horizon python horizon/export_tide_feed.py \
    --run-id run-20261225T135304Z-53b75cd6 --output horizon/feed.json

# 把 feed 写进 Supabase
node sync-all.js 5 --source=horizon
```

### 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `HORIZON_FEED_FILE` | `horizon/feed.json` | feed 文件路径 |
| `HORIZON_FEED_MAX_AGE_HOURS` | `48` | feed 超过这个小时数就跳过 |

密钥没有新增：Horizon 用的还是 `tideenv` 里已有的那几个，tide 侧也只读
`SUPABASE_URL` / `SUPABASE_KEY`。`horizon/feed.json` 由 CI 生成后提交进仓库，
`/horizon/` 目录在 nginx 里是 `deny all`，不会被公开访问。
