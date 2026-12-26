// 一个够用的迷你 DOM —— 只为跑索引页那段运行时脚本。
//
// 为什么自己搭而不是用 jsdom：仓库的测试不装依赖（CI 里连 npm install
// 都不跑，只 node --test），所以 jsdom 在 CI 上根本不在。自己搭一个，
// 只实现那段脚本真正用到的 API，够测就行。

class El {
  constructor(tag) {
    this.tagName = tag ? tag.toUpperCase() : null;
    this.nodeType = 1;
    this.attrs = {};
    this.children = [];
    this.parentElement = null;
    this.className = "";
    this.hidden = false;
    this.open = false;
    this.value = "";
    this._text = null;
    this._handlers = {};
  }

  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  hasAttribute(k) { return k in this.attrs; }

  appendChild(child) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  insertBefore(child, before) {
    child.parentElement = this;
    const at = this.children.indexOf(before);
    if (at === -1) this.children.push(child);
    else this.children.splice(at, 0, child);
    return child;
  }

  remove() {
    if (!this.parentElement) return;
    const p = this.parentElement;
    p.children = p.children.filter((c) => c !== this);
    this.parentElement = null;
  }

  get textContent() {
    if (this._text !== null) return this._text;
    return this.children.map((c) => c.textContent).join("");
  }
  set textContent(v) {
    this._text = String(v);
    this.children = [];
  }

  matches(sel) {
    return parseSel(sel).every((part) => matchCompound(this, part));
  }

  querySelectorAll(sel) {
    const parts = parseSel(sel);
    const out = [];
    const walk = (el, ancestors) => {
      for (const c of el.children) {
        if (c.nodeType !== 1) continue;
        // 后代组合子：从右往左匹配，每一段都要在某条祖先链上。
        const chain = ancestors.concat([c]);
        if (matchChain(c, chain, parts)) out.push(c);
        walk(c, chain);
      }
    };
    walk(this, []);
    return out;
  }

  closest(sel) {
    let el = this;
    while (el) {
      if (el.nodeType === 1 && el.matches(sel)) return el;
      el = el.parentElement;
    }
    return null;
  }

  addEventListener(type, fn) {
    (this._handlers[type] = this._handlers[type] || []).push(fn);
  }

  dispatch(type, ev = {}) {
    (this._handlers[type] || []).forEach((fn) => fn({ target: ev.target || this, ...ev }));
  }
}

// 把选择器拆成「后代组合」的若干段：".tide-nav-group a[data-slug]" ->
// [".tide-nav-group", "a[data-slug]"]。
function parseSel(sel) {
  return String(sel)
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => {
      const tagMatch = /^[a-zA-Z][\w-]*/.exec(part);
      const tag = tagMatch ? tagMatch[0].toUpperCase() : null;
      const rest = tagMatch ? part.slice(tagMatch[0].length) : part;
      const classes = (rest.match(/\.[\w-]+/g) || []).map((c) => c.slice(1));
      const attrs = (rest.match(/\[[^\]]+\]/g) || []).map((a) => a.slice(1, -1));
      return { tag, classes, attrs };
    });
}

function matchCompound(el, part) {
  if (part.tag && el.tagName !== part.tag) return false;
  const cls = String(el.className || "").split(/\s+/).filter(Boolean);
  for (const c of part.classes) if (!cls.includes(c)) return false;
  for (const a of part.attrs) if (!(a in el.attrs)) return false;
  return true;
}

// chain 的最后一个是 el 自己，往前是它的祖先。
function matchChain(el, chain, parts) {
  let idx = parts.length - 1;
  if (!matchCompound(el, parts[idx])) return false;
  idx--;
  let ci = chain.length - 2;
  while (idx >= 0) {
    if (ci < 0) return false;
    if (matchCompound(chain[ci], parts[idx])) idx--;
    ci--;
  }
  return true;
}

export class Dom {
  constructor() {
    this.root = new El(null);
    this.documentElement = this.root;
  }

  createElement(tag) { return new El(tag); }

  createTextNode(text) {
    return { nodeType: 3, textContent: String(text), children: [] };
  }

  getElementById(id) {
    return this.root.querySelectorAll("[id]").find((el) => el.getAttribute("id") === id) || null;
  }

  querySelectorAll(sel) { return this.root.querySelectorAll(sel); }
}

/**
 * localStorage 的替身 —— 索引页脚本把样式和排列记在里面。
 */
export function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => map.clear(),
  };
}

/**
 * 在给定的 document / localStorage 下跑一段脚本，然后把全局还原。
 *
 * localStorage 用 defineProperty 换掉 —— Node 自带一个 localStorage，
 * 读它会打「ExperimentalWarning: localStorage is not available」，
 * 而且没有 --localstorage-file 时会抛。所以这里连 getter 都不碰：
 * 用 getOwnPropertyDescriptor 拿到描述符，不去求值它。
 */
export function withGlobals(doc, storage, fn) {
  const realDoc = globalThis.document;
  const lsDesc = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  globalThis.document = doc;
  Object.defineProperty(globalThis, "localStorage", {
    value: storage,
    configurable: true,
    writable: true,
  });
  try {
    return fn();
  } finally {
    globalThis.document = realDoc;
    if (lsDesc) {
      Object.defineProperty(globalThis, "localStorage", lsDesc);
    } else {
      delete globalThis.localStorage;
    }
  }
}
