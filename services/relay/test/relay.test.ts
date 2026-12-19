import { env, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import worker, { roomNamespace } from "../src/index.ts";

const TOKEN = "0123456789abcdef0123";
const PUB = "hostpublickey";

interface Sock {
  ws: WebSocket;
  got: Record<string, unknown>[];
  closed: { code: number; reason: string } | null;
  send(frame: object): void;
}

async function connect(code: string, query: string): Promise<Sock> {
  const res = await SELF.fetch(`https://relay.test/arena/room/${code}?${query}`, {
    headers: { Upgrade: "websocket", Origin: "https://relay.test" },
  });
  const ws = res.webSocket as WebSocket;
  ws.accept();
  const sock: Sock = {
    ws,
    got: [],
    closed: null,
    send: (f) => ws.send(JSON.stringify(f)),
  };
  ws.addEventListener("message", (e) => {
    sock.got.push(JSON.parse(e.data as string));
  });
  ws.addEventListener("close", (e) => {
    sock.closed = { code: e.code, reason: e.reason };
  });
  return sock;
}
const host = (code: string, extra = "") =>
  connect(code, `role=host&token=${TOKEN}&pub=${PUB}${extra}`);
const player = (code: string) => connect(code, "role=player");

const until = async (cond: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 5));
  }
};
const frame = (to: number, ct = "c2VhbGVkLWJ5dGVzLXNlYWxlZC1ieXRlcw") => ({
  t: "frame",
  to,
  k: "r",
  ct,
});

describe("relay routing", () => {
  it("hands out seats, forwards frames with the sender stamped, and broadcasts only from the host", async () => {
    const code = "RT2222";
    const h = await host(code);
    const p = await player(code);
    await until(() => h.got.some((m) => m.t === "peer") && p.got.length > 0);
    expect(h.got[0]).toMatchObject({ t: "hello", slot: 0, hostPub: PUB });
    expect(p.got[0]).toMatchObject({ t: "hello", slot: 1, hostPub: PUB, peers: [0] });

    p.send(frame(0));
    await until(() => h.got.some((m) => m.t === "frame"));
    expect(h.got.find((m) => m.t === "frame")).toMatchObject({
      from: 1,
      to: 0,
      ct: "c2VhbGVkLWJ5dGVzLXNlYWxlZC1ieXRlcw",
    });

    h.send(frame(255));
    await until(() => p.got.some((m) => m.t === "frame"));
    expect(p.got.find((m) => m.t === "frame")).toMatchObject({ from: 0, to: 255 });
  });

  it("closes a player who tries to broadcast or message another player, and leaves the host alone", async () => {
    const code = "RT3333";
    const h = await host(code);
    const p = await player(code);
    await until(() => p.got.length > 0);
    p.send({ ...frame(255) });
    await until(() => p.closed !== null);
    expect(p.closed).toMatchObject({ code: 1008, reason: "route" });
    expect(h.closed).toBeNull();
  });

  it("refuses a second player once 40 seats are taken", async () => {
    const code = "RT4444";
    await host(code);
    const players: Sock[] = [];
    for (let i = 0; i < 40; i++) players.push(await player(code));
    await until(() => players.every((s) => s.got.length > 0));
    const extra = await player(code);
    await until(() => extra.closed !== null);
    expect(extra.closed).toMatchObject({ code: 4003, reason: "full" });
    expect(players.every((s) => s.closed === null)).toBe(true);
  });

  it("refuses players when no host has opened the room, and a second host with another token", async () => {
    const orphan = await player("RT5555");
    await until(() => orphan.closed !== null);
    expect(orphan.closed?.reason).toBe("no-room");

    await host("RT6666");
    const thief = await connect("RT6666", `role=host&token=${"f".repeat(20)}&pub=${PUB}`);
    await until(() => thief.closed !== null);
    expect(thief.closed?.reason).toBe("taken");
  });

  it("does not let a reload create a room that is not there", async () => {
    const late = await host("RT7777", "&resume=1");
    await until(() => late.closed !== null);
    expect(late.closed?.reason).toBe("no-room");
  });

  it("closes a socket that sends more than 20 frames in a second", async () => {
    const code = "RT8888";
    await host(code);
    const p = await player(code);
    await until(() => p.got.length > 0);
    for (let i = 0; i < 21; i++) p.send(frame(0));
    await until(() => p.closed !== null);
    expect(p.closed).toMatchObject({ code: 1008, reason: "rate" });
  });

  it("lets a host's frames through when 150 of them arrive at once", async () => {
    const code = "RTEEEE";
    const h = await host(code);
    const p = await player(code);
    await until(() => p.got.length > 0);
    for (let i = 0; i < 150; i++) h.send({ ...frame(1), k: "p" });
    await until(() => p.got.filter((m) => m.t === "frame").length === 150);
    expect(h.closed).toBeNull();
  });

  it("closes a host that sends far more than its allowance at once", async () => {
    const code = "RTFFFF";
    const h = await host(code);
    const p = await player(code);
    await until(() => p.got.length > 0);
    for (let i = 0; i < 400; i++) h.send({ ...frame(1), k: "p" });
    await until(() => h.closed !== null);
    expect(h.closed).toMatchObject({ code: 1008, reason: "rate" });
  });

  it("rejects an oversized frame", async () => {
    const code = "RT9999";
    await host(code);
    const p = await player(code);
    await until(() => p.got.length > 0);
    p.send(frame(0, "A".repeat(5000)));
    await until(() => p.closed !== null);
    expect(p.closed?.code).toBe(1009);
  });

  it("refuses a bad room code, and a socket from any origin but the page's own or a listed one", async () => {
    const req = (path: string, origin?: string, bindings = env) =>
      worker.fetch(
        new Request(`https://relay.test${path}`, {
          headers:
            origin === undefined
              ? { Upgrade: "websocket" }
              : { Upgrade: "websocket", Origin: origin },
        }),
        bindings,
      );
    // The test runtime sets LOCAL_DEV, which only skips jurisdiction pinning: origins are still checked.
    expect((await req("/arena/room/short", "https://relay.test")).status).toBe(404);
    expect((await req("/arena/room/RTAAAA", "https://relay.test")).status).toBe(101);
    expect((await req("/arena/room/RTAAAA", "https://evil.example")).status).toBe(403);
    expect((await req("/arena/room/RTAAAA", "http://relay.test")).status).toBe(403);
    expect((await req("/arena/room/RTAAAA")).status).toBe(403);
    expect((await req("/room/RTAAAA", "https://relay.test")).status).toBe(404);

    const withDev = { ...env, ALLOWED_ORIGINS: "http://localhost:5173" };
    expect((await req("/arena/room/RTAAAA", "http://localhost:5173", withDev)).status).toBe(101);
    expect((await req("/arena/room/RTAAAA", "https://relay.test", withDev)).status).toBe(101);
    expect((await req("/arena/room/RTAAAA", "https://evil.example", withDev)).status).toBe(403);
  });
});

describe("relay health", () => {
  it("reports where the room objects live and nothing else, and not under the old path", async () => {
    const res = await SELF.fetch("https://relay.test/arena/health");
    expect(res.status).toBe(200);
    // The test runtime cannot pin a jurisdiction, so the object reports none; the deployed one reports "eu".
    expect(await res.json()).toEqual({ jurisdiction: null });
    expect((await SELF.fetch("https://relay.test/health")).status).toBe(404);
  });
});

describe("relay room life", () => {
  it("tells players when the host is away, lets the host take the room back, then closes it after the grace period", async () => {
    const code = "RTBBBB";
    const h = await host(code);
    const p = await player(code);
    await until(() => p.got.length > 0);
    h.ws.close(1000, "reload");
    await until(() => p.got.some((m) => m.t === "peer" && m.up === false));

    const back = await host(code, "&resume=1");
    await until(() => back.got.some((m) => m.t === "hello"));
    expect(back.got[0]).toMatchObject({ slot: 0, peers: [1] });
    await until(() => p.got.some((m) => m.t === "peer" && m.up === true));

    back.ws.close(1000, "gone");
    await until(() => p.closed !== null, 3000);
    expect(p.got.at(-1)).toMatchObject({ t: "closed", reason: "host-gone" });
    expect(p.closed?.reason).toBe("host-gone");
    const late = await player(code);
    await until(() => late.closed !== null);
    expect(late.closed?.reason).toBe("no-room");
  });

  it("lets the host end the room at once", async () => {
    const code = "RTCCCC";
    const h = await host(code);
    const p = await player(code);
    await until(() => p.got.length > 0);
    h.send({ t: "end" });
    await until(() => p.closed !== null);
    expect(p.got.at(-1)).toMatchObject({ t: "closed", reason: "host-ended" });
  });
});

describe("relay keeps nothing", () => {
  it("never touches storage or sets an alarm during a whole room life", async () => {
    const code = "RTDDDD";
    const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
    const calls: string[] = [];
    await runInDurableObject(stub, async (_instance, state) => {
      for (const name of [
        "put",
        "delete",
        "deleteAll",
        "setAlarm",
        "deleteAlarm",
        "transaction",
        "sync",
      ] as const) {
        const store = state.storage as unknown as Record<string, (...a: unknown[]) => unknown>;
        const original = store[name];
        store[name] = (...a: unknown[]) => {
          calls.push(name);
          return original?.apply(state.storage, a);
        };
      }
    });
    const h = await host(code);
    const p = await player(code);
    await until(() => p.got.length > 0);
    p.send(frame(0));
    h.send(frame(255));
    await until(() => p.got.some((m) => m.t === "frame"));
    h.send({ t: "end" });
    await until(() => p.closed !== null);

    expect(calls).toEqual([]);
    await runInDurableObject(stub, async (instance, state) => {
      expect((await state.storage.list()).size).toBe(0);
      expect(await state.storage.getAlarm()).toBeNull();
      expect((instance as unknown as { hub: { closed: boolean } | null }).hub?.closed).toBe(true);
    });
  });

  it("pins every room to the EU jurisdiction unless told it runs on a developer's machine", () => {
    const asked: string[] = [];
    const pinned = { name: "eu-namespace" };
    const ROOMS = {
      jurisdiction: (j: string) => {
        asked.push(j);
        return pinned;
      },
      name: "plain-namespace",
    } as unknown as DurableObjectNamespace<never>;
    expect(roomNamespace({ ROOMS })).toBe(pinned);
    expect(asked).toEqual(["eu"]);
    expect(roomNamespace({ ROOMS, LOCAL_DEV: "1" })).toBe(ROOMS);
  });
});
