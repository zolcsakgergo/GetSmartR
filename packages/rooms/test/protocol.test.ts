import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { PROTOCOL_VERSION, parseHostMsg, parsePlayerMsg } from "../src/index.ts";

const hello = {
  type: "hello",
  protocol: PROTOCOL_VERSION,
  nickname: "Brave Otter",
  avatar: "🦦",
  levels: { "add.within10": 1 },
  token: "abc123",
};

describe("protocol v2 player messages", () => {
  it("accepts each message the plan lists", () => {
    expect(parsePlayerMsg(hello)).toEqual(hello);
    for (const msg of [
      { type: "answer", roundId: 1, index: 0, value: 12, elapsedMs: 800 },
      { type: "answer", roundId: 1, index: 1, value: { n: 1, d: 2 }, elapsedMs: 800 },
      { type: "answer", roundId: 1, index: 2, value: [3, 1, 2], elapsedMs: 800 },
      { type: "answer", roundId: 1, index: 3, value: true, elapsedMs: 800 },
      { type: "react", kind: "clap" },
      { type: "ping", id: 4 },
    ]) {
      expect(parsePlayerMsg(msg)).toEqual(msg);
    }
  });

  it("refuses a message of an unknown type, a missing field or a wrong kind of value", () => {
    expect(parsePlayerMsg({ type: "chat", text: "hi" })).toBeNull();
    expect(parsePlayerMsg({ ...hello, token: undefined })).toBeNull();
    expect(
      parsePlayerMsg({ type: "answer", roundId: 1, index: 0, value: "12", elapsedMs: 800 }),
    ).toBeNull();
    expect(
      parsePlayerMsg({ type: "answer", roundId: 1, index: 0.5, value: 12, elapsedMs: 800 }),
    ).toBeNull();
    expect(parsePlayerMsg({ type: "react", kind: "middle-finger" })).toBeNull();
    expect(parsePlayerMsg({ ...hello, nickname: "x".repeat(41) })).toBeNull();
    expect(parsePlayerMsg({ ...hello, nickname: "" })).toBeNull();
  });

  it("never throws on any input", async () => {
    await fc.assert(
      fc.property(fc.anything(), (x) => {
        parsePlayerMsg(x);
        parseHostMsg(x);
      }),
      { numRuns: 300 },
    );
  });
});

describe("protocol v2 host messages", () => {
  it("accepts a welcome, a lobby, a round start, a board and results", () => {
    const msgs = [
      {
        type: "welcome",
        protocol: PROTOCOL_VERSION,
        id: "p1",
        nickname: "Brave Otter",
        hostNow: 1000,
      },
      { type: "denied", reason: "locked" },
      {
        type: "lobby",
        players: [{ id: "p1", nickname: "Brave Otter", avatar: "🦦" }],
        locked: false,
      },
      {
        type: "roundStart",
        roundId: 1,
        gameId: "sprint",
        skills: ["add.within10"],
        mode: "own-level",
        seed: "s",
        startAt: 5000,
        durationMs: 60000,
        levels: {},
        playerLevels: { p1: { "add.within10": 0 } },
      },
      {
        type: "board",
        roundId: 1,
        rows: [
          {
            id: "p1",
            nickname: "Brave Otter",
            avatar: "🦦",
            rank: 1,
            score: 150,
            streak: 2,
            unit: "points",
            tiebreak: null,
          },
        ],
      },
      {
        type: "roundEnd",
        roundId: 1,
        results: [],
        awards: { bestStreak: null, fastestRight: null, mostImproved: null },
      },
      { type: "closed", reason: "host-ended" },
      { type: "pong", id: 1, hostNow: 5 },
    ];
    for (const m of msgs) expect(parseHostMsg(m)).toEqual(m);
  });

  it("refuses a round start that lists no skills or an unknown game", () => {
    const base = {
      type: "roundStart",
      roundId: 1,
      gameId: "sprint",
      skills: ["a"],
      mode: "own-level",
      seed: "s",
      startAt: 1,
      durationMs: 60000,
      levels: {},
    };
    expect(parseHostMsg(base)).not.toBeNull();
    expect(parseHostMsg({ ...base, skills: [] })).toBeNull();
    expect(parseHostMsg({ ...base, gameId: "chess" })).toBeNull();
    expect(parseHostMsg({ ...base, mode: "teams" })).toBeNull();
  });
});

describe("frame size", () => {
  it("fits a full round's results for 40 kids sealed into one relay frame", async () => {
    const { generateRoomKey, seal, MAX_HOST_CT, MAX_PLAYERS } = await import("../src/index.ts");
    const results = Array.from({ length: MAX_PLAYERS }, (_, i) => ({
      id: `p${i + 1}`,
      nickname: "Napsugaras Hiúz 12",
      avatar: "🦦",
      rank: i + 1,
      score: 123_456,
      total: 1_234_567,
      right: 9999,
      wrong: 9999,
      bestStreak: 9999,
      fastestRightMs: 123_456,
      unit: "squares",
      tiebreak: { value: 123_456, order: "lower" },
      tableId: "t40",
      tableRank: 5,
      placement: 40,
      levels: {
        "add.within100.nocarry": 2,
        "sub.within100.nocarry": 2,
        "mul.tables.all": 2,
        "div.facts": 2,
      },
    }));
    const msg = {
      type: "roundEnd",
      roundId: 99,
      results,
      awards: { bestStreak: null, fastestRight: null, mostImproved: null },
    };
    expect(parseHostMsg(msg)).not.toBeNull();
    const ct = await seal(await generateRoomKey(), { to: 255, from: 0, k: "r" }, Date.now(), msg);
    expect(ct.length).toBeLessThan(MAX_HOST_CT);
    expect(ct.length).toBeGreaterThan(12_000);
  });
});
