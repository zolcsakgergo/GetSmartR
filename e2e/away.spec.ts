import { type Browser, expect, type Page, test } from "@playwright/test";
import { hostGame } from "./support/picker.ts";
import { open, type Screen } from "./support/screens.ts";

// Source: the bug where a move made while the teacher's page was away was lost without a word. The board is locked
// until that page is back.

/** One move through the board's own controls, and the part of the board that changes once the host takes it. */
const GAMES: {
  game: string;
  kids: number;
  shows: string;
  move: (p: Page) => Promise<void>;
}[] = [
  {
    game: "balance",
    kids: 1,
    shows: "[data-game=balance] .fb",
    move: async (p) => {
      await p.locator('[data-act=key][data-key="1"]').click();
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
    move: async (p) => {
      await p.locator(".p4-f:not([disabled])").first().click();
      await p.locator(".p4-c:not([disabled])").first().click();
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

for (const { game, kids: size, shows, move } of GAMES) {
  test(`${game}: the board is locked while the teacher is away, and takes a move once they are back`, async ({
    browser,
  }) => {
    const room = await arena(browser, size);
    await hostGame(room.host, game);
    await room.host.locator('[data-act=mode][data-v="own-level"]').click();
    await room.host.locator("[data-act=start]").click();
    for (const k of room.kids) await expect(k.locator(shows)).toBeVisible({ timeout: 15_000 });
    let kid = room.kids[0] as Page;
    // Only the child whose turn it is can move in Product Four.
    if (game === "product4")
      await expect(async () => {
        for (const k of room.kids) if (await k.locator(".p4-f:not([disabled])").count()) kid = k;
        await expect(kid.locator(".p4-f:not([disabled])").first()).toBeVisible({ timeout: 100 });
      }).toPass();
    const board = kid.locator("[data-play]");
    await room.host.reload();
    await expect(board).toHaveJSProperty("inert", true);
    await room.host.locator("[data-act=host]").click();
    await expect(board).toHaveJSProperty("inert", false);
    const shown = await kid.locator(shows).innerText();
    await move(kid);
    await expect(kid.locator(shows)).not.toHaveText(shown, { useInnerText: true });
    await room.close();
  });
}
