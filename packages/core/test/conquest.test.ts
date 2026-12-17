import { describe, expect, it } from "vitest";
import { defaultCatalog } from "../src/catalog.ts";
import {
  type ConquestState,
  conquest,
  conquestNeighbors,
  conquestScores,
} from "../src/conquest.ts";
import { generateQuestion } from "../src/generators.ts";

// GETS-5 chooses the map page's Conquest rules and the 15-round table contract.
const cards = Array.from({ length: 15 }, (_, i) =>
  generateQuestion(defaultCatalog, "classroom", "add.within20.nocarry", 0, i),
);
const pack = { easy: cards, medium: cards, hard: cards };
const config = {
  seats: ["red", "blue"],
  seed: "classroom",
  settings: {},
  packs: { red: pack, blue: pack },
};
function board(): ConquestState {
  const state = conquest.init(config);
  return {
    ...state,
    phase: "move",
    order: ["red"],
    players: { ...state.players, red: { ...state.players.red!, difficulty: "hard" } },
    tiles: state.tiles.map((t, i) => ({
      ...t,
      owner: i === 12 ? "red" : i === 13 ? "blue" : null,
      home: false,
      castle: i === 13,
    })),
  };
}

describe("GETS-5 Conquest map rules", () => {
  it("uses the map page's alternating-row neighbours and scoring", () => {
    const state = conquest.init(config);
    expect(conquestNeighbors(state.tiles, 12)).toEqual([6, 7, 11, 13, 16, 17]);
    expect(conquestNeighbors(state.tiles, 0)).toEqual([1, 5]);
    expect(
      conquestScores(
        [
          { ...state.tiles[12]!, owner: "red", gold: true, castle: true },
          { ...state.tiles[0]!, owner: "red" },
        ],
        config.seats,
      ),
    ).toEqual({ red: 5, blue: 0 });
  });
  it("uses the approved home and gold layouts for every table size", () => {
    const layouts = [
      {
        seats: ["red", "blue"],
        size: 25,
        gold: [7, 12],
        homes: [
          [10, 15, 21],
          [14, 19, 24],
        ],
      },
      {
        seats: ["red", "blue", "green"],
        size: 25,
        gold: [6, 7, 12],
        homes: [
          [10, 15, 20],
          [4, 9, 14],
          [22, 23, 24],
        ],
      },
      {
        seats: ["red", "blue", "green", "yellow"],
        size: 49,
        gold: [17, 23, 24, 25],
        homes: [
          [39, 47, 48],
          [35, 36, 37],
          [12, 20, 27],
          [1, 2, 3],
        ],
      },
      {
        seats: ["red", "blue", "green", "yellow", "purple"],
        size: 49,
        gold: [16, 17, 23, 24, 25],
        homes: [
          [39, 40, 48],
          [3, 4, 5],
          [7, 14, 21],
          [37, 43, 44],
          [13, 20, 27],
        ],
      },
    ];
    for (const layout of layouts) {
      const state = conquest.init({
        ...config,
        seats: layout.seats,
        packs: Object.fromEntries(layout.seats.map((s) => [s, pack])),
      });
      expect(state.tiles).toHaveLength(layout.size);
      expect(state.tiles.flatMap((t, i) => (t.gold ? [i] : []))).toEqual(layout.gold);
      layout.seats.forEach((seat, i) => {
        expect(state.tiles.flatMap((t, j) => (t.home && t.owner === seat ? [j] : []))).toEqual(
          layout.homes[i],
        );
      });
    }
  });
  it("enumerates legal hard claims and attacks, and cannot attack homes", () => {
    const state = board();
    const legal = conquest.legal(state, "red");
    expect(legal).toContainEqual({ type: "combo", tile: 11 });
    expect(legal).toContainEqual({ type: "double", first: 11, second: 10 });
    expect(legal).toContainEqual({ type: "attack", tile: 13 });
    expect(legal).not.toContainEqual({ type: "castle", tile: 12 });
    const home = {
      ...state,
      tiles: state.tiles.map((t, i) => (i === 13 ? { ...t, home: true } : t)),
    };
    expect(conquest.legal(home, "red")).not.toContainEqual({ type: "attack", tile: 13 });
    const attacked = conquest.act(state, "red", { type: "attack", tile: 13 });
    expect(attacked.tiles[13]).toMatchObject({
      owner: "blue",
      castle: false,
      siege: "red",
      siegeRound: 1,
    });
  });
  it("allows each difficulty's actions and rejects invalid moves", () => {
    const hard = board();
    const player = hard.players.red!;
    const easy = {
      ...hard,
      players: { ...hard.players, red: { ...player, difficulty: "easy" as const } },
    };
    const medium = {
      ...hard,
      players: { ...hard.players, red: { ...player, difficulty: "medium" as const } },
    };
    expect(conquest.legal(easy, "red")).toContainEqual({ type: "claim", tile: 11 });
    expect(conquest.legal(easy, "red")).not.toContainEqual({ type: "castle", tile: 12 });
    expect(conquest.legal(medium, "red")).toContainEqual({ type: "castle", tile: 12 });
    expect(conquest.legal(medium, "red")).toContainEqual({ type: "claim", tile: 11 });
    expect(conquest.act(easy, "red", { type: "attack", tile: 13 })).toBe(easy);
    expect(conquest.act(easy, "blue", { type: "claim", tile: 11 })).toBe(easy);
    expect(conquest.legal(easy, "constructor")).toEqual([]);
    expect(conquest.act(easy, "constructor", { type: "pass" })).toBe(easy);
    expect(() => conquest.view(easy, "constructor")).toThrow("Unknown seat");
    expect(conquest.act(easy, "red", { type: "claim", tile: 11 }).tiles[11]?.owner).toBe("red");
    expect(conquest.act(medium, "red", { type: "castle", tile: 12 }).tiles[12]?.castle).toBe(true);
    expect(conquest.act(hard, "red", { type: "combo", tile: 11 }).tiles[11]).toMatchObject({
      owner: "red",
      castle: true,
    });
    const double = conquest.act(hard, "red", { type: "double", first: 11, second: 10 });
    expect([double.tiles[11]?.owner, double.tiles[10]?.owner]).toEqual(["red", "red"]);
    const full = {
      ...hard,
      tiles: hard.tiles.map((t) => (t.owner === null ? { ...t, owner: "blue" } : t)),
    };
    expect(conquest.legal(full, "red")).toContainEqual({ type: "castle", tile: 12 });
    expect(conquest.legal(full, "red")).toContainEqual({ type: "pass" });
  });
  it("completes or expires a castle siege on the attacker's next turn", () => {
    const state = board();
    const besieged = {
      ...state,
      round: 2,
      tiles: state.tiles.map((t, i) =>
        i === 13 ? { ...t, castle: false, siege: "red", siegeRound: 1 } : t,
      ),
    };
    const captured = conquest.act(besieged, "red", { type: "attack", tile: 13 });
    expect(captured.tiles[13]).toMatchObject({ owner: "red", siege: null, castle: true });
    const passed = conquest.act(besieged, "red", { type: "pass" });
    expect(passed.tiles[13]).toMatchObject({ owner: "blue", siege: null, castle: false });
    const heldByOther = {
      ...besieged,
      tiles: besieged.tiles.map((t, i) => (i === 13 ? { ...t, siege: "blue" } : t)),
    };
    expect(conquest.legal(heldByOther, "red")).not.toContainEqual({ type: "attack", tile: 13 });
  });
  it("shows choice options only to their seat without revealing the correct index", () => {
    const choice = {
      ...cards[0]!,
      op: "add" as const,
      a: 20,
      b: 6,
      answer: { kind: "choice" as const, options: ["24", "26", "28"], correct: 1 },
    };
    const choicePack = { easy: Array(15).fill(choice), medium: cards, hard: cards };
    let state = conquest.init({ ...config, packs: { red: choicePack, blue: pack } });
    state = conquest.act(state, "red", { type: "choose", difficulty: "easy" });
    expect(conquest.view(state, "red").question).toBeNull();
    state = conquest.act(state, "blue", { type: "choose", difficulty: "easy" });
    expect(conquest.view(state, "red").question).toMatchObject({ choices: ["24", "26", "28"] });
    expect(JSON.stringify(conquest.view(state, "red").question)).not.toContain('"correct"');
    expect(conquest.view(state, "blue").question).not.toHaveProperty("choices");
    expect(JSON.stringify(conquest.publicView(state))).not.toContain('"choices"');
  });
  it("uses correct answers as the land-score tiebreak and skips wrong answers", () => {
    let state = conquest.init(config);
    for (const seat of config.seats)
      state = conquest.act(state, seat, { type: "choose", difficulty: "easy" });
    const answer = state.players.red!.card!.answer;
    if (answer.kind !== "number") throw new Error("Expected generated number");
    state = conquest.act(state, "red", { type: "answer", value: answer.value });
    expect(conquest.publicView(state).correct).toEqual({ red: 0, blue: 0 });
    state = conquest.act(state, "blue", { type: "answer", value: -999 });
    expect(conquest.publicView(state).correct).toEqual({ red: 1, blue: 0 });
    expect(state.order).toEqual(["red"]);
    state = { ...state, round: 15 };
    state = conquest.act(state, "red", { type: "pass" });
    expect(conquest.result(state)).toEqual({
      scores: { red: 3, blue: 3 },
      correct: { red: 1, blue: 0 },
      winners: ["red"],
    });
  });
  it("keeps seed and answer private and runs 15 rounds", () => {
    let state = conquest.init(config);
    const used = new Set<number>();
    for (let round = 1; round <= 15; round++) {
      for (const seat of config.seats)
        state = conquest.act(state, seat, { type: "choose", difficulty: "easy" });
      const drawn = state.players.red!.used.easy;
      expect(drawn).toHaveLength(round);
      used.add(drawn[drawn.length - 1]!);
      expect(used.size).toBe(round);
      expect(conquest.legal(state, "red")).toContainEqual({ type: "answer" });
      expect(JSON.stringify(conquest.view(state, "red"))).not.toContain("classroom");
      expect(conquest.view(state, "red").question).not.toHaveProperty("answer");
      for (const seat of config.seats) {
        const answer = state.players[seat]!.card!.answer;
        if (answer.kind !== "number") throw new Error("Expected generated number");
        state = conquest.act(state, seat, { type: "answer", value: answer.value });
      }
      expect(conquest.publicView(state).current).toBe(round % 2 ? "red" : "blue");
      while (state.phase === "move")
        state = conquest.act(state, state.order[state.turn]!, { type: "pass" });
    }
    expect(conquest.result(state)).toEqual({
      scores: { red: 3, blue: 3 },
      correct: { red: 15, blue: 15 },
      winners: ["red", "blue"],
    });
  });
});
