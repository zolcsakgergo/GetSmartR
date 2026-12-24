import {
  defaultCatalog,
  newLearner,
  type Product4State,
  product4,
  product4Computer,
  unlockedSkills,
} from "@getsmartr/core";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { setLang } from "../src/app/i18n.ts";
import { type PlaySnap, PlayView } from "../src/app/play.ts";
import { ME, type Solo, startSolo } from "../src/app/practice-table.ts";
import { Board } from "../src/app/product4.ts";
import { freshLocal, loadScreen, type MaterialGame } from "../src/app/table.ts";

// Stickers are drawn through the page; only the lines of text are under test here.
vi.mock("../src/app/dom.ts", async (orig) => ({
  ...(await orig<typeof import("../src/app/dom.ts")>()),
  stickerHtml: () => "",
}));
// Product Four leads back to Home and ends on the next-game button; both modules read the browser as they load.
vi.mock("../src/app/home.ts", () => ({ homeScreen: () => {} }));
vi.mock("../src/app/picker.ts", () => ({ finished: () => "" }));

beforeAll(() => {
  vi.stubGlobal("document", { documentElement: {}, activeElement: null });
  setLang("hu");
});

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

/** The part of the page a screen draws into: it keeps the markup and has no controls to find. */
const region = () =>
  ({
    innerHTML: "",
    addEventListener: () => {},
    querySelector: () => null,
    querySelectorAll: () => [],
  }) as unknown as HTMLElement;

/** What a screen reader says for the race's progress bar as the round's time runs out. */
function raceLabel(right: number, target: number): string | undefined {
  const root = region();
  const snap: PlaySnap = {
    gameId: "race",
    name: "Bölcs Pingvin",
    avatar: "🐧",
    seat: 5,
    stage: "wait",
    startsAt: 0,
    endsAt: Date.now(),
    durationMs: 180_000,
    question: null,
    answered: right,
    lastRight: true,
    lastPoints: 1,
    score: right,
    unit: "points",
    pending: false,
    streak: right,
    right,
    target,
    lives: null,
    livesMax: 3,
    pausedUntil: 0,
    rank: null,
    waitKey: "roundOver",
    warmup: null,
  };
  new PlayView(root, { answer: () => {}, announce: () => {} }).sync(snap);
  return /class="timer grow" role="img" aria-label="([^"]*)"/.exec(root.innerHTML)?.[1];
}

/** A game that ends with no four in a row and squares still free, the first child ahead by a square. */
function gridDone(): Product4State {
  for (let seed = 0; seed < 1000; seed++) {
    let s = product4.init({ seats: ["p1", "p2"], seed: `grid-${seed}` });
    while (s.turn) s = product4.act(s, s.turn, product4Computer(s));
    const squares = (seat: string) => s.owner.filter((o) => o === seat).length;
    if (!s.line && s.owner.includes(null) && squares("p1") > squares("p2")) return s;
  }
  throw new Error("No game ended without four in a row and with squares free");
}

// Bug: these lines had one fixed ending for every number, so a child read "a 10-ból", "60-ből" and "5-t dobtál".
describe("the Hungarian number lines", () => {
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

  // Bug: the label said "10-ból". The app races to 10, and a room's start message may carry any total up to 100.
  it.each([
    [5, "5 jó válaszból 2 megvan"],
    [10, "10 jó válaszból 2 megvan"],
    [100, "100 jó válaszból 2 megvan"],
  ])("tell a screen reader how far a race to %i has come", (total, label) => {
    expect(raceLabel(2, total)).toBe(label);
  });
});

// Bug: the line put "-nak" after every name, so a child read "Gép-nak" and "Bátor Sün-nak".
// Bug: it opened with "Betelt a tábla" (the board is full), but a game also ends when no free square can be reached.
describe("Product Four's Hungarian closing line", () => {
  const over = gridDone();
  it.each([
    ["Gép", "Vége a játéknak. Gép több mezőt szerzett."],
    ["Bátor Sün", "Vége a játéknak. Bátor Sün több mezőt szerzett."],
    ["Vidám Bálna", "Vége a játéknak. Vidám Bálna több mezőt szerzett."],
    ["Szerencsés Delfin 2", "Vége a játéknak. Szerencsés Delfin 2 több mezőt szerzett."],
  ])("says the game is over and names %s without an ending", (name, line) => {
    const root = region();
    new Board(root, {
      act: () => {},
      announce: () => {},
      names: { p1: name, p2: "Okos Róka" },
    }).set(product4.view(over, "p1"));
    expect(/<p class="p4-status" role="status">([^<]*)<\/p>/.exec(root.innerHTML)?.[1]).toBe(line);
  });
});
