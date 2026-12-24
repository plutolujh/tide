// 搜索作者名 —— 不管左栏现在按什么排列，都要搜得到。
//
// 之前只有卡片墙按作者名搜（它逐张卡片看 data-author），左栏只看**组**
// 的 data-author。可组的名字按排列来：按作者排列时组名是作者名，
// 按来源/时间/标题排列时整个左栏就一个组、组名是空的 —— 于是搜作者名
// 一个都搜不到，左栏直接说「没有匹配的文章」。
//
// 读者看到的搜索框写的是「搜索标题或作者」，作者名搜不到就是骗人。

import { test } from "node:test";
import assert from "node:assert/strict";
import { renderListPage } from "../tools/lib/list.mjs";
import { INDEX_SCRIPT } from "../tools/lib/index.mjs";
import { Dom, makeStorage, withGlobals } from "./helpers/dom.mjs";

const a1 = { slug: "addyosmani-1", author: "Addy Osmani", authorUrl: "https://x.com/addyosmani", title: "How to ship", url: "/article/addyosmani-1/", published: "2026-01-01T00:00:00+08:00", excerpt: "e", readingMinutes: 5, source: "X" };
const a2 = { slug: "philhchen-1", author: "Phil Chen", authorUrl: "https://x.com/philhchen", title: "Career advice in the age of AI", url: "/article/philhchen-1/", published: "2026-02-01T00:00:00+08:00", excerpt: "e", readingMinutes: 5, source: "X" };

const html = renderListPage([a1, a2]);

// 列表页那段脚本 —— 直接用源码里的那份，别从渲染结果里正则抠
// （页面里还有别���脚本，正则会抠错）。
function scriptOf() {
  return INDEX_SCRIPT.replace(/^<script>/, "").replace(/<\/script>$/, "");
}

// 照着渲染出来的 HTML 摆一棵 DOM 树：控制条、搜索框、左栏（若干组，
// 每组若干链接）、空结果提示。
function buildDom(arrangement) {
  const doc = new Dom();
  const controls = doc.createElement("div");
  controls.setAttribute("id", "tide-list-controls");
  for (const id of ["default", "gallery"]) {
    const b = doc.createElement("button");
    b.setAttribute("data-style", id);
    controls.appendChild(b);
  }
  for (const id of ["author", "site", "date", "title"]) {
    const b = doc.createElement("button");
    b.setAttribute("data-arrange", id);
    controls.appendChild(b);
  }
  const search = doc.createElement("input");
  search.setAttribute("data-tide-search", "");
  search.setAttribute("id", "tide-list-search");
  controls.appendChild(search);
  doc.root.appendChild(controls);

  const nav = doc.createElement("nav");
  nav.setAttribute("id", "tide-nav-index");
  // 按「作者」排列：一组一个作者。其它排列：整个左栏一个组、组名是空的。
  const groupSpecs = arrangement === "author"
    ? [
        { name: "Addy Osmani", items: [{ slug: "addyosmani-1", title: "How to ship", author: "Addy Osmani" }] },
        { name: "Phil Chen", items: [{ slug: "philhchen-1", title: "Career advice in the age of AI", author: "Phil Chen" }] },
      ]
    : [
        { name: "", items: [
          { slug: "addyosmani-1", title: "How to ship", author: "Addy Osmani" },
          { slug: "philhchen-1", title: "Career advice in the age of AI", author: "Phil Chen" },
        ] },
      ];
  for (const g of groupSpecs) {
    const d = doc.createElement("details");
    d.className = "tide-nav-group";
    d.setAttribute("data-author", g.name);
    const s = doc.createElement("summary");
    s.className = "tide-sidebar-group-title";
    s.textContent = g.name;
    d.appendChild(s);
    for (const it of g.items) {
      const a = doc.createElement("a");
      a.setAttribute("data-slug", it.slug);
      a.setAttribute("data-title", it.title);
      a.setAttribute("data-author", it.author);
      a.setAttribute("data-handle", it.slug.split("-")[0]);
      a.setAttribute("data-site", "X");
      a.setAttribute("data-date", "2026-01-01T00:00:00+08:00");
      a.textContent = it.title;
      d.appendChild(a);
    }
    nav.appendChild(d);
  }
  doc.root.appendChild(nav);

  const empty = doc.createElement("p");
  empty.setAttribute("id", "tide-nav-empty");
  empty.textContent = "没有匹配的文章";
  doc.root.appendChild(empty);

  return { doc, search, empty };
}

function searchFor(arrangement, term) {
  const { doc, search, empty } = buildDom(arrangement);
  const storage = makeStorage({ "tide-list-arrange": arrangement });
  return withGlobals(doc, storage, () => {
    new Function(scriptOf())();
    search.value = term;
    search.dispatch("input", { target: search });
    const links = doc.root
      .querySelectorAll(".tide-nav-group a[data-slug]")
      .filter((a) => !a.hidden);
    return { visible: links.map((a) => a.getAttribute("data-title")), empty: !empty.hidden };
  });
}

test("searching by author name finds the article in the left nav", () => {
  const r = searchFor("author", "Phil Chen");
  assert.deepEqual(r.visible, ["Career advice in the age of AI"], "按作者排列时搜作者名要搜得到");
  assert.equal(r.empty, false, "不该说「没有匹配的文章」");
});

test("searching by author name still works when the nav is arranged by title", () => {
  // 按标题排列时整个左栏是一个组、组名是空的 —— 组名里没有作者名，
  // 搜作者名就一个都搜不到了。
  const r = searchFor("title", "Phil Chen");
  assert.deepEqual(r.visible, ["Career advice in the age of AI"], "按标题排列时搜作者名也要搜得到");
  assert.equal(r.empty, false, "不该说「没有匹配的文章」");
});

test("searching by author name still works when the nav is arranged by date or source", () => {
  for (const mode of ["date", "site"]) {
    const r = searchFor(mode, "Phil Chen");
    assert.deepEqual(r.visible, ["Career advice in the age of AI"], `按${mode}排列时搜作者名要搜得到`);
    assert.equal(r.empty, false, `按${mode}排列时不该说「没有匹配的文章」`);
  }
});

test("searching by title keeps working in every arrangement", () => {
  for (const mode of ["author", "site", "date", "title"]) {
    const r = searchFor(mode, "Career advice");
    assert.deepEqual(r.visible, ["Career advice in the age of AI"], `按${mode}排列时搜标题要搜得到`);
  }
});

test("an author name that matches nothing still finds nothing", () => {
  for (const mode of ["author", "site", "date", "title"]) {
    const r = searchFor(mode, "Nobody Here");
    assert.deepEqual(r.visible, [], `按${mode}排列时不该凭空搜出东西`);
    assert.equal(r.empty, true, `按${mode}排列时该说「没有匹配的文章」`);
  }
});
