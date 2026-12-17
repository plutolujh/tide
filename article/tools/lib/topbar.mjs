// 顶栏 —— 三个页面共用的一份。
//
// 列表页、文章页、日志页的顶栏长得一样：左边的站名、几个链接，右边两个按钮。
// 以前它被抄在 render.mjs 和 list.html 里两份 —— 加第三个页面的时候
// 抄第三份只会让它们越走越远。
//
// 顶栏只放重要的东西。「日志」不重要，放页脚去了（见 lib/footer.mjs）。

import { SHARE_BUTTON } from "./share.mjs";
import { READER_BUTTON } from "./reader.mjs";

// current: "article" | "changelog" | "" —— 当前在哪一节，链接就标出来。
// extra: 插在 RSS 后面、靠右那一组之前的额外内容（文章页的「目录」按钮）。
export function topbar(current = "", extra = "") {
  const mark = (key, href, label) =>
    `<a href="${href}"${current === key ? ' aria-current="page"' : ""}>${label}</a>`;
  return `<nav class="tide-topbar">
      <a href="/">← 潮汐 · Tides</a>
      ${mark("article", "/article/", "文章")}
      <a href="/article/feed.xml">RSS</a>
      ${extra}
      <span class="tide-topbar-spacer"></span>
      ${SHARE_BUTTON}
      ${READER_BUTTON}
    </nav>`;
}
