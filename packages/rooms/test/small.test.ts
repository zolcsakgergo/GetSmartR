import { defaultCatalog } from "@getsmartr/core";
import { describe, expect, it } from "vitest";
import {
  BOARD_INTERVAL_MS,
  boardDue,
  buildBoard,
  estimateClock,
  generateName,
  isGeneratedName,
  learnerFromLevels,
  levelsFromLearner,
  medianLevels,
  sanitizeLevels,
  uniqueName,
} from "../src/index.ts";

// Intent: GETS-2 spec "Leaderboard: at most once a second, ties share a rank", "Five ping samples ... clock offset",
// and the captain's "each kid gets assigned a name ... (swift panda, smart fox)", English and Hungarian.
describe("leaderboard", () => {
  it("is due once a second and only when something changed", () => {
    expect(BOARD_INTERVAL_MS).toBe(1000);
    expect(boardDue(null, 0, true)).toBe(true);
    expect(boardDue(0, 999, true)).toBe(false);
    expect(boardDue(0, 1000, true)).toBe(true);
    expect(boardDue(0, 5000, false)).toBe(false);
  });
  it("ranks 300, 300, 100 as 1, 1, 3 and lists ties by name so every screen agrees", () => {
    const row = (nickname: string, score: number) => ({
      id: nickname,
      nickname,
      avatar: "x",
      score,
      streak: 0,
    });
    const board = buildBoard([
      row("Swift Panda", 300),
      row("Calm Fox", 100),
      row("Brave Otter", 300),
    ]);
    expect(board.map((r) => [r.nickname, r.rank])).toEqual([
      ["Brave Otter", 1],
      ["Swift Panda", 1],
      ["Calm Fox", 3],
    ]);
  });
});

describe("clock offset", () => {
  it("takes the middle of the samples, so one slow round trip does not matter", () => {
    const sample = (sentAt: number, rtt: number, ahead: number) => ({
      sentAt,
      receivedAt: sentAt + rtt,
      hostNow: sentAt + rtt / 2 + ahead,
    });
    const est = estimateClock([
      sample(0, 40, 500),
      sample(100, 40, 500),
      sample(200, 900, 500),
      sample(300, 20, 520),
      sample(400, 40, 480),
    ]);
    expect(est).toEqual({ offsetMs: 500, rttMs: 40 });
  });
  it("has no estimate without samples", () => {
    expect(estimateClock([])).toBeNull();
  });
});

describe("generated names", () => {
  it("makes an adjective and an animal in the chosen language", () => {
    for (let i = 0; i < 100; i++) {
      expect(generateName("en")).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
      expect(isGeneratedName(generateName("hu"))).toBe(true);
    }
  });
  it("rerolls to different names over many tries", () => {
    expect(new Set(Array.from({ length: 60 }, () => generateName("en"))).size).toBeGreaterThan(20);
  });
  it("accepts only names from the lists, with an optional small number after", () => {
    expect(isGeneratedName("Swift Panda")).toBe(true);
    expect(isGeneratedName("Swift Panda 3")).toBe(true);
    expect(isGeneratedName("Fürge Róka")).toBe(true);
    expect(isGeneratedName("Anna Kovacs")).toBe(false);
    expect(isGeneratedName("Swift Panda 1")).toBe(false);
    expect(isGeneratedName("Swift")).toBe(false);
    expect(isGeneratedName("Swift Panda <script>")).toBe(false);
    expect(isGeneratedName("Bad Word")).toBe(false);
  });
  it("numbers a repeat", () => {
    expect(uniqueName("Swift Panda", new Set())).toBe("Swift Panda");
    expect(uniqueName("Swift Panda", new Set(["Swift Panda", "Swift Panda 2"]))).toBe(
      "Swift Panda 3",
    );
  });
});

describe("levels", () => {
  it("turns a level into a rating that picks that level again", () => {
    const learner = learnerFromLevels(defaultCatalog, { "add.within100.nocarry": 2 });
    expect(levelsFromLearner(defaultCatalog, learner, ["add.within100.nocarry"], {})).toEqual({
      "add.within100.nocarry": 2,
    });
  });
  it("drops skills and levels the catalog does not have", () => {
    expect(
      sanitizeLevels(defaultCatalog, {
        "add.within10": 1,
        "add.within10x": 0,
        "sub.within10": 9,
        "compare.to1000": -1,
      }),
    ).toEqual({ "add.within10": 1 });
  });
  it("picks the middle level of the kids for a same-questions round", () => {
    expect(
      medianLevels(
        defaultCatalog,
        ["add.within100.nocarry"],
        [
          { "add.within100.nocarry": 0 },
          { "add.within100.nocarry": 2 },
          { "add.within100.nocarry": 1 },
        ],
      ),
    ).toEqual({ "add.within100.nocarry": 1 });
    expect(medianLevels(defaultCatalog, ["add.within10"], [])).toEqual({ "add.within10": 0 });
  });
});
