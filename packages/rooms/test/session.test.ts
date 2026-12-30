import { createBrowserMemory, type StorageLike } from "@getsmartr/memory";
import { describe, expect, it } from "vitest";
import { DEFAULT_HUB_OPTIONS } from "../src/hub.ts";
import {
  BROADCAST,
  ConnectError,
  exportKey,
  type Frame,
  generateRoomKey,
  HostSession,
  isGeneratedName,
  open,
  PlayerSession,
  type RoomConnector,
  type RoundConfig,
  rollIdentity,
} from "../src/index.ts";
import { MemoryNetwork } from "../src/memory.ts";
import { autoplay, until } from "./helpers.ts";

const SPRINT: RoundConfig = {
  gameId: "sprint",
  skills: ["add.within10"],
  mode: "own-level",
  durationMs: 1500,
};

describe("a room on the in-memory relay", () => {
  it("lets kids in by link and by code, then runs a round with the same board everywhere", async () => {
    const net = new MemoryNetwork();
    const connector = net.connector();
    const host = await HostSession.create({ connector, tickMs: 20 });
    const byLink = await PlayerSession.join({
      connector,
      code: host.code,
      roomKey: host.roomKeyText,
    });
    const byCode = await PlayerSession.join({ connector, code: host.code.toLowerCase() });
    await until(() => Object.keys(host.current.players).length === 2);
    expect(Object.values(host.current.players).every((p) => !p.admitted)).toBe(true);
    host.admitAll();
    await until(() => byLink.current.phase === "lobby" && byCode.current.phase === "lobby");
    await until(() => byCode.current.lobby.length === 2);

    host.startRound({ ...SPRINT }, 100);
    const stops = [autoplay(byLink), autoplay(byCode, { wrong: true })];
    await until(
      () => byLink.current.phase === "results" && byCode.current.phase === "results",
      8000,
    );
    for (const stop of stops) stop();

    const a = byLink.current.results;
    const b = byCode.current.results;
    const publicRows = (result: typeof a) =>
      result?.results.map(({ levels: _levels, ...row }) => row);
    expect(publicRows(a)).toEqual(publicRows(b));
    expect(a?.results.find((r) => r.id === byLink.current.id)?.levels).toBeDefined();
    expect(a?.results.find((r) => r.id === byCode.current.id)?.levels).toBeUndefined();
    expect(b?.results.find((r) => r.id === byCode.current.id)?.levels).toBeDefined();
    expect(b?.results.find((r) => r.id === byLink.current.id)?.levels).toBeUndefined();
    expect(a?.results[0]?.rank).toBe(1);
    expect(a?.results[0]?.score).toBeGreaterThan(0);
    expect(a?.results[1]?.score).toBe(0);
    expect(host.current.phase).toBe("results");
    host.backToLobby();
    await until(() => byLink.current.phase === "lobby");
    await host.endRoom();
    await until(() => byLink.current.phase === "ended");
    expect(byLink.current.endedReason).toBe("host-ended");
    expect(net.hub(host.code)).toBeUndefined();
  });
});

function tapped(inner: RoomConnector, seen: Frame[], sentRaw: string[] = []): RoomConnector {
  const wrap = async (p: Promise<Awaited<ReturnType<RoomConnector["join"]>>>) => {
    const link = await p;
    const send = link.send.bind(link);
    link.send = (f) => {
      seen.push({ ...f, from: link.slot });
      sentRaw.push(JSON.stringify(f));
      send(f);
    };
    return link;
  };
  return {
    claim: (...a) => wrap(inner.claim(...a)),
    join: (...a) => wrap(inner.join(...a)),
  };
}

describe("sealed relay traffic", () => {
  // A child who knocks during a round is told one is running (lobby and round controls), and nothing else.
  it("tells a waiting link holder only that a round runs, never the roster or the round", async () => {
    const net = new MemoryNetwork();
    const seen: Frame[] = [];
    const connector = tapped(net.connector(), seen);
    const host = await HostSession.create({ connector, tickMs: 20 });
    const admitted = await PlayerSession.join({
      connector,
      code: host.code,
      roomKey: host.roomKeyText,
    });
    await until(() => Object.keys(host.current.players).length === 1);
    host.admitAll();
    await until(() => admitted.current.phase === "lobby");
    const waiting = await PlayerSession.join({
      connector,
      code: host.code,
      roomKey: host.roomKeyText,
    });
    await until(() => waiting.current.phase === "waiting");
    const pending = Object.values(host.current.players).find((p) => !p.admitted);
    expect(pending?.slot).not.toBeNull();
    expect(waiting.current.lobby).toEqual([]);
    seen.length = 0;
    host.startRound(SPRINT, 100);
    const stop = autoplay(admitted);
    await until(() => admitted.current.phase === "results", 8000);
    stop();
    // The host queues the waiting child's lobby update after the admitted child's results.
    await host.flush();
    expect(waiting.current.phase).toBe("waiting");
    expect(waiting.current.lobby).toEqual([]);
    expect(seen.filter((f) => f.from === 0 && f.to === BROADCAST)).toEqual([]);
    // Only the waiting kid's own pair key opens these, so the test reads them as that kid does.
    const key = waiting["pairKey"] as CryptoKey;
    const sent = await Promise.all(
      seen
        .filter((f) => f.from === 0 && f.to === pending?.slot)
        .map(async (f) => (await open(key, f, f.ct))?.m),
    );
    const empty = { type: "lobby", players: [], locked: false };
    expect(sent).toEqual([{ ...empty, running: true }, empty]);
    await host.endRoom();
  });

  it("shows the relay no name, level or answer, only sealed text", async () => {
    const net = new MemoryNetwork();
    const seen: Frame[] = [];
    const connector = tapped(net.connector(), seen);
    const host = await HostSession.create({ connector, tickMs: 20 });
    const a = await PlayerSession.join({ connector, code: host.code, roomKey: host.roomKeyText });
    const b = await PlayerSession.join({ connector, code: host.code });
    await until(() => Object.keys(host.current.players).length === 2);
    host.admitAll();
    await until(() => a.current.phase === "lobby" && b.current.phase === "lobby");
    host.startRound(SPRINT, 100);
    const stop = autoplay(a);
    await until(() => a.current.phase === "results", 8000);
    stop();
    expect(
      host.current.lastResults?.results.find((r) => r.id === a.current.id)?.right,
    ).toBeGreaterThan(0);
    expect(seen.length).toBeGreaterThan(10);
    const everything = JSON.stringify(seen).toLowerCase();
    for (const word of [
      a.current.nickname,
      b.current.nickname,
      "nickname",
      "elapsedms",
      "welcome",
      "roomkey",
      host.roomKeyText,
    ]) {
      expect(everything).not.toContain(word.toLowerCase());
    }
    expect(seen.every((f) => /^[A-Za-z0-9_-]+$/.test(f.ct))).toBe(true);
    await host.endRoom();
  });

  it("never lets a link with a wrong room key knock, even when the host admits everyone", async () => {
    const net = new MemoryNetwork();
    const connector = net.connector();
    const host = await HostSession.create({ connector, tickMs: 20 });
    host.setAutoAdmit(true);
    const wrong = await exportKey(await generateRoomKey());
    const intruder = await PlayerSession.join({ connector, code: host.code, roomKey: wrong });
    const real = await PlayerSession.join({
      connector,
      code: host.code,
      roomKey: host.roomKeyText,
    });
    await until(() => real.current.phase === "lobby");
    host.admitAll();
    await new Promise((r) => setTimeout(r, 150));
    expect(Object.values(host.current.players).map((p) => p.nickname)).toEqual([
      real.current.nickname,
    ]);
    // Finding 16 of the whole-app test: the kid is told, where their page used to wait for ever.
    expect(intruder.current).toMatchObject({ phase: "ended", denied: "link" });
    await host.endRoom();
  });

  it("gives a typed-code kid the room key only once the host lets them in", async () => {
    const net = new MemoryNetwork();
    const connector = net.connector();
    const host = await HostSession.create({ connector, tickMs: 20 });
    const kid = await PlayerSession.join({ connector, code: host.code });
    await until(() => kid.current.phase === "waiting");
    expect(kid.current.lobby).toEqual([]);
    host.admitAll();
    await until(() => kid.current.phase === "lobby");
    const other = await PlayerSession.join({
      connector,
      code: host.code,
      roomKey: host.roomKeyText,
    });
    await until(() => Object.keys(host.current.players).length === 2);
    host.admitAll();
    await until(() => other.current.phase === "lobby");
    // The roster for two arrives sealed under the kid's own key, as the host's welcome carried the room key.
    await until(() => kid.current.lobby.length === 2);
    await host.endRoom();
  });
});

describe("host reload", () => {
  const tabStorage = (): StorageLike => {
    const m = new Map<string, string>();
    return {
      getItem: (k) => m.get(k) ?? null,
      setItem: (k, v) => void m.set(k, v),
      removeItem: (k) => void m.delete(k),
      get length() {
        return m.size;
      },
      key: (i) => [...m.keys()][i] ?? null,
    };
  };

  it("clears room-only state and rejoin tokens when the host closes the room", async () => {
    const net = new MemoryNetwork();
    const connector = net.connector();
    const hostMemory = createBrowserMemory(tabStorage());
    const kidMemory = createBrowserMemory(tabStorage());
    const host = await HostSession.create({ connector, memory: hostMemory, tickMs: 20 });
    host.setAutoAdmit(true);
    const kid = await PlayerSession.join({
      connector,
      code: host.code,
      roomKey: host.roomKeyText,
      memory: kidMemory,
    });
    await until(() => kid.current.phase === "lobby");
    expect(kidMemory.get("rejoinToken")).toBeDefined();
    await host.endRoom();
    await until(() => kid.current.phase === "ended");
    expect(kidMemory.get("rejoinToken")).toBeUndefined();
    expect(kidMemory.get("name")).toBeDefined();
    expect(hostMemory.get("hostSnapshot")).toBeUndefined();
    expect(kid.current).toMatchObject({ id: null, lobby: [], round: null, results: null });
    expect(host.current.players).toEqual({});
    expect(net.hub(host.code)).toBeUndefined();
  });

  it("releases a removed player's seat and clears only that room's rejoin token", async () => {
    const net = new MemoryNetwork();
    const connector = net.connector();
    const memory = createBrowserMemory(tabStorage());
    const host = await HostSession.create({ connector, tickMs: 20 });
    host.setAutoAdmit(true);
    const kid = await PlayerSession.join({
      connector,
      code: host.code,
      roomKey: host.roomKeyText,
      memory,
    });
    await until(() => kid.current.phase === "lobby");
    expect(memory.get("rejoinToken")).toBeDefined();
    host.decline(kid.current.id as string);
    await until(() => kid.current.phase === "ended");
    await until(() => net.hub(host.code)?.seatCount === 1);
    expect(memory.get("rejoinToken")).toBeUndefined();
    expect(memory.get("name")).toBeDefined();
    expect(kid.current).toMatchObject({ denied: "declined", id: null, lobby: [], round: null });
    await host.endRoom();
  });

  it("keeps a newly opened room snapshot through a temporary relay outage", async () => {
    const net = new MemoryNetwork();
    const connector = net.connector();
    const memory = createBrowserMemory(tabStorage());
    const host = await HostSession.create({ connector, memory, tickMs: 20 });
    host.detach();
    const offline: RoomConnector = {
      ...connector,
      claim: async () => {
        throw new ConnectError("unreachable");
      },
    };
    await expect(HostSession.resume({ connector: offline, memory })).rejects.toMatchObject({
      reason: "unreachable",
    });
    expect(memory.get("hostSnapshot")).toBeDefined();
    const resumed = await HostSession.resume({ connector, memory, tickMs: 20 });
    expect(resumed?.code).toBe(host.code);
    await resumed?.endRoom();
  });

  it("restores a waiting code join after the host reloads", async () => {
    const net = new MemoryNetwork();
    const connector = net.connector();
    const memory = createBrowserMemory(tabStorage());
    const host = await HostSession.create({ connector, memory, tickMs: 20 });
    const kid = await PlayerSession.join({ connector, code: host.code });
    await until(() => kid.current.phase === "waiting");
    host.detach();
    const resumed = await HostSession.resume({ connector, memory, tickMs: 20 });
    await until(() => Object.values(resumed?.current.players ?? {}).some((p) => p.slot !== null));
    resumed?.admitAll();
    await until(() => kid.current.phase === "lobby");
    await resumed?.endRoom();
  });

  it("takes the same room back from the tab's snapshot, and the kids knock again by themselves", async () => {
    const net = new MemoryNetwork();
    const connector = net.connector();
    const memory = createBrowserMemory(tabStorage());
    const host = await HostSession.create({ connector, memory, tickMs: 20 });
    const kid = await PlayerSession.join({ connector, code: host.code, roomKey: host.roomKeyText });
    const typed = await PlayerSession.join({ connector, code: host.code });
    await until(() => Object.keys(host.current.players).length === 2);
    host.admitAll();
    await until(() => kid.current.phase === "lobby" && typed.current.phase === "lobby");
    const before = host.current.players;
    host.detach();

    const again = await HostSession.resume({ connector, memory, tickMs: 20 });
    expect(again?.code).toBe(host.code);
    expect(again?.roomKeyText).toBe(host.roomKeyText);
    await until(() => Object.values(again?.current.players ?? {}).every((p) => p.slot !== null));
    expect(Object.keys(again?.current.players ?? {})).toEqual(Object.keys(before));
    expect(Object.values(again?.current.players ?? {}).every((p) => p.admitted)).toBe(true);
    expect(kid.current.hostAway).toBe(false);
    await again?.endRoom();
    expect(memory.get("hostSnapshot")).toBeUndefined();
  });

  it("finds nothing to take back once the room is gone", async () => {
    const net = new MemoryNetwork();
    const memory = createBrowserMemory(tabStorage());
    const host = await HostSession.create({ connector: net.connector(), memory, tickMs: 20 });
    net.hub(host.code)?.end("host-gone");
    expect(await HostSession.resume({ connector: net.connector(), memory })).toBeNull();
    expect(memory.get("hostSnapshot")).toBeUndefined();
  });
});

describe("tab memory", () => {
  it("keeps only the kid's own name, avatar and rejoin token, never anyone else's", async () => {
    const net = new MemoryNetwork();
    const connector = net.connector();
    const store = new Map<string, string>();
    const memory = createBrowserMemory({
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => void store.set(k, v),
      removeItem: (k) => void store.delete(k),
      get length() {
        return store.size;
      },
      key: (i) => [...store.keys()][i] ?? null,
    });
    const host = await HostSession.create({ connector, tickMs: 20 });
    host.setAutoAdmit(true);
    const kid = await PlayerSession.join({
      connector,
      code: host.code,
      roomKey: host.roomKeyText,
      memory,
    });
    const other = await PlayerSession.join({
      connector,
      code: host.code,
      roomKey: host.roomKeyText,
    });
    await until(() => kid.current.lobby.length === 2);
    expect([...store.keys()].sort()).toEqual([
      "gsr:v1:avatar",
      "gsr:v1:name",
      "gsr:v1:rejoinToken",
    ]);
    expect([...store.values()].join()).not.toContain(other.current.nickname);
    const firstToken = kid.current.identity.token;
    const secondHost = await HostSession.create({ connector, tickMs: 20 });
    const secondKid = await PlayerSession.join({
      connector,
      code: secondHost.code,
      roomKey: secondHost.roomKeyText,
      memory,
    });
    expect(secondKid.current.identity.token).not.toBe(firstToken);
    secondKid.leave();
    await secondHost.endRoom();
    memory.forgetMe();
    expect(store.size).toBe(0);
    await host.endRoom();
  });
});

describe("names", () => {
  it("knocks with the name the kid rerolled to, in Hungarian or English, and the host keeps it", async () => {
    const net = new MemoryNetwork();
    const connector = net.connector();
    const host = await HostSession.create({ connector, tickMs: 20 });
    host.setAutoAdmit(true);
    const hu = rollIdentity("hu");
    const en = rollIdentity("en");
    const a = await PlayerSession.join({
      connector,
      code: host.code,
      roomKey: host.roomKeyText,
      identity: hu,
    });
    const b = await PlayerSession.join({
      connector,
      code: host.code,
      roomKey: host.roomKeyText,
      identity: en,
    });
    await until(() => a.current.lobby.length === 2);
    const names = a.current.lobby.map((p) => p.nickname).sort();
    expect(names).toEqual([hu.nickname, en.nickname].sort());
    expect(isGeneratedName(hu.nickname)).toBe(true);
    expect(b.current.nickname).toBe(en.nickname);
    await host.endRoom();
  });
});

describe("a full class of forty", () => {
  it("admits every kid without the host exceeding the relay's per-second allowance", async ({
    onTestFinished,
  }) => {
    const net = new MemoryNetwork();
    const hostFrames: number[] = [];
    const base = net.connector();
    const connector: RoomConnector = {
      join: base.join,
      claim: async (...a) => {
        const link = await base.claim(...a);
        const send = link.send.bind(link);
        link.send = (f) => {
          hostFrames.push(performance.now());
          send(f);
        };
        return link;
      },
    };
    const host = await HostSession.create({ connector, tickMs: 20 });
    onTestFinished(() => host.endRoom());
    const kids = await Promise.all(
      Array.from({ length: 40 }, () =>
        PlayerSession.join({
          connector: net.connector(),
          code: host.code,
          roomKey: host.roomKeyText,
        }),
      ),
    );
    await until(() => Object.keys(host.current.players).length === 40, 15_000);
    host.admitAll();
    await until(
      () => kids.every((k) => k.current.phase === "lobby" && k.current.lobby.length === 40),
      30_000,
    );
    const busiest = Math.max(
      ...hostFrames.map((t) => hostFrames.filter((u) => u >= t && u < t + 1000).length),
    );
    expect(busiest).toBeLessThanOrEqual(DEFAULT_HUB_OPTIONS.hostFramesPerSecond);

    const observer = kids.at(-1);
    if (!observer) throw new Error("Missing the last kid in the class");
    const clappers = kids.slice(0, 12);
    const clapIds = clappers.map((k) => k.current.id).sort();
    // Admission also starts clock-sync traffic, so count reaction deliveries at the child, not all host sends.
    let batches = 0;
    const delivered = new Promise<void>((resolve) => {
      let previous = observer.current.reactions;
      onTestFinished(
        observer.subscribe(({ reactions }) => {
          if (reactions === previous) return;
          previous = reactions;
          batches++;
          if (reactions.length >= clappers.length) resolve();
        }),
      );
    });
    for (const k of clappers) k.react("clap");
    await delivered;
    await host.flush();
    await observer.flush();
    expect(observer.current.reactions.map((x) => x.id).sort()).toEqual(clapIds);

    const acceptedAt = Object.values(host.current.players)
      .filter((p) => clapIds.includes(p.id))
      .map((p) => p.lastReactAt);
    const inputSpanMs = Math.max(...acceptedAt) - Math.min(...acceptedAt);
    // The host can send at once, then batch claps once per second, including one trailing batch.
    expect(batches).toBeLessThanOrEqual(2 + Math.floor(inputSpanMs / 1000));
  }, 60_000);

  it("keeps the host on the relay through a round when every other second its frames spend 150 ms longer on the way", async () => {
    const net = new MemoryNetwork();
    const base = net.connector();
    let claims = 0;
    let slowFrom = Number.POSITIVE_INFINITY;
    const connector: RoomConnector = {
      join: base.join,
      claim: async (...a) => {
        claims++;
        const link = await base.claim(...a);
        const send = link.send.bind(link);
        // One chain, so a frame is never delivered before the one sent ahead of it, as on a socket.
        let chain = Promise.resolve();
        link.send = (f) => {
          const now = Date.now();
          const slow = now >= slowFrom && Math.floor((now - slowFrom) / 1000) % 2 === 0;
          const due = now + (slow ? 150 : 0);
          chain = chain.then(async () => {
            const wait = due - Date.now();
            if (wait > 0) await new Promise((r) => setTimeout(r, wait));
            send(f);
          });
        };
        return link;
      },
    };
    const host = await HostSession.create({ connector, tickMs: 20 });
    const kids = await Promise.all(
      Array.from({ length: 40 }, () =>
        PlayerSession.join({
          connector: net.connector(),
          code: host.code,
          roomKey: host.roomKeyText,
        }),
      ),
    );
    const got = kids.map((k) => {
      const seen = { start: false, board: false, results: false };
      k.subscribe((s) => {
        if (s.round) seen.start = true;
        if ((s.round?.board.length ?? 0) > 0) seen.board = true;
        if (s.results) seen.results = true;
      });
      return seen;
    });
    await until(() => Object.keys(host.current.players).length === 40, 15_000);
    slowFrom = Date.now();
    host.admitAll();
    await until(() => kids.every((k) => k.current.phase === "lobby"), 30_000);
    // Started as soon as every kid is in, as a teacher who starts at once would.
    host.startRound({ ...SPRINT, durationMs: 2500 }, 300);
    const stops = kids.slice(0, 5).map((k) => autoplay(k));
    await until(() => kids.every((k) => k.current.phase === "results"), 30_000);
    for (const stop of stops) stop();
    expect(claims).toBe(1);
    expect(got.every((g) => g.start && g.board && g.results)).toBe(true);
    await host.endRoom();
  }, 60_000);
});
