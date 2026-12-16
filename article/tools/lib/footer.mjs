// 页脚 —— 列表页、文章页、日志页共用的一份。
//
// 顶栏放重要的东西（「文章」），不重要的放这儿（比如「日志」）。
// 三个页面长得一样，跟顶栏一个道理。

// current: "article" | "changelog" | "" —— 当前在哪一节，链接就标出来。
export function sectionFooter(current = "") {
  const mark = (key, href, label) =>
    `<a href="${href}"${current === key ? ' aria-current="page"' : ""}>${label}</a>`;
  return `<footer class="tide-section-footer">
      ${mark("article", "/article/", "文章")}
      <a href="/article/feed.xml">RSS</a>
      ${mark("changelog", "/article/changelog/", "日志")}
      <span class="tide-section-footer-spacer"></span>
      <span>潮汐 · Tides</span>
    </footer>`;
}
