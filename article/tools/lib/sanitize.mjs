// 第三方内容的安全闸。
//
// 文章正文是别人写的（X 上的推文），会被原样贴进我们的页面。页面和潮汐主站同源，
// 主站的 localStorage 里放着同步令牌 —— 所以正文里能执行的东西必须在上线前拦下来。
//
// 两件事：
//   dangerousIn(html) —— 扫出正文里不该有的东西（白名单外的标签、事件属性、
//                       危险协议的链接）。发布前调用，命中就不发。
//   safeUrl(url)      —— 只放行 http(s) 和站内相对路径，其他一律当作没有。

import { decodeEntities } from "./text.mjs";

// 正文里允许出现的标签。/xbook 的产物实际只用到了其中很小的一部分
// （a p div section h1-h3 ul ol li table img br blockquote strong code …），
// 但宁可宽一点，也不要因为漏了一个标签就把一篇正常文章卡住。
const ALLOWED_TAGS = new Set([
  "html", "head", "body", "title", "meta", "link",
  "div", "section", "article", "aside", "header", "footer", "nav", "main",
  "p", "br", "hr", "span", "small", "big", "abbr", "cite", "q", "u", "s",
  "b", "i", "em", "strong", "mark", "del", "ins", "sub", "sup", "kbd",
  "samp", "var", "code", "pre",
  "h1", "h2", "h3", "h4", "h5", "h6",
  "ul", "ol", "li", "dl", "dt", "dd",
  "a", "img", "figure", "figcaption", "picture", "source",
  // 动图改成 <video> 之后（GIF 太大）：video 和 audio 都执行不了任何东西 ——
  // 没有 on* 事件属性（另有一道闸）、src 只能指向站内路径（URL_ATTRS 查协议）。
  // 它的 src 写死在我们自己的发布目录里，不是第三方的地址。
  "video", "audio",
  "blockquote", "table", "caption", "thead", "tbody", "tfoot", "tr", "th", "td",
  "details", "summary", "time", "wbr", "ruby", "rt", "rp",
  // input 是左栏那个搜索框（我们自己生成的，不是第三方的）。它本身执行不了
  // 任何东西：没有 form（提交不出去）、on* 事件属性另有一道闸、
  // src/formaction 里的协议也在 URL_ATTRS 里查。
  "input",
]);

// 这些属性里的值是 URL。
const URL_ATTRS = new Set([
  "href", "src", "action", "formaction", "data", "poster", "background",
  "cite", "longdesc", "xlink:href", "manifest", "profile", "usemap",
]);

// &colon; &Tab; &NewLine; 这类实体也是浏览器会解的 —— 解了才能看出协议。
const NAMED_ENTITIES = {
  colon: ":", tab: " ", newline: " ", lpar: "(", rpar: ")", semi: ";", sol: "/",
  num: "#", period: ".", quest: "?", amp: "&", lt: "<", gt: ">",
};

// 浏览器解析属性值时会忽略空白和控制符，所以判断协议前要先去掉。
function normalizeForScheme(value) {
  return decodeEntities(String(value ?? ""))
    .replace(/&([a-z]+);/gi, (m, n) => NAMED_ENTITIES[n.toLowerCase()] ?? m)
    .replace(/[\u0000-\u0020\u007f]/g, "");
}

// srcset / imagesrcset 是一串「url 描述, url 描述」。
function urlsOf(value) {
  return String(value)
    .split(",")
    .map((part) => part.trim().split(/\s+/)[0] || "")
    .filter(Boolean);
}

// data: 只有位图是安全的 —— SVG 能带脚本。
const SAFE_DATA_IMAGE = /^data:image\/(png|jpe?g|gif|webp|bmp|avif|x-icon)[;,]/;

export function isDangerousUrl(url) {
  const s = normalizeForScheme(url).toLowerCase();
  if (SAFE_DATA_IMAGE.test(s)) return false;
  return /^(javascript|data|vbscript|file|blob):/.test(s);
}

// 只放行 http(s) 和站内相对路径。
export function safeUrl(url) {
  const s = String(url ?? "").trim();
  if (!s) return "";
  if (/^\/\//.test(s)) return ""; // 协议相对地址：跟着页面协议走，去别处
  if (isDangerousUrl(s)) return "";
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) {
    return /^https?:\/\//i.test(s) ? s : "";
  }
  return s;
}

const TAG = /<\s*([a-zA-Z][a-zA-Z0-9:-]*)\b([^>]*)>/g;
const ATTR = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;

// 扫出所有不该出现在正文里的东西，每样给一句话，方便发布时报告。
export function dangerousIn(html) {
  const src = String(html ?? "");
  const found = new Set();

  for (const m of src.matchAll(TAG)) {
    const tag = m[1].toLowerCase();
    const attrs = m[2] || "";

    if (!ALLOWED_TAGS.has(tag)) {
      found.add(`<${tag}>`);
      continue;
    }

    if (tag === "meta" && /\bhttp-equiv\s*=/i.test(attrs)) {
      found.add("<meta http-equiv>");
    }
    if (tag === "link" && /\brel\s*=\s*["']?\s*(stylesheet|import|preload|prefetch)/i.test(attrs)) {
      found.add("<link rel=stylesheet>");
    }

    for (const a of attrs.matchAll(ATTR)) {
      const name = a[1].toLowerCase();
      const value = a[3] ?? a[4] ?? a[5] ?? "";

      if (/^on[a-z]+$/.test(name)) {
        found.add(name);
        continue;
      }
      if (name === "srcset" || name === "imagesrcset") {
        for (const u of urlsOf(value)) {
          if (isDangerousUrl(u)) found.add(u);
        }
        continue;
      }
      if (URL_ATTRS.has(name) && isDangerousUrl(value)) {
        found.add(value);
        continue;
      }
      if (name === "style" && /(expression\s*\(|url\s*\(\s*["']?\s*(javascript|data|vbscript):)/i.test(value)) {
        found.add("style() 里的危险地址");
      }
    }
  }

  return [...found];
}
