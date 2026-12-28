// Intent, from the approved plan for the sea games' pages: a round takes the whole page as Zoo Escape's race does, its
// keys three across on a phone and beside the water on a laptop, every key whole and tappable at 320 px in English and
// Hungarian, a button that gives the page back, and fewer dots drawn when frames come late.
import { expect, type Locator, type Page, test } from "@playwright/test";
import { playGame, toHome } from "./support/picker.ts";
import { open } from "./support/screens.ts";

const box = async (el: Locator) => {
  const b = await el.boundingBox();
  if (!b) throw new Error("not on the page");
  return b;
};

async function start(page: Page, game: string) {
  await playGame(page, game);
  await page.locator(".sea-over [data-act=start]").click();
  await expect(page.locator(".sea-over")).toBeHidden();
}

/** The game covers the page from edge to edge. */
async function fillsPage(page: Page) {
  const at = await box(page.locator(".sea"));
  const size = page.viewportSize();
  expect([at.x, at.y, at.width, at.height]).toEqual([0, 0, size?.width, size?.height]);
}

for (const lang of ["en", "hu"] as const)
  for (const game of ["nap", "reef", "juggle"]) {
    test(`${game} on a 320 px phone in ${lang} shows every key whole, three across`, async ({
      browser,
    }) => {
      const { context, page } = await open(browser, { width: 320, height: 568 });
      await toHome(page, lang);
      await start(page, game);
      await fillsPage(page);
      const keys = await page.locator(".sea-pad button").all();
      expect(keys).toHaveLength(12);
      for (const key of keys) {
        await expect(key).toBeInViewport({ ratio: 1 });
        // A trial click fails on a key that something else covers.
        await key.click({ trial: true });
      }
      const tops = await Promise.all(keys.map(async (k) => Math.round((await box(k)).y)));
      expect(tops).toEqual(tops.map((_, i) => tops[i - (i % 3)]));
      expect(new Set(tops).size).toBe(4);
      // The sum comes before the keys.
      expect((await box(page.locator(".sea-ask"))).y).toBeLessThan(tops[0] as number);
      await context.close();
    });
  }

test("a laptop puts the sum and the keys beside the water, and ✕ gives the page back", async ({
  browser,
}) => {
  const { context, page } = await open(browser, { width: 1280, height: 800 });
  await toHome(page);
  await start(page, "nap");
  await fillsPage(page);
  const water = await box(page.locator(".sea-stage"));
  for (const at of [".sea-ask", ".sea-pad"])
    expect((await box(page.locator(at))).x).toBeGreaterThanOrEqual(water.x + water.width);
  const back = page.locator("[data-act=home]");
  await page.getByRole("button", { name: "Back to the page" }).click();
  await expect(page.getByRole("button", { name: "Fill the page" })).toBeVisible();
  expect((await box(page.locator(".sea"))).width).toBeLessThan(1280);
  await page.getByRole("button", { name: "Fill the page" }).click();
  await fillsPage(page);
  await page.keyboard.press("Escape");
  await back.click();
  await expect(page.locator(".home")).toBeVisible();
  await context.close();
});

test("Big Gulp's water takes the whole page under the bar", async ({ browser }) => {
  const { context, page } = await open(browser, { width: 390, height: 780 });
  await toHome(page);
  await start(page, "gulp");
  await fillsPage(page);
  const [bar, water] = [await box(page.locator(".sea-hud")), await box(page.locator(".sea-stage"))];
  expect([water.x, water.y, water.width, water.y + water.height]).toEqual([
    0,
    bar.height,
    390,
    780,
  ]);
  await context.close();
});

test("frames that keep coming late are drawn with fewer dots", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 780 },
    deviceScaleFactor: 2,
  });
  // Twenty frames a second, as a slow tablet would give them.
  await context.addInitScript(() => {
    window.requestAnimationFrame = (draw) => window.setTimeout(() => draw(performance.now()), 50);
    window.cancelAnimationFrame = (id) => clearTimeout(id);
  });
  const page = await context.newPage();
  await page.goto("/");
  await page.waitForSelector(".home");
  await toHome(page);
  await start(page, "nap");
  const dots = () =>
    page
      .locator(".sea canvas")
      .evaluate((c: HTMLCanvasElement) => c.width / c.getBoundingClientRect().width);
  // Never below one dot for each CSS pixel: half of this screen's two.
  await expect.poll(dots, { timeout: 20_000 }).toBe(1);
  await context.close();
});
