// 把 /xbook 产物里的颜色字面量换成潮汐的 CSS 变量。
//
// 产物的 HTML 里没有 <style> 块，所有样式都写在元素的 style 属性里，所以只能做
// 字面量替换。调色板是**封闭的** —— 下面这张表覆盖了 5 篇文章里出现的全部 9 个
// 十六进制颜色和 2 个 rgba。表里没有的颜色会被报出来，不会被悄悄放过。

// 属性感知：`background: #ffffff` 和 `color: #fff` 是两回事。
const PALETTE = [
  ["color: #3f3f3f", "color: var(--text-primary)"],
  ["color: #777", "color: var(--text-tertiary)"],
  ["color: #576b95", "color: var(--accent)"],
  ["color: #d14", "color: var(--code-ink)"],
  ["color: #fff", "color: var(--on-accent)"],
  ["color: #0F4C81", "color: var(--accent)"],
  ["background: #ffffff", "background: var(--bg-primary)"],
  ["background: #f7f7f7", "background: var(--bg-secondary)"],
  ["background: #0F4C81", "background: var(--accent)"],
  ["background: rgba(27, 31, 35, 0.05)", "background: var(--bg-secondary)"],
  ["background: rgba(0, 0, 0, 0.05)", "background: var(--bg-secondary)"],
  ["border-left: 4px solid #0F4C81", "border-left: 4px solid var(--accent)"],
  ["border-left: 3px solid #0F4C81", "border-left: 3px solid var(--accent)"],
  ["border-bottom: 2px solid #0F4C81", "border-bottom: 2px solid var(--accent)"],
  ["border: 1px solid #dfdfdf", "border: 1px solid var(--border)"],
];

// 替换一个完整的 token —— 后面紧跟字母或数字时不算（比如 `color: #fff` 不该
// 命中 `color: #ffffff` 的前半截）。
function replaceToken(hay, needle, repl) {
  let out = "";
  let i = 0;
  for (;;) {
    const j = hay.indexOf(needle, i);
    if (j === -1) {
      out += hay.slice(i);
      return out;
    }
    const after = hay[j + needle.length];
    if (after && /[0-9a-zA-Z#]/.test(after)) {
      out += hay.slice(i, j + needle.length);
      i = j + needle.length;
      continue;
    }
    out += hay.slice(i, j) + repl;
    i = j + needle.length;
  }
}

// 改某个标签的 style 属性里的一个字面量 —— 只作用在那个标签上。
function inTag(html, tagRe, from, to) {
  return html.replace(tagRe, (tag) => replaceToken(tag, from, to));
}

export function reskin(html) {
  let out = html;

  for (const [from, to] of PALETTE) {
    out = replaceToken(out, from, to);
  }

  // 正文宽度：只改 body 那一个标签。
  out = inTag(out, /<body\b[^>]*>/, "max-width: 860px", "max-width: 720px");

  // 正文字号：容器的 16px 会盖掉 body 的 17px，所以要把容器这一处也改成 17px。
  // 只改 section.container 这一个标签 —— 别处也用 16px 的地方不动。
  out = inTag(out, /<section class="container"[^>]*>/, "font-size: 16px", "font-size: 17px");

  const unknown = [
    ...new Set([
      ...(out.match(/#[0-9a-fA-F]{3,8}\b/g) || []),
      ...(out.match(/rgba?\([^)]*\)/g) || []),
    ]),
  ];

  // 调色板里没有的颜色：把带着它的声明整条去掉，交给站点的 CSS 去管
  // （pre 有自己的 background，正文颜色由 body 继承）。留着原始色值的话，
  // 深色主题下就是一块白底代码块 —— 深色主题里读得到，但跟整页不搭。
  out = dropUnmappedColours(out);

  return { html: out, unknown };
}

// 把 style 属性里带「映射不了的颜色」的声明去掉，其余声明原样留着。
function dropUnmappedColours(html) {
  return html.replace(/<[^>]*\sstyle="[^"]*"[^>]*>/g, (tag) => {
    const m = tag.match(/style="([^"]*)"/);
    if (!m) return tag;
    const kept = m[1]
      .split(";")
      .filter((decl) => !/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/.test(decl))
      .map((decl) => decl.trim())
      .filter(Boolean)
      .join("; ");
    if (kept === m[1]) return tag;
    if (!kept) return tag.replace(/\sstyle="[^"]*"/, "");
    // 末尾那个分号留着 —— 不然每次发布都会在每个 style 属性上差一个字符。
    const tail = m[1].trimEnd().endsWith(";") ? ";" : "";
    return tag.replace(/style="[^"]*"/, `style="${kept}${tail}"`);
  });
}
