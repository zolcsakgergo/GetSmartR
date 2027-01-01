import { defaultCatalog } from "@getsmartr/core";
import { createBrowserMemory } from "@getsmartr/memory";
import { describe, expect, it, vi } from "vitest";
import { type HostEvent, type HostState, hostReduce, newHostState } from "../src/host.ts";
import {
  HostSession,
  loadGame,
  PlayerSession,
  PROTOCOL_VERSION,
  type RoomConnector,
  type RoomLink,
  type RoundConfig,
} from "../src/index.ts";
import { MemoryNetwork } from "../src/memory.ts";
import { until } from "./helpers.ts";

/**
 * The approved loading plan: the teacher's device asks the class to get ready, one countdown starts once the racers
 * are ready, stale readiness is dropped, and a child who is left out waits for the next round.
 */

type GulpSeen = { fish: { id: number }[]; last?: { id: number } };
const view = (kid: PlayerSession) => kid.current.round?.hosted?.view as GulpSeen | undefined;
const SPRINT: RoundConfig = {
  gameId: "sprint",
  skills: ["add.within10"],
  mode: "same-questions",
  durationMs: 1500,
};

/** A child whose page is ready only when `arrive` is called. */
async function child(host: HostSession, net: MemoryNetwork) {
  const asked: { gameId: string; n: number }[] = [];
  let arrive = () => {};
  const session = await PlayerSession.join({
    connector: net.connector(),
    code: host.code,
    roomKey: host.roomKeyText,
    prepare: (gameId, n) => {
      asked.push({ gameId, n });
      return new Promise<void>((done) => {
        arrive = done;
      });
    },
  });
  return { session, asked, arrive: () => arrive() };
}

async function classOfTwo() {
  const net = new MemoryNetwork();
  const host = await HostSession.create({ connector: net.connector(), tickMs: 20 });
  const fast = await child(host, net);
  const slow = await child(host, net);
  await until(() => Object.keys(host.current.players).length === 2);
  host.admitAll();
  await until(() => fast.session.current.lobby.length === 2);
  return { net, host, fast, slow };
}

/** A connector whose link can be dropped, and whose later claims and incoming frames can be held back. */
function droppable(net: MemoryNetwork) {
  const inner = net.connector();
  const frames: (() => void)[] = [];
  let holding = false;
  let claims = 0;
  let open = Promise.resolve();
  let openClaims = () => {};
  let drop = () => {};
  const watch = (link: RoomLink) => {
    const listen = link.listen.bind(link);
    link.listen = (l) => {
      drop = () => {
        link.close();
        l.closed("dropped");
      };
      listen({ ...l, frame: (f) => (holding ? void frames.push(() => l.frame(f)) : l.frame(f)) });
    };
    claims++;
    return link;
  };
  const connector: RoomConnector = {
    join: async (code) => watch(await inner.join(code)),
    claim: async (...a) => {
      await open;
      return watch(await inner.claim(...a));
    },
  };
  return {
    connector,
    drop: () => drop(),
    claims: () => claims,
    held: () => frames.length,
    holdFrames: () => {
      holding = true;
    },
    release: () => {
      for (const frame of frames.splice(0)) frame();
    },
    holdClaims: () => {
      open = new Promise((done) => {
        openClaims = done;
      });
    },
    openClaims: () => openClaims(),
  };
}

const here = (host: HostSession) => Object.keys(host.current.players);
/** The kids the teacher's page counts as ready. */
const readyOf = (host: HostSession) => here(host).filter((id) => host.ready(id));

describe("getting a class ready", () => {
  it("counts a child only once their page has what the named game needs", async () => {
    const { host, fast, slow } = await classOfTwo();
    host.prepare("sprint", true);
    await until(() => fast.asked.length === 1 && slow.asked.length === 1);
    expect(fast.asked[0]).toEqual({ gameId: "sprint", n: 1 });
    // Both pages have answered that they are fetching, and neither is ready.
    await until(() => here(host).filter((id) => host.ready(id) === false).length === 2);
    expect(readyOf(host)).toEqual([]);
    fast.arrive();
    await until(() => readyOf(host).length > 0);
    expect(readyOf(host)).toEqual([fast.session.current.id]);
    slow.arrive();
    await until(() => readyOf(host).length === 2);
    await host.endRoom();
  });

  it("drops an answer to a start that has since been replaced", async () => {
    const { host, fast, slow } = await classOfTwo();
    host.prepare("sprint", true);
    await until(() => fast.asked.length === 1);
    host.prepare("zoo", true);
    // The first start's download lands before the page has heard of the second.
    fast.arrive();
    await until(() => fast.asked.length === 2 && slow.asked.length === 2);
    slow.arrive();
    await until(() => readyOf(host).length > 0);
    expect(readyOf(host)).toEqual([slow.session.current.id]);
    await host.endRoom();
  });

  it("asks a child who is let in later, so they are waited for too", async () => {
    const { net, host } = await classOfTwo();
    host.prepare("sprint", true);
    const third = await child(host, net);
    await until(() => Object.keys(host.current.players).length === 3);
    host.admitAll();
    await until(() => third.asked.length === 1);
    expect(third.asked[0]).toEqual({ gameId: "sprint", n: 1 });
    await host.endRoom();
  });

  it("starts without a child who is not ready, who is told a round runs and plays the next", async () => {
    const { host, fast, slow } = await classOfTwo();
    host.prepare("sprint", true);
    await until(() => fast.asked.length === 1);
    fast.arrive();
    await until(() => readyOf(host).length === 1);
    await host.startRound(SPRINT, 50, () => ({ config: SPRINT, only: readyOf(host) }));
    expect(host.current.round?.participants).toEqual([fast.session.current.id]);
    await until(() => slow.session.current.running === true);
    expect(slow.session.current.phase).toBe("lobby");
    await until(() => fast.session.current.phase === "results", 8000);
    host.backToLobby();
    await host.startRound(SPRINT, 50);
    await until(() => slow.session.current.phase === "playing");
    await host.endRoom();
  });

  it("forgets every answer the moment the teacher's own link drops", async () => {
    const network = new MemoryNetwork();
    let dropTeacher = () => {};
    const inner = network.connector();
    const connector: RoomConnector = {
      join: (code) => inner.join(code),
      claim: async (...a) => {
        const link = await inner.claim(...a);
        const listen = link.listen.bind(link);
        link.listen = (l) => {
          dropTeacher = () => l.closed("dropped");
          listen(l);
        };
        return link;
      },
    };
    const host = await HostSession.create({ connector, tickMs: 20, retryMs: 60_000 });
    const kid = await child(host, network);
    await until(() => Object.keys(host.current.players).length === 1);
    host.admitAll();
    await until(() => kid.session.current.lobby.length === 1);
    host.prepare("sprint", true);
    await until(() => kid.asked.length === 1);
    kid.arrive();
    await until(() => readyOf(host).length === 1);
    dropTeacher();
    // Before any seat is looked at again, so a start cannot go on a half-read roster.
    expect(readyOf(host)).toEqual([]);
    await host.endRoom();
  });

  it("counts no answer that left before the teacher's link came back", async () => {
    const network = new MemoryNetwork();
    const inner = network.connector();
    let drop = () => {};
    let frames = 0;
    const connector: RoomConnector = {
      join: (code) => inner.join(code),
      claim: async (...a) => {
        const link = await inner.claim(...a);
        const listen = link.listen.bind(link);
        link.listen = (l) => {
          drop = () => {
            link.close();
            l.closed("dropped");
          };
          listen({
            ...l,
            frame: (f) => {
              frames++;
              l.frame(f);
            },
          });
        };
        return link;
      },
    };
    const host = await HostSession.create({ connector, tickMs: 20, retryMs: 20 });
    const arrivals: (() => void)[] = [];
    const kid = await PlayerSession.join({
      connector: network.connector(),
      code: host.code,
      roomKey: host.roomKeyText,
      prepare: () => new Promise<void>((done) => void arrivals.push(done)),
    });
    await until(() => Object.keys(host.current.players).length === 1);
    host.admitAll();
    await until(() => kid.current.lobby.length === 1);
    host.prepare("sprint", true);
    await until(() => readyOf(host).length === 0 && host.ready(kid.current.id as string) === false);
    drop();
    // Asked again once the link is back.
    await until(() => arrivals.length >= 2 && host.ready(kid.current.id as string) === false);
    const before = frames;
    arrivals[0]?.();
    await until(() => frames > before);
    await host.flush();
    expect(readyOf(host)).toEqual([]);
    for (const arrive of arrivals.slice(1)) arrive();
    await until(() => readyOf(host).length === 1);
    await host.endRoom();
  });

  // Forty seats, with a second's whole send allowance queued just ahead of the start.
  it("counts the same three seconds down on the first and last seat of a busy full class", async () => {
    const net = new MemoryNetwork();
    const inner = net.connector();
    let sent = 0;
    const connector: RoomConnector = {
      join: (code) => inner.join(code),
      claim: async (...args) => {
        const link = await inner.claim(...args);
        const send = link.send.bind(link);
        link.send = (frame) => {
          sent = Date.now();
          send(frame);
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
    await until(() => Object.keys(host.current.players).length === 40, 10_000);
    host.admitAll();
    await until(() => kids.every((k) => k.current.lobby.length === 40), 10_000);
    // How long before Go each child had the count, and had something to answer.
    const told = new Map<PlayerSession, number>();
    const seen = new Map<PlayerSession, number>();
    for (const kid of kids)
      kid.subscribe((s) => {
        const round = s.round;
        if (!round) return;
        if (!told.has(kid)) told.set(kid, round.startsAtLocal - Date.now());
        if (round.hosted?.view && !seen.has(kid)) seen.set(kid, round.startsAtLocal - Date.now());
      });
    // Quiet first, once every page has measured the clock, so that the allowance is then spent whole.
    await until(() => Date.now() - sent > 1100, 10_000);
    host.prepare("gulp");
    host.prepare("gulp");
    // And as much again joins the queue while the start is waiting for room.
    setTimeout(() => {
      host.prepare("gulp");
      host.prepare("gulp");
    }, 300);
    await host.startRound({ ...SPRINT, gameId: "gulp" }, 3000);
    await until(() => seen.size === 40, 10_000);
    // The whole count, less what one machine takes to seal and open a class's frames.
    expect(Math.min(...told.values())).toBeGreaterThan(2500);
    expect(Math.min(...seen.values())).toBeGreaterThan(1000);
    const seated = Object.values(host.current.players).sort(
      (a, b) => (a.slot as number) - (b.slot as number),
    );
    const ends = [seated[0], seated.at(-1)].map(
      (p) => kids.find((k) => k.current.id === p?.id) as PlayerSession,
    );
    await until(() => ends.every((k) => k.current.round?.started), 10_000);
    const taken = ends.map((kid) => {
      const fish = view(kid)?.fish[0]?.id as number;
      kid.act({ id: fish });
      return fish;
    });
    // Judged, not merely acknowledged: the view tells the child what their tap did.
    await until(() => ends.every((k, i) => view(k)?.last?.id === taken[i]));
    await host.endRoom();
  }, 30_000);

  // The child's clock reaches Go on its own; neither their next tick nor the host's need have come.
  it("counts a first move made at Go from Go, before either page's next tick", async () => {
    const net = new MemoryNetwork();
    const host = await HostSession.create({ connector: net.connector(), tickMs: 60_000 });
    const kid = await PlayerSession.join({
      connector: net.connector(),
      code: host.code,
      roomKey: host.roomKeyText,
    });
    await until(() => Object.keys(host.current.players).length === 1);
    host.admitAll();
    await until(() => kid.current.lobby.length === 1);
    await host.startRound({ ...SPRINT, gameId: "gulp" }, 500);
    await until(() => !!kid.current.round?.hosted?.view);
    const fish = view(kid)?.fish[0]?.id as number;
    // Held without yielding, so no timer can run between Go and the move.
    const go = kid.current.round?.startsAtLocal as number;
    while (Date.now() <= go);
    expect([kid.current.round?.started, host.current.phase]).toEqual([false, "countdown"]);
    kid.act({ id: fish });
    await until(() => view(kid)?.last?.id === fish);
    await host.endRoom();
  });

  it("acknowledges a move from a clock far ahead without judging it or starting anyone", async () => {
    const ctx = { catalog: defaultCatalog, games: { gulp: await loadGame("gulp") } };
    let state = newHostState("ABC234");
    const step = (e: Parameters<typeof hostReduce>[1]) => {
      const done = hostReduce(state, e, ctx);
      state = done.state;
      return done.effects;
    };
    const hello = {
      type: "hello" as const,
      protocol: PROTOCOL_VERSION,
      nickname: "Swift Panda",
      avatar: "🐼",
      levels: {},
    };
    step({ type: "knock", slot: 1, hello: { ...hello, token: "a".repeat(32) }, now: 0 });
    step({ type: "admitAll", now: 0 });
    step({
      type: "start",
      config: { ...SPRINT, gameId: "gulp" },
      seed: "s",
      now: 0,
      countdownMs: 3000,
    });
    const round = state.round as NonNullable<HostState["round"]>;
    const table = round.hosted?.tables[0];
    expect(table?.shownAt).toEqual({ p1: 3000 });
    const effects = step({
      type: "action",
      slot: 1,
      msg: {
        type: "action",
        roundId: round.roundId,
        tableId: table?.id as string,
        seq: 1,
        action: { id: 0 },
      },
      now: 1000,
    });
    expect(effects).toMatchObject([{ type: "send", to: 1, msg: { type: "view", ack: 1 } }]);
    expect([state.phase, state.round?.hosted?.tables]).toEqual(["countdown", round.hosted?.tables]);
    // A moment early is close enough: it is judged, on a clock that still starts at Go.
    const { msg } = effects[0] as unknown as { msg: { view: GulpSeen } };
    const near = step({
      type: "action",
      slot: 1,
      msg: {
        type: "action",
        roundId: round.roundId,
        tableId: table?.id as string,
        seq: 2,
        action: { id: msg.view.fish[0]?.id },
      },
      now: 2800,
    });
    const after = state.round?.hosted?.tables[0];
    expect(near[0]).toMatchObject({
      msg: { ack: 2, view: { last: { id: msg.view.fish[0]?.id } } },
    });
    expect([state.phase, after?.shownAt]).toEqual(["countdown", { p1: 3000 }]);
    step({ type: "tick", now: 3000 });
    expect([state.phase, state.round?.hosted?.tables]).toEqual(["round", [after]]);
  });

  // A returned link knows which seats are taken, not who sits in them, and may still have the old one's news queued.
  it("stays down until the seats have greeted, and hears nothing more from the dropped link", async () => {
    const network = new MemoryNetwork();
    const inner = network.connector();
    const links: Parameters<RoomLink["listen"]>[0][] = [];
    let drop = () => {};
    const held: (() => void)[] = [];
    const connector: RoomConnector = {
      join: (code) => inner.join(code),
      claim: async (...a) => {
        const link = await inner.claim(...a);
        const listen = link.listen.bind(link);
        link.listen = (l) => {
          const back = links.length > 0;
          links.push(l);
          drop = () => {
            link.close();
            l.closed("dropped");
          };
          listen({ ...l, frame: (f) => (back ? void held.push(() => l.frame(f)) : l.frame(f)) });
        };
        return link;
      },
    };
    const host = await HostSession.create({ connector, tickMs: 20, retryMs: 20 });
    const kid = await PlayerSession.join({
      connector: network.connector(),
      code: host.code,
      roomKey: host.roomKeyText,
    });
    await until(() => Object.keys(host.current.players).length === 1);
    host.admitAll();
    await until(() => kid.current.lobby.length === 1);
    drop();
    await until(() => links.length === 2 && held.length > 0);
    links[0]?.peer(1, false);
    await host.flush();
    expect([host.linkDown, host.current.players.p1?.slot]).toEqual([true, 1]);
    const release = setInterval(() => {
      for (const frame of held.splice(0)) frame();
    }, 10);
    await until(() => !host.linkDown, 2000);
    clearInterval(release);
    await host.endRoom();
  });

  it("stays down after a second drop, whatever the first drop's link still hears", async () => {
    const network = new MemoryNetwork();
    const teacher = droppable(network);
    const host = await HostSession.create({
      connector: teacher.connector,
      tickMs: 20,
      retryMs: 20,
    });
    const kid = await PlayerSession.join({
      connector: network.connector(),
      code: host.code,
      roomKey: host.roomKeyText,
    });
    await until(() => Object.keys(host.current.players).length === 1);
    host.admitAll();
    await until(() => kid.current.lobby.length === 1);
    teacher.holdFrames();
    teacher.drop();
    await until(() => teacher.claims() === 2 && teacher.held() > 0);
    // Dropped again before the greeting was read, with no new claim yet.
    teacher.holdClaims();
    teacher.drop();
    teacher.release();
    // Past the longest the first return waits for a greeting.
    await new Promise((r) => setTimeout(r, 3200));
    expect(host.linkDown).toBe(true);
    await host.endRoom();
  }, 10_000);

  it("comes back up only once a child who changed seats is read into their new one", async () => {
    const network = new MemoryNetwork();
    const teacher = droppable(network);
    const child = droppable(network);
    const host = await HostSession.create({
      connector: teacher.connector,
      tickMs: 20,
      retryMs: 20,
    });
    const kid = await PlayerSession.join({
      connector: child.connector,
      code: host.code,
      roomKey: host.roomKeyText,
      retryMs: 100,
    });
    await until(() => Object.keys(host.current.players).length === 1);
    host.admitAll();
    await until(() => kid.current.lobby.length === 1);
    teacher.holdClaims();
    teacher.drop();
    child.drop();
    // The relay hears of the closing a moment later.
    await new Promise((r) => setTimeout(r, 0));
    // Someone else has the child's old seat as they come back, and has gone again by the teacher's return.
    const passing = await network.connector().join(host.code);
    await until(() => child.claims() === 2);
    passing.close();
    let seat: number | null | undefined;
    host.subscribe((s) => {
      if (!host.linkDown && seat === undefined) seat = Object.values(s.players)[0]?.slot;
    });
    teacher.openClaims();
    await until(() => seat !== undefined, 5000);
    expect(seat).toBe(2);
    await host.endRoom();
  });

  it("asks who a start is for when it is sent, after what was already waiting", async () => {
    const { host, fast, slow } = await classOfTwo();
    const ids = [fast.session.current.id as string];
    let only: string[] = [];
    const starting = host.startRound(SPRINT, 50, () => ({ config: SPRINT, only }));
    only = ids;
    await starting;
    expect(host.current.round?.participants).toEqual(ids);
    await until(() => slow.session.current.running === true);
    await host.endRoom();
  });

  it("seats a start by a roster that has read what happened while it waited", async () => {
    const net = new MemoryNetwork();
    const child = droppable(net);
    const host = await HostSession.create({ connector: net.connector(), tickMs: 20 });
    for (const connector of [net.connector(), child.connector])
      await PlayerSession.join({
        connector,
        code: host.code,
        roomKey: host.roomKeyText,
        retryMs: 60_000,
      });
    await until(() => here(host).length === 2);
    host.admitAll();
    const connected = () => Object.values(host.current.players).filter((p) => p.slot !== null);
    // A second's whole send allowance, so that the start has to wait.
    for (let i = 0; i < 40; i++) host.prepare("sprint");
    let seen = 0;
    const starting = host.startRound(SPRINT, 50, () => {
      seen = connected().length;
      return { config: SPRINT };
    });
    await new Promise((r) => setTimeout(r, 300));
    child.drop();
    await starting;
    expect(seen).toBe(1);
    await host.endRoom();
  });

  it("leaves a saved arena in the lobby when the page stops while its start waits", async () => {
    const net = new MemoryNetwork();
    const stored = new Map<string, string>();
    const memory = createBrowserMemory({
      getItem: (k) => stored.get(k) ?? null,
      setItem: (k, v) => void stored.set(k, v),
      removeItem: (k) => void stored.delete(k),
      get length() {
        return stored.size;
      },
      key: (i) => [...stored.keys()][i] ?? null,
    });
    const host = await HostSession.create({ connector: net.connector(), memory, tickMs: 20 });
    await PlayerSession.join({
      connector: net.connector(),
      code: host.code,
      roomKey: host.roomKeyText,
    });
    await until(() => here(host).length === 1);
    host.admitAll();
    // A second's whole send allowance, so that the start has to wait.
    for (let i = 0; i < 80; i++) host.prepare("sprint");
    const starting = host.startRound(SPRINT, 50);
    await new Promise((r) => setTimeout(r, 300));
    // The teacher leaves the lobby.
    host.detach();
    await starting;
    const back = await HostSession.resume({ connector: net.connector(), memory, tickMs: 20 });
    expect(back?.current.phase).toBe("lobby");
    await back?.endRoom();
  });

  it("starts nothing from a page that another has replaced, though it is asked after", async () => {
    const net = new MemoryNetwork();
    const stored = new Map<string, string>();
    const memory = createBrowserMemory({
      getItem: (k) => stored.get(k) ?? null,
      setItem: (k, v) => void stored.set(k, v),
      removeItem: (k) => void stored.delete(k),
      get length() {
        return stored.size;
      },
      key: (i) => [...stored.keys()][i] ?? null,
    });
    const host = await HostSession.create({ connector: net.connector(), memory, tickMs: 20 });
    await PlayerSession.join({
      connector: net.connector(),
      code: host.code,
      roomKey: host.roomKeyText,
    });
    await until(() => here(host).length === 1);
    host.admitAll();
    // Another tab takes the arena over.
    const newer = await HostSession.resume({ connector: net.connector(), memory, tickMs: 20 });
    await until(() => host.replaced);
    const saved = [...stored];
    // As the teacher's screen does when a child's last "ready" was still queued.
    await host.startRound(SPRINT, 50);
    expect(host.current.phase).toBe("lobby");
    expect([...stored]).toEqual(saved);
    await newer?.endRoom();
  });

  it("applies no greeting that was still being read when the link dropped again", async () => {
    const network = new MemoryNetwork();
    const teacher = droppable(network);
    const host = await HostSession.create({
      connector: teacher.connector,
      tickMs: 20,
      retryMs: 20,
    });
    const kid = await PlayerSession.join({
      connector: network.connector(),
      code: host.code,
      roomKey: host.roomKeyText,
    });
    await until(() => here(host).length === 1);
    host.admitAll();
    await until(() => kid.current.lobby.length === 1);
    teacher.holdFrames();
    teacher.drop();
    await until(() => teacher.claims() === 2 && teacher.held() > 0);
    // A slow device: the greeting is half read when the link drops and the child leaves.
    let read = () => {};
    const slow = new Promise<void>((done) => {
      read = done;
    });
    const decrypt = crypto.subtle.decrypt.bind(crypto.subtle);
    const reading = vi.spyOn(crypto.subtle, "decrypt").mockImplementation(async (...args) => {
      await slow;
      return decrypt(...args);
    });
    teacher.release();
    await until(() => reading.mock.calls.length > 0);
    teacher.holdClaims();
    teacher.drop();
    kid.leave();
    await new Promise((r) => setTimeout(r, 0));
    teacher.openClaims();
    await until(() => teacher.claims() === 3);
    read();
    await until(() => !host.linkDown, 5000);
    expect(Object.values(host.current.players).map((p) => p.slot)).toEqual([null]);
    reading.mockRestore();
    await host.endRoom();
  });

  it("sends no start once the teacher's link drops while it waits its turn", async () => {
    const network = new MemoryNetwork();
    const teacher = droppable(network);
    const host = await HostSession.create({
      connector: teacher.connector,
      tickMs: 20,
      retryMs: 60_000,
    });
    let asked = false;
    const starting = host.startRound(SPRINT, 50, () => {
      asked = true;
      return { config: SPRINT };
    });
    teacher.drop();
    await starting;
    expect([asked, host.current.phase]).toEqual([false, "lobby"]);
    await host.endRoom();
  });

  it("times a turn from Go for a child back during the count, and from their return after it", async () => {
    const ctx = { catalog: defaultCatalog, games: { tricks: await loadGame("tricks") } };
    let state = newHostState("ABC234");
    const run = (event: HostEvent) => {
      state = hostReduce(state, event, ctx).state;
    };
    const knock = (slot: number, now: number) =>
      run({
        type: "knock",
        slot,
        now,
        hello: {
          type: "hello",
          protocol: PROTOCOL_VERSION,
          avatar: "🐼",
          nickname: "Swift Panda",
          token: `seat-${slot}`,
          levels: {},
        },
      });
    knock(1, 0);
    knock(2, 0);
    run({ type: "admitAll", now: 0 });
    run({
      type: "start",
      seed: "from-go",
      now: 1000,
      config: {
        gameId: "tricks",
        mode: "same-questions",
        skills: ["add.within10"],
        durationMs: 300_000,
        settings: { turnMs: 60_000 },
      },
    });
    const deadline = () => state.round?.hosted?.tables[0]?.deadlines ?? {};
    const seat = Object.keys(deadline())[0] as string;
    const slot = Number(state.players[seat]?.slot);
    const back = (left: number, now: number) => {
      run({ type: "peer", slot, up: false, now: left });
      knock(slot, now);
      return deadline()[seat];
    };
    // Go is at 4000.
    expect(back(1500, 2000)).toBe(64_000);
    run({ type: "tick", now: 4000 });
    expect(back(4500, 9000)).toBe(69_000);
  });

  it("keeps a racer the knockout started without out of it when their page comes back", async () => {
    const ctx = { catalog: defaultCatalog, games: { zoo: await loadGame("zoo") } };
    let state = newHostState("ABC234");
    const run = (event: HostEvent) => {
      state = hostReduce(state, event, ctx).state;
    };
    const knock = (slot: number, now: number) =>
      run({
        type: "knock",
        slot,
        now,
        hello: {
          type: "hello",
          protocol: PROTOCOL_VERSION,
          avatar: "🐼",
          nickname: "Swift Panda",
          token: `seat-${slot}`,
          levels: {},
        },
      });
    for (let slot = 1; slot <= 3; slot++) knock(slot, 0);
    run({ type: "admitAll", now: 1 });
    run({
      type: "start",
      seed: "left-out",
      now: 2,
      only: ["p1", "p2"],
      config: {
        gameId: "zoo",
        mode: "same-questions",
        skills: ["add.within10"],
        durationMs: 300000,
        settings: { course: 56, places: 1 },
        cup: { in: ["p1", "p2"], path: [] },
      },
    });
    run({ type: "peer", slot: 3, up: false, now: 10 });
    run({ type: "peer", slot: 3, up: true, now: 20 });
    knock(3, 30);
    expect(state.round?.participants).toEqual(["p1", "p2"]);
  });
});
