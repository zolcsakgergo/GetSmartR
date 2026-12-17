/** Seeded, platform-independent randomness: every browser derives the same stream from the same seed. */

export interface Rng {
  /** Float in [0, 1). */
  next(): number;
  /** Integer in [lo, hi], both inclusive. */
  int(lo: number, hi: number): number;
  pick<T>(items: readonly T[]): T;
  shuffle<T>(items: readonly T[]): T[];
}

/** Hashes any string into four 32-bit words (cyrb128). */
export function hashSeed(text: string): [number, number, number, number] {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < text.length; i++) {
    const k = text.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  return [(h1 ^ h2 ^ h3 ^ h4) >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0];
}

/** sfc32 over four 32-bit state words. */
export function sfc32(a: number, b: number, c: number, d: number): Rng {
  let sa = a | 0;
  let sb = b | 0;
  let sc = c | 0;
  let sd = d | 0;
  const nextUint = (): number => {
    const t = (((sa + sb) | 0) + sd) | 0;
    sd = (sd + 1) | 0;
    sa = sb ^ (sb >>> 9);
    sb = (sc + (sc << 3)) | 0;
    sc = (sc << 21) | (sc >>> 11);
    sc = (sc + t) | 0;
    return t >>> 0;
  };
  const rng: Rng = {
    next: () => nextUint() / 4294967296,
    int(lo, hi) {
      if (!Number.isInteger(lo) || !Number.isInteger(hi) || hi < lo) {
        throw new RangeError(`int(${lo}, ${hi}) needs integers with lo <= hi`);
      }
      return lo + Math.floor(rng.next() * (hi - lo + 1));
    },
    pick(items) {
      if (items.length === 0) throw new RangeError("pick from an empty list");
      return items[rng.int(0, items.length - 1)] as (typeof items)[number];
    },
    shuffle(items) {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i--) {
        const j = rng.int(0, i);
        [out[i], out[j]] = [out[j] as (typeof out)[number], out[i] as (typeof out)[number]];
      }
      return out;
    },
  };
  // The first outputs of sfc32 are weakly mixed for hashed seeds; discarding 12 is the usual warm-up.
  for (let i = 0; i < 12; i++) nextUint();
  return rng;
}

export function rngFromString(seed: string): Rng {
  const [a, b, c, d] = hashSeed(seed);
  return sfc32(a, b, c, d);
}

/** The one place a question's randomness comes from, so the host can rebuild any question. */
export function questionRng(seed: string, skillId: string, level: number, index: number): Rng {
  return rngFromString(`${seed}|${skillId}|${level}|${index}`);
}
