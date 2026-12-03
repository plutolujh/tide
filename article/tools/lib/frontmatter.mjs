// 解析 x-to-markdown 技能写在文件开头的 YAML frontmatter。
// 它不是完整的 YAML —— 只有一层扁平的 `key: "value"` —— 所以一个正则就够，
// 不值得为它引一个 YAML 依赖。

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
