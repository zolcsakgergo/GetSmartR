import { defaultCatalog, minigames } from "@getsmartr/core";
import { describe, expect, it } from "vitest";
import {
  type HostMsg,
  newPlayerState,
  type PlayerEffect,
  type PlayerEvent,
  type PlayerState,
  PROTOCOL_VERSION,
  playerReduce,
  type RoundStartMsg,
} from "../src/index.ts";
import { correct } from "./helpers.ts";

const ctx = { catalog: defaultCatalog };
const identity = {
  nickname: "Brave Otter",
  avatar: "🦦",
  token: "tok",
  levels: { "add.within10": 0 },
};

class Kid {
  state: PlayerState = newPlayerState(identity);
  effects: PlayerEffect[] = [];
  send(e: PlayerEvent) {
    const step = playerReduce(this.state, e, ctx);
    this.state = step.state;
    this.effects.push(...step.effects);
  }
  host(msg: HostMsg, now = 0) {
    this.send({ type: "host", msg, now });
  }
  take(): PlayerEffect[] {
    const out = this.effects;
    this.effects = [];
    return out;
  }
}

const start = (extra: Partial<RoundStartMsg> = {}): HostMsg => ({
  type: "roundStart",
  roundId: 1,
  gameId: "sprint",
  skills: ["add.within10"],
  mode: "same-questions",
  seed: "seed",
  startAt: 10_000,
  durationMs: 20_000,
  levels: { "add.within10": 0 },
  playerLevels: { p1: { "add.within10": 0 } },
  ...extra,
});

function inLobby(): Kid {
  const k = new Kid();
  k.send({ type: "linkUp", now: 0 });
  k.host(
    { type: "welcome", protocol: PROTOCOL_VERSION, id: "p1", nickname: "Brave Otter", hostNow: 0 },
    0,
  );
  k.take();
  return k;
}

describe("player: getting in", () => {
  it("starts connecting, knocks with a hello carrying name, avatar, levels and token, and waits to be let in", () => {
    const k = new Kid();
    expect(k.state.phase).toBe("connecting");
    k.send({ type: "linkUp", now: 0 });
    expect(k.state.phase).toBe("knocking");
    expect(k.take()).toEqual([
      {
        type: "send",
        msg: {
          type: "hello",
          protocol: PROTOCOL_VERSION,
          nickname: "Brave Otter",
          avatar: "🦦",
          levels: { "add.within10": 0 },
          token: "tok",
        },
      },
    ]);
    k.host({ type: "lobby", players: [], locked: false });
    expect(k.state.phase).toBe("waiting");
  });

  it("is in the lobby after the welcome and keeps the name the host settled on", () => {
    const k = new Kid();
    k.send({ type: "linkUp", now: 0 });
    k.host({
      type: "welcome",
      protocol: PROTOCOL_VERSION,
      id: "p4",
      nickname: "Brave Otter 2",
      hostNow: 0,
    });
    expect(k.state).toMatchObject({ phase: "lobby", id: "p4", nickname: "Brave Otter 2" });
  });

  it("ends when the host says no, and remembers why", () => {
    const k = new Kid();
    k.send({ type: "linkUp", now: 0 });
    k.host({ type: "denied", reason: "locked" });
    expect(k.state).toMatchObject({ phase: "ended", denied: "locked" });
  });

  it("measures the host's clock from five pings and takes the middle value", () => {
    const k = new Kid();
    k.send({ type: "linkUp", now: 0 });
    k.take();
    k.host(
      {
        type: "welcome",
        protocol: PROTOCOL_VERSION,
        id: "p1",
        nickname: "Brave Otter",
        hostNow: 0,
      },
      1000,
    );
    // Host clock runs 500 ms ahead of the kid's. Round trips of 40, 60, 20, 200, 40 ms.
    const trips = [40, 60, 20, 200, 40];
    let now = 1000;
    let pings = 0;
    for (const rtt of trips) {
      const sent = k.take().filter((e) => e.type === "send" && e.msg.type === "ping");
      expect(sent).toHaveLength(1);
      pings++;
      const id = k.state.pingSeq;
      const sentAt = now;
      now = sentAt + rtt;
      k.host({ type: "pong", id, hostNow: sentAt + rtt / 2 + 500 }, now);
    }
    expect(pings).toBe(5);
    expect(k.take()).toEqual([]);
    expect(k.state.offsetMs).toBe(500);
    expect(k.state.rttMs).toBe(40);
  });

  it("knocks again when the host comes back after a reload", () => {
    const k = inLobby();
    k.send({ type: "peer", slot: 0, up: false });
    expect(k.state.hostAway).toBe(true);
    k.send({ type: "peer", slot: 0, up: true });
    expect(k.state.hostAway).toBe(false);
    expect(k.take()).toEqual([
      expect.objectContaining({
        type: "send",
        msg: expect.objectContaining({ type: "hello", token: "tok" }),
      }),
    ]);
  });

  // Source: the same lost-answer bug; a round can run out before a reloaded host sends this kid's board again.
  it("stops saying the host is away when the round ends before the board is sent again", () => {
    const k = inLobby();
    k.host(start({ gameId: "zoo", tables: [{ id: "t1", seats: ["p1"] }] }));
    k.host({ type: "view", roundId: 1, tableId: "t1", rev: 1, ack: 0, view: { index: 0 } });
    k.send({ type: "peer", slot: 0, up: false });
    k.send({ type: "peer", slot: 0, up: true });
    expect(k.state.hostAway).toBe(true);
    const awards = { bestStreak: null, fastestRight: null, mostImproved: null };
    k.host({ type: "roundEnd", roundId: 1, awards, results: [] });
    expect(k.state).toMatchObject({ phase: "results", hostAway: false });
  });

  it("goes back to connecting when the link drops, and ends when the host closes the room", () => {
    const k = inLobby();
    k.send({ type: "linkDown" });
    expect(k.state.phase).toBe("connecting");
    k.host({ type: "closed", reason: "host-ended" });
    expect(k.state).toMatchObject({ phase: "ended", endedReason: "host-ended" });
    k.send({ type: "linkUp", now: 0 });
    expect(k.state.phase).toBe("ended");
  });
});

describe("player: a round", () => {
  it("uses the welcome clock and corrects an unstarted countdown when a ping arrives", () => {
    const k = new Kid();
    k.send({ type: "linkUp", now: 1000 });
    k.host(
      {
        type: "welcome",
        protocol: PROTOCOL_VERSION,
        id: "p1",
        nickname: "Brave Otter",
        hostNow: 1500,
      },
      1000,
    );
    k.host(start({ startAt: 10_000 }));
    expect(k.state.round?.startsAtLocal).toBe(9500);
    k.host({ type: "pong", id: 1, hostNow: 1620 }, 1040);
    expect(k.state.round?.startsAtLocal).toBe(9400);
    k.send({ type: "tick", now: 9399 });
    expect(k.state.round?.started).toBe(false);
    k.send({ type: "tick", now: 9400 });
    expect(k.state.round?.started).toBe(true);
  });

  it("counts down on the host's clock turned into its own, then shows the first question", () => {
    const k = inLobby();
    k.state = { ...k.state, offsetMs: 500 };
    k.host(start({ startAt: 10_000 }));
    expect(k.state.phase).toBe("playing");
    expect(k.state.round?.startsAtLocal).toBe(9_500);
    k.send({ type: "tick", now: 9_499 });
    expect(k.state.round?.question).toBeNull();
    k.send({ type: "tick", now: 9_500 });
    expect(k.state.round?.started).toBe(true);
    expect(k.state.round?.question).toMatchObject({ index: 0, skillId: "add.within10" });
  });

  it("builds the same first question as the host from seed, skill and level", () => {
    const k = inLobby();
    k.host(start());
    k.send({ type: "tick", now: 99_999 });
    const game = minigames.sprint.init({
      gameId: "sprint",
      catalog: defaultCatalog,
      seed: "seed",
      playerId: "p1",
      mode: "same-questions",
      skillIds: ["add.within10"],
      levels: { "add.within10": 0 },
      learner: { ratings: {}, answered: 0, warmupLeft: 0 },
    });
    const host = minigames.sprint.next(game);
    expect(host.done ? null : host.question).toEqual(k.state.round?.question);
  });

  it("reports a right answer with the time since the question appeared, then moves on", () => {
    const k = inLobby();
    k.host(start());
    k.send({ type: "tick", now: 10_000 });
    k.take();
    const q = k.state.round?.question;
    if (!q) throw new Error("no question");
    k.send({ type: "answer", value: correct(q.answer), now: 11_250 });
    expect(k.take()).toEqual([
      {
        type: "send",
        msg: { type: "answer", roundId: 1, index: 0, value: correct(q.answer), elapsedMs: 1250 },
      },
    ]);
    expect(k.state.round?.question?.index).toBe(1);
    expect(k.state.round?.lastRight).toBe(true);
  });

  it("rates an answer given within 100 ms as the 300 ms the host will also use", () => {
    const k = inLobby();
    k.host(start());
    k.send({ type: "tick", now: 10_000 });
    k.take();
    const q = k.state.round?.question;
    if (!q) throw new Error("no question");
    k.send({ type: "answer", value: correct(q.answer), now: 10_100 });
    expect(k.take()).toEqual([
      expect.objectContaining({ msg: expect.objectContaining({ elapsedMs: 300 }) }),
    ]);
  });

  it("sends its answers again, marked as replays, when a reloaded host welcomes it back", () => {
    const k = inLobby();
    k.host(start());
    k.send({ type: "tick", now: 10_000 });
    const q = k.state.round?.question;
    if (!q) throw new Error("no question");
    k.send({ type: "answer", value: correct(q.answer), now: 11_000 });
    k.take();
    k.host(
      {
        type: "welcome",
        protocol: PROTOCOL_VERSION,
        id: "p1",
        nickname: "Brave Otter",
        hostNow: 0,
        round: { roundId: 1, held: 0 },
      },
      12_000,
    );
    expect(k.take()).toContainEqual({
      type: "send",
      msg: {
        type: "answer",
        roundId: 1,
        index: 0,
        value: correct(q.answer),
        elapsedMs: 1000,
        replay: true,
      },
    });
  });

  it("replays only the answers the host lacks, and stays in the round after its own link drops", () => {
    const k = inLobby();
    k.host(start());
    k.send({ type: "tick", now: 10_000 });
    for (let i = 0; i < 3; i++) {
      const q = k.state.round?.question;
      if (!q) throw new Error("no question");
      k.send({ type: "answer", value: correct(q.answer), now: 11_000 + i * 1000 });
    }
    k.take();
    k.send({ type: "linkDown" });
    k.send({ type: "linkUp", now: 15_000 });
    k.take();
    k.host(
      {
        type: "welcome",
        protocol: PROTOCOL_VERSION,
        id: "p1",
        nickname: "Brave Otter",
        hostNow: 0,
        round: { roundId: 1, held: 2 },
      },
      15_100,
    );
    expect(k.state.phase).toBe("playing");
    const replays = k.take().filter((e) => e.type === "send" && e.msg.type === "answer");
    expect(
      replays.map((e) => (e.type === "send" && e.msg.type === "answer" ? e.msg.index : -1)),
    ).toEqual([2]);
  });

  it("makes a kid wait 1.5 seconds after a wrong answer, and times the next question from the end of the wait", () => {
    const k = inLobby();
    k.host(start());
    k.send({ type: "tick", now: 10_000 });
    const q = k.state.round?.question;
    if (q?.answer.kind !== "number") throw new Error("expected a number question");
    k.send({ type: "answer", value: q.answer.value + 1, now: 11_000 });
    expect(k.state.round?.pausedUntil).toBe(12_500);
    expect(k.state.round?.lastRight).toBe(false);
    k.take();
    const next = k.state.round?.question;
    k.send({
      type: "answer",
      value: correct((next as NonNullable<typeof next>).answer),
      now: 12_000,
    });
    expect(k.take()).toEqual([]);
    k.send({
      type: "answer",
      value: correct((next as NonNullable<typeof next>).answer),
      now: 13_000,
    });
    expect(k.take()).toEqual([
      expect.objectContaining({ msg: expect.objectContaining({ elapsedMs: 500 }) }),
    ]);
  });

  it("ignores answers before the round starts", () => {
    const k = inLobby();
    k.host(start());
    k.send({ type: "answer", value: 1, now: 9_000 });
    expect(k.take()).toEqual([]);
  });

  it("shows the board the host sends and ignores a board from another round", () => {
    const k = inLobby();
    k.host(start());
    const rows = [
      {
        id: "p1",
        nickname: "Brave Otter",
        avatar: "🦦",
        rank: 1,
        score: 120,
        streak: 1,
        unit: "points" as const,
        tiebreak: null,
      },
    ];
    k.host({ type: "board", roundId: 7, rows });
    expect(k.state.round?.board).toEqual([]);
    k.host({ type: "board", roundId: 1, rows });
    expect(k.state.round?.board).toEqual(rows);
  });

  it("shows results at the end and takes the levels the host worked out", () => {
    const k = inLobby();
    k.host(start());
    k.host({
      type: "roundEnd",
      roundId: 1,
      awards: { bestStreak: null, fastestRight: null, mostImproved: null },
      results: [
        {
          id: "p1",
          nickname: "Brave Otter",
          avatar: "🦦",
          rank: 1,
          score: 400,
          total: 400,
          right: 4,
          wrong: 0,
          bestStreak: 4,
          fastestRightMs: 700,
          levels: { "add.within10": 1 },
          unit: "points" as const,
          tiebreak: null,
        },
      ],
    });
    expect(k.state.phase).toBe("results");
    expect(k.state.round).toBeNull();
    expect(k.state.identity.levels).toEqual({ "add.within10": 1 });
    k.host({ type: "lobby", players: [], locked: false });
    expect(k.state.phase).toBe("results");
    k.host({ type: "lobby", players: [], locked: false, restart: true });
    expect(k.state.phase).toBe("lobby");
  });

  it("watches a round it was not part of", () => {
    const k = inLobby();
    k.host(start({ playerLevels: { p9: { "add.within10": 0 } } }));
    k.send({ type: "tick", now: 99_999 });
    expect(k.state.round?.game).toBeNull();
    expect(k.state.round?.question).toBeNull();
  });
});

describe("player: coming back to a hosted round", () => {
  const hostedStart = start({
    gameId: "tricks",
    tables: [{ id: "T1", seats: ["p1", "p2"] }],
    startAt: 0,
  });
  const view = (rev: number, ack: number, n: number): HostMsg => ({
    type: "view",
    roundId: 1,
    tableId: "T1",
    rev,
    ack,
    view: { n },
  });

  it("takes the next view whatever its numbers and forgets a move that never arrived", () => {
    const k = inLobby();
    k.host(hostedStart, 0);
    k.send({ type: "tick", now: 1 });
    k.host(view(5, 0, 1));
    k.send({ type: "act", action: { type: "pass" }, now: 2 });
    expect(k.state.round?.hosted?.seq).toBe(1);
    // The host reloaded and lost that move, so its next numbers are lower.
    k.host(hostedStart, 2);
    k.host(view(3, 0, 2));
    expect(k.state.round?.hosted?.view).toEqual({ n: 2 });
    expect(k.state.round?.hosted?.seq).toBe(0);
    k.host(view(2, 0, 3));
    expect(k.state.round?.hosted?.view).toEqual({ n: 2 });
  });
});
