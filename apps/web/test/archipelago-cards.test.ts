// Source: two printed Archipelago cards asked for a fraction, but the pad had no slash and the keyboard refused it, so no
// answer a child could type was right.
import type { ArchipelagoState } from "@getsmartr/core";
import { defaultCatalog, newLearner } from "@getsmartr/core";
import { loadDeck, loadGame } from "@getsmartr/rooms";
import { beforeAll, expect, it, vi } from "vitest";
import { setLang } from "../src/app/i18n.ts";
import { freshLocal, loadScreen } from "../src/app/table.ts";
import { pressKey } from "../src/app/view.ts";

interface Deck {
  cards: { id: string; printedAnswer: string }[];
  riskCards: unknown[];
}

beforeAll(() => {
  vi.stubGlobal("document", { documentElement: {} });
});

/** Deals one card to a child, who types `text` with the keys the screen draws. Says which keys those were too. */
async function typed(deck: Deck, id: string, text: string) {
  const [driver, screen] = [await loadGame("archipelago"), await loadScreen("archipelago")];
  const card = deck.cards.find((c) => c.id === id) as Deck["cards"][number];
  const settings = { source: "printed", pack: { P: "PURPLE", B: "BLUE", G: "GREEN" }[id[0] ?? ""] };
  // The card stands in both piles, so it is the first one dealt whichever square the die gives.
  const cards = [card, { ...card, id: id.includes("C") ? id.replace("C", "") : `${id[0]}C1` }];
  let state = driver.init({
    seats: [{ id: "p1", levels: {}, learner: newLearner() }],
    seed: "voyage",
    catalog: defaultCatalog,
    skills: ["expr.steps"],
    mode: "same-questions",
    levels: {},
    settings: settings as Record<string, string>,
    deck: { ...deck, cards },
  });
  state = driver.act(state, "p1", { kind: "roll" }, 300);
  const view = driver.view(state, "p1");
  const cx = { me: "p1", people: {}, local: freshLocal(), wait: false };
  const keys = [...screen.play(view, cx).matchAll(/data-key="([^"]+)"/g)].map((m) => m[1]);
  for (const key of text) {
    if (!keys.includes(key)) return { keys, right: `no ${key} key` };
    cx.local.typed[0] = pressKey(cx.local.typed[0] ?? "", { key }, cx.local.kind, cx.local.signed);
  }
  const action = screen.act("submit", {} as HTMLElement, view, cx);
  if (!action) return { keys, right: "cannot be sent" };
  return { keys, right: (driver.act(state, "p1", action, 300) as ArchipelagoState).right === 1 };
}

it.each(["en", "hu"] as const)(
  "every printed card's answer can be typed with the keys drawn and is marked right (%s)",
  async (lang) => {
    setLang(lang);
    const deck = (await loadDeck("archipelago")) as Deck;
    expect(deck.cards).toHaveLength(96);
    for (const { id, printedAnswer } of deck.cards) {
      // Children type a thousand as 3700: the comma or space printed in 3,700 is only for reading.
      const plain = printedAnswer.replaceAll(",", "");
      const { keys, right } = await typed(
        deck,
        id,
        lang === "hu" ? plain.replace(".", ",") : plain,
      );
      expect(right, `${id}: ${plain}`).toBe(true);
      // A slash on any other card would take the decimal key away from a child who needs it.
      expect(keys.includes("/"), id).toBe(id === "G14" || id === "GC11");
    }
  },
);
