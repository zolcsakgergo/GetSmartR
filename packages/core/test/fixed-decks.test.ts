import { describe, expect, it } from "vitest";
import { defaultCatalog, gameRegistry, newLearner } from "../src/index.ts";

const base = {
  catalog: defaultCatalog,
  seed: "voyage",
  playerId: "otter",
  mode: "same-questions" as const,
  skillIds: ["add.within10"],
  learner: newLearner(),
};
const coral = [
  { id: "CORAL • LOW • 01", question: "7 + 4", questionHu: "7 + 4", printedAnswer: "11" },
  { id: "CORAL • LOW • 02", question: "6 − 1", questionHu: "6 − 1", printedAnswer: "5" },
];
const purple = { id: "P1", question: { en: "17 + 26", hu: "17 + 26" }, printedAnswer: "43" };
const challenge = { id: "PC1", question: { en: "69 + 28", hu: "69 + 28" }, printedAnswer: "97" };
const risk = {
  id: "R1",
  text: { en: "Strong tailwind! Move forward 4 spaces.", hu: "Hátszél! Lépj előre 4 mezőt." },
  move: 4,
};
const sums = [
  "((4² + 8) × 3 ÷ 2) + (-4) − (8 + 24)",
  "((2³ + 7) × 6 ÷ 5) + (-7) − (3 + 3)",
  "((11 + 9) × 5 ÷ 4) + (-6) − (8 + 2)",
  "((11 + 7) × 3 ÷ 2) + (-2) − (1 + 24)",
  "((6 + 12) × 3 ÷ 2) + (-1) − (5 + 12)",
  "((6 + 14) × 5 ÷ 4) + (-8) − (7 + 7)",
];
const silver = {
  id: "MISSION 08 • SILVER",
  title: { en: "The Three Security Keys", hu: "A három biztonsági kulcs" },
  story: {
    en: "The notebook describes three keys hidden in a cabinet.",
    hu: "A jegyzetfüzet három elrejtett kulcsról szól.",
  },
  sums,
  sumsHu: sums.map((s) => s.replaceAll("×", "·").replaceAll("÷", ":")),
  printedCode: "059093",
};

describe("approved printed-deck selection", () => {
  it("draws Fortune cards in their printed risk order and scores their answers", () => {
    const game = gameRegistry.fortune;
    let state = game.init({
      ...base,
      gameId: "fortune",
      fixedDeck: { low: coral, medium: [], high: [] },
    });
    state = game.act(state, { kind: "choose", risk: "low" }, 0);
    expect(game.next(state)).toMatchObject({
      kind: "question",
      card: { id: "CORAL • LOW • 01", question: "7 + 4" },
    });
    state = game.act(state, { kind: "answer", value: 11 }, 500);
    expect(state.tokens).toBe(26);
    state = game.act(state, { kind: "choose", risk: "low" }, 0);
    expect(game.next(state)).toMatchObject({ card: { id: "CORAL • LOW • 02" } });
    state = game.act(state, { kind: "answer", value: 5 }, 500);
    expect(state.tokens).toBe(30);
  });

  it("shuffles a used-up printed Archipelago pile again instead of running out", () => {
    const game = gameRegistry.archipelago;
    const second = { ...purple, id: "P2" };
    const fixedDeck = { ordinary: [purple, second], challenge: [challenge], riskCards: [risk] };
    let state = game.init({ ...base, gameId: "archipelago", fixedDeck });
    state = { ...state, die: 1, square: 1, draws: { ordinary: 5, challenge: 3 } };
    expect(game.next(state)).toMatchObject({ card: { id: expect.stringMatching(/^P[12]$/) } });
    state = { ...state, risks: 4, die: 6, square: 10 };
    const after = game.act(
      { ...state, draws: { ordinary: 0, challenge: 0 } },
      { kind: "answer", value: 43 },
      0,
    );
    expect(after.lastRiskCard?.id).toBe("R1");
  });

  it("uses the selected printed Archipelago question, challenge and risk cards", () => {
    const game = gameRegistry.archipelago;
    const fixedDeck = { ordinary: [purple], challenge: [challenge], riskCards: [risk] };
    let ordinary = game.init({ ...base, gameId: "archipelago", fixedDeck });
    ordinary = game.act(ordinary, { kind: "roll" }, 0);
    expect(game.next(ordinary)).toMatchObject({ card: { id: "P1" }, square: 4 });
    expect(game.act(ordinary, { kind: "answer", value: 43 }, 0).square).toBe(4);
    let star = game.init({ ...base, seed: "treasure", gameId: "archipelago", fixedDeck });
    star = game.act(star, { kind: "roll" }, 0);
    expect(game.next(star)).toMatchObject({ card: { id: "PC1" }, square: 6, challenge: true });
    star = game.act(star, { kind: "answer", value: 97 }, 0);
    expect(star.square).toBe(12);
    expect(star.risks).toBe(1);
    expect(star.lastRiskCard?.id).toBe("R1");
    expect(star.lastRiskMove).toBe(4);
    const perimeter = {
      id: "PC7",
      question: {
        en: "Perimeter of a square with side 9 cm",
        hu: "Egy 9 cm oldalú négyzet kerülete",
      },
      printedAnswer: "36",
      printedAnswerAsPrinted: "36 cm",
    };
    let labelled = game.init({
      ...base,
      seed: "treasure",
      gameId: "archipelago",
      fixedDeck: { ...fixedDeck, challenge: [perimeter] },
    });
    labelled = game.act(labelled, { kind: "roll" }, 0);
    expect(game.next(labelled)).toMatchObject({
      card: { id: "PC7", printedAnswer: "36", printedAnswerAsPrinted: "36 cm" },
    });
    expect(game.act(labelled, { kind: "answer", value: 36 }, 0).square).toBe(12);
  });

  it("checks the printed silver mission code without dropping its leading zero", () => {
    const game = gameRegistry.detectives;
    let state = game.init({
      ...base,
      gameId: "detectives",
      colour: "silver",
      mission: 8,
      arena: true,
      fixedMissions: [silver],
    });
    expect(game.next(state)).toMatchObject({
      kind: "question",
      card: { id: "MISSION 08 • SILVER", printedCode: "059093" },
    });
    state = game.act(state, { kind: "answer", code: "159093" }, 1000);
    expect(state.attempts).toBe(1);
    expect(state.learner.answered).toBe(6);
    state = game.act(state, { kind: "answer", code: "059093" }, 1000);
    expect(state.completed).toBe(1);
    expect(state.learner.answered).toBe(6);
    expect(state.mission).toBe(9);
  });
});
