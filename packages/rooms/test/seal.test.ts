import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { fromB64u, toB64u } from "../src/base64.ts";
import {
  Counter,
  deriveKxKey,
  exportKey,
  generateKx,
  generateRoomKey,
  importKey,
  open,
  ReplayGuard,
  restoreKx,
  seal,
} from "../src/index.ts";

// Intent: GETS-2 spec "Sealing round trips; tampered frames rejected" and "fresh 96-bit IV, routing fields as
// associated data, per-sender counter against replays".
const route = { to: 0, from: 3, k: "r" } as const;

describe("sealing", () => {
  it("opens what it sealed, with the counter and message intact", async () => {
    const key = await generateRoomKey();
    const ct = await seal(key, route, 41, { type: "answer", value: 12 });
    expect(await open(key, route, ct)).toEqual({ c: 41, m: { type: "answer", value: 12 } });
  });

  it("uses a fresh IV for every frame, so the same message never seals to the same bytes", async () => {
    const key = await generateRoomKey();
    const a = await seal(key, route, 1, "same");
    const b = await seal(key, route, 1, "same");
    expect(a).not.toBe(b);
    expect(fromB64u(a)?.slice(0, 12)).not.toEqual(fromB64u(b)?.slice(0, 12));
  });

  it("does not show the message in the sealed text", async () => {
    const key = await generateRoomKey();
    const ct = await seal(key, route, 1, { nickname: "Brave Otter" });
    expect(ct).not.toContain("Brave");
    expect(atob(ct.replace(/-/g, "+").replace(/_/g, "/"))).not.toContain("Brave");
  });

  it("refuses a frame under another key", async () => {
    const ct = await seal(await generateRoomKey(), route, 1, "x");
    expect(await open(await generateRoomKey(), route, ct)).toBeNull();
  });

  it("refuses a frame the relay re-addressed or relabelled, one field at a time", async () => {
    const key = await generateRoomKey();
    const ct = await seal(key, route, 1, "x");
    for (const changed of [
      { ...route, to: 4 },
      { ...route, from: 0 },
      { ...route, k: "p" as const },
    ]) {
      expect(await open(key, changed, ct)).toBeNull();
    }
  });

  it("refuses a frame with any single byte changed", async () => {
    const key = await generateRoomKey();
    const raw = fromB64u(await seal(key, route, 1, { a: 1 })) as Uint8Array;
    await fc.assert(
      fc.asyncProperty(
        fc.nat(raw.length - 1),
        fc.integer({ min: 1, max: 255 }),
        async (i, flip) => {
          const bad = raw.slice();
          bad[i] = (bad[i] as number) ^ flip;
          expect(await open(key, route, toB64u(bad))).toBeNull();
        },
      ),
      { numRuns: 60 },
    );
  });

  it("returns null for any garbage instead of throwing", async () => {
    const key = await generateRoomKey();
    await fc.assert(
      fc.asyncProperty(fc.string(), async (text) => {
        expect(await open(key, route, text)).toBeNull();
      }),
      { numRuns: 100 },
    );
  });

  it("round-trips any JSON message", async () => {
    const key = await generateRoomKey();
    await fc.assert(
      fc.asyncProperty(fc.jsonValue(), fc.nat(1e9), async (m, c) => {
        const opened = await open(key, route, await seal(key, route, c, m));
        expect(opened).toEqual({ c, m: JSON.parse(JSON.stringify(m)) });
      }),
      { numRuns: 60 },
    );
  });

  it("carries a room key through its link text and back", async () => {
    const key = await generateRoomKey();
    const text = await exportKey(key);
    expect(text).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const back = await importKey(text);
    const ct = await seal(key, route, 1, "hi");
    expect(await open(back as CryptoKey, route, ct)).toEqual({ c: 1, m: "hi" });
    expect(await importKey("short")).toBeNull();
  });
});

describe("replay guard", () => {
  it("accepts rising counters per sender and refuses a repeat or an older one", () => {
    const g = new ReplayGuard();
    expect(g.accept(1, 100)).toBe(true);
    expect(g.accept(1, 100)).toBe(false);
    expect(g.accept(1, 99)).toBe(false);
    expect(g.accept(1, 101)).toBe(true);
    expect(g.accept(2, 5)).toBe(true);
  });
  it("starts a sender over once their seat is forgotten", () => {
    const g = new ReplayGuard();
    g.accept(1, 100);
    g.forget(1);
    expect(g.accept(1, 3)).toBe(true);
  });
  it("makes counters that keep rising across a reconnect because they start at the clock", () => {
    const first = new Counter(1_000);
    first.next();
    first.next();
    expect(new Counter(5_000).next()).toBeGreaterThan(first.next());
  });
});

describe("typed-code key exchange", () => {
  it("gives host and kid the same key, which a third party cannot make", async () => {
    const host = await generateKx();
    const kid = await generateKx();
    const eve = await generateKx();
    const hostSide = (await deriveKxKey(host.priv, host.pub, kid.pub, host.pub)) as CryptoKey;
    const kidSide = (await deriveKxKey(kid.priv, kid.pub, host.pub, host.pub)) as CryptoKey;
    const eveSide = (await deriveKxKey(eve.priv, eve.pub, host.pub, host.pub)) as CryptoKey;
    const pRoute = { to: 0, from: 1, k: "p" } as const;
    const ct = await seal(kidSide, pRoute, 1, "secret");
    expect(await open(hostSide, pRoute, ct)).toEqual({ c: 1, m: "secret" });
    expect(await open(eveSide, pRoute, ct)).toBeNull();
  });

  it("rejects a public key that is not a P-256 point", async () => {
    const host = await generateKx();
    expect(await deriveKxKey(host.priv, host.pub, "AAAA", host.pub)).toBeNull();
    expect(await deriveKxKey(host.priv, host.pub, toB64u(new Uint8Array(65)), host.pub)).toBeNull();
  });

  it("restores a saved key pair that still derives the same key", async () => {
    const host = await generateKx();
    const kid = await generateKx();
    const restored = (await restoreKx(host.privJwk)) as NonNullable<
      Awaited<ReturnType<typeof restoreKx>>
    >;
    expect(restored.pub).toBe(host.pub);
    const a = (await deriveKxKey(host.priv, host.pub, kid.pub, host.pub)) as CryptoKey;
    const b = (await deriveKxKey(restored.priv, restored.pub, kid.pub, host.pub)) as CryptoKey;
    const pRoute = { to: 0, from: 1, k: "p" } as const;
    expect(await open(b, pRoute, await seal(a, pRoute, 1, "x"))).toEqual({ c: 1, m: "x" });
  });
});
