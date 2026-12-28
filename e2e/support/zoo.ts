import { expect, type Page } from "@playwright/test";
import { solve } from "./screens.ts";

/** The corner map speaks each child's own distance, which is what a screen reader hears too. */
export const paces = (page: Page, n: number) =>
  expect(page.locator(".zoo-mini")).toHaveAttribute(
    "aria-label",
    new RegExp(`You are ${n} of (24|56) |Te ${n} lépésnél`),
  );

/** The answer to a card as a child reads it: a sum, a missing number, a double or a half, in either language. */
export function answerTo(card: string): number {
  const text = card.replace(/ =$/, "");
  const double = /^(?:Double (\d+)|(\d+) kétszerese)$/.exec(text);
  if (double) return 2 * Number(double[1] ?? double[2]);
  const half = /^(?:Half of (\d+)|(\d+) fele)$/.exec(text);
  if (half) return Number(half[1] ?? half[2]) / 2;
  const value = solve(text.includes("?") ? text : `${text} = ?`);
  if (value === null) throw new Error(`Not a zoo card: ${card}`);
  return value;
}

/** The card with its answer filled in, as it is shown after it is answered. */
export const solved = (card: string) =>
  card.includes("?") ? card.replace("?", String(answerTo(card))) : `${card} ${answerTo(card)}`;

/** The card on screen, waiting out the three seconds between cards and, after them, a crate or an offer left alone. */
export async function card(page: Page): Promise<string> {
  const fact = page.locator("[data-fact]");
  await expect(fact).toContainText("=", { timeout: 12_000 });
  return (await fact.innerText()).trim();
}

/** Answers the card from the keyboard, right or one off, and returns the card. */
export async function play(page: Page, right = true): Promise<string> {
  const shown = await card(page);
  await page.locator(".zoo input").fill(String(answerTo(shown) + Number(!right)));
  await page.locator(".zoo input").press("Enter");
  // Not for the pause between cards: a late look finds the next card, which also has "=".
  await expect(page.locator("[data-fact]")).not.toHaveText(shown);
  return shown;
}

/** Waits until the child's animal does this on the board: "hop", "dash", "trip", "guard" or "swing". */
export const doing = (page: Page, pose: string) =>
  expect(page.locator(".zoo-stage")).toHaveAttribute("data-pose", pose);

/** How many different pictures the board shows in eight looks 100 ms apart. A room redraws now and then anyway. */
export const pictures = (page: Page) =>
  page.locator(".zoo-stage canvas").evaluate(async (c) => {
    const seen = new Set<string>();
    for (let i = 0; i < 8; i++) {
      seen.add((c as HTMLCanvasElement).toDataURL());
      await new Promise((next) => setTimeout(next, 100));
    }
    return seen.size;
  });

/** What is drawn on the board right now, to tell a picture that moves from one that stands still. */
export const picture = (page: Page) =>
  page.locator(".zoo-stage canvas").evaluate((c) => (c as HTMLCanvasElement).toDataURL());
