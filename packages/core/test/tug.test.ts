import { describe, expect, it } from "vitest";
import { defaultCatalog } from "../src/catalog.ts";
import {
  actTug,
  initTug,
  ropeKnot,
  TUG_NOTCHES,
  type TugState,
  tugOver,
  tugPublic,
  tugQuestion,
  tugResult,
} from "../src/tug.ts";
import type { AnswerSpec, AnswerValue } from "../src/types.ts";

const right = (a: AnswerSpec): AnswerValue =>
  a.kind === "number"
    ? a.value
    : a.kind === "choice"
      ? a.correct
      : a.kind === "truefalse"
        ? a.value
        : a.kind === "fraction"
          ? { n: a.n, d: a.d }
          : a.kind === "ordering"
            ? [...a.order]
            : a.digits;
const wrong = (v: AnswerValue): AnswerValue =>
  typeof v === "number" ? v + 1 : typeof v === "boolean" ? !v : "?";

const kids = (side: string, n: number, levels: Record<string, number> = {}) =>
  Array.from({ length: n }, (_, i) => ({ id: `${side}${i}`, levels }));

function start(
  a: number,
  b: number,
  mode: "own-level" | "same-questions" = "own-level",
  seed = "s",
) {
  return initTug({
    catalog: defaultCatalog,
    seed,
    skills: ["add.within10", "sub.within10"],
    mode,
    levels: {},
    sides: [
      { id: "A", members: kids("a", a) },
      { id: "B", members: kids("b", b) },
    ],
  });
}
const pull = (s: TugState, member: string, ok = true): TugState => {
  const q = tugQuestion(s, member);
  if (!q) return s;
  const v = right(q.answer);
  return actTug(s, member, { kind: "answer", value: ok ? v : wrong(v) });
};

describe("Tug of War rope (GETS-32: each team's pull is right answers per member; the knot moves one notch per lead step, 10 notches win)", () => {
  it("moves the knot by half a right answer of lead per member and stops at 10 notches", () => {
    expect(ropeKnot(0, 0)).toBe(0);
    expect(ropeKnot(0.4, 0)).toBe(0);
    expect(ropeKnot(0.5, 0)).toBe(1);
    expect(ropeKnot(0, 2.5)).toBe(-5);
    expect(ropeKnot(100, 0)).toBe(TUG_NOTCHES);
  });

  it("counts a team by right answers per member, so a team of 13 is not behind a team of 14", () => {
    let s = start(13, 14);
    // Every member of both teams answers one question right: equal pull, level rope.
    for (const m of [...kids("a", 13), ...kids("b", 14)]) s = pull(s, m.id);
    expect(tugPublic(s).knot).toBe(0);
    // Four more right answers on the smaller team lift its pull by 4/13, which is under half a notch step.
    for (let i = 0; i < 4; i++) s = pull(s, `a${i}`);
    expect(tugPublic(s).knot).toBe(0);
    for (let i = 4; i < 13; i++) s = pull(s, `a${i}`);
    expect(tugPublic(s).knot).toBe(2);
  });

  it("pulls only for a right answer and moves a wrong one on to the next question", () => {
    const s0 = start(2, 2);
    const first = tugQuestion(s0, "a0");
    const s1 = pull(s0, "a0", false);
    expect(s1.right.a0).toBe(0);
    expect(s1.wrong.a0).toBe(1);
    expect(tugQuestion(s1, "a0")).not.toEqual(first);
    expect(tugQuestion(s1, "a1")).toEqual(tugQuestion(s0, "a1"));
  });

  it("ends when a team is 10 notches ahead, and refuses every answer after that", () => {
    let s = start(2, 2);
    let n = 0;
    while (!tugOver(s) && n++ < 100) for (const id of ["a0", "a1"]) s = pull(s, id);
    expect(tugOver(s)).toBe(true);
    expect(tugPublic(s).knot).toBe(TUG_NOTCHES);
    expect(tugResult(s, "A")).toMatchObject({ notches: 10, right: 10, wrong: 0 });
    expect(tugResult(s, "B").notches).toBe(0);
    expect(pull(s, "b0")).toBe(s);
    expect(tugQuestion(s, "a0")).toBeNull();
  });

  it("asks each member at their own level, and everyone the same in same-questions mode", () => {
    const own = initTug({
      catalog: defaultCatalog,
      seed: "s",
      skills: ["add.within10"],
      mode: "own-level",
      levels: {},
      sides: [
        { id: "A", members: [{ id: "low", levels: { "add.within10": 0 } }] },
        { id: "B", members: [{ id: "high", levels: { "add.within10": 1 } }] },
      ],
    });
    expect(tugQuestion(own, "low")?.level).toBe(0);
    expect(tugQuestion(own, "high")?.level).toBe(1);
    const same = start(2, 2, "same-questions");
    expect(tugQuestion(same, "a0")).toEqual(tugQuestion(same, "b1"));
  });

  it("shows the public view no question or answer", () => {
    expect(JSON.stringify(tugPublic(start(1, 1)))).not.toMatch(/answer|question/);
  });
});
