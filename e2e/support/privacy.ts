import type { BrowserContext, Page } from "@playwright/test";

/** Everything a page put on the wire, plus what it left in the browser. */
export interface Capture {
  requestUrls: string[];
  /** Bodies of requests that carry one, so a name posted to a server is seen as well as one in an address. */
  requestBodies?: string[];
  sockets: { url: string; frames: string[] }[];
}

export function record(page: Page, into: Capture): void {
  page.on("request", (r) => {
    into.requestUrls.push(r.url());
    const body = r.postData();
    if (!body) return;
    into.requestBodies = [...(into.requestBodies ?? []), body];
  });
  page.on("websocket", (ws) => {
    const entry = { url: ws.url(), frames: [] as string[] };
    into.sockets.push(entry);
    const keep = (e: { payload: string | Buffer }) => entry.frames.push(String(e.payload));
    ws.on("framesent", keep);
    ws.on("framereceived", keep);
  });
}

export interface Secrets {
  /** Strings that must never appear in the clear: names, avatars, the room key. */
  words: string[];
  /** Origins pages may talk to. */
  origins: string[];
}

/** Words that give away a field of a message, and so betray plaintext JSON of our protocol. */
const FIELD_NAMES = [
  "nickname",
  "avatar",
  "elapsedMs",
  "roundId",
  "roomKey",
  "score",
  "levels",
  "token",
  "hand",
  "answer",
  "action",
  "tableId",
  "seed",
];

/** Returns a description of everything wrong. An empty list means a clean capture. */
export function findLeaks(c: Capture, s: Secrets): string[] {
  const leaks: string[] = [];
  const allow = new Set(s.origins);
  for (const raw of c.requestUrls) {
    const u = new URL(raw);
    if (u.protocol === "data:" || u.protocol === "blob:") continue;
    if (!allow.has(u.origin)) leaks.push(`request left our origins: ${u.origin}`);
  }
  for (const text of [...c.requestUrls, ...(c.requestBodies ?? [])]) {
    const lower = decodeURIComponent(text).toLowerCase();
    for (const w of s.words) {
      if (lower.includes(w.toLowerCase()))
        leaks.push(`"${w}" appears in a request: ${text.slice(0, 80)}`);
    }
  }
  for (const sock of c.sockets) {
    const u = new URL(sock.url);
    if (!allow.has(u.origin)) leaks.push(`websocket left our origins: ${u.origin}`);
    const haystacks = [sock.url, ...sock.frames];
    for (const text of haystacks) {
      const lower = text.toLowerCase();
      for (const w of s.words) {
        if (
          lower.includes(w.toLowerCase()) ||
          lower.includes(encodeURIComponent(w).toLowerCase())
        ) {
          leaks.push(`"${w}" appears in plain text: ${text.slice(0, 80)}`);
        }
      }
    }
    for (const frame of sock.frames) {
      for (const f of FIELD_NAMES)
        if (frame.includes(`"${f}"`))
          leaks.push(`plain protocol field "${f}" in: ${frame.slice(0, 80)}`);
    }
  }
  return leaks;
}

/** What a page keeps on its device besides tab storage: cookies, long-lived storage, caches, databases. */
export async function leftovers(context: BrowserContext, page: Page): Promise<string[]> {
  const found: string[] = [];
  const cookies = await context.cookies();
  if (cookies.length > 0) found.push(`cookies: ${cookies.map((c) => c.name).join(",")}`);
  const inPage = await page.evaluate(async () => {
    const out: string[] = [];
    if (localStorage.length > 0) out.push(`localStorage: ${localStorage.length} keys`);
    const dbs = await indexedDB.databases();
    if (dbs.length > 0) out.push(`indexedDB: ${dbs.map((d) => d.name).join(",")}`);
    if ((await caches.keys()).length > 0) out.push("cache storage in use");
    return out;
  });
  return [...found, ...inPage];
}

/** The hands (as the host holds them) that appear anywhere in a capture, as plain text. */
export function plainHands(c: Capture, hands: string[]): string[] {
  const frames = c.sockets.flatMap((s) => s.frames);
  return hands.filter((h) => frames.some((f) => f.includes(h)));
}
