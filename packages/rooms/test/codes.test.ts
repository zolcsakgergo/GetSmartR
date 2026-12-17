import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  generateRoomCode,
  normalizeRoomCode,
  parseJoinFragment,
  randomBelow,
} from "../src/index.ts";

// Intent: GETS-2 spec "Room codes: 6 characters without look-alikes (no 0, O, 1, I, L), about 480 million codes".
describe("room codes", () => {
  it("has 28 symbols, none of them a look-alike, so six of them make about 480 million codes", () => {
    expect(CODE_ALPHABET).toHaveLength(28);
    expect(new Set(CODE_ALPHABET).size).toBe(28);
    for (const bad of "01OIL") expect(CODE_ALPHABET).not.toContain(bad);
    expect(28 ** CODE_LENGTH).toBe(481_890_304);
  });

  it("generates six symbols from the alphabet", () => {
    for (let i = 0; i < 200; i++)
      expect(generateRoomCode()).toMatch(/^[A-HJ-KM-NP-RT-TW-Z2-9]{6}$/);
  });

  it("draws every symbol about equally often", () => {
    const hist = new Array<number>(7).fill(0);
    for (let i = 0; i < 70_000; i++) {
      const v = randomBelow(7);
      hist[v] = (hist[v] ?? 0) + 1;
    }
    for (const c of hist) expect(c).toBeGreaterThan(9_000);
    for (const c of hist) expect(c).toBeLessThan(11_000);
  });

  it("reads a typed code in any case and with spaces or a dash, and refuses a wrong one", () => {
    expect(normalizeRoomCode("ab3 k9x")).toBe("AB3K9X");
    expect(normalizeRoomCode("ab3-k9x")).toBe("AB3K9X");
    expect(normalizeRoomCode("AB3K9")).toBeNull();
    expect(normalizeRoomCode("AB3K9O")).toBeNull();
    expect(normalizeRoomCode("AB3K9X7")).toBeNull();
  });

  it("normalizing a generated code changes nothing", () => {
    fc.assert(
      fc.property(fc.constant(null), () => {
        const code = generateRoomCode();
        expect(normalizeRoomCode(code)).toBe(code);
      }),
      { numRuns: 50 },
    );
  });
});

describe("join link fragment", () => {
  const key = "A".repeat(43);
  it("reads the code and the key after #", () => {
    expect(parseJoinFragment(`#/join/ab3k9x/${key}`)).toEqual({ code: "AB3K9X", roomKey: key });
  });
  it("refuses a missing key, a short key and another route", () => {
    expect(parseJoinFragment("#/join/AB3K9X")).toBeNull();
    expect(parseJoinFragment("#/join/AB3K9X/short")).toBeNull();
    expect(parseJoinFragment(`#/play/AB3K9X/${key}`)).toBeNull();
    expect(parseJoinFragment(`#/join/AB3K9O/${key}`)).toBeNull();
  });
});
