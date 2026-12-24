import { expect, type Page } from "@playwright/test";

export async function playGame(page: Page, game: string) {
  await page.locator("[data-pick]").selectOption(game);
  await page.locator(`[data-game="${game}"] [data-act=useGame]`).click();
  await expect(page.locator("[data-picker]")).toBeHidden();
}
export async function hostGame(page: Page, game: string) {
  await page.locator("[data-act=changeGame]").click();
  await playGame(page, game);
}
