import jsQR from "jsqr";
import { describe, expect, it } from "vitest";
import { MAX_VERSION, qrMatrix } from "../src/app/qr.ts";

/** Paints a matrix as an image the way a camera would see it: dark on light, a quiet zone around it. */
function decode(matrix: boolean[][], scale = 4): string | null {
  const quiet = 4;
  const side = (matrix.length + quiet * 2) * scale;
  const data = new Uint8ClampedArray(side * side * 4).fill(255);
  for (const [y, row] of matrix.entries()) {
    for (const [x, dark] of row.entries()) {
      if (!dark) continue;
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const i = (((y + quiet) * scale + dy) * side + (x + quiet) * scale + dx) * 4;
          data.fill(0, i, i + 3);
        }
      }
    }
  }
  return jsQR(data, side, side)?.data ?? null;
}

const KEY = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ";

describe("QR encoder", () => {
  it("makes a join link that an independent reader decodes, from the shortest room link up to the longest origin", () => {
    // Intent: GETS-6 QR-link join. Links are `<origin>/#/join/<code>/<43-character key>`.
    const origins = [
      "http://a.io",
      "https://getsmartr.example",
      `https://${"school".repeat(12)}.example.org`,
    ];
    for (const origin of origins) {
      const link = `${origin}/#/join/K7M2PX/${KEY}`;
      expect(decode(qrMatrix(link))).toBe(link);
    }
  });

  it("round-trips short text, accented text and every version up to the largest", () => {
    for (const text of [
      "A",
      "Brave Otter",
      "Árvíztűrő tükörfúrógép",
      "x".repeat(150),
      "y".repeat(213),
    ]) {
      const m = qrMatrix(text);
      expect(decode(m)).toBe(text);
      expect((m.length - 17) / 4).toBeLessThanOrEqual(MAX_VERSION);
    }
  });

  it("refuses text that does not fit instead of drawing a code nobody can read", () => {
    expect(() => qrMatrix("z".repeat(300))).toThrow(RangeError);
  });
});
