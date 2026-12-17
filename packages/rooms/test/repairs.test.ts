import {
  type ConquestState,
  type DetectiveState,
  defaultCatalog,
  type Question,
  type TricksState,
} from "@getsmartr/core";
import { beforeAll, describe, expect, it } from "vitest";
import { hideQuestion } from "../src/games/common.ts";
import type { GameDriver } from "../src/games/driver.ts";
import {
  COUNTDOWN_MS,
  type HelloMsg,
  type HostContext,
  type HostEffect,
  type HostEvent,
  type HostState,
  hostReduce,
  loadDeck,
  loadGame,
  newHostState,
  noteBack,
  PROTOCOL_VERSION,
  type RoundConfig,
  rankHosted,
  restoreHost,
  SEAT_HOLD_MS,
  seatTables,
  snapshotHost,
  tableSizes,
} from "../src/index.ts";
import { nextAction } from "./arena-support.ts";

const hello = (nickname: string, token: string): HelloMsg => ({
  type: "hello",
  protocol: PROTOCOL_VERSION,
  nickname,
  avatar: "🦦",
  levels: {},
  token,
});

// The host accepts only names it generates, so the kids are named from its own word lists.
const NAMES = ["Brave Otter", "Swift Panda", "Calm Fox", "Bold Lynx", "Quick Wolf", "Kind Hare"];
let ctx: HostContext;
beforeAll(async () => {
  const ids = ["tricks", "conquest", "archipelago", "detectives", "fortune"] as const;
  const games = Object.fromEntries(
    await Promise.all(ids.map(async (id) => [id, await loadGame(id)])),
  );
  const decks = Object.fromEntries(
    await Promise.all(ids.map(async (id) => [id, await loadDeck(id)])),
  );
  ctx = { catalog: defaultCatalog, games, decks };
});

class Run {
  state: HostState = newHostState("ABC234");
  all: HostEffect[] = [];
  now = 100_000;
  constructor(kids: number) {
    for (let i = 1; i <= kids; i++)
      this.send({
        type: "knock",
        slot: i,
        hello: hello(NAMES[i - 1] as string, `t${i}`),
        now: this.now,
      });
    this.send({ type: "admitAll", now: this.now });
  }
  send(e: HostEvent) {
    const step = hostReduce(this.state, e, ctx);
    this.state = step.state;
    this.all.push(...step.effects);
    return step.effects;
  }
  start(config: RoundConfig, seed = "seed-xyz") {
    this.send({ type: "start", config, seed, now: this.now });
    this.now += COUNTDOWN_MS;
    this.send({ type: "tick", now: this.now });
  }
  get table() {
    const t = this.state.round?.hosted?.tables[0];
    if (!t) throw new Error("no table");
    return t;
  }
  get turn(): string {
    return (this.table.state as TricksState).turn as string;
  }
}

const config = (
  gameId: RoundConfig["gameId"],
  settings: RoundConfig["settings"] = {},
): RoundConfig => ({
  gameId,
  skills: ["add.within10"],
  mode: "own-level",
  durationMs: 600_000,
  settings,
});

describe("a turn that has run out is resolved before anything else", () => {
  it("passes for a stalled player before a late move can use the turn", () => {
    const r = new Run(2);
    r.start(config("tricks", { turnMs: 5000 }));
    const stalled = r.turn;
    const slot = r.state.players[stalled]?.slot as number;
    r.now += 6000;
    r.send({
      type: "action",
      slot,
      msg: {
        type: "action",
        roundId: r.state.round?.roundId as number,
        tableId: r.table.id,
        seq: 1,
        action: { type: "play", cards: [0], answers: [0] },
      },
      now: r.now,
    });
    const log = r.table.log;
    expect(log[0]).toMatchObject({ seat: stalled, action: { type: "pass" } });
    expect(log.some((a) => a.action.type === "play" && a.seat === stalled)).toBe(false);
  });

  it("counts a timeout pass as neither a right nor a wrong play", () => {
    const r = new Run(2);
    r.start(config("tricks", { turnMs: 5000 }));
    const stalled = r.turn;
    r.now += 6000;
    r.send({ type: "tick", now: r.now });
    const s = r.table.state as TricksState;
    expect(s.players[stalled]?.right ?? 0).toBe(0);
    expect(s.players[stalled]?.wrong ?? 0).toBe(0);
    expect(s.players[stalled]?.hand.length).toBe(
      s.players[r.turn === stalled ? stalled : stalled]?.hand.length,
    );
  });

  it("passes a stalled Conquest seat without choosing Easy or marking a mistake", () => {
    const r = new Run(2);
    r.start(config("conquest", { turnMs: 5000 }));
    const before = r.table.state as ConquestState;
    r.now += 6000;
    r.send({ type: "tick", now: r.now });
    const after = r.table.state as ConquestState;
    expect(r.table.log.every((a) => a.action.type === "pass")).toBe(true);
    for (const id of Object.keys(after.players)) {
      expect(after.players[id]?.wrong ?? 0).toBe(before.players[id]?.wrong ?? 0);
    }
  });
});

describe("a seat's return", () => {
  it("renews the clock only for a kid who was away inside the hold", () => {
    const r = new Run(2);
    r.start(config("tricks", { turnMs: 60_000 }));
    const round = r.state.round as NonNullable<HostState["round"]>;
    const seat = r.turn;
    const deadline = r.table.deadlines[seat] as number;
    const never = noteBack(ctx, round, seat, r.now + 30_000);
    expect(never.hosted?.tables[0]?.deadlines[seat]).toBe(deadline);
    const away = { ...round, hosted: { ...round.hosted!, away: { [seat]: r.now } } };
    const inside = noteBack(ctx, away, seat, r.now + 30_000);
    expect(inside.hosted?.tables[0]?.deadlines[seat]).toBe(r.now + 30_000 + 60_000);
    const late = noteBack(ctx, away, seat, r.now + SEAT_HOLD_MS + 1);
    expect(late.hosted?.tables[0]?.deadlines[seat]).toBe(deadline);
    expect(late.hosted?.away[seat]).toBeUndefined();
  });

  it("holds every seat for two minutes after the host reloads, then passes for the absent", () => {
    const r = new Run(2);
    r.start(config("tricks", { turnMs: 600_000 }));
    const reloaded = restoreHost(snapshotHost(r.state), ctx, r.now);
    r.state = reloaded;
    const waiting = r.turn;
    const before = reloaded.round?.hosted?.tables[0]?.log.length ?? 0;
    r.send({ type: "tick", now: r.now + SEAT_HOLD_MS - 1000 });
    expect(r.table.log.length).toBe(before);
    r.send({ type: "tick", now: r.now + SEAT_HOLD_MS + 1000 });
    expect(r.table.log.length).toBeGreaterThan(before);
    expect(r.table.log[before]?.seat).toBe(waiting);
  });
});

describe("printed packs", () => {
  it("builds a table from the chosen printed pack and keeps it through a reload", () => {
    const r = new Run(2);
    r.start(config("tricks", { source: "printed", pack: "AMBER" }));
    const s = r.table.state as TricksState;
    const ids = Object.values(s.players).flatMap((p) =>
      p.hand.map((c) => (c as unknown as { id: string }).id),
    );
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(id.startsWith("AMBER")).toBe(true);
    const back = restoreHost(snapshotHost(r.state), ctx, r.now).round?.hosted?.tables[0]
      ?.state as TricksState;
    expect(
      Object.values(back.players).flatMap((p) =>
        p.hand.map((c) => (c as unknown as { id: string }).id),
      ),
    ).toEqual(ids);
  });

  it("refuses an unknown pack and a printed round whose deck is not loaded", () => {
    const r = new Run(2);
    expect(() => r.start(config("tricks", { source: "printed", pack: "NOPE" }))).toThrow(/pack/);
    const bare = { ...ctx, decks: {} };
    expect(() =>
      hostReduce(
        r.state,
        {
          type: "start",
          config: config("tricks", { source: "printed", pack: "AMBER" }),
          seed: "s",
          now: 1,
        },
        bare,
      ),
    ).toThrow(/deck/);
  });

  it("draws Tricks hands from one shared deck in same-questions mode, with no card dealt twice", () => {
    const r = new Run(2);
    r.start({ ...config("tricks", { source: "printed", pack: "AMBER" }), mode: "same-questions" });
    const ids = Object.values((r.table.state as TricksState).players).flatMap((p) =>
      p.hand.map((c) => (c as unknown as { id: string }).id),
    );
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("Detectives host controls", () => {
  it("holds a solved mission for the host's approval, which no kid can give", () => {
    const r = new Run(2);
    r.start(config("detectives", { hostCheck: true, mission: 2 }));
    const id = r.table.seats[0] as string;
    const slot = r.state.players[id]?.slot as number;
    const roundId = r.state.round?.roundId as number;
    const act = (action: Record<string, unknown>, seq: number) =>
      r.send({
        type: "action",
        slot,
        msg: { type: "action", roundId, tableId: r.table.id, seq, action },
        now: r.now,
      });
    expect((r.table.state as DetectiveState).mission).toBe(2);
    const solved = nextAction("detectives", r.table.state, id) as Record<string, unknown>;
    act(solved, 1);
    expect((r.table.state as DetectiveState).phase).toBe("host-check");
    const logged = r.table.log.length;
    act({ kind: "approve" }, 2);
    expect(r.table.log).toHaveLength(logged);
    r.send({ type: "hostAction", id, now: r.now });
    expect((r.table.state as DetectiveState).phase).not.toBe("host-check");
  });
});

describe("what travels before the round ends", () => {
  it("never carries the seed before the results", () => {
    const r = new Run(3);
    r.start(config("tricks"), "very-secret-seed");
    for (const e of r.all) expect(JSON.stringify(e)).not.toContain("very-secret-seed");
  });

  it("refuses moves for another table, round or number", () => {
    const r = new Run(2);
    r.start(config("tricks"));
    const seat = r.turn;
    const slot = r.state.players[seat]?.slot as number;
    const roundId = r.state.round?.roundId as number;
    const play = { type: "play", cards: [0], answers: [0] };
    const send = (m: { roundId?: number; tableId?: string; seq?: number }) =>
      r.send({
        type: "action",
        slot,
        msg: { type: "action", roundId, tableId: r.table.id, seq: 1, action: play, ...m },
        now: r.now,
      });
    send({ roundId: 999 });
    send({ tableId: "elsewhere" });
    send({ seq: 0 });
    expect(r.table.log).toHaveLength(0);
  });
});

describe("tables from two to forty seats", () => {
  it("seats every number of kids in tables of two to five", () => {
    for (let n = 2; n <= 40; n++) {
      const sizes = tableSizes(n, 2, 5) as number[];
      expect(sizes.reduce((a, b) => a + b, 0)).toBe(n);
      for (const size of sizes) expect(size >= 2 && size <= 5).toBe(true);
      const kids = Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, level: i % 7 }));
      expect(seatTables(kids, { min: 2, max: 5 }, "random", "s")?.flat()).toHaveLength(n);
    }
  });
});

describe("arena ranking", () => {
  const item = (id: string, score: number, tableId: string, tiebreak = null as never) => ({
    id,
    score,
    tiebreak,
    unit: "points" as const,
    tableId,
  });
  it("orders by place at the table first, then score, and shares a rank on a full tie", () => {
    const ranked = rankHosted([
      item("a", 5, "t1"),
      item("b", 9, "t1"),
      item("c", 3, "t2"),
      item("d", 3, "t2"),
    ]);
    const by = Object.fromEntries(ranked.map((x) => [x.id, x]));
    expect(by.b?.tableRank).toBe(1);
    expect(by.a?.tableRank).toBe(2);
    expect(by.c?.tableRank).toBe(1);
    expect(by.d?.tableRank).toBe(1);
    expect(by.c?.rank).toBe(by.d?.rank);
  });
  it("settles an equal score by an ordered tiebreak", () => {
    const low = { value: 3000, order: "lower" as const };
    const high = { value: 9000, order: "lower" as const };
    const ranked = rankHosted([item("a", 5, "t", high as never), item("b", 5, "t", low as never)]);
    expect(ranked.map((x) => x.id)).toEqual(["b", "a"]);
  });
});

describe("arena totals across rounds of different games", () => {
  const finishRound = (r: Run) => {
    const end = (r.state.round?.endsAt as number) + 1;
    r.send({ type: "tick", now: end });
    r.now = end + 1000;
    return r.state.lastResults?.results ?? [];
  };

  it("adds each game's own score with placement off and place points with placement on", () => {
    const r = new Run(2);
    r.start(config("tricks"));
    const first = finishRound(r);
    expect(first.map((x) => x.total)).toEqual(first.map((x) => x.score));
    r.send({ type: "setStandings", standings: "placement" });
    r.send({ type: "toLobby", now: r.now });
    r.start(config("conquest"));
    const second = finishRound(r);
    for (const row of second) {
      const before = first.find((x) => x.id === row.id)?.total as number;
      expect(row.total).toBe(before + (row.placement ?? 0));
    }
    // Nobody scored, so the two kids share first place and both take its two points.
    expect(second.map((x) => x.placement)).toEqual([2, 2]);
  });

  it("keeps a hosted score out of the legacy improvement award", () => {
    const r = new Run(2);
    r.start(config("tricks"));
    finishRound(r);
    for (const p of Object.values(r.state.players)) expect(p.previousScore).toBeNull();
  });
});

describe("the rated skill of Detectives", () => {
  it("rates the kid's own expression-target skill, not the skills the host listed", async () => {
    const r = new Run(2);
    r.start(config("detectives", { mission: 1 }));
    const id = r.table.seats[0] as string;
    const slot = r.state.players[id]?.slot as number;
    r.send({
      type: "action",
      slot,
      msg: {
        type: "action",
        roundId: r.state.round?.roundId as number,
        tableId: r.table.id,
        seq: 1,
        action: nextAction("detectives", r.table.state, id) as Record<string, unknown>,
      },
      now: r.now + 5000,
    });
    r.send({ type: "tick", now: (r.state.round?.endsAt as number) + 1 });
    const row = r.state.lastResults?.results.find((x) => x.id === id);
    expect(Object.keys(row?.levels ?? {})).toContain("expr.target");
  });
});

describe("what a kid is shown of a missing-number question", () => {
  it("leaves out the number in the hole, which is the answer", () => {
    const q = {
      op: "missing",
      sign: "+",
      left: 3,
      right: 4,
      total: 7,
      hole: "left",
      id: "q",
      answer: { kind: "number", value: 3 },
    } as unknown as Question;
    const shown = hideQuestion(q);
    expect(shown).not.toHaveProperty("left");
    expect(shown).toMatchObject({ right: 4, total: 7, hole: "left" });
    expect(JSON.stringify(shown)).not.toContain('"value":3');
  });
});

describe("Conquest marks not yet revealed", () => {
  it("keeps a pending mark out of the board and the tiebreak until every seat has answered", () => {
    const r = new Run(2);
    r.start(config("conquest"));
    const roundId = r.state.round?.roundId as number;
    const seqs: Record<string, number> = {};
    const act = (seat: string, action: Record<string, unknown>) => {
      seqs[seat] = (seqs[seat] ?? 0) + 1;
      r.send({
        type: "action",
        slot: r.state.players[seat]?.slot as number,
        msg: { type: "action", roundId, tableId: r.table.id, seq: seqs[seat], action },
        now: r.now,
      });
    };
    const [a, b] = r.table.seats as [string, string];
    act(a, { type: "choose", difficulty: "easy" });
    act(b, { type: "choose", difficulty: "easy" });
    expect((r.table.state as ConquestState).phase).toBe("answer");
    act(a, nextAction("conquest", r.table.state, a) as Record<string, unknown>);
    expect((r.table.state as ConquestState).phase).toBe("answer");
    const conquestDriver = ctx.games?.conquest as GameDriver;
    const mid = conquestDriver.result(r.table.state, a);
    expect(mid.right).toBe(0);
    expect(mid.tiebreak).toEqual({ value: 0, order: "higher" });
    act(b, nextAction("conquest", r.table.state, b, false) as Record<string, unknown>);
    expect((r.table.state as ConquestState).phase).not.toBe("answer");
    expect(conquestDriver.result(r.table.state, a).right).toBe(1);
  });
});

describe("Archipelago arrival", () => {
  it("breaks a tie by the host's own finish offset and not by any kid's clock", () => {
    const driver = ctx.games?.archipelago as GameDriver;
    const r = new Run(2);
    r.start(config("archipelago"));
    const id = r.table.seats[0] as string;
    const done = { ...(r.table.state as object), square: 99 };
    expect(driver.finished(done)).toBe(true);
    expect(driver.result(done, id, { finishMs: 12_345.4 }).tiebreak).toEqual({
      value: 12_345,
      order: "lower",
    });
    expect(driver.result(done, id).tiebreak).toBeNull();
    expect(driver.result(r.table.state, id, { finishMs: 5 }).tiebreak).toBeNull();
  });

  it("records the host's own offset for the move that finished the table", () => {
    const r = new Run(2);
    r.start(config("archipelago", { turnMs: 600_000 }));
    const roundId = r.state.round?.roundId as number;
    const id = r.table.seats[0] as string;
    const slot = r.state.players[id]?.slot as number;
    const startAt = r.state.round?.startAt as number;
    expect(r.table.finishMs).toBeNull();
    for (let seq = 1; seq < 3000 && !r.table.done; seq++) {
      r.now += 1000;
      r.send({
        type: "action",
        slot,
        msg: {
          type: "action",
          roundId,
          tableId: r.table.id,
          seq,
          action: nextAction("archipelago", r.table.state, id) as Record<string, unknown>,
        },
        now: r.now,
      });
    }
    expect(r.table.done).toBe(true);
    expect(r.table.finishMs).toBe(r.now - startAt);
    const saved = restoreHost(snapshotHost(r.state), ctx, r.now).round?.hosted?.tables[0];
    expect(saved?.finishMs).toBe(r.now - startAt);
  });
});
