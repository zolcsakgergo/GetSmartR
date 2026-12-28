import { defaultCatalog, newLearner, unlockedSkills } from "@getsmartr/core";
import { describe, expect, it, vi } from "vitest";
import { strings } from "../src/app/games/strings.ts";
import { setLang, ui } from "../src/app/i18n.ts";
import { startSolo } from "../src/app/practice-table.ts";

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("the game screens' words", () => {
  it("use the same keys and placeholders in both languages except for the English plural ending", () => {
    const { en, hu } = strings;
    expect(Object.keys(hu).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(placeholders(hu[key]), key).toEqual(placeholders(en[key]).filter((p) => p !== "s"));
    }
  });

  // Maths Tricks showed “1 cards” for the last card in a hand and for winning a one-card trick.
  it.each([
    {
      lang: "en",
      name: "Brave Otter",
      left: ["0 cards", "1 card", "2 cards"],
      last: ["Brave Otter won the last trick: 1 card.", "Brave Otter won the last trick: 2 cards."],
      won: ["You won the trick: 1 card!", "You won the trick: 2 cards!"],
    },
    {
      lang: "hu",
      name: "Bátor Vidra",
      left: ["0 lap", "1 lap", "2 lap"],
      last: [
        "Bátor Vidra nyerte az előző kört: 1 lap.",
        "Bátor Vidra nyerte az előző kört: 2 lap.",
      ],
      won: ["Megnyerted a kört: 1 lap!", "Megnyerted a kört: 2 lap!"],
    },
  ] as const)(
    "counts cards left and cards won in Maths Tricks in $lang",
    ({ lang, name, left, last, won }) => {
      vi.stubGlobal("document", { documentElement: {} });
      try {
        setLang(lang);
        expect.soft([0, 1, 2].map((n) => ui("tricks.cards", { n }))).toEqual(left);
        expect.soft([1, 2].map((n) => ui("tricks.won", { name, n }))).toEqual(last);
        expect.soft([1, 2].map((n) => ui("tricks.youWon", { n }))).toEqual(won);
      } finally {
        setLang("en");
        vi.unstubAllGlobals();
      }
    },
  );
});

describe("solo Maths Conquest", () => {
  it("seats a computer that picks its card at once, so one choice by the child opens the question", async () => {
    const solo = await startSolo({
      game: "conquest",
      catalog: defaultCatalog,
      skills: unlockedSkills(newLearner(), defaultCatalog).map((s) => s.id),
      learner: newLearner(),
      seed: "solo-test",
      locale: "en",
      name: "Kid",
      avatar: "fox",
      computerName: "Computer",
    });
    expect(Object.keys(solo.people)).toEqual(["p1", "p2"]);
    expect((solo.view() as { question?: unknown }).question ?? null).toBeNull();
    solo.act({ type: "choose", difficulty: "easy" });
    const q = (solo.view() as { question?: { answerKind?: string } }).question;
    expect(q?.answerKind).toMatch(/^(number|choice|truefalse|fraction|ordering|code)$/);
  });
});
