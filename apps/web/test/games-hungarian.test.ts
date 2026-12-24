import { defaultCatalog, newLearner, unlockedSkills } from "@getsmartr/core";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { setLang } from "../src/app/i18n.ts";
import { ME, type Solo, startSolo } from "../src/app/practice-table.ts";
import { freshLocal, loadScreen, type MaterialGame } from "../src/app/table.ts";

// Stickers are drawn through the page; only the lines of text are under test here.
vi.mock("../src/app/dom.ts", async (orig) => ({
  ...(await orig<typeof import("../src/app/dom.ts")>()),
  stickerHtml: () => "",
}));

const start = (game: MaterialGame, seed: string): Promise<Solo> =>
  startSolo({
    game,
    catalog: defaultCatalog,
    skills: unlockedSkills(newLearner(), defaultCatalog).map((s) => s.id),
    learner: newLearner(),
    seed,
    locale: "hu",
    name: "Bölcs Pingvin",
    avatar: "fox",
    computerName: "Gép",
  });

/** The small heading lines a child reads on the game's screen as it stands. */
async function lines(game: MaterialGame, solo: Solo): Promise<string[]> {
  const screen = await loadScreen(game);
  const cx = { me: ME, people: solo.people, local: freshLocal(), wait: false };
  const html = screen.play(solo.view(), cx);
  return [...html.matchAll(/<p class="kind">([^<]*)<\/p>/g)].map((m) => m[1] as string);
}

// Bug: these lines had one fixed ending for every number, so a child read "a 10-ból", "60-ből" and "5-t dobtál".
describe("the Hungarian number lines", () => {
  beforeAll(() => {
    vi.stubGlobal("document", { documentElement: {} });
    setLang("hu");
  });

  it("give the mission and the round out of their totals", async () => {
    expect(await lines("detectives", await start("detectives", "a"))).toEqual([
      "1. küldetés a 10-ből",
    ]);
    expect(await lines("conquest", await start("conquest", "a"))).toEqual(["1. kör a 15-ből"]);
  });

  it("tell the square and the roll for each of the six numbers on the die", async () => {
    const read = new Map<number, string[]>();
    for (let seed = 0; read.size < 6 && seed < 200; seed++) {
      const solo = await start("archipelago", `roll-${seed}`);
      solo.act({ kind: "roll" });
      const die = (solo.view() as { step: { die: number } }).step.die;
      if (!read.has(die)) read.set(die, await lines("archipelago", solo));
    }
    // From the start, a roll of 6 lands on the first challenge square.
    expect(Object.fromEntries(read)).toEqual({
      1: ["A(z) 1. mezőn állsz (60-ból)", "A dobásod: 1"],
      2: ["A(z) 2. mezőn állsz (60-ból)", "A dobásod: 2"],
      3: ["A(z) 3. mezőn állsz (60-ból)", "A dobásod: 3"],
      4: ["A(z) 4. mezőn állsz (60-ból)", "A dobásod: 4"],
      5: ["A(z) 5. mezőn állsz (60-ból)", "A dobásod: 5"],
      6: ["A(z) 6. mezőn állsz (60-ból)", "Kihívás mező · a dobásod: 6"],
    });
  });
});
