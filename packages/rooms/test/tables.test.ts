import { type TricksAction, type TricksState, tricks } from "@getsmartr/core";
import { createBrowserMemory, type StorageLike } from "@getsmartr/memory";
import { describe, expect, it } from "vitest";
import {
  type Frame,
  HostSession,
  importKey,
  open,
  PlayerSession,
  type RoundConfig,
} from "../src/index.ts";
import { MemoryNetwork } from "../src/memory.ts";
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
    const slotOf = (p: PlayerSession) => (p as unknown as { link: { slot: number } }).link.slot;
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

describe("no hand reaches a kid who does not hold it", () => {
  const keyOf = (p: PlayerSession) => (p as unknown as { pairKey: CryptoKey }).pairKey;
  const slotOf = (p: PlayerSession) => (p as unknown as { link: { slot: number } }).link.slot;
  type Seen = { type?: string; view?: { hand?: unknown[]; powers?: unknown[] }; rev?: number };

  /** Everything the relay delivered to a seat that opens under `key`, in order. */
  async function readable(frames: readonly Frame[] | undefined, key: CryptoKey): Promise<Seen[]> {
    const out: Seen[] = [];
    for (const f of frames ?? []) {
      const opened = await open(key, { to: f.to, from: f.from, k: f.k }, f.ct);
      if (opened) out.push(opened.m as Seen);
    }
    return out;
  }
  const cardsOf = (views: Seen[]) =>
    new Set(views.flatMap((v) => (v.view?.hand ?? []).map((c) => JSON.stringify(c))));

  it("shows each kid exactly their own hand and powers, whichever way they joined", async () => {
    const wire = tap(new MemoryNetwork().connector());
    const host = await HostSession.create({ connector: wire.connector, tickMs: 10 });
    const byLink = await PlayerSession.join({
      connector: wire.connector,
      code: host.code,
      roomKey: host.roomKeyText,
    });
    const byCode = await PlayerSession.join({ connector: wire.connector, code: host.code });
    await until(() => Object.keys(host.current.players).length === 2);
    host.admitAll();
    await until(() => [byLink, byCode].every((p) => p.current.phase === "lobby"));
    await host.startRound(round("tricks"), 50);
    await until(() => [byLink, byCode].every((p) => p.current.round?.hosted?.view));
    const kids = [byLink, byCode];
    const first = tableOf(host)?.state as TricksState;
    const dealt = Object.fromEntries(
      kids.map((k) => [
        k.current.id as string,
        new Set(
          tricks.view(first, k.current.id as string).hand.map((c: unknown) => JSON.stringify(c)),
        ),
      ]),
    );
    expect(dealt[byLink.current.id as string]?.size).toBeGreaterThan(0);

    const stop = { v: false };
    const bot = (async () => {
      while (!stop.v) {
        for (const p of kids) {
          const h = p.current.round?.hosted;
          const t = tableOf(host);
          const seat = p.current.id;
          if (!seat || !h?.view || !t || h.ack < h.seq || t.log.length >= 8) continue;
          const a = nextAction("tricks", t.state, seat);
          if (a) p.act(a);
        }
        await new Promise((r) => setTimeout(r, 90));
      }
    })();
    await until(() => (tableOf(host)?.log.length ?? 0) >= 8, 30_000);
    stop.v = true;
    await bot;
    await new Promise((r) => setTimeout(r, 200));

    // Replay the host's own log, so every view a kid decoded is compared with what that kid should have seen then.
    const log = tableOf(host)?.log ?? [];
    const states: TricksState[] = [first];
    for (const a of log)
      states.push(
        tricks.act(states.at(-1) as TricksState, a.seat, a.action as TricksAction) as TricksState,
      );
    const [idA, idB] = [byLink.current.id as string, byCode.current.id as string];
    const decoded = async (k: PlayerSession) =>
      (await readable(wire.tap.received.get(slotOf(k)), keyOf(k))).filter((m) => m.type === "view");
    const [viewsA, viewsB] = [await decoded(byLink), await decoded(byCode)];
    expect(viewsA.length).toBeGreaterThan(3);
    expect(viewsB.length).toBeGreaterThan(3);
    const exact = (m: Seen, seat: string) =>
      JSON.stringify(m.view) ===
      JSON.stringify(tricks.view(states[m.rev as number] as TricksState, seat));
    for (const m of viewsA) expect(exact(m, idA)).toBe(true);
    for (const m of viewsB) expect(exact(m, idB)).toBe(true);
    // The check can fail: one kid's views do not match the other's seat.
    expect(viewsB.some((m) => exact(m, idA))).toBe(false);
    expect(viewsA.some((m) => exact(m, idB))).toBe(false);

    // Neither kid's key, nor the room key every link carries, opens what was sealed for the other.
    const roomKey = (await importKey(host.roomKeyText)) as CryptoKey;
    for (const [i, frames] of kids.map((k) => wire.tap.received.get(slotOf(k))).entries()) {
      const other = keyOf(kids[1 - i] as PlayerSession);
      for (const f of (frames ?? []).filter((x) => x.k === "p")) {
        expect(await open(other, { to: f.to, from: f.from, k: f.k }, f.ct)).toBeNull();
        expect(await open(roomKey, { to: f.to, from: f.from, k: f.k }, f.ct)).toBeNull();
      }
    }

    const wireText = JSON.stringify([...wire.tap.sent, ...[...wire.tap.received.values()].flat()]);
    for (const c of Object.values(dealt).flatMap((set) => [...set]))
      expect(wireText).not.toContain(c);
    for (const p of Object.values(host.current.players)) expect(wireText).not.toContain(p.nickname);
    await host.endRoom();
  }, 90_000);

  it("gives a kid who takes over a seat a key of their own that opens nothing sealed for the one before", async () => {
    const { host, players, wire } = await arena(2);
    await host.startRound(round("tricks"), 50);
    await until(() => players.every((p) => p.current.round?.hosted?.view));
    const gone = players[1] as PlayerSession;
    const goneSlot = slotOf(gone);
    const sealedBefore = (wire.tap.received.get(goneSlot) ?? []).filter((f) => f.k === "p");
    expect(sealedBefore.length).toBeGreaterThan(0);
    gone.leave();
    const joiner = await PlayerSession.join({ connector: wire.connector, code: host.code });
    await until(() => joiner.current.phase === "waiting" || joiner.current.phase === "knocking");
    for (const f of sealedBefore)
      expect(await open(keyOf(joiner), { to: f.to, from: f.from, k: f.k }, f.ct)).toBeNull();
    await host.endRoom();
  }, 30_000);

  it("never seals a message queued for one connection under the key of whoever holds the slot by the time it is sent", async () => {
    const { host, players, wire } = await arena(2);
    const kid = players[0] as PlayerSession;
    const slot = slotOf(kid);
    const inner = host as unknown as {
      pairwise: Map<number, { key: CryptoKey; pub: string }>;
      queue: Promise<void>;
      run(effect: unknown): void;
    };
    // The host answers this kid's clock and sends rosters at moments of its own, so a bare count of frames changes with
    // how busy the machine is. With no round running, only this test sends a view.
    const msg = { type: "view", roundId: 1, tableId: "t", rev: 1, ack: 0, view: {} };
    const viewsSealed = async () => {
      const frames = wire.tap.sent.filter((f) => f.from === 0 && f.to === slot);
      return (await readable(frames, keyOf(kid))).filter((m) => m.type === "view").length;
    };
    const send = async (swap: boolean) => {
      let release = () => {};
      const gate = new Promise<void>((r) => {
        release = r;
      });
      inner.queue = inner.queue.then(() => gate);
      inner.run({ type: "send", to: slot, msg });
      const kept = inner.pairwise.get(slot);
      // Another kid takes the slot while the message waits its turn.
      if (swap)
        inner.pairwise.set(slot, { key: (kept as { key: CryptoKey }).key, pub: "another kid" });
      release();
      await inner.queue;
      inner.pairwise.set(slot, kept as { key: CryptoKey; pub: string });
    };
    await send(false);
    expect(await viewsSealed()).toBe(1);
    await send(true);
    expect(await viewsSealed()).toBe(1);
    await host.endRoom();
  }, 30_000);
});

describe("starting a round while a game's code is still loading", () => {
  it("starts the game asked for last, and keeps every driver that finished loading", async () => {
    const { host, players } = await arena(2);
    const first = host.startRound(round("tricks"), 50);
    const second = host.startRound(round("conquest"), 50);
    await Promise.all([first, second]);
    const kept = (host as unknown as { ctx: { games: object } }).ctx.games;
    expect(Object.keys(kept).sort()).toEqual(["conquest", "tricks"]);
    await until(() => players.every((p) => p.current.phase === "playing"));
    expect(host.current.round?.config.gameId).toBe("conquest");
    await host.endRoom();
  }, 30_000);
});
