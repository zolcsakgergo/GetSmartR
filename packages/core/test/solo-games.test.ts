import { describe, expect, it } from "vitest";
import { createBrowserMemory } from "../../memory/src/index.ts";
import {
  defaultCatalog,
  detectiveColours,
  gameRegistry,
  newLearner,
  type Question,
} from "../src/index.ts";

const base = {
  catalog: defaultCatalog,
  seed: "voyage",
  playerId: "otter",
  mode: "same-questions" as const,
  skillIds: ["add.within10"],
  learner: newLearner(),
};
const answer = (question: Question) => {
  if (question.answer.kind !== "number") throw new Error("Expected a number");
  return question.answer.value;
};

describe("approved solo games", () => {
  it("replays Fortune's ten medium wins as 20 + 20 round tokens + 60 winnings", () => {
    const game = gameRegistry.fortune;
    const play = () => {
      let state = game.init({ ...base, gameId: "fortune" });
      for (let i = 0; i < 10; i++) {
        expect(game.next(state).kind).toBe("choose");
        state = game.act(state, { kind: "choose", risk: "medium" }, 0);
        const step = game.next(state);
        if (step.kind !== "question" || !("question" in step)) throw new Error("Expected question");
        state = game.act(state, { kind: "answer", value: answer(step.question) }, 1000);
      }
      return state;
    };
    const state = play();
    expect(state.tokens).toBe(100);
    expect(game.result(state)).toMatchObject({
      score: 100,
      unit: "tokens",
      tiebreak: null,
      finished: true,
    });
    expect(play()).toEqual(state);
  });

  it("uses the approved untimed 0.8 rating factor regardless of elapsed time", () => {
    const game = gameRegistry.fortune;
    const selected = game.act(
      game.init({ ...base, gameId: "fortune" }),
      { kind: "choose", risk: "low" },
      0,
    );
    const step = game.next(selected);
    if (step.kind !== "question" || !("question" in step)) throw new Error("Expected question");
    const act = { kind: "answer" as const, value: answer(step.question) };
    const quick = game.act(selected, act, 0);
    const slow = game.act(selected, act, 120000);
    expect(quick.learner).toEqual(slow.learner);
    expect(quick.learner.ratings["add.within10"]?.theta).toBeCloseTo(
      0.64 * (1 - 1 / (1 + Math.exp(-3))),
      12,
    );
  });

  it("blocks Fortune risks that cannot cover a loss", () => {
    const game = gameRegistry.fortune;
    let state = game.init({ ...base, gameId: "fortune" });
    for (let i = 0; i < 5; i++) {
      state = game.act(state, { kind: "choose", risk: "high" }, 0);
      state = game.act(state, { kind: "answer", value: -999 }, 1000);
    }
    expect(state.tokens).toBe(2);
    expect(game.next(state)).toEqual({ kind: "choose", choices: ["low"] });
    expect(game.act(state, { kind: "choose", risk: "high" }, 0)).toEqual(state);
  });

  it("replays a voyage with seeded rolls and risk movement", () => {
    const game = gameRegistry.archipelago;
    const play = () => {
      let state = game.init({ ...base, gameId: "archipelago" });
      const squares = [];
      while (game.next(state).kind !== "done") {
        state = game.act(state, { kind: "roll" }, 0);
        const step = game.next(state);
        if (step.kind === "question" && "question" in step)
          state = game.act(state, { kind: "answer", value: answer(step.question) }, 1000);
        squares.push(state.square);
      }
      return { state, squares };
    };
    const result = play();
    expect(result.squares).toEqual([
      4, 5, 10, 15, 18, 22, 24, 26, 27, 30, 33, 35, 37, 41, 51, 53, 58, 60,
    ]);
    expect(result.state.risks).toBe(1);
    expect(game.result(result.state)).toMatchObject({ score: 60, unit: "squares", finished: true });
    expect(play()).toEqual(result);
  });

  it("gives a challenge two squares for a correct answer and one back for a wrong answer", () => {
    const game = gameRegistry.archipelago;
    let state = game.init({ ...base, seed: "star", gameId: "archipelago" });
    state = game.act(state, { kind: "roll" }, 0);
    const first = game.next(state);
    if (first.kind !== "question" || !("question" in first)) throw new Error("Expected question");
    state = game.act(state, { kind: "answer", value: answer(first.question) }, 0);
    state = game.act(state, { kind: "roll" }, 0);
    const challenge = game.next(state);
    if (challenge.kind !== "question" || !("question" in challenge))
      throw new Error("Expected challenge");
    expect(challenge).toMatchObject({ square: 6, challenge: true });
    expect(game.act(state, { kind: "answer", value: answer(challenge.question) }, 0).square).toBe(
      8,
    );
    expect(game.act(state, { kind: "answer", value: -999 }, 0).square).toBe(5);
  });

  it("returns to the turn's starting square on an ordinary wrong answer", () => {
    const game = gameRegistry.archipelago;
    let state = game.init({ ...base, gameId: "archipelago" });
    state = game.act(state, { kind: "roll" }, 0);
    expect(state.square).toBe(4);
    state = game.act(state, { kind: "answer", value: -999 }, 0);
    expect(state.square).toBe(0);
  });

  it("plays ten generated missions in each colour and reveals nine letters", () => {
    const game = gameRegistry.detectives;
    for (const colour of detectiveColours) {
      let state = game.init({ ...base, gameId: "detectives", colour });
      for (let mission = 1; mission <= 10; mission++) {
        const step = game.next(state);
        if (step.kind !== "question" || !("questions" in step)) throw new Error("Expected mission");
        expect(step.mission).toBe(mission);
        expect(step.questions).toHaveLength(6);
        const code = step.questions.map(answer).join("");
        expect(code).toMatch(/^\d{6}$/);
        state = game.act(state, { kind: "answer", code }, 0);
      }
      expect(state.completed).toBe(10);
      expect(state.letters).toBe("DETECTIVE");
      expect(game.next(state).kind).toBe("done");
    }
  });

  it("keeps unlocked missions in tab memory for a resumed colour", () => {
    const memory = createBrowserMemory(null);
    const game = gameRegistry.detectives;
    let state = game.init({ ...base, gameId: "detectives", colour: "red" });
    const step = game.next(state);
    if (step.kind !== "question" || !("questions" in step)) throw new Error("Expected mission");
    state = game.act(state, { kind: "answer", code: step.questions.map(answer).join("") }, 0);
    memory.set("detectiveProgress", state.progress);
    const resumed = game.init({
      ...base,
      gameId: "detectives",
      colour: "red",
      progress: memory.get("detectiveProgress") ?? {},
    });
    expect(resumed.mission).toBe(2);
    expect(resumed.letters).toBe("D");
    memory.forgetMe();
    expect(memory.get("detectiveProgress")).toBeUndefined();
  });

  it("keeps a mission's code on retries and rates only the first try", () => {
    const game = gameRegistry.detectives;
    let state = game.init({ ...base, gameId: "detectives", colour: "silver", hostCheck: true });
    const step = game.next(state);
    if (step.kind !== "question" || !("questions" in step)) throw new Error("Expected mission");
    const code = step.questions.map(answer).join("");
    state = game.act(
      state,
      { kind: "answer", code: code === "000000" ? "111111" : "000000" },
      1000,
    );
    expect(state.learner.answered).toBe(6);
    const retry = game.next(state);
    if (retry.kind !== "question" || !("questions" in retry)) throw new Error("Expected retry");
    expect(retry.questions.map(answer).join("")).toBe(code);
    state = game.act(state, { kind: "answer", code }, 1000);
    expect(state.learner.answered).toBe(6);
    expect(state.completed).toBe(1);
    expect(state.letters).toBe("D");
    expect(game.next(state)).toEqual({ kind: "choose", choices: ["approve"] });
    expect(state.progress.silver).toBeUndefined();
    expect(() =>
      game.init({
        ...base,
        gameId: "detectives",
        colour: "silver",
        mission: 2,
        progress: state.progress,
      }),
    ).toThrow();
    state = game.act(state, { kind: "approve" }, 0);
    expect(state.mission).toBe(2);
    expect(state.progress.silver).toBe(2);
    expect(() =>
      game.init({ ...base, gameId: "detectives", colour: "silver", mission: 2 }),
    ).toThrow();
    let arena = game.init({
      ...base,
      gameId: "detectives",
      colour: "silver",
      mission: 10,
      arena: true,
    });
    const arenaStep = game.next(arena);
    if (arenaStep.kind !== "question" || !("questions" in arenaStep))
      throw new Error("Expected arena mission");
    arena = game.act(arena, { kind: "answer", code: arenaStep.questions.map(answer).join("") }, 0);
    expect(arena.progress.silver).toBeUndefined();
  });
});
