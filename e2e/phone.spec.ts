// Intent, from the approved phone plan: on a phone the answers sit in thumb reach, < = > share one row,
// and the host's Start stays in view without covering what comes after it.
import { expect, type Locator, type Page, test } from "@playwright/test";
import { answer, open } from "./support/screens.ts";

type Lang = "en" | "hu";

const speak = async (page: Page, lang: Lang) => {
  if (lang === "hu") await page.locator('[data-lang="hu"]').click();
};

/** Every answer key is whole on the screen as it stands, with nothing scrolled. */
async function allKeysShow(page: Page): Promise<void> {
  await page.waitForSelector(".answers button");
  for (const key of await page.locator(".answers button").all())
    await expect(key).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => scrollY)).toBe(0);
}

const box = async (el: Locator) => {
  const b = await el.boundingBox();
  if (!b) throw new Error("not on the page");
  return b;
};

async function oneRow(page: Page): Promise<void> {
  const tiles = page.locator(".answers .tiles button");
  await expect(tiles).toHaveText(["<", "=", ">"]);
  const tops = await Promise.all((await tiles.all()).map(async (t) => (await box(t)).y));
  expect(new Set(tops).size).toBe(1);
}

async function warmUp(page: Page): Promise<void> {
  await page.locator('[data-game="sprint"] [data-act=useGame]').click();
  await page.locator("[data-act=warmup]").click();
}

for (const [width, height] of [
  [390, 664],
  [360, 640],
] as const) {
  for (const lang of ["en", "hu"] as const) {
    test(`a child alone at ${width} x ${height} in ${lang} sees every answer key`, async ({
      browser,
    }) => {
      const kid = await open(browser, { width, height });
      const { page } = kid;
      await speak(page, lang);
      await warmUp(page);
      // The warm-up takes its skills in turn: a comparison first, then sums on the number pad.
      await oneRow(page);
      await allKeysShow(page);
      // A wrong answer is the tallest the screen gets: it adds two notes above the next question's keys.
      await answer(page, false, lang);
      await expect(page.locator("[data-bind=pause]")).toBeVisible();
      await allKeysShow(page);
      // The keys end at the bottom of the screen, under the thumb.
      const last = await box(page.locator("[data-act=submit]"));
      expect(height - (last.y + last.height)).toBeLessThanOrEqual(20);
      await kid.context.close();
    });

    test(`a Brain Arena at ${width} x ${height} in ${lang} keeps Start and the child's keys on screen`, async ({
      browser,
    }) => {
      const host = await open(browser, { width, height });
      await speak(host.page, lang);
      await host.page.locator("[data-act=host]").click();
      const code = ((await host.page.locator(".bigcode").getAttribute("aria-label")) ?? "")
        .split(": ")[1]
        ?.replace(/ /g, "") as string;
      const start = host.page.locator("[data-act=start]");
      await expect(start).toBeInViewport({ ratio: 1 });
      await host.page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight / 2));
      await expect(start).toBeInViewport({ ratio: 1 });
      // At the end of the lobby Start is back in its own place, above the last control.
      await host.page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      const end = host.page.locator("[data-act=close]");
      await expect(end).toBeInViewport({ ratio: 1 });
      const startBox = await box(start);
      expect(startBox.y + startBox.height).toBeLessThan((await box(end)).y);

      const kid = await open(browser, { width, height });
      await speak(kid.page, lang);
      await kid.page.locator("[data-act=join]").click();
      await kid.page.locator("[data-code]").fill(code);
      await kid.page.locator("[data-act=knock]").click();
      await host.page.locator("[data-act=admitAll]").click();
      await host.page.locator('[data-act=mode][data-v="same-questions"]').click();
      await start.click();
      await kid.page.waitForSelector(".eq", { timeout: 15_000 });
      await allKeysShow(kid.page);
      // An arena adds the child's place above the question.
      await answer(kid.page, false, lang);
      await expect(kid.page.locator(".play .rank")).toBeVisible();
      await expect(kid.page.locator("[data-bind=pause]")).toBeVisible();
      await allKeysShow(kid.page);
      await kid.context.close();
      await host.context.close();
    });
  }
}

// Too short to hold the question and the keys together, on either side of the phone width.
for (const [width, height] of [
  [667, 375],
  [568, 320],
] as const) {
  test(`a ${width} x ${height} screen scrolls to every answer key`, async ({ browser }) => {
    const kid = await open(browser, { width, height });
    const { page } = kid;
    await warmUp(page);
    for (const right of [true, false]) {
      await page.waitForSelector(".answers button:not([disabled])");
      for (const key of await page.locator(".answers button").all()) {
        await key.scrollIntoViewIfNeeded();
        // Scrolling stops on whole pixels, so a fraction of one may stay outside.
        await expect(key).toBeInViewport({ ratio: 0.99 });
      }
      if (right) await answer(page);
    }
    await kid.context.close();
  });
}

test("a laptop also shows < = > in one row", async ({ browser }) => {
  const kid = await open(browser, { width: 1366, height: 768 });
  await warmUp(kid.page);
  await oneRow(kid.page);
  await kid.context.close();
});
