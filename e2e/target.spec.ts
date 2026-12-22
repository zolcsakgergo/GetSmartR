import { expect, type Page, test } from "@playwright/test";
import { evalTarget, type TargetOp } from "../packages/core/src/index.ts";
import { hostGame, playGame } from "./support/picker.ts";
import { answer, open } from "./support/screens.ts";

const OPS: TargetOp[] = ["+", "-", "*", "/"];
/** The "Round N of 5" chip. The next round is told by it, not by the target: two rounds in a row can share a target. */
const ROUND = "[data-game=target] .statbar .chip:not(.sun)";

/** Finds any tile order and signs that hit the target, as a kid at the screen would work it out. */
function find(tiles: number[], target: number): { order: number[]; ops: TargetOp[] } {
  const n = tiles.length;
  const walk = (order: number[], ops: TargetOp[]): { order: number[]; ops: TargetOp[] } | null => {
    if (order.length === n) return evalTarget(tiles, order, ops) === target ? { order, ops } : null;
    for (let i = 0; i < n; i++) {
      if (order.includes(i)) continue;
      for (const op of order.length ? OPS : [undefined]) {
        const hit = walk([...order, i], op ? [...ops, op] : ops);
        if (hit) return hit;
      }
    }
    return null;
  };
  const hit = walk([], []);
  if (!hit) throw new Error("No way to hit the target");
  return hit;
}

/** Plays the round on screen through its own buttons. */
async function playRound(page: Page): Promise<void> {
  await page.waitForSelector("[data-act=tile]");
  const tiles = (await page.locator("[data-act=tile]").allTextContents()).map(Number);
  const target = Number(
    ((await page.locator(".eq").first().textContent()) ?? "").replace(/\D/g, ""),
  );
  const { order, ops } = find(tiles, target);
  for (const [k, i] of order.entries()) {
    if (k > 0) await page.locator(`[data-act=sign][data-op="${ops[k - 1]}"]`).click();
    await page.locator(`[data-act=tile][data-i="${i}"]`).click();
  }
  const before = await page.locator(ROUND).textContent();
  await page.locator("[data-act=go]").click();
  // In a room the next round arrives from the host; acting on the old screen would answer the same round twice.
  await page.waitForFunction(
    ([round, was]) =>
      document.querySelector(round)?.textContent !== was ||
      !document.querySelector("[data-act=go]"),
    [ROUND, before] as const,
  );
}

for (const lang of ["en", "hu"] as const) {
  test(`a child plays Hit the Target alone in ${lang} and earns 15 stars for five exact hits`, async ({
    browser,
  }) => {
    const kid = await open(browser, { width: 390, height: 800 });
    const { page } = kid;
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    if (lang === "hu") await page.locator('[data-lang="hu"]').click();
    await page.locator("[data-act=practise]").click();
    await page.locator("[data-act=warmup]").click();
    for (let i = 0; i < 8; i++) {
      await page.waitForSelector(".eq");
      await answer(page, true, lang);
    }
    await playGame(page, "target");
    for (let i = 0; i < 5; i++) await playRound(page);
    await expect(page.locator(".result .bigscore b")).toHaveText("15");
    expect(errors).toEqual([]);
    await kid.context.close();
  });
}

test("a host runs Hit the Target for one kid through the relay and the board counts stars", async ({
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
  await hostGame(host.page, "target");
  await host.page.locator('[data-act=mode][data-v="same-questions"]').click();
  await host.page.locator("[data-act=start]").click();
  for (let i = 0; i < 5; i++) await playRound(kid.page);
  await expect(host.page.locator("[data-act=again]")).toBeVisible({ timeout: 30_000 });
  await expect(host.page.locator(".scores .pts").first()).toContainText("15");
  await expect(kid.page.locator(".result .bigscore b")).toHaveText("15", { timeout: 20_000 });
  await host.context.close();
  await kid.context.close();
});
