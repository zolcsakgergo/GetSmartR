import { expect, test } from "@playwright/test";
import { playGame, toHome } from "./support/picker.ts";
import { open } from "./support/screens.ts";

// The sideways-phone follow-up asks for Octo Juggle's whole Hungarian answer box and all 12 keys,
// and Tug of War's Finish button without a scroll, from the 620 px layout boundary.
for (const [width, height, lang] of [
  [620, 360, "hu"],
  [667, 375, "en"],
  [844, 390, "hu"],
] as const) {
  test(`Octo Juggle keeps the Hungarian answer box and keys whole at ${width} by ${height}`, async ({
    browser,
  }) => {
    const { context, page } = await open(browser, { width, height });
    await toHome(page, "hu");
    await playGame(page, "juggle");
    await page.locator(".sea-over [data-act=start]").click();
    await expect(page.locator(".sea-over")).toBeHidden();
    const round = page.locator(".sea-fill");
    await expect(round.locator("[data-fact]")).toHaveText("Bármelyik labda");
    await expect(round.locator(".sea-ask output")).toBeInViewport({ ratio: 1 });
    const keys = round.locator(".sea-pad button");
    await expect(keys).toHaveCount(12);
    for (const key of await keys.all()) await expect(key).toBeInViewport({ ratio: 1 });
    for (const key of await keys.all()) await key.click({ trial: true });
    await context.close();
  });

  test(`Tug of War shows Finish with the number pad at ${width} by ${height} in ${lang}`, async ({
    browser,
  }) => {
    const { context, page } = await open(browser, { width, height });
    await toHome(page, lang);
    await playGame(page, "tug");
    const round = page.locator(".tug-page.sea-fill");
    await expect(round.locator(".eq")).toBeVisible();
    // A comparison uses tiles instead of the taller number pad; answer it to reach a typed question.
    const tiles = round.locator(".tiles button");
    for (let i = 0; i < 6 && (await tiles.count()); i++) await tiles.first().click();
    await expect(round.locator(".pad")).toBeVisible();
    const finish = round.getByRole("button", {
      name: lang === "hu" ? "Játék befejezése" : "Finish game",
      exact: true,
    });
    await expect(finish).toBeInViewport({ ratio: 1 });
    await finish.click();
    await expect(round).toHaveCount(0);
    await context.close();
  });
}
