import { defaultCatalog } from "@getsmartr/core";
import { createBrowserMemory, type StorageLike } from "@getsmartr/memory";
import { describe, expect, it } from "vitest";
import {
  HostSession,
  newPlayerState,
  type PlayerEvent,
  PlayerSession,
  type PlayerState,
  PROTOCOL_VERSION,
  playerReduce,
  type RoundConfig,
} from "../src/index.ts";
import { MemoryNetwork } from "../src/memory.ts";
import { correct, until } from "./helpers.ts";

// Source: the ask that in every timed class game a child whose device clock is set after joining, whose connection
// was slow only while joining, or whose large class was let in at once still gets questions and the bell at the
// host's time, and their answers count. One refused answer must never make the rest of a round count for nothing.

const SPRINT: RoundConfig = {
  gameId: "sprint",
  skills: ["add.within10"],
  mode: "same-questions",
  durationMs: 60_000,
};

const storage = (): StorageLike => {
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

/** A teacher and `n` children let in with one press; `set` is how far each device clock has been set from true. */
async function room(n: number, teacher = { set: 0 }) {
  const connector = new MemoryNetwork().connector();
  const host = await HostSession.create({
    connector,
    clock: { now: () => Date.now() + teacher.set },
  });
  const clocks = Array.from({ length: n }, () => ({ set: 0 }));
  const kids = await Promise.all(
    clocks.map((clock) =>
      PlayerSession.join({
        connector,
        code: host.code,
        memory: createBrowserMemory(storage()),
        clock: { now: () => Date.now() + clock.set },
      }),
    ),
  );
  await until(() => Object.keys(host.current.players).length === n);
  host.admitAll();
  await until(() => kids.every((k) => k.current.samples.length === 5), 15_000);
  return { host, kids, clocks };
}

const answer = (kid: PlayerSession, right = true) => {
  const q = kid.current.round?.question;
  if (!q) throw new Error("No question on the page");
  const value = correct(q.answer);
  kid.answer(right ? value : (value as number) + 1);
};
const counted = (host: HostSession, kid: PlayerSession) =>
  host.current.round?.games[kid.current.id as string]?.answers.length;

describe("a child's page keeps the host's time", () => {
  it("measures it to within 50 ms when a class of 40 is let in with one press", async () => {
    const { host, kids } = await room(40);
    // Every clock here reads the same, so any offset is an error.
    expect(Math.max(...kids.map((k) => Math.abs(k.current.offsetMs)))).toBeLessThan(50);
    await host.endRoom();
  }, 20_000);

  it.each([
    ["forward", 360_000],
    ["back", -360_000],
  ])(
    "moves the start and the bell with a device clock set %s six minutes mid-round",
    async (_way, set) => {
      const { host, kids, clocks } = await room(1);
      const [kid, clock] = [kids[0] as PlayerSession, clocks[0] as { set: number }];
      await host.startRound({ ...SPRINT }, 100);
      await until(() => !!kid.current.round?.started);
      // A wrong answer holds the child for a moment, timed on the device's clock.
      answer(kid, false);
      clock.set = set;
      const startAt = host.current.round?.startAt as number;
      await until(
        () => Math.abs((kid.current.round?.startsAtLocal as number) - (startAt + set)) < 100,
      );
      await new Promise((r) => setTimeout(r, 1700));
      answer(kid);
      await until(() => counted(host, kid) === 2, 1000);
      await host.endRoom();
    },
    10_000,
  );

  it("holds the countdown when the device clock is set forward during it", async () => {
    const { host, kids, clocks } = await room(1);
    const [kid, clock] = [kids[0] as PlayerSession, clocks[0] as { set: number }];
    await host.startRound({ ...SPRINT }, 2000);
    await until(() => !!kid.current.round);
    clock.set = 3000;
    await new Promise((r) => setTimeout(r, 500));
    expect(kid.current.round?.started).toBe(false);
    await until(() => !!kid.current.round?.started);
    answer(kid);
    await until(() => counted(host, kid) === 1);
    await host.endRoom();
  }, 10_000);

  it("counts the answers given after one the teacher's page refused as early", async () => {
    const teacher = { set: 0 };
    const { host, kids } = await room(1, teacher);
    const kid = kids[0] as PlayerSession;
    await host.startRound({ ...SPRINT }, 1000);
    await until(() => !!kid.current.round);
    // The teacher's clock goes back after the child measured it, so the child's page opens the round 1.5 s early.
    teacher.set = -1500;
    await until(() => !!kid.current.round?.started);
    answer(kid);
    await until(() => host.current.phase === "round");
    expect(counted(host, kid)).toBe(0);
    answer(kid);
    await until(() => counted(host, kid) === 2);
    expect(host.current.round?.games[kid.current.id as string]?.score).toBe(
      kid.current.round?.game?.score,
    );
    await host.endRoom();
  }, 10_000);

  it("corrects a countdown measured over a slow upload at the next good ping", () => {
    const ctx = { catalog: defaultCatalog };
    let state: PlayerState = newPlayerState({
      nickname: "Brave Otter",
      avatar: "🦦",
      token: "tok",
      levels: {},
    });
    const send = (e: PlayerEvent) => {
      const step = playerReduce(state, e, ctx);
      state = step.state;
      return step.effects;
    };
    send({ type: "linkUp", now: 0 });
    send({
      type: "host",
      now: 1000,
      msg: {
        type: "welcome",
        protocol: PROTOCOL_VERSION,
        id: "p1",
        nickname: "Brave Otter",
        hostNow: 1000,
      },
    });
    // Both clocks agree. Each ping takes 1500 ms up and 100 ms down, which reads as the host running 700 ms ahead.
    let now = 1000;
    for (let i = 0; i < 5; i++) {
      send({
        type: "host",
        now: now + 1600,
        msg: { type: "pong", id: state.pingSeq, hostNow: now + 1500 },
      });
      now += 1600;
    }
    expect(state.offsetMs).toBe(700);
    const ping = send({ type: "tick", now: state.pingAt + 5000 });
    expect(ping).toMatchObject([{ type: "send", msg: { type: "ping" } }]);
    const sentAt = state.pingAt;
    send({
      type: "host",
      now: sentAt + 100,
      msg: { type: "pong", id: state.pingSeq, hostNow: sentAt + 50 },
    });
    expect(state.offsetMs).toBe(0);
  });
});
