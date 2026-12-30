import { createBrowserMemory, type StorageLike } from "@getsmartr/memory";
import { afterEach, describe, expect, it } from "vitest";
import { HostSession, PlayerSession } from "../src/index.ts";
import { MemoryNetwork } from "../src/memory.ts";
import { until } from "./helpers.ts";

// Source: the whole-app usability findings on two tabs and an absent teacher. Two teacher tabs took the arena from each
// other and showed different children, a child's first tab waited for ever without saying why, and a child who knocked
// while the teacher's page was away was not told.

/** A tab's storage. A duplicated tab starts with a copy of it. */
function storage(from = new Map<string, string>()) {
  const m = new Map(from);
  const like: StorageLike = {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i] ?? null,
  };
  return { memory: createBrowserMemory(like), duplicate: () => storage(m) };
}

let rooms: HostSession[] = [];
afterEach(async () => {
  for (const host of rooms) await host.endRoom();
  rooms = [];
});

async function arena() {
  const connector = new MemoryNetwork().connector();
  const tab = storage();
  const host = await HostSession.create({ connector, memory: tab.memory, retryMs: 2 });
  rooms.push(host);
  const join = (memory = storage().memory) =>
    PlayerSession.join({
      connector,
      code: host.code,
      roomKey: host.roomKeyText,
      memory,
      retryMs: 2,
    });
  return { connector, tab, host, join };
}

const seated = (host: HostSession) => Object.values(host.current.players);
/** Long enough for dozens of the retries above, so two tabs taking turns would show. */
const settle = () => new Promise((r) => setTimeout(r, 200));

describe("an arena open in two tabs", () => {
  it("tells a child's first tab that they moved, and gives the seat back on asking", async () => {
    const { host, join } = await arena();
    const tab = storage();
    const first = await join(tab.memory);
    await until(() => seated(host).length === 1);
    host.admitAll();
    await until(() => first.current.phase === "lobby");
    const id = first.current.id;

    const copy = tab.duplicate();
    const second = await join(copy.memory);
    await until(() => second.current.phase === "lobby" && first.current.phase === "ended");
    expect(first.current.denied).toBe("tab");
    expect(second.current.id).toBe(id);
    expect(seated(host)).toHaveLength(1);

    const again = await join(tab.memory);
    await until(() => again.current.phase === "lobby" && second.current.phase === "ended");
    expect(again.current.id).toBe(id);
    expect(seated(host)).toHaveLength(1);
  });

  it("leaves one teacher's page with the arena, which the other can take back", async () => {
    const { connector, tab, host } = await arena();
    await host.flush();
    const copy = tab.duplicate();
    const second = (await HostSession.resume({
      connector,
      memory: copy.memory,
      retryMs: 2,
    })) as HostSession;
    rooms = [second];
    await settle();
    expect(host.replaced).toBe(true);
    expect(second.replaced).toBe(false);
    expect(second.linkDown).toBe(false);

    const kid = await PlayerSession.join({ connector, code: host.code });
    await until(() => seated(second).length === 1);
    expect(seated(host)).toHaveLength(0);
    second.admitAll();
    await until(() => kid.current.phase === "lobby");

    const back = (await HostSession.resume({
      connector,
      memory: tab.memory,
      retryMs: 2,
    })) as HostSession;
    rooms = [back];
    await until(() => second.replaced);
    expect(back.replaced).toBe(false);
  });
});

describe("a child knocking while the teacher's page is away", () => {
  it("is told so, and the knock arrives when the teacher is back", async () => {
    const { connector, tab, host, join } = await arena();
    await host.flush();
    host.detach();
    const kid = await join();
    expect(kid.current.hostAway).toBe(true);

    const back = (await HostSession.resume({
      connector,
      memory: tab.memory,
      retryMs: 2,
    })) as HostSession;
    rooms = [back];
    await until(() => seated(back).length === 1 && !kid.current.hostAway);
  });
});
