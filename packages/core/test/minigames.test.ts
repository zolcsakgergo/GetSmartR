import { describe, expect, it } from "vitest";
import {
  defaultCatalog,
  type GameConfig,
  type GameState,
  minigames,
  newLearner,
  type Question,
  race,
  sprint,
  survival,
} from "../src/index.ts";

const base = (over: Partial<GameConfig> = {}): GameConfig => ({
  gameId: "sprint",
  catalog: defaultCatalog,
  seed: "room-1",
  playerId: "otter",
  mode: "own-level",
  skillIds: ["add.within10"],
  learner: newLearner(),
  ...over,
});

const correct = (q: Question): number =>
  q.answer.kind === "number" ? q.answer.value : q.answer.kind === "choice" ? q.answer.correct : -1;
const wrong = (q: Question): number => correct(q) + 1000;

function play(
  game: typeof sprint,
  config: GameConfig,
  pick: (q: Question, i: number) => number,
  ms = 2000,
) {
  let state: GameState = game.init(config);
  const outcomes = [];
  for (let i = 0; i < 1000; i++) {
    const step = game.next(state);
    if (step.done) break;
    const r = game.answer(state, step.question, pick(step.question, i), ms);
    outcomes.push(r.outcome);
    state = r.state;
  }
  return { state, outcomes };
}

describe("Sprint", () => {
  it("ends once 60 s of answer time and wrong-answer pauses are used", () => {
    const { state } = play(sprint, base(), correct, 2000);
    expect(state.right).toBe(30); // 30 answers of 2 s
    expect(sprint.result(state)).toMatchObject({
      finished: true,
      elapsedMs: 60000,
      right: 30,
      wrong: 0,
    });
  });

  it("charges the 1.5 s pause for each wrong answer", () => {
    const { state } = play(sprint, base(), wrong, 2000);
    expect(state.wrong).toBe(18); // 3.5 s each: 17 answers = 59.5 s, the 18th crosses 60 s
    expect(state.score).toBe(0);
  });

  it("scores a first right answer at 2 s of a 10 s limit as 100 + 40", () => {
    const first = sprint.next(sprint.init(base()));
    if (first.done) throw new Error("expected a question");
    const out = sprint.answer(sprint.init(base()), first.question, correct(first.question), 2000);
    expect(out.outcome?.points.total).toBe(140);
    expect(out.state.score).toBe(140);
  });
});

describe("Race to 10", () => {
  it("ends at the 10th right answer and ignores wrong ones for the count", () => {
    const { state } = play(race, base({ gameId: "race" }), (q, i) =>
      i % 3 === 2 ? wrong(q) : correct(q),
    );
    expect(state.right).toBe(10);
    expect(state.wrong).toBe(4); // indexes 2, 5, 8, 11 before the 10th right answer at index 13
    expect(race.result(state).finished).toBe(true);
  });
});

describe("Survival", () => {
  it("ends after 3 wrong answers", () => {
    const { state } = play(survival, base({ gameId: "survival" }), (q, i) =>
      i % 2 === 1 ? wrong(q) : correct(q),
    );
    expect(state.wrong).toBe(3);
    expect(survival.result(state)).toMatchObject({ livesLeft: 0, finished: true, right: 3 });
  });

  it("raises the level every 3 questions in shared Survival, up to the top", () => {
    const config = base({
      gameId: "survival",
      skillIds: ["add.within20.carry"],
      mode: "same-questions",
      levels: { "add.within20.carry": 0 },
    });
    let state = survival.init(config);
    const levels: number[] = [];
    for (let i = 0; i < 12; i++) {
      const step = survival.next(state);
      if (step.done) break;
      levels.push(step.question.level);
      state = survival.answer(state, step.question, correct(step.question), 1000).state;
    }
    expect(levels).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2, 2, 2, 2]);
  });

  it("keeps shared Survival questions identical when only one child answers correctly", () => {
    const config = base({
      gameId: "survival",
      skillIds: ["add.within20.carry"],
      mode: "same-questions",
      levels: { "add.within20.carry": 0 },
    });
    let a = survival.init(config);
    let b = survival.init({ ...config, playerId: "panda" });
    for (let i = 0; i < 4; i++) {
      const qa = survival.next(a);
      const qb = survival.next(b);
      if (qa.done || qb.done) throw new Error("expected a question");
      expect(qb.question).toEqual(qa.question);
      expect(qa.question.level).toBe(i < 3 ? 0 : 1);
      a = survival.answer(a, qa.question, correct(qa.question), 1000).state;
      b = survival.answer(
        b,
        qb.question,
        i === 1 ? wrong(qb.question) : correct(qb.question),
        1000,
      ).state;
    }
  });
});

describe("contract", () => {
  it("is pure: answering returns a new state and leaves the old one untouched", () => {
    const state = sprint.init(base());
    const snapshot = JSON.stringify(state);
    const step = sprint.next(state);
    if (step.done) throw new Error("expected a question");
    const out = sprint.answer(state, step.question, correct(step.question), 1000);
    expect(JSON.stringify(state)).toBe(snapshot);
    expect(out.state).not.toBe(state);
  });

  it("lets a host replay a kid's answers and reach the same score", () => {
    const played = play(sprint, base(), (q, i) => (i % 4 === 3 ? wrong(q) : correct(q)), 1700);
    let replay = sprint.init(base());
    for (const a of played.state.answers) {
      const step = sprint.next(replay);
      if (step.done) throw new Error("replay ended early");
      expect(step.question.skillId).toBe(a.skillId);
      replay = sprint.answer(
        replay,
        step.question,
        a.right ? correct(step.question) : wrong(step.question),
        a.elapsedMs,
      ).state;
    }
    expect(replay.score).toBe(played.state.score);
    expect(sprint.next(replay).done).toBe(true);
  });

  it("ignores an answer to a question that is not the current one, and answers after the end", () => {
    const state = sprint.init(base());
    const step = sprint.next(state);
    if (step.done) throw new Error("expected a question");
    const stale = { ...step.question, index: 7 };
    expect(sprint.answer(state, stale, correct(stale), 1000).outcome).toBeNull();
    const ended = play(sprint, base(), correct).state;
    expect(sprint.answer(ended, step.question, 1, 1000)).toEqual({ state: ended, outcome: null });
  });

  it("gives everyone the same questions in same-questions mode and different ones in own-level mode", () => {
    const ids = (cfg: Partial<GameConfig>) => {
      const s = sprint.init(
        base({ skillIds: ["add.within100.carry"], levels: { "add.within100.carry": 0 }, ...cfg }),
      );
      const step = sprint.next(s);
      return step.done ? null : JSON.stringify(step.question);
    };
    expect(ids({ mode: "same-questions", playerId: "a" })).toBe(
      ids({ mode: "same-questions", playerId: "b" }),
    );
    expect(ids({ mode: "own-level", playerId: "a" })).not.toBe(
      ids({ mode: "own-level", playerId: "b" }),
    );
  });

  it("rejects a config for another game and an empty skill list", () => {
    expect(() => race.init(base())).toThrow();
    expect(() => sprint.init(base({ skillIds: [] }))).toThrow();
    expect(Object.keys(minigames)).toEqual(["sprint", "race", "survival"]);
  });

  it("updates the kid's rating from their answers", () => {
    const { state } = play(sprint, base(), correct, 1500);
    expect(state.learner.ratings["add.within10"]?.theta).toBeGreaterThan(0);
    expect(state.startLearner.ratings).toEqual({});
  });
});
