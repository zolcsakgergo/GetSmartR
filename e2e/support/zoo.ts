import { expect, type Page } from "@playwright/test";
import { solve } from "./screens.ts";

/** The trail map speaks each child's own distance, which is what a screen reader hears too. */
export const paces = (page: Page, n: number) =>
  expect(page.locator(".zoo-map")).toHaveAttribute(
    "aria-label",
    new RegExp(`You are ${n} of 24|Te ${n} lépésnél`),
  );

/** The sum on the card, waiting out the three seconds between cards and, after them, a shortcut left alone. */
export async function card(page: Page): Promise<string> {
  const fact = page.locator("[data-fact]");
  await expect(fact).toContainText("=", { timeout: 12_000 });
  return (await fact.innerText()).replace("=", "").trim();
}

/** Answers the card from the keyboard, right or one off, and returns the sum. */
export async function play(page: Page, right = true): Promise<string> {
  const sum = await card(page);
  const value = solve(`${sum} = ?`);
  expect(value).not.toBeNull();
  await page.locator(".zoo input").fill(String(Number(value) + Number(!right)));
  await page.locator(".zoo input").press("Enter");
  await expect(page.locator("[data-fact]")).not.toContainText("=");
  return sum;
}
