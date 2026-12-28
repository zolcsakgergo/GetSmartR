import { defaultCatalog, newLearner, unlockedSkills } from "@getsmartr/core";
import { describe, expect, it, vi } from "vitest";
import { ME, startSolo } from "../src/app/practice-table.ts";
import { freshLocal, type Kind, loadScreen, type PlayCx } from "../src/app/table.ts";

// Stickers are drawn through the page; only the words of the finished screen are under test here.
vi.mock("../src/app/dom.ts", async (orig) => ({
  ...(await orig<typeof import("../src/app/dom.ts")>()),
  stickerHtml: () => "",
}));

const tap = (dataset: Record<string, string> = {}) => ({ dataset }) as unknown as HTMLElement;

/** The tap that moves each game on, read from the view the child has in front of them. */
function move(game: string, view: unknown, cx: PlayCx): [string, HTMLElement] {
  const v = view as {
    step?: { kind: string; question?: { answerKind?: string; choices?: string[] } };
    hand?: unknown[];
  };
  if (game === "conquest") return ["g:skip", tap()];
  if (game === "tricks") {
    cx.local.sel = [0];
    cx.local.typed = ["1"];
    return ["submit", tap()];
  }
  if (v.step?.kind === "choose") return ["g:risk", tap({ risk: "low" })];
  if (v.step?.kind === "roll") return ["g:roll", tap()];
  const q = v.step?.question;
  const kind = q?.answerKind ?? (q?.choices ? "choice" : "number");
  if (kind === "choice" || kind === "truefalse") return ["pick", tap({ i: "0" })];
  cx.local.kind = kind as Kind;
  cx.local.typed = [kind === "fraction" ? "1/2" : "1"];
  return ["submit", tap()];
}

// Source: the bug where a game finished alone told the child to wait for the others to finish.
describe("a table game finished", () => {
  it.each(["fortune", "archipelago", "conquest", "tricks"] as const)(
    "of %s says to wait for others only when others can be playing",
    async (game) => {
      const solo = await startSolo({
        game,
        catalog: defaultCatalog,
        skills: unlockedSkills(newLearner(), defaultCatalog).map((s) => s.id),
        learner: newLearner(),
        seed: "solo-finish",
        locale: "en",
        name: "Brave Otter",
        avatar: "fox",
        computerName: "Computer",
      });
      const screen = await loadScreen(game);
      const cx: PlayCx = { me: ME, people: solo.people, local: freshLocal(), wait: false };
      for (let turn = 0; turn < 600 && !solo.over(); turn++) {
        const [name, el] = move(game, solo.view(), cx);
        const action = screen.act(name, el, solo.view(), cx);
        if (action) solo.act(action);
      }
      expect(solo.over()).toBe(true);
      const words = "Waiting for the others to finish";
      expect(screen.play(solo.view(), cx)).toContain(words);
      expect(screen.play(solo.view(), { ...cx, alone: true })).not.toContain(words);
    },
  );
});
