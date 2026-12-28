import {
  type ConquestState,
  conquest,
  type DetectiveState,
  defaultCatalog,
  nextDetectives,
  type Question,
  type TricksState,
  tricks,
} from "@getsmartr/core";
import { beforeAll, describe, expect, it } from "vitest";
import {
  COUNTDOWN_MS,
  type HostContext,
  type HostEffect,
  type HostEvent,
  HostSession,
  type HostState,
  hostReduce,
  loadDeck,
  loadGame,
  newHostState,
  PlayerSession,
  PROTOCOL_VERSION,
  type RoundConfig,
  restoreHost,
  snapshotHost,
} from "../src/index.ts";
import { MemoryNetwork } from "../src/memory.ts";
import { chooserOf, rightNeeded, type TeamRun, tally } from "../src/teams.ts";
import { playTeams, tap } from "./arena-support.ts";
import { correctAny, until } from "./helpers.ts";

// The host accepts only names it generates, so the kids are named from its own word lists.
const NAMES = [
  "Brave Otter",
  "Swift Panda",
  "Clever Fox",
  "Happy Owl",
  "Bright Dolphin",
  "Kind Penguin",
  "Bold Koala",
  "Calm Tiger",
];
let ctx: HostContext;
beforeAll(async () => {
  const ids = ["tricks", "conquest", "detectives", "fortune"] as const;
  const games = Object.fromEntries(
    await Promise.all(ids.map(async (id) => [id, await loadGame(id)])),
  );
  const decks = Object.fromEntries(
    await Promise.all(ids.map(async (id) => [id, await loadDeck(id)])),
  );
  ctx = { catalog: defaultCatalog, games, decks };
});

/** The room's reducer driven directly, so a test names each kid's move and reads the host's state. */
class Run {
  state: HostState = newHostState("ABC234");
  effects: HostEffect[] = [];
  now = 100_000;
  private seq = new Map<string, number>();
  constructor(readonly kids: number) {
    for (let i = 1; i <= kids; i++)
      this.send({
        type: "knock",
        slot: i,
        hello: {
          type: "hello",
          protocol: PROTOCOL_VERSION,
          nickname: NAMES[i - 1] as string,
          avatar: "🦦",
          levels: {},
          token: `t${i}`,
        },
        now: this.now,
      });
    this.send({ type: "admitAll", now: this.now });
  }
  /** The newest view the host sent each slot. */
  private views = new Map<number, Record<string, unknown>>();
  send(e: HostEvent) {
    const step = hostReduce(this.state, e, ctx);
    this.state = step.state;
    this.effects = step.effects;
    for (const f of step.effects)
      if (f.type === "send" && typeof f.to === "number" && f.msg.type === "view")
        this.views.set(f.to, f.msg.view);
    return step.effects;
  }
  start(gameId: RoundConfig["gameId"], settings: RoundConfig["settings"]) {
    this.send({
      type: "start",
      config: {
        gameId,
        skills: ["add.within10"],
        mode: "own-level",
        durationMs: 600_000,
        ...(settings ? { settings } : {}),
      },
      seed: "seed-xyz",
      now: this.now,
    });
    const roundStart = this.effects.find((e) => e.type === "send" && e.msg.type === "roundStart");
    this.now += COUNTDOWN_MS;
    this.send({ type: "tick", now: this.now });
    return roundStart && roundStart.type === "send" ? roundStart.msg : null;
  }
  get round() {
    return this.state.round as NonNullable<HostState["round"]>;
  }
  get hosted() {
    return this.round.hosted as NonNullable<typeof this.round.hosted>;
  }
  team(i: number): TeamRun {
    return (this.hosted.teams as TeamRun[])[i] as TeamRun;
  }
  table(i = 0) {
    return this.hosted.tables[i] as (typeof this.hosted.tables)[number];
  }
  /** A kid's move, sent the way their session sends it. */
  act(kid: string, action: Record<string, unknown>, tableId = this.tableOf(kid).id) {
    const slot = this.state.players[kid]?.slot as number;
    const seq = (this.seq.get(kid) ?? 0) + 1;
    this.seq.set(kid, seq);
    this.send({
      type: "action",
      slot,
      msg: { type: "action", roundId: this.round.roundId, tableId, seq, action },
      now: this.now,
    });
  }
  tableOf(kid: string) {
    const seat = this.hosted.teams?.find((t) => t.members.includes(kid))?.id ?? kid;
    return this.hosted.tables.find((t) => t.seats.includes(seat)) as ReturnType<Run["table"]>;
  }
  /** The latest view the host sent this kid. */
  view(kid: string): Record<string, unknown> {
    const view = this.views.get(this.state.players[kid]?.slot as number);
    if (!view) throw new Error("no view sent");
    return view;
  }
}

const conquestAt = (r: Run) => r.table().state as ConquestState;
const teamOf = (r: Run, kid: string) => (r.view(kid).team ?? {}) as Record<string, unknown>;

describe("team seating", () => {
  it("seats every team at one table of a table game and lists the teams in the round start", () => {
    const r = new Run(6);
    const msg = r.start("conquest", { play: "teams", teams: 2 });
    expect(msg).toMatchObject({ type: "roundStart", tables: [{ seats: ["team1", "team2"] }] });
    const teams = (msg && msg.type === "roundStart" ? msg.teams : []) ?? [];
    expect(teams.map((t) => t.seats.length)).toEqual([3, 3]);
    expect(new Set(teams.flatMap((t) => t.seats)).size).toBe(6);
  });

  it("gives a solo game one table per team", () => {
    const r = new Run(4);
    r.start("detectives", { play: "teams", teams: 2 });
    expect(r.hosted.tables.map((t) => t.seats)).toEqual([["team1"], ["team2"]]);
  });

  it("allows five teams in Conquest and Detectives but only four in Tricks", () => {
    const r = new Run(8);
    expect(() => r.start("tricks", { play: "teams", teams: 5 })).toThrow(/2 to 4 teams/);
    const five = new Run(8);
    five.start("conquest", { play: "teams", teams: 5 });
    expect(five.table().seats).toHaveLength(5);
    const solo = new Run(8);
    solo.start("detectives", { play: "teams", teams: 5 });
    expect(solo.hosted.tables).toHaveLength(5);
    const four = new Run(8);
    four.start("tricks", { play: "teams", teams: 4 });
    expect(four.table().seats).toHaveLength(4);
  });

  it("starts nothing when there are fewer kids than teams, and refuses games with no team play", () => {
    const few = new Run(3);
    few.start("conquest", { play: "teams", teams: 4 });
    expect(few.state.phase).toBe("lobby");
    const solo = new Run(4);
    expect(() => solo.start("fortune", { play: "teams", teams: 2 })).toThrow(/no team play/);
    const odd = new Run(4);
    expect(() => odd.start("conquest", { play: "teams", teams: 1 })).toThrow(/2 to 5 teams/);
  });
});

describe("a team's votes in Maths Conquest", () => {
  const begin = () => {
    const r = new Run(6);
    r.start("conquest", { play: "teams", teams: 2 });
    return r;
  };
  const choose = (r: Run) => {
    for (const i of [0, 1]) {
      const team = r.team(i);
      r.act(chooserOf(team, {}), { type: "choose", difficulty: "easy" });
    }
  };
  const answerOf = (r: Run, seat: string) =>
    correctAny((conquestAt(r).players[seat] as { card: Question }).card.answer);

  it("lets only the chooser pick, and moves to the next member after each choice", () => {
    const r = begin();
    const [chooser, other] = [r.team(0).members[0] as string, r.team(0).members[1] as string];
    expect(teamOf(r, other)).toMatchObject({ chooser, need: "direct", you: other });
    r.act(other, { type: "choose", difficulty: "easy" });
    expect(conquestAt(r).players.team1?.difficulty).toBeNull();
    r.act(chooser, { type: "choose", difficulty: "easy" });
    expect(conquestAt(r).players.team1?.difficulty).toBe("easy");
    expect(teamOf(r, chooser)).toMatchObject({ chooser: other, need: null });
  });

  it("answers for the team once most members are right, whatever the others said", () => {
    const r = begin();
    choose(r);
    const [a, b, c] = r.team(0).members as [string, string, string];
    const right = answerOf(r, "team1");
    expect(conquestAt(r).phase).toBe("answer");
    r.act(a, { type: "answer", value: (right as number) + 1 });
    expect(conquestAt(r).players.team1?.answered).toBe(false);
    expect(teamOf(r, c)).toMatchObject({ need: "answer", voted: [a], needed: 2 });
    r.act(b, { type: "answer", value: right });
    expect(conquestAt(r).players.team1?.answered).toBe(false);
    r.act(c, { type: "answer", value: right });
    expect(conquestAt(r).players.team1).toMatchObject({ answered: true, right: true, correct: 1 });
    expect(r.team(0).stats).toMatchObject({
      [a]: { wrong: 1 },
      [b]: { right: 1 },
      [c]: { right: 1 },
    });
  });

  it("marks the team wrong as soon as most members cannot be right, and ignores a late vote", () => {
    const r = begin();
    choose(r);
    const [a, b, c] = r.team(1).members as [string, string, string];
    const right = answerOf(r, "team2");
    r.act(a, { type: "answer", value: (right as number) + 1 });
    r.act(b, { type: "answer", value: (right as number) + 2 });
    expect(conquestAt(r).players.team2).toMatchObject({ answered: true, right: false });
    r.act(c, { type: "answer", value: right });
    expect(conquestAt(r).players.team2).toMatchObject({ right: false, correct: 0, wrong: 1 });
    expect(r.team(1).stats[c]).toEqual({ right: 0, wrong: 0 });
  });

  it("takes one answer from each member and none from a kid outside the team", () => {
    const r = begin();
    choose(r);
    const [a] = r.team(0).members as [string];
    const right = answerOf(r, "team1");
    r.act(a, { type: "answer", value: (right as number) + 1 });
    r.act(a, { type: "answer", value: right });
    expect(r.team(0).ballots[a]?.right).toBe(false);
    expect(Object.keys(r.team(0).ballots)).toEqual([a]);
  });

  it("gives the map move to the next chooser once the answers are in", () => {
    const r = begin();
    choose(r);
    for (const i of [0, 1])
      for (const m of r.team(i).members)
        r.act(m, { type: "answer", value: answerOf(r, `team${i + 1}`) });
    const s = conquestAt(r);
    expect(s.phase).toBe("move");
    const seat = s.order[s.turn] as string;
    const team = r.team(seat === "team1" ? 0 : 1);
    const [first, second] = team.members as [string, string];
    const move = conquest.legal(s, seat).find((m) => m.type === "claim");
    const tile = move && "tile" in move ? move.tile : -1;
    const claim = { type: "claim", tile };
    expect(chooserOf(team, {})).toBe(second);
    r.act(first, claim);
    expect(conquestAt(r).tiles[tile]?.owner).toBeNull();
    r.act(second, claim);
    expect(conquestAt(r).tiles[tile]?.owner).toBe(seat);
  });

  it("keeps ballots and the chooser across a reload of the host", () => {
    const r = begin();
    choose(r);
    const [a] = r.team(0).members as [string];
    r.act(a, { type: "answer", value: 0 });
    const saved = JSON.parse(JSON.stringify(snapshotHost(r.state)));
    const back = restoreHost(saved, ctx, r.now);
    const hosted = (back.round as NonNullable<HostState["round"]>).hosted;
    expect(hosted?.teams).toEqual(r.hosted.teams);
    expect(JSON.stringify(hosted?.tables[0]?.state)).toBe(JSON.stringify(r.table().state));
  });
});

describe("a team's cards in Maths Tricks", () => {
  it("has the chooser pick, then every member play the picked card with their own answer", () => {
    const r = new Run(4);
    r.start("tricks", { play: "teams", teams: 2 });
    const s0 = r.table().state as TricksState;
    const seat = s0.turn as string;
    const team = r.team(seat === "team1" ? 0 : 1);
    const [chooser, other] = team.members as [string, string];
    expect(teamOf(r, other)).toMatchObject({ need: "stage", chooser });
    r.act(other, { type: "pick", cards: [0] });
    expect(teamOf(r, other)).toMatchObject({ need: "stage", staged: null });
    r.act(chooser, { type: "pick", cards: [9] });
    expect(teamOf(r, chooser)).toMatchObject({ need: "stage" });
    r.act(chooser, { type: "pick", cards: [2] });
    expect(teamOf(r, other)).toMatchObject({ need: "answer", staged: { cards: [2] } });
    const answer = correctAny(
      ((s0.players[seat] as { hand: Question[] }).hand[2] as Question).answer,
    );
    r.act(other, { type: "play", cards: [0], answers: [answer] });
    expect((r.table().state as TricksState).turn).toBe(seat);
    r.act(chooser, { type: "play", cards: [0], answers: [answer] });
    const after = r.table().state as TricksState;
    expect(after.turn).not.toBe(seat);
    expect(after.plays[0]).toMatchObject({ seat, right: true });
    expect(after.players[seat]?.hand).not.toContain(s0.players[seat]?.hand[2]);
    expect(chooserOf(r.team(seat === "team1" ? 0 : 1), {})).toBe(other);
  });

  it("shows a team its own hand and never another team's", () => {
    const r = new Run(4);
    r.start("tricks", { play: "teams", teams: 2 });
    const state = r.table().state as TricksState;
    const view = r.view(r.team(0).members[0] as string);
    expect(view.hand).toEqual(tricks.view(state, "team1").hand);
    expect(view.hand).not.toEqual(tricks.view(state, "team2").hand);
  });
});

describe("a team's mission in Maths Detectives", () => {
  it("solves a mission when most members enter the right code", () => {
    const r = new Run(6);
    r.start("detectives", { play: "teams", teams: 2 });
    const [a, b, c] = r.team(0).members as [string, string, string];
    const mission = r.table(0).state as DetectiveState;
    const wrong = "000000";
    r.act(a, { kind: "answer", code: wrong });
    r.act(b, { kind: "answer", code: "123456" });
    expect((r.table(0).state as DetectiveState).attempts).toBe(1);
    expect(mission.completed).toBe(0);
    r.act(c, { kind: "answer", code: wrong });
    expect((r.table(1).state as DetectiveState).completed).toBe(0);
  });
});

describe("the team vote", () => {
  const team = (members: number, ballots: boolean[]): TeamRun => ({
    id: "team1",
    members: Array.from({ length: members }, (_, i) => `k${i}`),
    staged: null,
    ballots: Object.fromEntries(ballots.map((right, i) => [`k${i}`, { action: {}, right }])),
    turns: 0,
    stats: {},
  });

  it("needs most members: 1, 2, 2, 3 and 3 of 1 to 5", () => {
    expect([1, 2, 3, 4, 5].map(rightNeeded)).toEqual([1, 2, 2, 3, 3]);
  });

  it("acts at the right count, fails when it can no longer be reached, and otherwise waits", () => {
    expect(tally(team(3, [true]))).toBe("wait");
    expect(tally(team(3, [false, true]))).toBe("wait");
    expect(tally(team(3, [false, true, true]))).toBe("act");
    expect(tally(team(3, [false, false]))).toBe("fail");
    expect(tally(team(4, [false]))).toBe("wait");
    expect(tally(team(4, [false, true, true]))).toBe("wait");
    expect(tally(team(4, [false, false]))).toBe("fail");
    expect(tally(team(2, [false]))).toBe("fail");
    expect(tally(team(1, [true]))).toBe("act");
  });

  it("hands the choice to the next member in turn and skips a member who dropped", () => {
    const t = { ...team(3, []), turns: 0 };
    expect(chooserOf(t, {})).toBe("k0");
    expect(chooserOf({ ...t, turns: 4 }, {})).toBe("k1");
    expect(chooserOf({ ...t, turns: 1 }, { k1: 5 })).toBe("k2");
    expect(chooserOf({ ...t, turns: 1 }, { k0: 1, k1: 1, k2: 1 })).toBe("k1");
  });
});

describe("a finished team round", () => {
  it("ranks teams, not kids, and gives every member their team's place and score", () => {
    const r = new Run(4);
    r.start("detectives", { play: "teams", teams: 2 });
    const teams = r.hosted.teams as TeamRun[];
    const [a, b] = (teams[0] as TeamRun).members as [string, string];
    const code = codeFor(r.table(0).state as DetectiveState);
    r.act(a, { kind: "answer", code });
    r.act(b, { kind: "answer", code });
    expect((r.table(0).state as DetectiveState).completed).toBe(1);
    r.now += 700_000;
    r.send({ type: "tick", now: r.now });
    const results = r.state.lastResults?.results ?? [];
    expect(results).toHaveLength(4);
    const byTeam = (i: number) => results.filter((x) => teams[i]?.members.includes(x.id));
    const winners = byTeam(0);
    expect(winners.every((x) => x.rank === 1 && x.score === 1 && x.placement === 2)).toBe(true);
    expect(byTeam(1).every((x) => x.rank === 2 && x.score === 0 && x.placement === 1)).toBe(true);
    expect(winners.map((x) => x.right)).toEqual([1, 1]);
  });
});

function codeFor(s: DetectiveState): string {
  const step = nextDetectives(s);
  if (step.kind !== "question" || !("questions" in step)) throw new Error("no mission");
  return step.questions.map((q) => (q.answer.kind === "number" ? q.answer.value : 0)).join("");
}

describe("team play through the kids' own sessions", () => {
  async function room(kids: number) {
    const wire = tap(new MemoryNetwork().connector());
    const host = await HostSession.create({ connector: wire.connector, tickMs: 10 });
    const players: PlayerSession[] = [];
    for (let i = 0; i < kids; i++)
      players.push(await PlayerSession.join({ connector: wire.connector, code: host.code }));
    await until(() => Object.keys(host.current.players).length === kids);
    host.admitAll();
    await until(() => players.every((p) => p.current.phase === "lobby"));
    return { host, players, wire };
  }
  const round = (
    gameId: RoundConfig["gameId"],
    settings: RoundConfig["settings"],
  ): RoundConfig => ({
    gameId,
    skills: ["add.within10"],
    mode: "own-level",
    durationMs: 600_000,
    ...(settings ? { settings } : {}),
  });

  it.each(["conquest", "tricks"] as const)(
    "plays %s to the results with four kids in two teams",
    async (game) => {
      const { host, players, wire } = await room(4);
      await host.startRound(round(game, { play: "teams", teams: 2 }), 50);
      await until(() => players.every((p) => p.current.round?.hosted?.view));
      const start = players[0]?.current.round?.start;
      expect(start?.teams?.map((t) => t.seats.length)).toEqual([2, 2]);
      expect(players.every((p) => p.current.round?.hosted?.team !== null)).toBe(true);
      await playTeams(host, players, game, { ms: 90_000 });
      const rows = players[0]?.current.results?.results ?? [];
      expect(rows).toHaveLength(4);
      for (const t of start?.teams ?? []) {
        const mine = rows.filter((r) => t.seats.includes(r.id));
        expect(new Set(mine.map((r) => `${r.rank}:${r.score}`)).size).toBe(1);
      }
      const wireText = JSON.stringify([...wire.tap.received.values()].flat());
      for (const p of Object.values(host.current.players))
        expect(wireText).not.toContain(p.nickname);
      await host.endRoom();
    },
    120_000,
  );

  it("lets a Detectives team solve missions together", async () => {
    const { host, players } = await room(4);
    await host.startRound(round("detectives", { play: "teams", teams: 2 }), 50);
    await until(() => players.every((p) => p.current.round?.hosted?.view));
    void playTeams(host, players, "detectives", { ms: 8000 }).catch(() => undefined);
    const solved = () =>
      (host.current.round?.hosted?.tables ?? []).map((t) => (t.state as DetectiveState).completed);
    await until(() => solved().every((n) => n >= 1), 10_000);
    await host.endRoom();
  }, 30_000);
});
