// 取卡片用的那两套字体，存到本地。
//
// 站点正文里的 Cormorant Garamond / Courier Prime 是运行时从 Google Fonts
// 拉的 —— 但卡片是构建期画的：那次请求慢到 6 秒，排版在字体到位前就定了，
// 卡片会时不时地退回系统字体。这里把字体文件抓下来放进仓库，画卡片时
// 直接用本地的，渲染结果才每次都一样。
//
// 两个字体都是 SIL Open Font License，可以随仓库分发（许可证一并存着）。
//
//   node article/tools/fetch-card-fonts.mjs

import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = fileURLToPath(new URL("./share-card-fonts/", import.meta.url));

// 要哪几个：family / weight / 子集
const WANTED = [
  { family: "Cormorant Garamond", weight: 300, subset: "latin", file: "cormorant-garamond-300-latin.woff2" },
  { family: "Cormorant Garamond", weight: 300, subset: "latin-ext", file: "cormorant-garamond-300-latin-ext.woff2" },
  { family: "Courier Prime", weight: 400, subset: "latin", file: "courier-prime-400-latin.woff2" },
  { family: "Courier Prime", weight: 400, subset: "latin-ext", file: "courier-prime-400-latin-ext.woff2" },
];

const CSS_URL =
  "https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@300;400&family=Courier+Prime:wght@400;700&display=swap";
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

const LICENSES = [
  ["https://raw.githubusercontent.com/google/fonts/main/ofl/cormorantgaramond/OFL.txt", "OFL-cormorant-garamond.txt"],
  ["https://raw.githubusercontent.com/google/fonts/main/ofl/courierprime/OFL.txt", "OFL-courier-prime.txt"],
];

function curl(url, out) {
  execFileSync("curl", ["-sSL", "-A", UA, "--max-time", "60", url, "-o", out], { stdio: "inherit" });
}

mkdirSync(DIR, { recursive: true });

const css = execFileSync("curl", ["-sSL", "-A", UA, "--max-time", "60", CSS_URL], { encoding: "utf8" });

// 把 CSS 拆成一条条 @font-face：family / weight / 子集 / 地址
const faces = [];
for (const block of css.split("@font-face").slice(1)) {
  const family = /font-family:\s*'([^']+)'/.exec(block)?.[1];
  const weight = /font-weight:\s*(\d+)/.exec(block)?.[1];
  const range = /unicode-range:\s*([^;]+);/.exec(block)?.[1] || "";
  const src = /url\((https:[^)]+)\)/.exec(block)?.[1];
  if (!family || !weight || !src) continue;
  const isLatin = range.trim().startsWith("U+0000-00FF");
  const isLatinExt = range.trim().startsWith("U+0100-02BA");
  faces.push({ family, weight: Number(weight), subset: isLatin ? "latin" : isLatinExt ? "latin-ext" : null, src });
}

for (const want of WANTED) {
  const face = faces.find((f) => f.family === want.family && f.weight === want.weight && f.subset === want.subset);
  if (!face) {
    console.error(`✗ 找不到 ${want.family} ${want.weight} ${want.subset}`);
    process.exit(1);
  }
  const out = join(DIR, want.file);
  curl(face.src, out);
  console.log(`✓ ${want.file}`);
}

for (const [url, name] of LICENSES) {
  curl(url, join(DIR, name));
  console.log(`✓ ${name}`);
}
