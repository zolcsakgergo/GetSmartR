import { createBrowserMemory, type StorageLike } from "@getsmartr/memory";
import { describe, expect, it } from "vitest";
import {
  HostSession,
  importKey,
  MemoryNetwork,
  open,
  PlayerSession,
  type RoundConfig,
} from "../src/index.ts";
import { nextAction, playHosted, tap } from "./arena-support.ts";
import { until } from "./helpers.ts";

class Clock {
  t = 1_000_000;
  now = () => this.t;
}

async function arena(kids: number, clock?: Clock) {
  const wire = tap(new MemoryNetwork().connector());
  const host = await HostSession.create({
    connector: wire.connector,
    tickMs: 10,
    ...(clock ? { clock } : {}),
  });
  const players: PlayerSession[] = [];
  for (let i = 0; i < kids; i++)
    players.push(await PlayerSession.join({ connector: wire.connector, code: host.code }));
  await until(() => Object.keys(host.current.players).length === kids);
  host.admitAll();
  await until(() => players.every((p) => p.current.phase === "lobby"));
  return { host, players, wire };
}

const round = (gameId: RoundConfig["gameId"], extra: Partial<RoundConfig> = {}): RoundConfig => ({
  gameId,
  skills: ["add.within10"],
  mode: "own-level",
  durationMs: 600_000,
  ...extra,
});

const tableOf = (host: HostSession) => host.current.round?.hosted?.tables[0];
const turnOf = (host: HostSession) =>
  ((tableOf(host)?.state ?? {}) as { turn?: string }).turn as string;

describe("the host keeps the secrets of a hosted round", () => {
  it("sends no seed in the round start and shows it only in the results", async () => {
    const { host, players, wire } = await arena(2);
    await host.startRound(round("tricks"), 50);
    await until(() => players.every((p) => p.current.phase === "playing"));
    expect(players[0]?.current.round?.start.seed).toBeUndefined();
    await playHosted(host, players, "tricks", { ms: 40_000 });
    expect(typeof players[0]?.current.results?.seed).toBe("string");
    expect(wire.tap.sent.length).toBeGreaterThan(0);
    await host.endRoom();
  }, 60_000);

  it("seals each kid's view under that kid's own key and never shows a nickname on the wire", async () => {
    const { host, players, wire } = await arena(2);
    await host.startRound(round("tricks"), 50);
    await until(() => players.every((p) => p.current.round?.hosted?.view));
    const [a, b] = players as [PlayerSession, PlayerSession];
    const keyOf = (p: PlayerSession) => (p as unknown as { pairKey: CryptoKey }).pairKey;
    const mine = wire.tap.received.get(1)?.filter((f) => f.k === "p") ?? [];
    expect(mine.length).toBeGreaterThan(0);
    let opened = 0;
    for (const f of mine) {
      const own = await open(keyOf(a), { to: f.to, from: f.from, k: f.k }, f.ct);
      const other = await open(keyOf(b), { to: f.to, from: f.from, k: f.k }, f.ct);
      if (own) opened++;
      expect(other).toBeNull();
    }
    expect(opened).toBe(mine.length);
    const everything = JSON.stringify([
      ...wire.tap.sent,
      ...[...wire.tap.received.values()].flat(),
    ]);
    // The room key is in every kid's link, so a view sealed under it would be readable on any kid's connection.
    const roomKey = (await importKey(host.roomKeyText)) as CryptoKey;
    for (const f of [...wire.tap.received.values()].flat().filter((x) => x.k === "r")) {
      const sealed = await open(roomKey, { to: f.to, from: f.from, k: f.k }, f.ct);
      expect((sealed?.m as { type?: string } | undefined)?.type).not.toBe("view");
    }
    const names = Object.values(host.current.players).map((p) => p.nickname);
    expect(names).toHaveLength(2);
    for (const name of names) expect(everything).not.toContain(name);
    await host.endRoom();
  }, 30_000);
});

describe("the turn timer", () => {
  it("passes for a stalled player after the turn time and leaves a prompt one alone", async () => {
    const clock = new Clock();
    const { host, players } = await arena(2, clock);
    await host.startRound(round("tricks", { settings: { turnMs: 60_000 } }), 50);
    clock.t += 60;
    await until(() => players.every((p) => p.current.round?.hosted?.view));
    const turn = turnOf(host);
    const before = tableOf(host)?.log.length ?? 0;
    clock.t += 59_000;
    await new Promise((r) => setTimeout(r, 80));
    expect(tableOf(host)?.log.length).toBe(before);
    clock.t += 2_000;
    await until(() => (tableOf(host)?.log.length ?? 0) > before);
    expect(tableOf(host)?.log.at(-1)?.seat).toBe(turn);
    await host.endRoom();
  }, 30_000);

  it("holds a dropped seat for two minutes, then passes for it", async () => {
    const clock = new Clock();
    const { host, players } = await arena(2, clock);
    await host.startRound(round("tricks", { settings: { turnMs: 600_000 } }), 50);
    clock.t += 60;
    await until(() => players.every((p) => p.current.round?.hosted?.view));
    const turn = turnOf(host);
    const gone = players.find((p) => p.current.id === turn) as PlayerSession;
    const before = tableOf(host)?.log.length ?? 0;
    gone.leave();
    await until(() => host.current.round?.hosted?.away[turn] !== undefined);
    clock.t += 119_000;
    await new Promise((r) => setTimeout(r, 80));
    expect(tableOf(host)?.log.length).toBe(before);
    clock.t += 2_000;
    await until(() => (tableOf(host)?.log.length ?? 0) > before);
    expect(tableOf(host)?.log.at(-1)?.seat).toBe(turn);
    await host.endRoom();
  }, 30_000);
});

describe("standings across rounds of different games", () => {
  it("adds placement points for the table rank, tied kids sharing the better one", async () => {
    const { host, players } = await arena(3);
    host.setStandings("placement");
    await host.startRound(round("fortune", { durationMs: 120_000 }), 50);
    await playHosted(host, players, "fortune", { right: (k) => k !== players[2] });
    const rows = players[0]?.current.results?.results ?? [];
    expect(rows.map((r) => r.placement)).toEqual([3, 3, 1]);
    expect(host.current.standings).toBe("placement");
    await host.endRoom();
  }, 40_000);
});

describe("starting a hosted round", () => {
  it("refuses to start a table game with fewer kids than a table needs", async () => {
    const { host, players } = await arena(1);
    await host.startRound(round("tricks"), 50);
    await new Promise((r) => setTimeout(r, 100));
    expect(host.current.phase).toBe("lobby");
    expect(players[0]?.current.phase).toBe("lobby");
    await host.endRoom();
  });
});

describe("a host that reloads in the middle of a round", () => {
  it("rebuilds every table from the seed and the log, and the round plays on", async () => {
    const m = new Map<string, string>();
    const storage: StorageLike = {
      getItem: (k) => m.get(k) ?? null,
      setItem: (k, v) => void m.set(k, v),
      removeItem: (k) => void m.delete(k),
      get length() {
        return m.size;
      },
      key: (i) => [...m.keys()][i] ?? null,
    };
    const connector = new MemoryNetwork().connector();
    const memory = createBrowserMemory(storage);
    const host = await HostSession.create({ connector, memory, tickMs: 10 });
    const players = [
      await PlayerSession.join({ connector, code: host.code }),
      await PlayerSession.join({ connector, code: host.code }),
    ];
    await until(() => Object.keys(host.current.players).length === 2);
    host.admitAll();
    await until(() => players.every((p) => p.current.phase === "lobby"));
    await host.startRound(round("tricks"), 50);
    await until(() => players.every((p) => p.current.round?.hosted?.view));
    const stop = { v: false };
    void (async () => {
      const { nextAction } = await import("./arena-support.ts");
      while (!stop.v) {
        for (const p of players) {
          const h = p.current.round?.hosted;
          const t = tableOf(host);
          const seat = p.current.id;
          if (!seat || !h?.view || !t || h.ack < h.seq || (t.log.length ?? 0) >= 3) continue;
          const a = nextAction("tricks", t.state, seat);
          if (a) p.act(a);
        }
        await new Promise((r) => setTimeout(r, 90));
      }
    })();
    await until(() => (tableOf(host)?.log.length ?? 0) >= 3);
    stop.v = true;
    await new Promise((r) => setTimeout(r, 150));
    const before = tableOf(host);
    host.detach();
    const again = (await HostSession.resume({ connector, memory, tickMs: 10 })) as HostSession;
    await until(() => Object.values(again.current.players).every((p) => p.slot !== null));
    const after = again.current.round?.hosted?.tables[0];
    expect(after?.state).toEqual(before?.state);
    expect(after?.log).toEqual(before?.log);
    expect(after?.rev).toBe(before?.rev);
    await playHosted(again, players, "tricks", { ms: 40_000 });
    expect(players[0]?.current.results?.results).toHaveLength(2);
    await again.endRoom();
  }, 60_000);
});

describe("what a kid is shown and what the host accepts", () => {
  it("shows a Fortune question and a Tricks hand without their answers", async () => {
    const one = await arena(2);
    await one.host.startRound(round("tricks"), 50);
    await until(() => one.players.every((p) => p.current.round?.hosted?.view));
    const hand = JSON.stringify(one.players[0]?.current.round?.hosted?.view);
    expect(hand).toContain("hand");
    expect(hand).not.toContain('"answer"');
    await one.host.endRoom();

    const solo = await arena(1);
    await solo.host.startRound(round("fortune"), 50);
    const kid = solo.players[0] as PlayerSession;
    await until(() => kid.current.round?.started === true);
    kid.act({ kind: "choose", risk: "medium" });
    await until(() => JSON.stringify(kid.current.round?.hosted?.view).includes("question"));
    expect(JSON.stringify(kid.current.round?.hosted?.view)).not.toContain('"answer"');
    await solo.host.endRoom();
  });

  it("ignores a move whose number was already used, even when the move itself is legal", async () => {
    const { host, players } = await arena(1);
    await host.startRound(round("fortune"), 50);
    const kid = players[0] as PlayerSession;
    await until(() => kid.current.round?.started === true);
    kid.act({ kind: "choose", risk: "medium" });
    await until(() => (tableOf(host)?.rev ?? 0) === 1);
    const answer = nextAction("fortune", tableOf(host)?.state, kid.current.id as string);
    kid.act(answer as Record<string, unknown>);
    await until(() => (tableOf(host)?.rev ?? 0) === 2);
    await until(() => (kid.current.round?.hosted?.ack ?? 0) === 2);
    const again = kid as unknown as { state: { round: { hosted: { seq: number } } } };
    again.state.round.hosted.seq = 1;
    kid.act({ kind: "choose", risk: "high" });
    await new Promise((r) => setTimeout(r, 150));
    expect(tableOf(host)?.rev).toBe(2);
    expect(((tableOf(host)?.state ?? {}) as { risk?: string | null }).risk).toBeNull();
    await host.endRoom();
  });
});
