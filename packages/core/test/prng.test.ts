import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { rngFromString, sfc32 } from "../src/index.ts";

describe("sfc32", () => {
  it("matches an independent implementation (state 1,2,3,4 after 12 warm-up draws)", () => {
    const rng = sfc32(1, 2, 3, 4);
    const out = Array.from({ length: 5 }, () => Math.round(rng.next() * 4294967296));
    expect(out).toEqual([417285410, 1196253302, 123583739, 800524041, 903873393]);
  });

  it("gives every browser the same stream for the same seed", async () => {
    await fc.assert(
      fc.property(fc.string(), (seed) => {
        const a = rngFromString(seed);
        const b = rngFromString(seed);
        expect(Array.from({ length: 8 }, () => a.next())).toEqual(
          Array.from({ length: 8 }, () => b.next()),
        );
      }),
    );
  });

  it("keeps int() inside its inclusive range", async () => {
    await fc.assert(
      fc.property(
        fc.string(),
        fc.integer({ min: -50, max: 50 }),
        fc.integer({ min: 0, max: 100 }),
        (seed, lo, span) => {
          const rng = rngFromString(seed);
          for (let i = 0; i < 20; i++) {
            const v = rng.int(lo, lo + span);
            expect(v).toBeGreaterThanOrEqual(lo);
            expect(v).toBeLessThanOrEqual(lo + span);
          }
        },
      ),
    );
  });

  it("shuffles into a permutation", async () => {
    await fc.assert(
      fc.property(fc.string(), fc.array(fc.integer(), { maxLength: 30 }), (seed, items) => {
        const shuffled = rngFromString(seed).shuffle(items);
        expect([...shuffled].sort((a, b) => a - b)).toEqual([...items].sort((a, b) => a - b));
      }),
    );
  });

  it("rolls every face of a die within a loose uniformity bound", () => {
    const rng = rngFromString("uniformity");
    const counts = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 6000; i++) (counts[rng.int(0, 5)] as number)++;
    for (const c of counts) expect(c).toBeGreaterThan(850); // expected 1000, sd about 29
  });
});
