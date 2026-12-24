// 静态页面必须让浏览器每次都回源 —— 否则新文章上线后，老访客看到的
// 还是旧的一页，搜索标题和作者都搜不到新文章。
//
// 为什么会有这个问题：nginx 对静态文件只发 Last-Modified，不发
// Cache-Control / ETag（目录索引连 ETag 都没有）。浏览器于是走「启发式
// 缓存」——按文件年龄的 10% 当作新鲜期。这份文章区在两次发布之间只隔
// 二十来小时，于是部署完的头几个小时里，老访客的浏览器直接用缓存副本，
// 根本不回源。
//
// 页面里那行 <meta http-equiv="Cache-Control" content="no-cache"> 救不了：
// 浏览器在**发请求之前**就决定用不用缓存副本，那时 meta 还没被读到。
// 实测（Chrome）：带 meta 与不带 meta，第二次加载拿到的都是旧页面。
// 能救的只有 HTTP 响应头。
//
// Run: node --test article/tests/cache-headers.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const conf = readFileSync(new URL("../../deploy/nginx/hao123456.cn", import.meta.url), "utf8");

// 取出 blog.hao123456.cn 这个 server 块。
function blogBlock() {
  const start = conf.indexOf("server_name blog.hao123456.cn;");
  assert.ok(start !== -1, "配置里没有 blog.hao123456.cn 这个 server 块");
  const end = conf.indexOf("\nserver {", start);
  return conf.slice(start, end === -1 ? conf.length : end);
}

test("the blog server tells browsers to revalidate the article pages", () => {
  const b = blogBlock();
  // must-revalidate：缓存副本过期后必须回源，不能直接拿旧的用。
  assert.ok(
    /add_header\s+Cache-Control\s+[^;]*must-revalidate/.test(b),
    "文章页要发 Cache-Control（带 must-revalidate）—— 否则浏览器会拿旧副本不回头"
  );
});

test("the revalidation header covers the article section", () => {
  const b = blogBlock();
  // 这条规则要落在 /article/ 上（文章区是发布最频繁的部分），
  // 不能只给某个具体文件。
  assert.ok(
    /location\s+\/article\//.test(b),
    "要有一条专门管 /article/ 的 location"
  );
});

test("the static assets keep their own cache policy", () => {
  const b = blogBlock();
  // 图片、样式这类带哈希或不变的文件可以缓存很久 —— 但它们换了名字
  // （CSS 引用带 ?v= 哈希），所以长缓存不会读到旧样式。
  assert.ok(
    /location\s+\/article\/assets\//.test(b),
    "要有一条专门管 /article/assets/ 的 location"
  );
  assert.ok(
    /location\s+\/article\/assets\//.test(b) &&
      /max-age=\d{5,}/.test(b),
    "静态资源要发长的 max-age"
  );
});

test("the header is set on the article location, not only on the server", () => {
  // nginx 的 add_header 有个坑：外层加了、内层 location 没加，
  // 内层的响应就**没有**这个头（内层有自己的 add_header 就把外层的
  // 全部顶掉了）。所以每条要发头的 location 都得自己写一遍。
  const b = blogBlock();
  const locations = b.match(/location\s+[^{]+\{[^}]*\}/g) || [];
  const articleLoc = locations.find((l) => /location\s+\/article\//.test(l));
  assert.ok(articleLoc, "找不到 /article/ 的 location");
  assert.ok(
    /add_header\s+Cache-Control/.test(articleLoc),
    "/article/ 这条 location 自己要发 Cache-Control —— 外层的 add_header 在内层有 add_header 时会被顶掉"
  );
});

test("the article section still refuses dotfiles and log files", () => {
  // location 前缀里的 ^~ 会**短路正则匹配**：一旦命中 ^~ 的前缀，
  // 请求就不再去比那些正则 location。本文件里服务器级的两条拒绝
  // 规则（dotfile、日志文件）正好是正则 —— 用了 ^~ 它们就管不到
  // /article/ 底下了，article/.DS_Store、article/debug.log 会被直接
  // 发出去（实测 200）。
  //
  // 所以文章区用普通前缀 location：正则拒绝规则照样拦得住。
  const b = blogBlock();
  const heads = (b.match(/location\s+[^{]+\{/g) || []).filter((h) => h.includes("/article/"));
  assert.ok(heads.length >= 1, "找不到 /article/ 的 location");
  for (const h of heads) {
    assert.ok(
      !h.includes("^~"),
      `文章区的 location 不能用 ^~（会短路正则拒绝规则）：${h.trim()}`
    );
  }
  // 服务器级的两条正则拒绝规则必须还在。
  assert.ok(
    b.includes("location ~ /\\.(?!well-known)"),
    "服务器级的 dotfile 拒绝规则不见了"
  );
  assert.ok(
    b.includes("location ~* \\.(log|out)$"),
    "服务器级的日志文件拒绝规则不见了"
  );
});

test("changing the nginx config actually triggers a deploy", () => {
  const yml = readFileSync(new URL("../../.github/workflows/deploy-server.yml", import.meta.url), "utf8");
  assert.ok(yml.includes("- 'deploy/**'"), "deploy-server.yml 的触发路径要包含 deploy/**");
  assert.ok(yml.includes("deploy/nginx/hao123456.cn"), "要把 nginx 配置传到 VPS");
  assert.ok(yml.includes("nginx -t"), "要先验语法再 reload");
});
