import { expect, type Page } from "@playwright/test";
import { WARMUP_QUESTIONS } from "../../packages/core/src/index.ts";
import { answer } from "./screens.ts";

/** Brings a game's card forward: from the list, or on a phone's Home from the sheet of tiles. */
export async function choose(page: Page, game: string) {
  const list = page.locator("[data-pick]");
  if ((await list.count()) > 0) await list.selectOption(game);
  else {
    await page.locator("[data-act=games]").click();
    await page.locator(`.games [data-to="${game}"]`).click();
  }
}
export async function playGame(page: Page, game: string) {
  await choose(page, game);
  await page.locator(`[data-game="${game}"] [data-act=useGame]`).click();
  await expect(page.locator("[data-picker]")).toBeHidden();
}
export async function hostGame(page: Page, game: string) {
  await page.locator("[data-act=changeGame]").click();
  await playGame(page, game);
}

/** A new tab's way past the warm-up: Play on the first card, the questions, then back to Home from the Sprint. */
export async function toHome(page: Page, lang: "en" | "hu" = "en") {
  if (lang === "hu") await page.locator('[data-lang="hu"]').click();
  await page.locator('[data-game="sprint"] [data-act=useGame]').click();
  await page.locator("[data-act=warmup]").click();
  for (let i = 0; i < WARMUP_QUESTIONS; i++) {
    await page.waitForSelector(".eq");
    await answer(page, true, lang);
  }
  // The warm-up leads into that Sprint; the wordmark leaves it, once the child says so.
  page.once("dialog", (d) => void d.accept());
  await page.locator('[data-top="home"]').click();
}
