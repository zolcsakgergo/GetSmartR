/**
 * 28 symbols with no 0, O, 1, I, L (and no S, U, V, which read as 5, 0 and each other when
 * handwritten), so 28^6 = 481,890,304 codes.
 */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRTWXYZ23456789";
export const CODE_LENGTH = 6;

/** Uniform random integer below `n` from WebCrypto, by rejection so no symbol is likelier than another. */
export function randomBelow(n: number): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    const v = buf[0] as number;
    if (v < limit) return v % n;
  }
}

export function generateRoomCode(): string {
  let out = "";
  for (let i = 0; i < CODE_LENGTH; i++) out += CODE_ALPHABET[randomBelow(CODE_ALPHABET.length)];
  return out;
}

/** Upper-cases and strips spaces and dashes, so "ab3 k9x" and "AB3-K9X" both work. Returns null if invalid. */
export function normalizeRoomCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, "");
  if (code.length !== CODE_LENGTH) return null;
  for (const ch of code) if (!CODE_ALPHABET.includes(ch)) return null;
  return code;
}

export function randomToken(bytes = 16): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Reads "#/join/CODE/KEY" (the fragment of a QR link). The key is never sent to any server. */
export function parseJoinFragment(hash: string): { code: string; roomKey: string } | null {
  const m = /^#\/join\/([^/]+)\/([A-Za-z0-9_-]{43})$/.exec(hash);
  const code = m?.[1] ? normalizeRoomCode(m[1]) : null;
  return code && m?.[2] ? { code, roomKey: m[2] } : null;
}
