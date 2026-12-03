// articles.json 的形状是 { "articles": Meta[] }。合并规则：
//   · 同 slug 的条目被新条目覆盖（重跑 /xbook 后正文变了，要能更新）
//   · 但人工标注的 promo_cut 不覆盖 —— 那是人决定的，不能因为重新发布就丢掉
//   · 结果按发布时间倒序

export function mergeManifest(existing, entry) {
  const list =
    existing && Array.isArray(existing.articles) ? existing.articles.slice() : [];

  const i = list.findIndex((x) => x.slug === entry.slug);
  if (i === -1) {
    list.push(entry);
  } else {
    const old = list[i];
    const incoming = entry.promo_cut || [];
    list[i] = {
      ...entry,
      promo_cut: incoming.length ? incoming : old.promo_cut || [],
    };
  }

  list.sort((x, y) => {
    if (x.published === y.published) return 0;
    return x.published < y.published ? 1 : -1;
  });

  return { articles: list };
}
