// 二维码的解码器 —— 只在测试里用。
//
// 这不是生产代码，是「反着走一遍」的工具：把二维码的矩阵读回文字。
// 编码器写进去的东西，只有原样读回来才能说明它写对了 ——
// 而二维码最怕的就是「看起来对，扫不出」。
//
// 读回来的四步：读格式信息（纠错等级与掩码号）→ 反掩码 → 反交织 →
// 解析字节模式。哪一步错了都凑不回原文。

const BLOCKS_M = {
  1: [10, 1, 16, 0, 0],
  2: [16, 1, 28, 0, 0],
  3: [26, 1, 44, 0, 0],
  4: [18, 2, 32, 0, 0],
  5: [24, 2, 43, 0, 0],
  6: [16, 4, 27, 0, 0],
  7: [18, 4, 31, 0, 0],
  8: [22, 2, 38, 2, 39],
  9: [22, 3, 36, 2, 37],
  10: [26, 4, 43, 1, 44],
};

const ALIGN = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};

function maskAt(mask, x, y) {
  switch (mask) {
    case 0: return (x + y) % 2 === 0;
    case 1: return y % 2 === 0;
    case 2: return x % 3 === 0;
    case 3: return (x + y) % 3 === 0;
    case 4: return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
    case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    default: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
  }
}

// 功能图形占掉了哪些格子 —— 数据不能放进去。
function reservedMap(version) {
  const size = 17 + 4 * version;
  const reserved = Array.from({ length: size }, () => new Array(size).fill(false));
  const mark = (x, y) => {
    if (x >= 0 && y >= 0 && x < size && y < size) reserved[y][x] = true;
  };
  // 三个定位图形加白边
  for (let dy = -1; dy <= 7; dy++) {
    for (let dx = -1; dx <= 7; dx++) {
      mark(dx, dy);
      mark(size - 7 + dx, dy);
      mark(dx, size - 7 + dy);
    }
  }
  // 校正图形
  for (const cy of ALIGN[version]) {
    for (const cx of ALIGN[version]) {
      const nearFinder =
        (cx <= 8 && cy <= 8) ||
        (cx <= 8 && cy >= size - 9) ||
        (cx >= size - 9 && cy <= 8);
      if (nearFinder) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) mark(cx + dx, cy + dy);
      }
    }
  }
  // 定时图形
  for (let i = 8; i < size - 8; i++) {
    mark(i, 6);
    mark(6, i);
  }
  // 格式信息与固定黑色模块
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      mark(8, i);
      mark(i, 8);
    }
  }
  for (let i = 0; i < 8; i++) {
    mark(8, size - 1 - i);
    mark(size - 1 - i, 8);
  }
  mark(8, size - 8);
  // 版本信息
  if (version >= 7) {
    for (let i = 0; i < 18; i++) {
      const a = Math.floor(i / 3);
      const b = (i % 3) + size - 11;
      mark(b, a);
      mark(a, b);
    }
  }
  return reserved;
}

/**
 * 把二维码矩阵读回来。只认字节模式（这个项目只用它装网址）。
 * @param {number[][]} modules 矩阵，modules[y][x]，1 是黑
 */
export function decodeModules(modules) {
  const size = modules.length;
  if (size < 21 || (size - 17) % 4 !== 0) {
    throw new Error(`这不像一个二维码矩阵（${size}×${size}）`);
  }
  const version = (size - 17) / 4;
  if (!BLOCKS_M[version]) throw new Error(`版本 ${version} 不在解码范围内`);
  const at = (x, y) => modules[y][x];

  // 格式信息（两份拷贝必须一致）
  const copy = [];
  for (let i = 0; i <= 5; i++) copy[i] = at(8, i);
  copy[6] = at(8, 7);
  copy[7] = at(8, 8);
  copy[8] = at(7, 8);
  for (let i = 9; i <= 14; i++) copy[i] = at(14 - i, 8);
  let format = 0;
  for (let i = 0; i < 15; i++) format |= copy[i] << i;
  const unmasked = format ^ 0b101010000010010;
  const ecLevel = (unmasked >> 13) & 3;
  const mask = (unmasked >> 10) & 7;

  const copy2 = [];
  for (let i = 0; i < 8; i++) copy2[i] = at(size - 1 - i, 8);
  for (let i = 8; i <= 14; i++) copy2[i] = at(8, size - 15 + i);
  let format2 = 0;
  for (let i = 0; i < 15; i++) format2 |= copy2[i] << i;

  // 反掩码 + 顺着同样的路线把数据位读出来
  const reserved = reservedMap(version);
  const bits = [];
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = upward ? size - 1 - vert : vert;
        if (reserved[y][x]) continue;
        let bit = at(x, y);
        if (maskAt(mask, x, y)) bit ^= 1;
        bits.push(bit);
      }
    }
    upward = !upward;
  }

  // 反交织
  const [ecLen, g1, g1Data, g2, g2Data] = BLOCKS_M[version];
  const lens = [];
  for (let i = 0; i < g1; i++) lens.push(g1Data);
  for (let i = 0; i < g2; i++) lens.push(g2Data);
  const totalData = g1 * g1Data + g2 * g2Data;
  const codewords = [];
  for (let i = 0; i < totalData; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | (bits[i * 8 + j] || 0);
    codewords.push(b);
  }
  const blocks = lens.map(() => []);
  let idx = 0;
  for (let i = 0; i < Math.max(...lens); i++) {
    for (let b = 0; b < blocks.length; b++) {
      if (i < lens[b]) blocks[b].push(codewords[idx++]);
    }
  }
  const data = [];
  for (const b of blocks) data.push(...b);

  // 字节模式
  const dbits = [];
  for (const c of data) for (let j = 7; j >= 0; j--) dbits.push((c >> j) & 1);
  const mode = dbits.slice(0, 4).reduce((a, b) => (a << 1) | b, 0);
  const countLen = version <= 9 ? 8 : 16;
  const count = dbits.slice(4, 4 + countLen).reduce((a, b) => (a << 1) | b, 0);
  const bytes = [];
  for (let i = 0; i < count; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | dbits[4 + countLen + i * 8 + j];
    bytes.push(b);
  }

  return {
    version,
    size,
    ecLevel,
    mask,
    formatCopiesMatch: format === format2,
    mode,
    count,
    text: Buffer.from(bytes).toString("utf8"),
  };
}

/**
 * 把二维码的 SVG 抠回模块矩阵。
 * SVG 里的横线是 Mx y hL v1 h-L z —— 一行里连续的黑模块合成一段。
 * 路径上的坐标就是模块坐标（留白是靠 <g transform> 平移的，不在坐标里），
 * 所以矩阵是 size×size，size = viewBox 减去两边的留白。
 */
export function modulesFromSvg(svg, quiet = 4) {
  const path = svg.match(/<path[^>]*\sd="([^"]*)"/);
  if (!path) throw new Error("SVG 里没有路径");
  const viewBox = svg.match(/viewBox="0 0 (\d+) (\d+)"/);
  if (!viewBox) throw new Error("SVG 里没有 viewBox");
  const size = Number(viewBox[1]) - quiet * 2;
  const modules = Array.from({ length: size }, () => new Array(size).fill(0));
  for (const m of path[1].matchAll(/M(\d+) (\d+)h(\d+)/g)) {
    const x = Number(m[1]);
    const y = Number(m[2]);
    const len = Number(m[3]);
    for (let i = 0; i < len; i++) modules[y][x + i] = 1;
  }
  return modules;
}
