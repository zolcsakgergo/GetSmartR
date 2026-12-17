import { fromB64u, toB64u } from "./base64.ts";

/**
 * Sealing: every frame between browsers is AES-GCM encrypted, so the relay only ever moves bytes it cannot read.
 *
 * - Fresh random 96-bit IV per frame, sent in front of the ciphertext.
 * - The routing fields (to, from, key kind) are associated data, so the relay cannot re-address a frame
 *   or change who it claims to be from without the tag failing.
 * - A per-sender counter inside the sealed text lets the receiver drop replays.
 */

const enc = new TextEncoder();
const dec = new TextDecoder();
const subtle = (): SubtleCrypto => crypto.subtle;

/** "r" frames use the room key; "p" frames use the pairwise key each kid agrees with the host when they join. */
export type KeyKind = "r" | "p";

export interface Route {
  to: number;
  from: number;
  k: KeyKind;
}

const IV_BYTES = 12;
const aad = (r: Route): Uint8Array => enc.encode(`gsr1|${r.to}|${r.from}|${r.k}`);

export function generateRoomKey(): Promise<CryptoKey> {
  return subtle().generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
}

export async function exportKey(key: CryptoKey): Promise<string> {
  return toB64u(new Uint8Array(await subtle().exportKey("raw", key)));
}

export async function importKey(text: string): Promise<CryptoKey | null> {
  const raw = fromB64u(text);
  if (raw?.length !== 32) return null;
  return subtle().importKey("raw", raw as BufferSource, "AES-GCM", true, ["encrypt", "decrypt"]);
}

export interface Sealed {
  /** Counter chosen by the sender; strictly rising per sender. */
  c: number;
  m: unknown;
}

export async function seal(
  key: CryptoKey,
  route: Route,
  counter: number,
  message: unknown,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const body = enc.encode(JSON.stringify({ c: counter, m: message } satisfies Sealed));
  const ct = new Uint8Array(
    await subtle().encrypt(
      { name: "AES-GCM", iv, additionalData: aad(route) as BufferSource },
      key,
      body as BufferSource,
    ),
  );
  const out = new Uint8Array(IV_BYTES + ct.length);
  out.set(iv);
  out.set(ct, IV_BYTES);
  return toB64u(out);
}

/** Returns null for any frame that fails to decrypt, was re-addressed, or is not shaped like a sealed message. */
export async function open(key: CryptoKey, route: Route, text: string): Promise<Sealed | null> {
  const raw = fromB64u(text);
  if (!raw || raw.length <= IV_BYTES + 16) return null;
  try {
    const plain = await subtle().decrypt(
      {
        name: "AES-GCM",
        iv: raw.slice(0, IV_BYTES) as BufferSource,
        additionalData: aad(route) as BufferSource,
      },
      key,
      raw.slice(IV_BYTES) as BufferSource,
    );
    const parsed: unknown = JSON.parse(dec.decode(plain));
    if (typeof parsed !== "object" || parsed === null) return null;
    const { c, m } = parsed as { c?: unknown; m?: unknown };
    if (typeof c !== "number" || !Number.isSafeInteger(c) || c < 0) return null;
    return { c, m };
  } catch {
    return null;
  }
}

/** Per-sender counters: accepts a frame only if its counter is higher than any seen from that sender. */
export class ReplayGuard {
  private readonly last = new Map<number, number>();
  accept(from: number, counter: number): boolean {
    const prev = this.last.get(from);
    if (prev !== undefined && counter <= prev) return false;
    this.last.set(from, counter);
    return true;
  }
  /** A sender's slot was handed to someone else, so its counter starts again. */
  forget(from: number): void {
    this.last.delete(from);
  }
}

/** Makes counters that rise within a connection and across reconnects, since they start at the clock. */
export class Counter {
  private n: number;
  constructor(start: number = Date.now()) {
    this.n = start;
  }
  next(): number {
    return ++this.n;
  }
}

export interface KxKeyPair {
  priv: CryptoKey;
  /** Raw uncompressed P-256 public point, base64url. This is what travels. */
  pub: string;
  privJwk: JsonWebKey;
}

export async function generateKx(): Promise<KxKeyPair> {
  const pair = await subtle().generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ]);
  return {
    priv: pair.privateKey,
    pub: toB64u(new Uint8Array(await subtle().exportKey("raw", pair.publicKey))),
    privJwk: await subtle().exportKey("jwk", pair.privateKey),
  };
}

export async function restoreKx(privJwk: JsonWebKey): Promise<KxKeyPair | null> {
  try {
    const priv = await subtle().importKey(
      "jwk",
      privJwk,
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveBits"],
    );
    const { x, y } = privJwk;
    if (!x || !y) return null;
    const pubJwk = { kty: "EC", crv: "P-256", x, y, ext: true };
    const pubKey = await subtle().importKey(
      "jwk",
      pubJwk,
      { name: "ECDH", namedCurve: "P-256" },
      true,
      [],
    );
    return { priv, privJwk, pub: toB64u(new Uint8Array(await subtle().exportKey("raw", pubKey))) };
  } catch {
    return null;
  }
}

/**
 * Pairwise key of one kid, made on every join: ECDH, then HKDF with both public points as salt.
 * A relay that only listens cannot derive it; one that swaps public keys could, which is accepted because
 * we run the relay.
 */
export async function deriveKxKey(
  priv: CryptoKey,
  ownPub: string,
  peerPub: string,
  hostPub: string,
): Promise<CryptoKey | null> {
  const peerRaw = fromB64u(peerPub);
  if (peerRaw?.length !== 65) return null;
  try {
    const peer = await subtle().importKey(
      "raw",
      peerRaw as BufferSource,
      { name: "ECDH", namedCurve: "P-256" },
      false,
      [],
    );
    const bits = await subtle().deriveBits({ name: "ECDH", public: peer }, priv, 256);
    const hkdf = await subtle().importKey("raw", bits, "HKDF", false, ["deriveKey"]);
    const salt = enc.encode(`${hostPub}|${hostPub === ownPub ? peerPub : ownPub}`);
    return await subtle().deriveKey(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: salt as BufferSource,
        info: enc.encode("gsr1-kx") as BufferSource,
      },
      hkdf,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  } catch {
    return null;
  }
}
