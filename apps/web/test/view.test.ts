import type { Unit } from "@getsmartr/rooms";
import { describe, expect, it, vi } from "vitest";
import {
  boardView,
  formatClock,
  inputFor,
  keypadKeys,
  pressKey,
  seatFill,
  typedAnswer,
} from "../src/app/view.ts";

// Stickers are drawn through the page; only the unit label is under test here.
vi.mock("../src/app/dom.ts", async (orig) => ({
  ...(await orig<typeof import("../src/app/dom.ts")>()),
  stickerHtml: () => "",
}));

const row = (id: string, rank: number) => ({ id, rank });

describe("board view", () => {
  it("lists the top eight, counts the rest and keeps a kid's own place reachable", () => {
    // Intent: GETS-6 "top eight plus remainder, private own rank".
    const rows = Array.from({ length: 13 }, (_, i) => row(`p${i + 1}`, i + 1));
    const view = boardView(rows, "p11");
    expect(view.top.map((r) => r.id)).toEqual(["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"]);
    expect(view.rest).toBe(5);
    expect(view.own).toEqual({ row: row("p11", 11), shown: false });
    expect(boardView(rows, "p3").own?.shown).toBe(true);
    expect(boardView(rows, null).own).toBeNull();
  });

  it("marks every row that shares a rank, including ties across the eighth place", () => {
    const rows = [
      row("p1", 1),
      row("p2", 1),
      row("p3", 3),
      ...[4, 5, 6, 7, 8].map((i) => row(`p${i}`, 4)),
      row("p9", 4),
    ];
    const view = boardView(rows, "p9");
    expect([...view.tiedIds].sort()).toEqual(["p1", "p2", "p4", "p5", "p6", "p7", "p8", "p9"]);
    expect(view.top).toHaveLength(8);
    expect(view.rest).toBe(1);
    expect(view.own?.row.rank).toBe(4);
  });
});

describe("clock", () => {
  it("counts down in whole seconds from the real time left and never goes negative", () => {
    expect(formatClock(60_000)).toBe("1:00");
    expect(formatClock(38_100)).toBe("0:39");
    expect(formatClock(-500)).toBe("0:00");
  });
});

describe("seat colours", () => {
  it("cycle through eight fills by seat number so 40 kids share them", () => {
    expect([seatFill("p1"), seatFill("p8"), seatFill("p9"), seatFill("p40")]).toEqual([0, 7, 0, 7]);
  });
});

describe("answer input", () => {
  it("gives tiles to choice questions and a keypad to typed numbers", () => {
    expect(inputFor({ kind: "choice", options: ["<", "=", ">"], correct: 0 })).toBe("choice");
    expect(inputFor({ kind: "truefalse", value: true })).toBe("choice");
    expect(inputFor({ kind: "number", value: 4 })).toBe("keypad");
  });

  it("localises the decimal key: a comma for Hungarian, a point for English", () => {
    expect(keypadKeys("number", "hu")).toContain(",");
    expect(keypadKeys("number", "hu")).not.toContain(".");
    expect(keypadKeys("number", "en")).toContain(".");
  });

  it("builds typed text key by key, refuses a second decimal mark and edits", () => {
    let text = "";
    for (const key of ["1", "2", ",", "5", ","]) text = pressKey(text, { key }, "number");
    expect(text).toBe("12,5");
    expect(pressKey(text, { op: "delete" }, "number")).toBe("12,");
    expect(pressKey(text, { op: "clear" }, "number")).toBe("");
    expect(pressKey("", { key: "x" }, "number")).toBe("");
    expect(pressKey("3/", { key: "/" }, "fraction")).toBe("3/");
  });

  // Source: a sum whose answer can be negative could not be answered, as nothing on the pad or the keyboard typed a minus.
  it("gives a sum with negative answers a minus in the decimal key's place, so the pad grows no row", () => {
    expect(keypadKeys("number", "hu", true)).toEqual([
      "7",
      "8",
      "9",
      "4",
      "5",
      "6",
      "1",
      "2",
      "3",
      "−",
      "0",
    ]);
    expect(keypadKeys("number", "hu")).not.toContain("−");
  });

  it("puts the minus in front whenever it is pressed, and takes it off again", () => {
    const type = (keys: string[], signed: boolean) =>
      keys.reduce((text, key) => pressKey(text, { key }, "number", signed), "");
    // The pad's key and the keyboard's hyphen are different characters; both are graded as a minus.
    for (const minus of ["−", "-"]) {
      expect(typedAnswer(type([minus, "1", "0"], true), "number", "en")).toBe(-10);
      expect(typedAnswer(type(["1", "0", minus], true), "number", "en")).toBe(-10);
      expect(type([minus, "1", "0", minus], true)).toBe("10");
      expect(type([minus, "1", "0"], false)).toBe("10");
    }
  });
});

describe("table games on the shared screens", () => {
  // The language switch writes the page language; a plain object stands in for the page.
  vi.stubGlobal("document", { documentElement: {} });
  // Intent: the five table games run on the host's and kids' screens, each counting in its own unit.
  it("names every table game and unit in both languages instead of failing on the missing string", async () => {
    const { gameName, setLang, ui } = await import("../src/app/i18n.ts");
    for (const lang of ["en", "hu"] as const) {
      setLang(lang);
      for (const id of ["fortune", "archipelago", "detectives", "conquest", "tricks", "target"])
        expect(gameName(id)).not.toBe("");
      for (const unit of ["points", "tokens", "squares", "missions", "cards", "stars"])
        expect(ui(`unit.${unit}`)).not.toBe("");
    }
  });

  it("labels each leaderboard row in the unit the row carries", async () => {
    const { boardHtml } = await import("../src/app/results.ts");
    const { setLang } = await import("../src/app/i18n.ts");
    setLang("en");
    const html = boardHtml(
      [{ id: "p1", rank: 1, nickname: "Ada", avatar: "a", score: 7, unit: "squares" }],
      { ownId: null },
    );
    expect(html).toContain("7 <small>squares</small>");
  });

  // Intent: a teacher's live board read "1 creatures". A new unit does not compile until its three words are here.
  const words: Record<Unit, [one: string, many: string, hu: string]> = {
    points: ["point", "points", "pont"],
    tokens: ["token", "tokens", "zseton"],
    squares: ["square", "squares", "mező"],
    missions: ["mission", "missions", "küldetés"],
    cards: ["card", "cards", "kártya"],
    stars: ["star", "stars", "csillag"],
    scales: ["scale", "scales", "mérleg"],
    boosts: ["pace", "paces", "lépés"],
    creatures: ["creature", "creatures", "lény"],
  };
  it.each(Object.entries(words))(
    "counts %s on the boards, results and sea games: one of it, many of it, Hungarian unchanged",
    async (unit, [one, many, hu]) => {
      const { boardHtml, resultsHtml } = await import("../src/app/results.ts");
      const { scored, setLang } = await import("../src/app/i18n.ts");
      const shown = (score: number) => {
        const who = { avatar: "a", score, unit };
        const row = { id: "p1", rank: 1, nickname: "Ada", ...who };
        const board = boardHtml([row], { ownId: null });
        const own = resultsHtml({ name: "Ada", seat: 1, right: 0, ...who });
        return [
          /<b class="pts">(.*?)<\/b>/.exec(board)?.[1],
          /<p class="bigscore">(.*?)<\/p>/.exec(own)?.[1],
          scored(score, unit),
        ];
      };
      const counted = (n: number, word: string) => [
        `${n} <small>${word}</small>`,
        `<b>${n}</b> <span>${word}</span>`,
        `${n} ${word}`,
      ];
      setLang("en");
      for (const [n, word] of [
        [0, many],
        [1, one],
        [2, many],
      ] as const)
        expect(shown(n)).toEqual(counted(n, word));
      setLang("hu");
      for (const n of [0, 1, 2]) expect(shown(n)).toEqual(counted(n, hu));
    },
  );
});
