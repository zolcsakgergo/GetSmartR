import { describe, expect, it } from "vitest";
import { TRICKS_POWERS, type TricksPower, type TricksState, tricks } from "../src/tricks.ts";
import type { Question } from "../src/types.ts";

const config = {
  seats: ["a", "b", "c"],
  seed: "classroom",
  levels: { a: "WT", b: "WA", c: "EE" },
} as const;
function card(state: TricksState, seat: string, value: number): Question {
  const p = state.players[seat]!;
  return [...p.hand, ...p.deck].find(
    (q) => q.answer.kind === "number" && q.answer.value === value,
  )!;
}
function trick(power: TricksPower, values: [number, number, number], second?: number) {
  const state = tricks.init(config);
  for (const [i, seat] of config.seats.entries()) {
    const p = state.players[seat]!;
    p.hand = [
      card(state, seat, values[i]!),
      ...(seat === "a" && second !== undefined ? [card(state, seat, second)] : []),
    ];
    p.deck = [];
  }
  state.players.a!.powers = [power];
  let next = tricks.act(state, "a", {
    type: "play",
    cards: second === undefined ? [0] : [0, 1],
    answers: second === undefined ? [values[0]] : [values[0], second],
    power,
  });
  next = tricks.act(next, "b", { type: "play", cards: [0], answers: [values[1]] });
  return tricks.act(next, "c", { type: "play", cards: [0], answers: [values[2]] });
}

describe("Maths Tricks approved rules", () => {
  it("generates each level with the printed answer set and the shorter option", () => {
    const state = tricks.init(config);
    for (const seat of config.seats) {
      const p = state.players[seat]!;
      expect(
        [...p.hand, ...p.deck]
          .map((q) => (q.answer.kind === "number" ? q.answer.value : null))
          .sort((a, b) => a! - b!),
      ).toEqual([
        12, 16, 18, 24, 28, 30, 32, 36, 38, 40, 42, 45, 48, 50, 54, 56, 58, 60, 63, 64, 66, 68, 72,
        75, 78, 80, 81, 84, 88, 90, 96, 100, 108, 112, 120, 144,
      ]);
      expect(p.powers).toHaveLength(2);
    }
    const short = tricks.init({ ...config, settings: { deckSize: 27, powers: false } });
    expect(short.players.a!.hand.length + short.players.a!.deck.length).toBe(27);
    expect(short.players.a!.powers).toEqual([]);
  });
  it.each([
    ["reverse", [60, 30, 90], "b"],
    ["bullseye50", [30, 48, 90], "b"],
    ["bullseye100", [60, 96, 120], "b"],
    ["doublePower", [60, 90, 100], "a"],
    ["bonus25", [60, 80, 84], "a"],
    ["middleWins", [30, 60, 90], "b"],
    ["luckySeven", [30, 63, 90], "b"],
    ["hotPotato", [60, 30, 90], "b"],
  ] as [TricksPower, [number, number, number], string][])(
    "resolves %s on a hand-worked trick",
    (power, values, expected) => {
      expect(trick(power, values).lastTrick).toEqual({ winner: expected, cards: 3 });
    },
  );
  it("adds the two answers for Double Trouble and captures four cards", () => {
    expect(trick("doubleTrouble", [30, 80, 84], 60).lastTrick).toEqual({ winner: "a", cards: 4 });
    expect(TRICKS_POWERS).toHaveLength(9);
  });
  it("keeps hands private, rejects out-of-turn actions and plays to a result", () => {
    let state = tricks.init({ ...config, settings: { powers: false } });
    expect(tricks.act(state, "b", { type: "play", cards: [0], answers: [12] })).toBe(state);
    const view = tricks.view(state, "a");
    expect(view.hand).toHaveLength(4);
    expect(JSON.stringify(view)).not.toContain('"answer"');
    expect(JSON.stringify(view)).not.toContain('"seed"');
    expect(JSON.stringify(view)).not.toContain('"index"');
    while (!state.finished) {
      const seat = state.turn!;
      const q = state.players[seat]!.hand[0]!;
      const value = q.answer.kind === "number" ? q.answer.value : -1;
      state = tricks.act(state, seat, { type: "play", cards: [0], answers: [value] });
    }
    const result = tricks.result(state)!;
    expect(Object.values(result.scores).reduce((a, b) => a + b, 0)).toBe(108);
    expect(result.winners.length).toBeGreaterThan(0);
  });
  it("awards an equal highest answer to the first correct play", () => {
    const state = tricks.init(config);
    for (const seat of config.seats) {
      const p = state.players[seat]!;
      p.hand = [card(state, seat, seat === "c" ? 60 : 90)];
      p.deck = [];
    }
    let next = tricks.act(state, "a", { type: "play", cards: [0], answers: [90] });
    next = tricks.act(next, "b", { type: "play", cards: [0], answers: [90] });
    next = tricks.act(next, "c", { type: "play", cards: [0], answers: [60] });
    expect(next.lastTrick?.winner).toBe("a");
  });
  it("sets aside a trick when everyone is wrong and rotates the leader", () => {
    let state = tricks.init(config);
    for (const seat of config.seats)
      state = tricks.act(state, seat, { type: "play", cards: [0], answers: [-1] });
    expect(state.lastTrick).toEqual({ winner: null, cards: 3 });
    expect(state.leader).toBe("b");
    expect(state.players.a!.hand).toHaveLength(4);
  });
});
