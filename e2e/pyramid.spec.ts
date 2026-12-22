import { expect, type Page, test } from "@playwright/test";
import { hostGame, playGame } from "./support/picker.ts";
import { answer, open } from "./support/screens.ts";

/**
 * Reads the visible tower (bricks top down, empty boxes as null) and types the one hidden brick that its neighbours fix:
 * a brick is the sum of the two below it, so any relation with a single unknown gives it. Returns false when the tower is done.
 */
async function solveOne(page: Page): Promise<boolean> {
  const rows = await page.locator(".pyr-row").evaluateAll((els) =>
    els
      .map((row) =>
        [...row.querySelectorAll(".brick")].map((b) => {
          const input = b.querySelector("input");
          return input ? null : Number(b.textContent);
        }),
      )
      .reverse(),
  );
  for (let r = 1; r < rows.length; r++) {
    for (let c = 0; c < (rows[r] as (number | null)[]).length; c++) {
      const cells = [
        { r, c },
        { r: r - 1, c },
        { r: r - 1, c: c + 1 },
      ];
      const unknown = cells.filter((p) => rows[p.r]?.[p.c] === null);
      if (unknown.length !== 1) continue;
      const [top, left, right] = cells.map((p) => rows[p.r]?.[p.c] as number | null);
      const value =
        top === null
          ? (left as number) + (right as number)
          : (top as number) - ((left ?? right) as number);
      const at = unknown[0] as { r: number; c: number };
      const box = page.locator(`input[data-r="${at.r}"][data-c="${at.c}"]`);
      await box.fill(String(value));
      await box.press("Enter");
      return true;
    }
  }
  return false;
}

/** Solves every tower until the inputs are gone; each typed brick changes what the board shows. */
async function solveAll(page: Page): Promise<void> {
  await expect(page.locator(".pyr-row").first()).toBeVisible({ timeout: 15_000 });
  // A wrong brick is refused and can be tried again.
  const box = page.locator("input[data-r]").first();
  await box.fill("9999");
  await box.press("Enter");
  await expect(box).toBeVisible();
  for (let guard = 0; guard < 80; guard++) {
    if ((await page.locator("input[data-r]").count()) === 0) return;
    const before = await page.locator(".pyr").innerText();
    if (!(await solveOne(page))) {
      await page.waitForTimeout(100);
      continue;
    }
    // The last brick replaces the board with the results, so a missing board counts as a change.
    await expect
      .poll(
        async () =>
          (await page.locator(".pyr").count()) === 0 ||
          (await page
            .locator(".pyr")
            .innerText({ timeout: 500 })
            .catch(() => "")) !== before,
        { timeout: 5000 },
      )
      .toBe(true);
  }
}

test("a child plays five Number Pyramid towers alone and sees the results", async ({ browser }) => {
  const kid = await open(browser, { width: 390, height: 800 });
  const { page } = kid;
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.locator("[data-act=practise]").click();
  await page.locator("[data-act=warmup]").click();
  for (let i = 0; i < 8; i++) {
    await page.waitForSelector(".eq");
    await answer(page, true);
  }
  await playGame(page, "pyramid");
  await solveAll(page);
  await expect(page.locator(".result .bigscore b")).toBeVisible();
  await expect(page.locator("[data-act=again]")).toBeVisible();
  expect(errors).toEqual([]);
  await kid.context.close();
});

test("a host runs Number Pyramid and a kid's solved bricks reach the board", async ({
  browser,
}) => {
  const host = await open(browser, { width: 1280, height: 800, clipboard: true });
  await host.page.locator("[data-act=host]").click();
  await host.page.waitForSelector(".bigcode");
  await host.page.locator("[data-act=copy]").click();
  const link = await host.page.evaluate(() => navigator.clipboard.readText());
  const kid = await open(browser, { path: link });
  await kid.page.locator("[data-act=knock]").click();
  await expect(host.page.locator(".knocks li")).toHaveCount(1);
  await host.page.locator("[data-act=admitAll]").click();
  await expect(kid.page.locator(".sticker").first()).toBeVisible();
  await hostGame(host.page, "pyramid");
  await host.page.locator('[data-act=mode][data-v="own-level"]').click();
  await host.page.locator("[data-act=start]").click();
  await solveAll(kid.page);
  await expect(host.page.locator("[data-act=again]")).toBeVisible({ timeout: 30_000 });
  await expect(kid.page.locator(".result .bigscore b")).toBeVisible({ timeout: 30_000 });
  await host.context.close();
  await kid.context.close();
});
