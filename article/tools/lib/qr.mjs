// 二维码生成 —— 字节模式，纠错等级 M，版本 1–10。
//
// 为什么自己写一个：
//
//   1. 运行时的二维码服务会把文章地址交给第三方的服务器。这个站是静态的，
//      地址是公开的，但「不发出去」这件事本身值得守住。
//   2. 构建期生成 SVG 没有运行时依赖 —— 页面里就是一段 <svg>，离线也能扫。
//   3. 这个仓库不引新依赖：package.json 只有 express。
//
// 生成的 SVG 是「viewBox = 模块数」的矢量图，配 shape-rendering="crispEdges"，
// 放大不会糊。

// ---- GF(256) 与里德-所罗门码 -------------------------------------------------

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d; // QR 用的本原多项式
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

// 多项式相乘。g[0] 是最高次项的系数。
function polyMul(a, b) {
  const out = new Array(a.length + b.length - 1).fill(0);
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) out[i + j] ^= gfMul(a[i], b[j]);
  }
  return out;
}

// 纠错用的生成多项式：∏(x - α^i)，i = 0..n-1。
function rsGenerator(n) {
  let g = [1];
  for (let i = 0; i < n; i++) g = polyMul(g, [1, EXP[i]]);
  return g;
}

// 数据码字 + 纠错码字。返回的纠错码字就是多项式除法的余数。
function rsRemainder(data, ecLen) {
  const gen = rsGenerator(ecLen);
  const buf = data.concat(new Array(ecLen).fill(0));
  for (let i = 0; i < data.length; i++) {
    const coef = buf[i];
    if (coef === 0) continue;
    for (let j = 0; j < gen.length; j++) buf[i + j] ^= gfMul(gen[j], coef);
  }
  return buf.slice(data.length);
}

// ---- 版本表（纠错等级 M）----------------------------------------------------

// [每块纠错码字数, 组1块数, 组1数据码字, 组2块数, 组2数据码字]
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

// 校正图形（对齐图案）的中心坐标。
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

// 数据区末尾多出来的空位（版本 1–10 只需要这几档）。
function remainderBits(version) {
  if (version === 1) return 0;
  if (version <= 6) return 7;
  if (version <= 13) return 0;
  if (version <= 20) return 3;
  if (version <= 27) return 4;
  if (version <= 34) return 3;
  return 0;
}

// 纠错等级 M 的格式信息位（等级 L=01, M=00, Q=11, H=10）。
const EC_M = 0b00;

function totalDataCodewords(version) {
  const [ecLen, g1, g1Data, g2, g2Data] = BLOCKS_M[version];
  return g1 * g1Data + g2 * g2Data;
}

// 字节模式下能装多少字节：模式指示符 4 位 + 字符计数指示符（版本 1–9 是 8 位，
// 10 以上是 16 位）。
function byteCapacity(version) {
  const countBits = version <= 9 ? 8 : 16;
  return totalDataCodewords(version) - 2 - (countBits === 16 ? 1 : 0);
}

// ---- 数据编码 ----------------------------------------------------------------

function utf8Bytes(text) {
  return Array.from(Buffer.from(String(text), "utf8"));
}

function pickVersion(byteLen) {
  for (let v = 1; v <= 10; v++) {
    if (byteLen <= byteCapacity(v)) return v;
  }
  throw new Error(`内容太长，放不进版本 10 的二维码（${byteLen} 字节）`);
}

function encodeData(bytes, version) {
  const capacity = totalDataCodewords(version);
  const bits = [];
  const push = (value, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };

  push(0b0100, 4); // 字节模式
  push(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) push(b, 8);

  // 结束符：最多 4 个 0，装不下就少放。
  const limit = capacity * 8;
  for (let i = 0; i < 4 && bits.length < limit; i++) bits.push(0);
  // 补齐到整字节。
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    codewords.push(b);
  }
  // 交替填充 0xEC / 0x11 直到填满。
  const PAD = [0xec, 0x11];
  for (let i = 0; codewords.length < capacity; i++) codewords.push(PAD[i % 2]);
  return codewords;
}

// 分块、算纠错、再交错。
function interleave(dataCodewords, version) {
  const [ecLen, g1Blocks, g1Data, g2Blocks, g2Data] = BLOCKS_M[version];
  const blocks = [];
  let offset = 0;
  for (let i = 0; i < g1Blocks; i++) {
    blocks.push(dataCodewords.slice(offset, offset + g1Data));
    offset += g1Data;
  }
  for (let i = 0; i < g2Blocks; i++) {
    blocks.push(dataCodewords.slice(offset, offset + g2Data));
    offset += g2Data;
  }
  const eccs = blocks.map((b) => rsRemainder(b, ecLen));

  const out = [];
  const maxData = Math.max(...blocks.map((b) => b.length));
  for (let i = 0; i < maxData; i++) {
    for (const b of blocks) if (i < b.length) out.push(b[i]);
  }
  for (let i = 0; i < ecLen; i++) {
    for (const e of eccs) out.push(e[i]);
  }
  return out;
}

// ---- 矩阵 --------------------------------------------------------------------

// 一个位置：0 = 白，1 = 黑，null = 还没放东西。
function blankMatrix(size) {
  return Array.from({ length: size }, () => new Array(size).fill(null));
}

// 格式信息（15 位）与版本信息（18 位）的 BCH 编码。
function bch15(value) {
  let d = value << 10;
  for (let i = 4; i >= 0; i--) {
    if ((d >>> (i + 10)) & 1) d ^= 0b10100110111 << i;
  }
  return ((value << 10) | d) ^ 0b101010000010010;
}

function bch18(value) {
  let d = value << 12;
  for (let i = 5; i >= 0; i--) {
    if ((d >>> (i + 12)) & 1) d ^= 0b1111100100101 << i;
  }
  return (value << 12) | d;
}

/**
 * 生成二维码矩阵。
 * @returns {{size:number, version:number, modules:number[][], reserved:boolean[][]}}
 */
export function qrMatrix(text) {
  const bytes = utf8Bytes(text);
  const version = pickVersion(bytes.length);
  const size = 17 + 4 * version;
  const modules = blankMatrix(size);
  const reserved = Array.from({ length: size }, () => new Array(size).fill(false));

  const put = (x, y, dark) => {
    modules[y][x] = dark ? 1 : 0;
    reserved[y][x] = true;
  };

  // 三个定位图形（7×7）加它们的白边。
  const finder = (ox, oy) => {
    for (let dy = -1; dy <= 7; dy++) {
      for (let dx = -1; dx <= 7; dx++) {
        const x = ox + dx;
        const y = oy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const inBox = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6;
        const ring = dx === 0 || dx === 6 || dy === 0 || dy === 6;
        const core = dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4;
        put(x, y, inBox && (ring || core));
      }
    }
  };
  finder(0, 0);
  finder(size - 7, 0);
  finder(0, size - 7);

  // 校正图形（5×5）。与定位图形重叠的三个位置跳过。
  const centers = ALIGN[version];
  for (const cy of centers) {
    for (const cx of centers) {
      const nearFinder =
        (cx <= 8 && cy <= 8) ||
        (cx <= 8 && cy >= size - 9) ||
        (cx >= size - 9 && cy <= 8);
      if (nearFinder) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const ring = Math.max(Math.abs(dx), Math.abs(dy));
          put(cx + dx, cy + dy, ring !== 1);
        }
      }
    }
  }

  // 定时图形：第 6 行与第 6 列。
  for (let i = 8; i < size - 8; i++) {
    if (!reserved[6][i]) put(i, 6, i % 2 === 0);
    if (!reserved[i][6]) put(6, i, i % 2 === 0);
  }

  // 格式信息的位置先占住 —— 数据不能放这儿，值最后再填。
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) reserved[8][i] = true;
    if (i !== 6) reserved[i][8] = true;
  }
  for (let i = 0; i < 8; i++) {
    reserved[size - 1 - i][8] = true;
    reserved[8][size - 1 - i] = true;
  }
  reserved[size - 8][8] = true; // 固定的黑色模块

  // 版本信息（版本 7 以上才有）。
  if (version >= 7) {
    for (let i = 0; i < 18; i++) {
      const a = Math.floor(i / 3);
      const b = (i % 3) + size - 11;
      reserved[b][a] = true;
      reserved[a][b] = true;
    }
  }

  // 放数据：从右下角起，两列一组竖着走，走完一组换方向。
  const codewords = interleave(encodeData(bytes, version), version);
  const totalBits = codewords.length * 8 + remainderBits(version);
  let bitIdx = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // 竖向定时图形那一列跳过
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = upward ? size - 1 - vert : vert;
        if (reserved[y][x]) continue;
        let bit = 0;
        if (bitIdx < totalBits) {
          bit = (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
          bitIdx++;
        }
        modules[y][x] = bit;
      }
    }
    upward = !upward;
  }

  // 八个掩码里挑罚分最低的那个。
  let best = null;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = applyMask(modules, reserved, mask);
    const score = penalty(candidate);
    if (!best || score < best.score) best = { score, mask, matrix: candidate };
  }
  const out = best.matrix;

  // 格式信息：掩码号定下来之后才知道该写什么。
  //
  // 位置按 ISO 18004 §8.9（第一份拷贝在左上角定位图形边上）：
  // 第 0–5 位在第 8 列，第 6 位在 (8,7)，第 7 位在 (8,8)，第 8 位在 (7,8)，
  // 第 9–14 位在第 8 行。
  // 第二份拷贝是它的镜像：第 0–7 位在第 8 行靠右，第 8–14 位在第 8 列靠下。
  //
  // 注意写的是 out（加了掩码的那份），不是 modules —— 写错地方的话
  // 扫码枪读不到纠错等级和掩码号，整张图就废了。
  const format = bch15((EC_M << 3) | best.mask);
  const bit = (i) => (format >> i) & 1;
  const setOut = (x, y, dark) => {
    out[y][x] = dark ? 1 : 0;
  };
  for (let i = 0; i <= 5; i++) setOut(8, i, bit(i));
  setOut(8, 7, bit(6));
  setOut(8, 8, bit(7));
  setOut(7, 8, bit(8));
  for (let i = 9; i <= 14; i++) setOut(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) setOut(size - 1 - i, 8, bit(i));
  for (let i = 8; i <= 14; i++) setOut(8, size - 15 + i, bit(i));
  setOut(8, size - 8, true); // 固定黑色模块

  // 版本信息。
  if (version >= 7) {
    const vinfo = bch18(version);
    for (let i = 0; i < 18; i++) {
      const a = Math.floor(i / 3);
      const b = (i % 3) + size - 11;
      const on = (vinfo >> i) & 1;
      out[b][a] = on;
      out[a][b] = on;
    }
  }

  return { size, version, modules: out, reserved };
}

// ---- 掩码与罚分 --------------------------------------------------------------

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

function applyMask(modules, reserved, mask) {
  const size = modules.length;
  const out = blankMatrix(size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      out[y][x] = reserved[y][x] ? modules[y][x] : modules[y][x] ^ (maskAt(mask, x, y) ? 1 : 0);
    }
  }
  return out;
}

// 四条罚分规则（ISO 18004 §8.8.2）。分数越低越好。
function penalty(m) {
  const size = m.length;
  let score = 0;

  // 规则 1：同一行/列里连续 5 个以上同色。
  const runScore = (line) => {
    let s = 0;
    let run = 1;
    for (let i = 1; i < line.length; i++) {
      if (line[i] === line[i - 1]) run++;
      else {
        if (run >= 5) s += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) s += 3 + (run - 5);
    return s;
  };
  for (let y = 0; y < size; y++) score += runScore(m[y]);
  for (let x = 0; x < size; x++) score += runScore(m.map((row) => row[x]));

  // 规则 2：2×2 同色块。
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const v = m[y][x];
      if (v === m[y][x + 1] && v === m[y + 1][x] && v === m[y + 1][x + 1]) score += 3;
    }
  }

  // 规则 3：1011101 0000 这类图案。
  const P1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
  const P2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
  const matches = (line, pat) => {
    for (let i = 0; i + pat.length <= line.length; i++) {
      let ok = true;
      for (let j = 0; j < pat.length; j++) {
        if (line[i + j] !== pat[j]) { ok = false; break; }
      }
      if (ok) return true;
    }
    return false;
  };
  for (let y = 0; y < size; y++) {
    const line = m[y];
    if (matches(line, P1) || matches(line, P2)) score += 40;
  }
  for (let x = 0; x < size; x++) {
    const line = m.map((row) => row[x]);
    if (matches(line, P1) || matches(line, P2)) score += 40;
  }

  // 规则 4：黑块比例偏离 50%。
  let dark = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (m[y][x]) dark++;
  const percent = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(percent - 50) / 5) * 10;

  return score;
}

// ---- SVG ---------------------------------------------------------------------

/**
 * 生成二维码的 SVG 字符串。
 * @param {string} text 二维码里的文字（这里是文章地址）
 * @param {{size?:number, label?:string, quiet?:number}} [opts]
 */
export function qrSvg(text, opts = {}) {
  const { size: px = 208, label = "二维码", quiet = 4 } = opts;
  const { size, modules } = qrMatrix(text);

  // 每一行里连续的黑色模块合成一段横线 —— 比一个模块一个 rect 小得多。
  let path = "";
  for (let y = 0; y < size; y++) {
    let x = 0;
    while (x < size) {
      if (!modules[y][x]) { x++; continue; }
      let run = 1;
      while (x + run < size && modules[y][x + run]) run++;
      path += `M${x} ${y}h${run}v1h-${run}z`;
      x += run;
    }
  }

  // 四圈留白。少了这圈白，微信和相机都认不出来 —— 这是规范里硬性要求的。
  const span = size + quiet * 2;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" class="tide-share-qr" ` +
    `viewBox="0 0 ${span} ${span}" width="${px}" height="${px}" ` +
    `shape-rendering="crispEdges" role="img" aria-label="${label}">` +
    `<rect width="${span}" height="${span}" fill="#ffffff"/>` +
    `<path transform="translate(${quiet},${quiet})" d="${path}" fill="#000000"/>` +
    `</svg>`
  );
}
