/**
 * A small QR code encoder, written here so the join link never goes to a third-party library or service:
 * byte mode, error correction level M, versions 1 to 10 (enough for a room link of about 210 characters).
 * The structure follows ISO/IEC 18004; the unit test decodes its output with an independent reader.
 */

const ECC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
export const MAX_VERSION = 10;

const bit = (n: number, i: number): boolean => ((n >>> i) & 1) !== 0;

function rawModules(v: number): number {
  let n = (16 * v + 128) * v + 64;
  if (v >= 2) {
    const a = Math.floor(v / 7) + 2;
    n -= (25 * a - 10) * a - 55;
    if (v >= 7) n -= 36;
  }
  return n;
}
const dataCodewords = (v: number): number =>
  Math.floor(rawModules(v) / 8) - (ECC_PER_BLOCK[v] as number) * (BLOCKS[v] as number);

function gfMul(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

function rsDivisor(degree: number): number[] {
  const out = new Array<number>(degree).fill(0);
  out[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      out[j] = gfMul(out[j] as number, root);
      if (j + 1 < degree) out[j] = (out[j] as number) ^ (out[j + 1] as number);
    }
    root = gfMul(root, 2);
  }
  return out;
}

function rsRemainder(data: number[], divisor: number[]): number[] {
  const rem = divisor.map(() => 0);
  for (const b of data) {
    const factor = b ^ (rem.shift() as number);
    rem.push(0);
    divisor.forEach((c, i) => {
      rem[i] = (rem[i] as number) ^ gfMul(c, factor);
    });
  }
  return rem;
}

function interleave(data: number[], v: number): number[] {
  const blocks = BLOCKS[v] as number;
  const eccLen = ECC_PER_BLOCK[v] as number;
  const raw = Math.floor(rawModules(v) / 8);
  const shortCount = blocks - (raw % blocks);
  const shortLen = Math.floor(raw / blocks);
  const divisor = rsDivisor(eccLen);
  const parts: number[][] = [];
  for (let i = 0, k = 0; i < blocks; i++) {
    const dat = data.slice(k, k + shortLen - eccLen + (i < shortCount ? 0 : 1));
    k += dat.length;
    const ecc = rsRemainder(dat, divisor);
    if (i < shortCount) dat.push(0);
    parts.push([...dat, ...ecc]);
  }
  const out: number[] = [];
  for (let i = 0; i < (parts[0] as number[]).length; i++) {
    parts.forEach((p, j) => {
      if (i !== shortLen - eccLen || j >= shortCount) out.push(p[i] as number);
    });
  }
  return out;
}

function toData(text: string, v: number): number[] {
  const bytes = [...new TextEncoder().encode(text)];
  const bits: number[] = [];
  const put = (value: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  put(0b0100, 4);
  put(bytes.length, v < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  const capacity = dataCodewords(v) * 8;
  put(0, Math.min(4, capacity - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);
  const out: number[] = [];
  for (let i = 0; i < bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let pad = 0xec; out.length < dataCodewords(v); pad ^= 0xec ^ 0x11) out.push(pad);
  return out;
}

function pickVersion(text: string): number {
  const n = new TextEncoder().encode(text).length;
  for (let v = 1; v <= MAX_VERSION; v++) {
    const header = 4 + (v < 10 ? 8 : 16);
    if (header + n * 8 <= dataCodewords(v) * 8) return v;
  }
  throw new RangeError("Text too long for this QR encoder");
}

/** Rows of dark (true) and light (false) modules, without the quiet zone. */
export function qrMatrix(text: string): boolean[][] {
  const v = pickVersion(text);
  const size = v * 4 + 17;
  const m = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const fn = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const setFn = (x: number, y: number, dark: boolean) => {
    (m[y] as boolean[])[x] = dark;
    (fn[y] as boolean[])[x] = true;
  };
  for (let i = 0; i < size; i++) {
    setFn(6, i, i % 2 === 0);
    setFn(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ] as const) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        const x = cx + dx;
        const y = cy + dy;
        if (x >= 0 && x < size && y >= 0 && y < size) setFn(x, y, d !== 2 && d !== 4);
      }
    }
  }
  const aligns: number[] = [];
  if (v > 1) {
    const n = Math.floor(v / 7) + 2;
    const step = Math.ceil((v * 4 + 4) / (n * 2 - 2)) * 2;
    for (let p = size - 7; aligns.length < n - 1; p -= step) aligns.unshift(p);
    aligns.unshift(6);
  }
  aligns.forEach((cx, i) => {
    aligns.forEach((cy, j) => {
      const last = aligns.length - 1;
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++)
          setFn(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    });
  });
  const drawFormat = (mask: number) => {
    // Level M is 0b00; the mask follows it, then ten BCH check bits and the fixed XOR pattern.
    const data = mask;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    for (let i = 0; i <= 5; i++) setFn(8, i, bit(bits, i));
    setFn(8, 7, bit(bits, 6));
    setFn(8, 8, bit(bits, 7));
    setFn(7, 8, bit(bits, 8));
    for (let i = 9; i < 15; i++) setFn(14 - i, 8, bit(bits, i));
    for (let i = 0; i < 8; i++) setFn(size - 1 - i, 8, bit(bits, i));
    for (let i = 8; i < 15; i++) setFn(8, size - 15 + i, bit(bits, i));
    setFn(8, size - 8, true);
  };
  drawFormat(0);
  if (v >= 7) {
    let rem = v;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (v << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFn(a, b, bit(bits, i));
      setFn(b, a, bit(bits, i));
    }
  }
  const codewords = interleave(toData(text, v), v);
  let k = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
        if (!(fn[y] as boolean[])[x] && k < codewords.length * 8) {
          (m[y] as boolean[])[x] = bit(codewords[k >>> 3] as number, 7 - (k & 7));
          k++;
        }
      }
    }
  }
  const flip = (mask: number) => {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if ((fn[y] as boolean[])[x]) continue;
        const inv = [
          (x + y) % 2 === 0,
          y % 2 === 0,
          x % 3 === 0,
          (x + y) % 3 === 0,
          (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
          ((x * y) % 2) + ((x * y) % 3) === 0,
          (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
          (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
        ][mask];
        if (inv) (m[y] as boolean[])[x] = !(m[y] as boolean[])[x];
      }
    }
  };
  let best = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < 8; mask++) {
    flip(mask);
    drawFormat(mask);
    const score = penalty(m);
    if (score < bestScore) {
      best = mask;
      bestScore = score;
    }
    flip(mask);
  }
  flip(best);
  drawFormat(best);
  return m;
}

/** Scores runs of one colour, 2×2 blocks, finder-like patterns and colour imbalance; the lowest score reads best. */
function penalty(m: boolean[][]): number {
  const n = m.length;
  let score = 0;
  const line = (get: (i: number) => boolean) => {
    let run = 1;
    for (let i = 1; i < n; i++) {
      if (get(i) === get(i - 1)) {
        run++;
        if (run === 5) score += 3;
        else if (run > 5) score++;
      } else run = 1;
    }
    const s = Array.from({ length: n }, (_, i) => (get(i) ? "1" : "0")).join("");
    for (const pat of ["10111010000", "00001011101"]) {
      let at = s.indexOf(pat);
      while (at >= 0) {
        score += 40;
        at = s.indexOf(pat, at + 1);
      }
    }
  };
  for (let i = 0; i < n; i++) {
    line((j) => (m[i] as boolean[])[j] as boolean);
    line((j) => (m[j] as boolean[])[i] as boolean);
  }
  let dark = 0;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const c = (m[y] as boolean[])[x];
      if (c) dark++;
      if (
        x + 1 < n &&
        y + 1 < n &&
        c === (m[y] as boolean[])[x + 1] &&
        c === (m[y + 1] as boolean[])[x] &&
        c === (m[y + 1] as boolean[])[x + 1]
      )
        score += 3;
    }
  }
  score += Math.floor(Math.abs((dark * 20) / (n * n) - 10)) * 10;
  return score;
}

/** An SVG string for the matrix, with a four-module quiet zone, in Ink on Paper. */
export function qrSvg(text: string, label: string): string {
  const m = qrMatrix(text);
  const q = 4;
  const size = m.length + q * 2;
  let d = "";
  for (const [y, row] of m.entries())
    for (const [x, dark] of row.entries()) if (dark) d += `M${x + q} ${y + q}h1v1h-1z`;
  return `<svg class="qr" viewBox="0 0 ${size} ${size}" role="img" aria-label="${label.replace(/"/g, "&quot;")}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#f5f6ff"/><path d="${d}" fill="#17153b"/></svg>`;
}
