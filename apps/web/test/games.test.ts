import { defaultCatalog, newLearner, unlockedSkills } from "@getsmartr/core";
import { describe, expect, it, vi } from "vitest";
import { startSolo } from "../src/app/practice-table.ts";

const added: { en: Record<string, string>; hu: Record<string, string> }[] = [];
vi.mock("../src/app/i18n.ts", () => ({
  addStrings: (en: Record<string, string>, hu: Record<string, string>) => added.push({ en, hu }),
}));

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("the game screens' words", () => {
  it("come in English and Hungarian for the same keys, with the same placeholders", async () => {
    await import("../src/app/games/strings.ts");
    const { en, hu } = added[0] as (typeof added)[number];
    expect(Object.keys(hu).sort()).toEqual(Object.keys(en).sort());
    for (const [key, text] of Object.entries(en)) {
      expect(placeholders(hu[key] as string), key).toEqual(placeholders(text));
    }
  });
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
