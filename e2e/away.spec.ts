import { type Browser, expect, type Page, test } from "@playwright/test";
import { hostGame } from "./support/picker.ts";
import { open, type Screen } from "./support/screens.ts";

// Source: the bug where a move made while the teacher's page was away was lost without a word. The board is locked
// until that page is back.

const BALANCE_NUMBER = "[data-game=balance] [data-bind=typed]";

/** One move through the board's own controls, and what shows that the host took it. */
const GAMES: {
  game: string;
  kids: number;
  /** A part of the board that every child has. Its text changes once the host takes the move, unless `after` is given. */
  shows: string;
  /** A part that is on the board only once the host has taken the move. */
  after?: string;
  /** A control that only the child whose turn it is has. */
  turn?: string;
  /** What the hardware keyboard's digits are typed into. */
  typed?: string;
  move: (p: Page) => Promise<void>;
}[] = [
  {
    game: "balance",
    kids: 1,
    shows: "[data-game=balance] .fb",
    typed: BALANCE_NUMBER,
    // A broken keyboard would also leave the box unchanged while away, so prove it works after reconnect.
    move: async (p) => {
      await p.keyboard.press("-");
      await p.keyboard.press("1");
      await expect(p.locator(BALANCE_NUMBER)).toHaveText("-1");
      await p.locator("[data-act=submit]").click();
    },
  },
  {
    game: "pyramid",
    kids: 1,
    shows: ".pyr",
    // A brick is the sum of the two under it, so one empty brick among three neighbours is known.
    move: async (p) => {
      const rows = await p
        .locator(".pyr-row")
        .evaluateAll((els) =>
          els
            .map((row) =>
              [...row.querySelectorAll(".brick")].map((b) =>
                b.querySelector("input") ? null : Number(b.textContent),
              ),
            )
            .reverse(),
        );
      for (let r = 1; r < rows.length; r++)
        for (let c = 0; c <= (rows[r]?.length ?? 0) - 1; c++) {
          const cells = [
            [r, c],
            [r - 1, c],
            [r - 1, c + 1],
          ] as const;
          const unknown = cells.filter(([y, x]) => rows[y]?.[x] === null);
          if (unknown.length !== 1) continue;
          const [top, left, right] = cells.map(([y, x]) => rows[y]?.[x] as number | null);
          const value =
            top === null
              ? (left as number) + (right as number)
              : (top as number) - ((left ?? right) as number);
          const box = p.locator(`input[data-r="${unknown[0]?.[0]}"][data-c="${unknown[0]?.[1]}"]`);
          await box.fill(String(value));
          await box.press("Enter");
          return;
        }
      throw new Error("No brick is fixed by its neighbours");
    },
  },
  {
    game: "target",
    kids: 1,
    shows: "[data-game=target] .statbar",
    move: async (p) => {
      const tiles = await p.locator("[data-act=tile]").count();
      for (let i = 0; i < tiles; i++) {
        if (i) await p.locator('[data-act=sign][data-op="+"]').click();
        await p.locator(`[data-act=tile][data-i="${i}"]`).click();
      }
      await p.locator("[data-act=go]").click();
    },
  },
  {
    game: "pinit",
    kids: 1,
    shows: ".pinit .chips",
    move: (p) => p.locator("[data-pin-go]").click(),
  },
  {
    game: "product4",
    kids: 2,
    shows: ".p4-status",
    turn: ".p4-f:not([disabled])",
    move: async (p) => {
      await p.locator(".p4-f:not([disabled])").first().click();
      await p.locator(".p4-c:not([disabled])").first().click();
    },
  },
  {
    game: "fortune",
    kids: 1,
    shows: ".risks",
    after: ".tbl .qcard",
    move: (p) => p.locator('[data-act="g:risk"]:not([disabled])').first().click(),
  },
  {
    game: "archipelago",
    kids: 1,
    shows: '[data-act="g:roll"]',
    after: ".tbl .qcard",
    move: (p) => p.locator('[data-act="g:roll"]').click(),
  },
  {
    game: "detectives",
    kids: 1,
    shows: ".tbl .sums",
    after: ".tbl .fb",
    typed: ".tbl .typed",
    move: async (p) => {
      for (let i = 0; i < 6; i++) await p.locator('[data-act=key][data-key="0"]').click();
      await p.locator("[data-act=submit]").click();
    },
  },
  {
    game: "conquest",
    kids: 2,
    shows: ".hexmap",
    after: ".tbl .panel.center",
    move: (p) => p.locator('[data-act="g:level"]').first().click(),
  },
  {
    game: "tricks",
    kids: 2,
    shows: ".tricks-seats",
    after: ".tbl .panel.center",
    turn: '[data-act="g:card"]',
    move: async (p) => {
      await p.locator('[data-act="g:card"]').first().click();
      await p.locator('[data-act=key][data-key="1"]').click();
      await p.locator("[data-act=submit]").click();
    },
  },
  {
    game: "tug",
    kids: 2,
    shows: ".tug",
    after: ".tbl .fb",
    // The question may be one to type or one with tiles. Any answer counts as a move.
    move: async (p) => {
      if (await p.locator("[data-act=pick]").count())
        return p.locator("[data-act=pick]").first().click();
      await p.locator('[data-act=key][data-key="1"]').click();
      await p.locator("[data-act=submit]").click();
    },
  },
];

async function arena(browser: Browser, size: number) {
  const host = await open(browser, { width: 1280, clipboard: true });
  await host.page.locator("[data-act=host]").click();
  await host.page.locator("[data-act=copy]").click();
  const link = await host.page.evaluate(() => navigator.clipboard.readText());
  const kids: Screen[] = [];
  for (let i = 0; i < size; i++) kids.push(await open(browser, { path: link }));
  for (const k of kids) await k.page.locator("[data-act=knock]").click();
  await expect(host.page.locator(".knocks li")).toHaveCount(size);
  await host.page.locator("[data-act=admitAll]").click();
  const close = async () => {
    for (const k of [host, ...kids]) await k.context.close();
  };
  return { host: host.page, kids: kids.map((k) => k.page), close };
}

for (const { game, kids: size, shows, after, turn, typed, move } of GAMES) {
  test(`${game}: the board is locked while the teacher is away, and takes a move once they are back`, async ({
    browser,
  }) => {
    const room = await arena(browser, size);
    await hostGame(room.host, game);
    await room.host.locator('[data-act=mode][data-v="own-level"]').click();
    await room.host.locator("[data-act=start]").click();
    for (const k of room.kids) await expect(k.locator(shows)).toBeVisible({ timeout: 15_000 });
    let kid = room.kids[0] as Page;
    if (turn)
      await expect(async () => {
        for (const k of room.kids) if (await k.locator(turn).count()) kid = k;
        await expect(kid.locator(turn).first()).toBeVisible({ timeout: 100 });
      }).toPass();
    const board = kid.locator("[data-play]");
    await room.host.reload();
    await expect(board).toHaveJSProperty("inert", true);
    if (typed) {
      const empty = await kid.locator(typed).innerText();
      await kid.keyboard.press("7");
      expect(await kid.locator(typed).innerText()).toBe(empty);
    }
    await room.host.locator("[data-act=host]").click();
    await expect(board).toHaveJSProperty("inert", false);
    if (after) await expect(kid.locator(after)).toHaveCount(0);
    const shown = await kid.locator(shows).innerText();
    await move(kid);
    if (after) await expect(kid.locator(after)).toBeVisible();
    else await expect(kid.locator(shows)).not.toHaveText(shown, { useInnerText: true });
    await room.close();
  });
}
