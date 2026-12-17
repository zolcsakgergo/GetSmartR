import { describe, expect, it } from "vitest";
import {
  defaultCatalog,
  generateQuestion,
  questionText,
  rngFromString,
  strings,
  t,
  wordProblem,
  wordProblemTemplates,
} from "../src/index.ts";

describe("string catalogs", () => {
  it("have the same keys in English and Hungarian, none empty", () => {
    expect(Object.keys(strings.hu).sort()).toEqual(Object.keys(strings.en).sort());
    for (const locale of ["en", "hu"] as const) {
      for (const text of Object.values(strings[locale])) expect(text.trim()).not.toBe("");
    }
  });

  it("name every catalog skill in both languages and call the rooms Brain Arenas", () => {
    for (const skill of defaultCatalog.skills) {
      expect(t("en", `skill.${skill.id}`)).toBeTruthy();
      expect(t("hu", `skill.${skill.id}`)).toBeTruthy();
    }
    expect(t("en", "room.name")).toBe("Brain Arenas");
  });
});

describe("word problems", () => {
  it("cover add, sub, mul and div in both languages with only {a} and {b} placeholders", () => {
    for (const locale of ["en", "hu"] as const) {
      for (const op of ["add", "sub", "mul", "div"]) {
        const templates = wordProblemTemplates[locale][op] ?? [];
        expect(templates.length).toBeGreaterThan(0);
        for (const text of templates) {
          expect(text).toContain("{a}");
          expect(text).toContain("{b}");
          expect(text.replace(/\{[ab]\}/g, "")).not.toMatch(/[{}]/);
        }
      }
    }
  });

  it("render a question's operands into the text", () => {
    const q = generateQuestion(defaultCatalog, "s", "add.within20.carry", 0, 0);
    if (q.op !== "add") throw new Error("expected add");
    const text = wordProblem(q, "hu", rngFromString("w"));
    expect(text).toContain(String(q.a));
    expect(text).toContain(String(q.b));
    expect(text).not.toMatch(/[{}]/);
  });

  it("gives equations for every op, with ? where the answer goes", () => {
    const mk = (skill: string, level = 0) =>
      questionText(generateQuestion(defaultCatalog, "s", skill, level, 0), "en");
    expect(mk("times.tables2510")).toMatch(/^\d+ × \d+ = \?$/);
    expect(mk("div.facts")).toMatch(/^\d+ ÷ \d+ = \?$/);
    expect(mk("missing.number")).toMatch(/\?/);
    expect(mk("compare.to1000")).toMatch(/^\d+ \? \d+$/);
  });
});
