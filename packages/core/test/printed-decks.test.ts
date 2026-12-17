import { describe, expect, it } from "vitest";
import archipelago from "../../../content/decks/archipelago.json";
import conquest from "../../../content/decks/conquest.json";
import detectives from "../../../content/decks/detectives.json";
import fortune from "../../../content/decks/fortune.json";
import tricks from "../../../content/decks/tricks.json";
import power from "../../../content/decks/tricks-power.json";
import { deck } from "../src/index.ts";

// GETS-5 requires the printed packs, their identifiers and Hungarian number formatting.
describe("printed game packs", () => {
  it("keeps the approved card totals and the printed detective code", () => {
    expect([
      fortune.length,
      conquest.length,
      detectives.length,
      tricks.length,
      power.length,
    ]).toEqual([450, 900, 60, 432, 9]);
    expect([archipelago.cards.length, archipelago.riskCards.length]).toEqual([96, 20]);
    const mission = detectives.find((card) => card.id === "MISSION 08 • SILVER");
    expect(mission?.printedCode).toBe("059093");
    expect(mission?.sums).toHaveLength(6);
  });

  it("retains paper identifiers, answer text and localized display", () => {
    const card = archipelago.cards.find((item) => item.id === "B13");
    expect(card?.printedAnswer).toBe("3,700");
    expect(card?.answerHu).toBe("3 700");
    const indigo = tricks.find((item) => item.id === "INDIGO 36");
    expect(indigo?.printedAnswer).toBe("112");
    expect(indigo?.printedWorking).toBe("(14 − 32) = 112");
  });

  it("provides numeric answer strings for solo-game consumers without losing printed units", () => {
    const numeric = /^-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:\/\d+)?$/;
    for (const card of [...fortune, ...archipelago.cards]) {
      expect(card.printedAnswer).toMatch(numeric);
    }
    const square = archipelago.cards.find((card) => card.id === "PC7");
    expect(square?.printedAnswer).toBe("36");
    expect(square?.printedAnswerAsPrinted).toBe("36 cm");
    const equation = archipelago.cards.find((card) => card.id === "GC9");
    expect(equation?.printedAnswer).toBe("11");
    expect(equation?.printedAnswerAsPrinted).toBe("x = 11");
  });

  it("draws a complete printed Fortune risk pack in its printed order", () => {
    const cards = fortune.filter((card) => card.id.startsWith("CORAL • LOW •"));
    const pile = deck(cards, "printed", "classroom");
    expect(pile.next().value?.id).toBe("CORAL • LOW • 01");
    const rest = Array.from({ [Symbol.iterator]: () => pile });
    expect(rest).toHaveLength(9);
    expect(rest.at(-1)?.id).toBe("CORAL • LOW • 10");
    expect(pile.next().done).toBe(true);
  });
});
