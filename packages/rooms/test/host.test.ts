import { defaultCatalog, minigames } from "@getsmartr/core";
import { describe, expect, it } from "vitest";
import {
  COUNTDOWN_MS,
  clampElapsed,
  currentAwards,
  currentBoard,
  type HelloMsg,
  type HostEffect,
  type HostEvent,
  type HostState,
  hostReduce,
  newHostState,
  PROTOCOL_VERSION,
  type RoundConfig,
  restoreHost,
  snapshotHost,
} from "../src/index.ts";
import { correct } from "./helpers.ts";

const ctx = { catalog: defaultCatalog };
const hello = (nickname: string, token: string, extra: Partial<HelloMsg> = {}): HelloMsg => ({
  type: "hello",
  protocol: PROTOCOL_VERSION,
  nickname,
  avatar: "🦦",
  levels: {},
  token,
  ...extra,
});
const SPRINT: RoundConfig = {
  gameId: "sprint",
  skills: ["add.within10"],
  mode: "own-level",
  durationMs: 10_000,
};

class Run {
  state: HostState = newHostState("ABC234");
  effects: HostEffect[] = [];
  now = 100_000;
  send(e: HostEvent) {
    const step = hostReduce(this.state, e, ctx);
    this.state = step.state;
    this.effects.push(...step.effects);
    return step.effects;
  }
  sent(): HostEffect[] {
    const out = this.effects;
    this.effects = [];
    return out;
  }
  knock(slot: number, nickname: string, token: string, extra: Partial<HelloMsg> = {}) {
    return this.send({ type: "knock", slot, hello: hello(nickname, token, extra), now: this.now });
  }
  /** Two kids, admitted. */
  lobby() {
    this.knock(1, "Brave Otter", "t1");
    this.knock(2, "Swift Panda", "t2");
    this.send({ type: "admitAll", now: this.now });
    this.sent();
  }
  start(config: RoundConfig = SPRINT) {
    this.send({ type: "start", config, seed: "seed-1", now: this.now });
    this.now += COUNTDOWN_MS;
    this.send({ type: "tick", now: this.now });
  }
  /** Plays the next question for player `id` right or wrong, `ms` after their last answer. */
  play(slot: number, id: string, right: boolean, ms: number) {
    const game = minigames.sprint;
    const g = this.state.round?.games[id];
    if (!g) throw new Error("no game");
    const step = game.next(g);
    if (step.done) throw new Error("game over");
    const v = correct(step.question.answer);
    this.now += ms;
    this.send({
      type: "answer",
      slot,
      msg: {
        type: "answer",
        roundId: 1,
        index: step.question.index,
        value: right ? v : typeof v === "number" ? v + 1 : false,
        elapsedMs: ms,
      },
      now: this.now,
    });
  }
}

describe("host: round configuration", () => {
  it("rejects configurations that the receiving protocol cannot accept", () => {
    const r = new Run();
    r.lobby();
    expect(() =>
      r.send({ type: "start", config: { ...SPRINT, durationMs: 800 }, seed: "s", now: r.now }),
    ).toThrow(RangeError);
    expect(() =>
      r.send({
        type: "start",
        config: { ...SPRINT, skills: Array(9).fill("add.within10") },
        seed: "s",
        now: r.now,
      }),
    ).toThrow(RangeError);
    expect(r.state.phase).toBe("lobby");
    expect(r.state.round).toBeNull();
  });
});

describe("host: removing a player", () => {
  it("keeps the remaining player in a round after another is removed", () => {
    const r = new Run();
    r.lobby();
    r.start();
    r.send({ type: "decline", id: "p1", now: r.now });
    expect(r.state.round?.participants).toEqual(["p2"]);
    expect(r.state.round?.games.p1).toBeUndefined();
    expect(r.state.round?.log.p1).toBeUndefined();
    r.play(2, "p2", true, 500);
    r.send({ type: "tick", now: r.now });
    expect(r.state.round?.games.p2?.score).toBeGreaterThan(0);
    expect(restoreHost(snapshotHost(r.state), ctx, 0).round?.participants).toEqual(["p2"]);
    r.send({ type: "tick", now: r.now + 20_000 });
    expect(r.state.lastResults?.results.map((p) => p.id)).toEqual(["p2"]);
  });
});

describe("host: joining", () => {
  it("does not assign a recycled relay seat to two children", () => {
    const r = new Run();
    r.lobby();
    r.knock(1, "Swift Panda", "t2");
    expect(r.state.players.p1?.slot).toBeNull();
    expect(r.state.players.p2?.slot).toBe(1);
    expect(Object.values(r.state.players).filter((p) => p.slot === 1)).toHaveLength(1);
    r.send({ type: "peer", slot: 1, up: false, now: r.now });
    expect(r.state.players.p2?.slot).toBeNull();
  });

  it("forgets a disconnected unadmitted knock before reusing its seat", () => {
    const r = new Run();
    r.knock(1, "Brave Otter", "t1");
    r.send({ type: "peer", slot: 1, up: false, now: r.now });
    expect(r.state.players.p1).toBeUndefined();
    r.knock(1, "Swift Panda", "t2");
    expect(Object.values(r.state.players)).toMatchObject([
      { token: "t2", admitted: false, slot: 1 },
    ]);
  });
  it("lets a generated name knock, keeps it out of the lobby until admitted, then welcomes it", () => {
    const r = new Run();
    r.knock(1, "Brave Otter", "t1");
    expect(r.state.players.p1).toMatchObject({ nickname: "Brave Otter", admitted: false, slot: 1 });
    expect(r.sent()).toContainEqual({
      type: "send",
      to: 1,
      msg: { type: "lobby", players: [], locked: false },
    });
    r.send({ type: "admit", id: "p1", now: r.now });
    const out = r.sent();
    expect(out).toContainEqual({
      type: "send",
      to: 1,
      msg: {
        type: "welcome",
        protocol: PROTOCOL_VERSION,
        id: "p1",
        nickname: "Brave Otter",
        hostNow: r.now,
      },
    });
    expect(out).toContainEqual({
      type: "send",
      to: "all",
      msg: {
        type: "lobby",
        players: [{ id: "p1", nickname: "Brave Otter", avatar: "🦦" }],
        locked: false,
      },
    });
  });

  it("refuses a typed name, so no real name can reach the board", () => {
    const r = new Run();
    r.knock(1, "Anna Kovacs", "t1");
    expect(r.sent()).toEqual([{ type: "send", to: 1, msg: { type: "denied", reason: "name" } }]);
    expect(Object.keys(r.state.players)).toEqual([]);
  });

  it("accepts a Hungarian generated name", () => {
    const r = new Run();
    r.knock(1, "Bátor Vidra", "t1");
    expect(r.state.players.p1?.nickname).toBe("Bátor Vidra");
  });

  it("numbers a second kid who rolled the same name", () => {
    const r = new Run();
    r.knock(1, "Brave Otter", "t1");
    r.knock(2, "Brave Otter", "t2");
    expect(r.state.players.p2?.nickname).toBe("Brave Otter 2");
  });

  it("refuses an old protocol and, when locked, any new kid", () => {
    const r = new Run();
    r.knock(1, "Brave Otter", "t1", { protocol: 1 });
    expect(r.sent()).toEqual([
      { type: "send", to: 1, msg: { type: "denied", reason: "protocol" } },
    ]);
    r.send({ type: "setLocked", locked: true });
    r.knock(2, "Brave Otter", "t2");
    expect(r.sent().at(-1)).toEqual({
      type: "send",
      to: 2,
      msg: { type: "denied", reason: "locked" },
    });
  });

  it("stops at 40 kids", () => {
    const r = new Run();
    const adjectives = ["Brave", "Swift", "Clever", "Happy", "Bright", "Kind", "Bold", "Calm"];
    for (let i = 0; i < 41; i++) r.knock(i + 1, `${adjectives[i % 8]} Otter`, `t${i}`);
    expect(Object.keys(r.state.players)).toHaveLength(40);
    expect(r.sent().at(-1)).toEqual({
      type: "send",
      to: 41,
      msg: { type: "denied", reason: "full" },
    });
  });

  it("admits on arrival when auto-admit is on, and removes a declined kid", () => {
    const r = new Run();
    r.send({ type: "setAutoAdmit", on: true });
    r.knock(1, "Brave Otter", "t1");
    expect(r.state.players.p1?.admitted).toBe(true);
    r.send({ type: "decline", id: "p1", now: r.now });
    expect(r.state.players.p1).toBeUndefined();
    expect(r.sent()).toContainEqual({
      type: "send",
      to: 1,
      msg: { type: "denied", reason: "declined" },
    });
  });

  it("gives a kid who knocks again with the same token their seat, name and points back", () => {
    const r = new Run();
    r.lobby();
    r.send({ type: "peer", slot: 1, up: false, now: r.now });
    expect(r.state.players.p1?.slot).toBeNull();
    r.knock(7, "Brave Otter", "t1");
    expect(r.state.players.p1).toMatchObject({ slot: 7, admitted: true, id: "p1" });
    expect(Object.keys(r.state.players)).toHaveLength(2);
  });
});

describe("host: a round", () => {
  it("counts down, then plays, and starts nothing in an empty room", () => {
    const r = new Run();
    r.send({ type: "start", config: SPRINT, seed: "s", now: r.now });
    expect(r.state.phase).toBe("lobby");
    r.lobby();
    r.send({ type: "start", config: SPRINT, seed: "s", now: r.now });
    expect(r.state.phase).toBe("countdown");
    expect(r.state.round?.startAt).toBe(r.now + COUNTDOWN_MS);
    r.send({ type: "tick", now: r.now + COUNTDOWN_MS - 1 });
    expect(r.state.phase).toBe("countdown");
    r.send({ type: "tick", now: r.now + COUNTDOWN_MS });
    expect(r.state.phase).toBe("round");
  });

  it("announces the round to everyone in one frame with each kid's own levels", () => {
    const r = new Run();
    r.knock(1, "Brave Otter", "t1", { levels: { "add.within10": 1 } });
    r.knock(2, "Swift Panda", "t2", { levels: { "add.within10": 0 } });
    r.send({ type: "admitAll", now: r.now });
    r.sent();
    r.send({ type: "start", config: SPRINT, seed: "seed-1", now: r.now });
    const start = r.sent().find((e) => e.type === "send" && e.msg.type === "roundStart");
    expect(start).toMatchObject({
      to: "all",
      msg: {
        roundId: 1,
        gameId: "sprint",
        mode: "own-level",
        seed: "seed-1",
        startAt: r.now + COUNTDOWN_MS,
        playerLevels: { p1: { "add.within10": 1 }, p2: { "add.within10": 0 } },
      },
    });
  });

  it("uses the host's chosen levels for everyone in same-questions mode", () => {
    const r = new Run();
    r.knock(1, "Brave Otter", "t1", { levels: { "add.within10": 0 } });
    r.send({ type: "admit", id: "p1", now: r.now });
    r.send({
      type: "start",
      config: { ...SPRINT, mode: "same-questions", levels: { "add.within10": 1 } },
      seed: "s",
      now: r.now,
    });
    expect(r.state.round?.levels).toEqual({ "add.within10": 1 });
    const q = minigames.sprint.next(r.state.round?.games.p1 as never);
    expect(q.done || q.question.level).toBe(1);
  });

  it("scores right answers by the points rule, 150 for a quick first one, and nothing for a wrong one", () => {
    const r = new Run();
    r.lobby();
    r.start();
    r.play(1, "p1", true, 400);
    // 100 base + round(50 * (1 - 400 / limit)), no streak bonus before the third.
    const first = r.state.round?.games.p1;
    expect(first?.score).toBeGreaterThanOrEqual(140);
    expect(first?.score).toBeLessThanOrEqual(150);
    r.play(2, "p2", false, 900);
    expect(r.state.round?.games.p2?.score).toBe(0);
    expect(r.state.round?.games.p2?.streak).toBe(0);
  });

  it("ignores an answer for the wrong round, a repeated index, an unknown seat and one sent too early", () => {
    const r = new Run();
    r.lobby();
    r.send({ type: "start", config: SPRINT, seed: "s", now: r.now });
    const early = { type: "answer" as const, roundId: 1, index: 0, value: 1, elapsedMs: 500 };
    r.send({ type: "answer", slot: 1, msg: early, now: r.now + 100 });
    expect(r.state.round?.games.p1?.index).toBe(0);
    r.now += COUNTDOWN_MS;
    r.send({ type: "tick", now: r.now });
    r.play(1, "p1", true, 500);
    const after = r.state.round?.games.p1;
    r.send({ type: "answer", slot: 1, msg: { ...early, index: 0 }, now: r.now + 700 });
    r.send({ type: "answer", slot: 1, msg: { ...early, roundId: 9, index: 1 }, now: r.now + 700 });
    r.send({ type: "answer", slot: 9, msg: { ...early, index: 1 }, now: r.now + 700 });
    expect(r.state.round?.games.p1).toBe(after);
  });

  it("takes an answer that arrives a hair before the host's own tick starts the round", () => {
    const r = new Run();
    r.lobby();
    r.send({ type: "start", config: SPRINT, seed: "s", now: r.now });
    const q = minigames.sprint.next(r.state.round?.games.p1 as never);
    if (q.done) throw new Error("no question");
    r.send({
      type: "answer",
      slot: 1,
      msg: {
        type: "answer",
        roundId: 1,
        index: 0,
        value: correct(q.question.answer),
        elapsedMs: 400,
      },
      now: r.now + COUNTDOWN_MS - 100,
    });
    expect(r.state.phase).toBe("round");
    expect(r.state.round?.games.p1?.index).toBe(1);
  });

  it("sends the board at most once a second and only when something changed", () => {
    const r = new Run();
    r.lobby();
    r.start();
    const boards = () => r.sent().filter((e) => e.type === "send" && e.msg.type === "board").length;
    expect(boards()).toBe(1);
    const t0 = r.now;
    r.play(1, "p1", true, 400);
    r.send({ type: "tick", now: t0 + 400 });
    expect(boards()).toBe(0);
    r.send({ type: "tick", now: t0 + 999 });
    expect(boards()).toBe(0);
    r.send({ type: "tick", now: t0 + 1000 });
    expect(boards()).toBe(1);
    r.send({ type: "tick", now: t0 + 4000 });
    expect(boards()).toBe(0);
  });

  it("ranks the board with ties sharing a rank", () => {
    const r = new Run();
    r.lobby();
    r.start();
    r.sent();
    r.play(1, "p1", true, 400);
    r.play(2, "p2", true, 400);
    expect(r.state.round?.games.p1?.score).toBe(r.state.round?.games.p2?.score);
    r.send({ type: "tick", now: r.now + 2000 });
    const board = r.sent().find((e) => e.type === "send" && e.msg.type === "board");
    expect(
      board &&
        board.type === "send" &&
        board.msg.type === "board" &&
        board.msg.rows.map((x) => x.rank),
    ).toEqual([1, 1]);
  });

  it("ends the round when the time is up, ranks kids, names the awards and updates their levels", () => {
    const r = new Run();
    r.lobby();
    r.start();
    for (let i = 0; i < 4; i++) r.play(1, "p1", true, 500);
    r.play(2, "p2", false, 500);
    r.sent();
    r.send({ type: "tick", now: r.state.round?.endsAt as number });
    expect(r.state.phase).toBe("results");
    const end = r.sent().find((e) => e.type === "send" && e.msg.type === "roundEnd");
    if (end?.type !== "send" || end.msg.type !== "roundEnd") throw new Error("no results");
    const [first, second] = end.msg.results;
    expect(first).toMatchObject({ id: "p1", rank: 1, right: 4, wrong: 0, bestStreak: 4 });
    expect(second).toMatchObject({ id: "p2", rank: 2, score: 0, right: 0, wrong: 1 });
    expect(end.msg.awards.bestStreak).toEqual({ playerIds: ["p1"], value: 4 });
    expect(end.msg.awards.fastestRight?.playerIds).toEqual(["p1"]);
    expect(r.state.players.p1?.total).toBe(first?.score);
    expect(r.state.players.p1?.previousScore).toBe(first?.score);
    expect(r.state.players.p1?.levels["add.within10"]).toBeDefined();
  });

  it("ends the round early once every kid has finished their game", () => {
    const r = new Run();
    r.lobby();
    r.start({
      gameId: "race",
      skills: ["add.within10"],
      mode: "own-level",
      durationMs: 120_000,
      target: 1,
    });
    const play = (slot: number, id: string) => {
      const g = r.state.round?.games[id];
      const step = minigames.race.next(g as never);
      if (step.done) return;
      r.now += 600;
      r.send({
        type: "answer",
        slot,
        msg: {
          type: "answer",
          roundId: 1,
          index: 0,
          value: correct(step.question.answer),
          elapsedMs: 600,
        },
        now: r.now,
      });
    };
    play(1, "p1");
    r.send({ type: "tick", now: r.now });
    expect(r.state.phase).toBe("round");
    play(2, "p2");
    r.send({ type: "tick", now: r.now });
    expect(r.state.phase).toBe("results");
  });

  it("ranks a Race by who reached the target first, even when a later finisher scored more", () => {
    const r = new Run();
    r.lobby();
    r.start({
      gameId: "race",
      skills: ["add.within10"],
      mode: "own-level",
      durationMs: 120_000,
      target: 1,
    });
    const play = (slot: number, id: string, ms: number) => {
      const g = r.state.round?.games[id];
      const step = minigames.race.next(g as never);
      if (step.done) throw new Error("finished");
      r.now += ms;
      r.send({
        type: "answer",
        slot,
        msg: {
          type: "answer",
          roundId: 1,
          index: 0,
          value: correct(step.question.answer),
          elapsedMs: ms,
        },
        now: r.now,
      });
    };
    play(2, "p2", 2500);
    play(1, "p1", 400);
    r.sent();
    r.send({ type: "tick", now: r.now });
    const end = r.sent().find((e) => e.type === "send" && e.msg.type === "roundEnd");
    if (end?.type !== "send" || end.msg.type !== "roundEnd") throw new Error("no results");
    const [first, second] = end.msg.results;
    expect(first).toMatchObject({ id: "p2", rank: 1 });
    expect(second).toMatchObject({ id: "p1", rank: 2 });
    expect((second?.score ?? 0) > (first?.score ?? 0)).toBe(true);
  });

  it("catches up answers the host never saw when the kid replays them in order", () => {
    const r = new Run();
    r.lobby();
    r.start();
    const answer = (index: number, replay: boolean) => {
      const g = r.state.round?.games.p1 as never;
      const step = minigames.sprint.next(g);
      if (step.done) throw new Error("done");
      r.send({
        type: "answer",
        slot: 1,
        msg: {
          type: "answer",
          roundId: 1,
          index,
          value: correct(step.question.answer),
          elapsedMs: 2000,
          ...(replay ? { replay: true } : {}),
        },
        now: r.now,
      });
    };
    answer(0, true);
    answer(1, true);
    answer(0, true);
    expect(r.state.round?.games.p1?.index).toBe(2);
    expect(r.state.round?.log.p1?.map((a) => a.elapsedMs)).toEqual([2000, 2000]);
  });

  it("shows a Race's first finisher on top of the live board even with fewer points", () => {
    const r = new Run();
    r.lobby();
    r.start({
      gameId: "race",
      skills: ["add.within10"],
      mode: "own-level",
      durationMs: 120_000,
      target: 5,
    });
    const play = (slot: number, id: string, ms: number) => {
      const g = r.state.round?.games[id] as never;
      const step = minigames.race.next(g);
      if (step.done) throw new Error("finished");
      r.now += ms;
      r.send({
        type: "answer",
        slot,
        msg: {
          type: "answer",
          roundId: 1,
          index: step.question.index,
          value: correct(step.question.answer),
          elapsedMs: ms,
        },
        now: r.now,
      });
    };
    for (let i = 0; i < 5; i++) play(2, "p2", 8000);
    for (let i = 0; i < 4; i++) play(1, "p1", 400);
    const scores = r.state.round?.games;
    expect((scores?.p1?.score ?? 0) > (scores?.p2?.score ?? 0)).toBe(true);
    r.sent();
    r.send({ type: "tick", now: r.now + 1000 });
    const board = r.sent().find((e) => e.type === "send" && e.msg.type === "board");
    if (board?.type !== "send" || board.msg.type !== "board") throw new Error("no board");
    expect(board.msg.rows.map((x) => [x.id, x.rank])).toEqual([
      ["p2", 1],
      ["p1", 2],
    ]);
  });

  it("rates a kid's own answer with the time the kid reported, even when scoring clamps it, and keeps that after a reload", () => {
    const r = new Run();
    r.lobby();
    r.start();
    const before = r.state.round?.games.p1 as never;
    const step = minigames.sprint.next(before);
    if (step.done) throw new Error("no question");
    const value = correct(step.question.answer);
    r.now += 400;
    r.send({
      type: "answer",
      slot: 1,
      msg: { type: "answer", roundId: 1, index: 0, value, elapsedMs: 9000 },
      now: r.now,
    });
    const kidSide = minigames.sprint.answer(before, step.question, value, 9000).state;
    const hostSide = r.state.round?.games.p1;
    expect(hostSide?.learner).toEqual(kidSide.learner);
    expect((hostSide?.score ?? 0) > kidSide.score).toBe(true);
    const restored = restoreHost(snapshotHost(r.state), ctx, 0);
    expect(restored.round?.games.p1?.learner).toEqual(kidSide.learner);
  });

  it("does not let a Race finisher who skipped the wrong-answer pause beat an honest one", () => {
    const r = new Run();
    r.lobby();
    r.start({
      gameId: "race",
      skills: ["add.within10"],
      mode: "own-level",
      durationMs: 120_000,
      target: 2,
    });
    const play = (slot: number, id: string, right: boolean, ms: number) => {
      const step = minigames.race.next(r.state.round?.games[id] as never);
      if (step.done) throw new Error("finished");
      const v = correct(step.question.answer);
      r.now += ms;
      r.send({
        type: "answer",
        slot,
        msg: {
          type: "answer",
          roundId: 1,
          index: step.question.index,
          value: right ? v : typeof v === "number" ? v + 1 : false,
          elapsedMs: ms,
        },
        now: r.now,
      });
    };
    // p1 guesses wrong and answers again at once, as a browser that ignores the 1.5 s pause would.
    play(1, "p1", false, 400);
    play(1, "p1", true, 400);
    play(1, "p1", true, 400);
    // p2 is honest and slower in real time, but has no pause to serve.
    play(2, "p2", true, 400);
    play(2, "p2", true, 400);
    r.sent();
    r.send({ type: "tick", now: r.now });
    const end = r.sent().find((e) => e.type === "send" && e.msg.type === "roundEnd");
    if (end?.type !== "send" || end.msg.type !== "roundEnd") throw new Error("no results");
    expect(end.msg.results.map((x) => [x.id, x.rank])).toEqual([
      ["p2", 1],
      ["p1", 2],
    ]);
  });

  it("ignores a first answer that reaches the host after the round's deadline", () => {
    const r = new Run();
    r.lobby();
    r.start();
    const round = r.state.round;
    const g = round?.games.p1 as never;
    const step = minigames.sprint.next(g);
    if (step.done) throw new Error("no question");
    r.send({
      type: "answer",
      slot: 1,
      msg: {
        type: "answer",
        roundId: 1,
        index: 0,
        value: correct(step.question.answer),
        elapsedMs: 500,
      },
      now: round?.endsAt as number,
    });
    expect(r.state.round?.games.p1?.index).toBe(0);
  });

  it("marks only the host's step back to the lobby as the roster that ends the results", () => {
    const r = new Run();
    r.lobby();
    r.start();
    r.send({ type: "tick", now: r.state.round?.endsAt as number });
    r.sent();
    r.send({ type: "peer", slot: 2, up: false, now: r.now });
    const dropped = r.sent().find((e) => e.type === "send" && e.msg.type === "lobby");
    expect(
      dropped?.type === "send" && dropped.msg.type === "lobby" && dropped.msg.restart,
    ).toBeFalsy();
    r.send({ type: "toLobby", now: r.now });
    const back = r.sent().find((e) => e.type === "send" && e.msg.type === "lobby");
    expect(back?.type === "send" && back.msg.type === "lobby" && back.msg.restart).toBe(true);
  });

  it("goes back to the lobby after results and lets a new round start", () => {
    const r = new Run();
    r.lobby();
    r.start();
    r.send({ type: "tick", now: r.state.round?.endsAt as number });
    r.send({ type: "toLobby", now: r.now });
    expect(r.state.phase).toBe("lobby");
    r.send({
      type: "start",
      config: { ...SPRINT, mode: "same-questions" },
      seed: "s2",
      now: r.now,
    });
    expect(r.state.round?.roundId).toBe(2);
    expect(r.state.round?.config.mode).toBe("same-questions");
  });

  it("closes: tells everyone, ends the relay room, and then ignores events", () => {
    const r = new Run();
    r.lobby();
    r.send({ type: "close", reason: "host-ended" });
    const out = r.sent();
    expect(out).toContainEqual({
      type: "send",
      to: "all",
      msg: { type: "closed", reason: "host-ended" },
    });
    expect(out).toContainEqual({ type: "endRoom" });
    expect(r.state.phase).toBe("closed");
    const before = r.state;
    r.knock(5, "Kind Fox", "t9");
    expect(r.state).toBe(before);
  });

  it("limits a kid's reactions to one a second", () => {
    const r = new Run();
    r.lobby();
    r.send({ type: "react", slot: 1, kind: "clap", now: 5000 });
    r.send({ type: "react", slot: 1, kind: "star", now: 5500 });
    r.send({ type: "react", slot: 1, kind: "star", now: 6000 });
    const reactions = r.sent().filter((e) => e.type === "reaction");
    expect(reactions).toHaveLength(2);
  });

  it("answers a ping with the host's time and remembers the kid's round trip", () => {
    const r = new Run();
    r.lobby();
    r.send({ type: "ping", slot: 1, id: 3, rttMs: 80, now: 777 });
    expect(r.sent()).toEqual([{ type: "send", to: 1, msg: { type: "pong", id: 3, hostNow: 777 } }]);
    expect(r.state.players.p1?.rttMs).toBe(80);
  });
});

describe("host: judging reported times", () => {
  it("never believes less than 300 ms", () => {
    expect(clampElapsed(5, 4000, 50)).toBe(300);
  });
  it("never believes more than the time since the host last heard from the kid, plus their round trip", () => {
    expect(clampElapsed(9000, 2000, 100)).toBe(2100);
    expect(clampElapsed(1500, 2000, 100)).toBe(1500);
  });
  it("gives at most two seconds of round-trip credit", () => {
    expect(clampElapsed(60_000, 1000, 30_000)).toBe(3000);
  });
  it("never goes below 300 even when two answers arrive in the same instant", () => {
    expect(clampElapsed(50, 0, 0)).toBe(300);
  });
  it("scores a kid who claims a lightning-fast time by the clamped time, not the claim", () => {
    const r = new Run();
    r.lobby();
    r.start();
    r.play(1, "p1", true, 10);
    expect(r.state.round?.log.p1?.[0]?.elapsedMs).toBe(300);
  });
});

describe("host: reload", () => {
  it("rebuilds a round in progress from its snapshot, scores included, with every kid disconnected", () => {
    const r = new Run();
    r.lobby();
    r.start();
    r.play(1, "p1", true, 500);
    r.play(1, "p1", false, 700);
    r.play(2, "p2", true, 900);
    const stored = JSON.parse(JSON.stringify(snapshotHost(r.state)));
    const back = restoreHost(stored, ctx, 0);
    expect(back.phase).toBe("round");
    expect(back.round?.games.p1?.score).toBe(r.state.round?.games.p1?.score);
    expect(back.round?.games.p1?.streak).toBe(0);
    expect(back.round?.games.p2?.score).toBe(r.state.round?.games.p2?.score);
    expect(Object.values(back.players).map((p) => p.slot)).toEqual([null, null]);
    expect(back.round?.log).toEqual(r.state.round?.log);
    const rejoin = hostReduce(
      back,
      { type: "knock", slot: 4, hello: hello("Brave Otter", "t1"), now: r.now },
      ctx,
    );
    expect(rejoin.state.players.p1).toMatchObject({ slot: 4, admitted: true });
  });
});

describe("host: the big screen's own board", () => {
  it("shows what the next board message would show: tied kids share a rank and the awards follow the live figures", () => {
    const r = new Run();
    r.lobby();
    r.start();
    expect(currentBoard(r.state, ctx).map((row) => [row.id, row.rank, row.score])).toEqual([
      ["p1", 1, 0],
      ["p2", 1, 0],
    ]);
    r.play(1, "p1", true, 500);
    r.play(1, "p1", true, 500);
    r.play(2, "p2", false, 500);
    const rows = currentBoard(r.state, ctx);
    expect(rows.map((row) => [row.id, row.rank])).toEqual([
      ["p1", 1],
      ["p2", 2],
    ]);
    expect(rows[0]?.score).toBe(r.state.round?.games.p1?.score);
    const awards = currentAwards(r.state);
    expect(awards.bestStreak).toEqual({ playerIds: ["p1"], value: 2 });
    expect(awards.fastestRight?.playerIds).toEqual(["p1"]);
    expect(currentBoard(newHostState("ABC234"), ctx)).toEqual([]);
    expect(currentAwards(newHostState("ABC234"))).toEqual({
      bestStreak: null,
      fastestRight: null,
      mostImproved: null,
    });
  });
});
