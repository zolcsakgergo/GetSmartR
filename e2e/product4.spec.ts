import { expect, type Page, test } from "@playwright/test";
import { hostGame, playGame } from "./support/picker.ts";
import { answer, open, type Screen } from "./support/screens.ts";

const OVER = /four in a row|Grid done|A tie|négyet|Betelt|Döntetlen/;

/**
 * One step of a child's turn: pick a clip's factor, work out the product, tap its square, or change clips when this
 * one has nowhere to go. False when it is not their turn.
 */
async function move(page: Page): Promise<boolean> {
  const factor = page.locator(".p4-f:not([disabled])").first();
  if ((await factor.count()) === 0) {
    // Every product the pressed clip can reach may be taken while the other clip still has free ones. The game goes on
    // until neither clip can move, so a child who never changes clips waits forever on their own turn.
    const spare = page.locator("[data-p4=clip][aria-pressed=false]:not([disabled])");
    if ((await spare.count()) === 0) return false;
    await spare.click();
    return true;
  }
  const to = Number(await factor.textContent());
  const pressed = Number(
    (await page.locator("[data-p4=clip][aria-pressed=true]").getAttribute("data-v")) ?? 0,
  );
  const other = Number(
    (await page.locator(`[data-p4=clip][data-v="${1 - pressed}"]`).textContent())?.split("·")[1],
  );
  await factor.click();
  await page.locator(`.p4-c[aria-label^="${to * other}, "]`).click();
  return true;
}

async function playOut(page: Page): Promise<string> {
  const status = page.locator(".p4-status");
  for (let i = 0; i < 400; i++) {
    const text = (await status.textContent()) ?? "";
    if (OVER.test(text)) return text;
    if (!(await move(page))) await page.waitForTimeout(120);
  }
  throw new Error("The game did not end");
}

for (const lang of ["en", "hu"] as const) {
  test(`a child plays Product Four against the computer to the end of a game in ${lang}`, async ({
    browser,
  }) => {
    const kid = await open(browser, { width: 390, height: 844 });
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
    await playGame(page, "product4");
    await page.locator("[data-act=p4go][data-v='1']").click();
    await expect(page.locator(".p4-grid .p4-c")).toHaveCount(36);
    await expect(page.locator(".p4-strip .p4-f")).toHaveCount(18);
    const text = await playOut(page);
    expect(text).toMatch(OVER);
    await expect(page.locator(".p4-grid .p4-c:not([disabled])")).toHaveCount(0);
    await page.locator("[data-act=p4new]").click();
    await expect(page.locator(".p4-c.q0, .p4-c.q1")).toHaveCount(0);
    expect(errors).toEqual([]);
    await kid.context.close();
  });
}

test("two kids at one table play Product Four through the host's arena", async ({ browser }) => {
  test.setTimeout(180_000);
  const host = await open(browser, { width: 1280, height: 800, clipboard: true });
  await host.page.locator("[data-act=host]").click();
  await host.page.waitForSelector(".bigcode");
  await host.page.locator("[data-act=copy]").click();
  const link = await host.page.evaluate(() => navigator.clipboard.readText());
  const kids: Screen[] = [];
  for (let i = 0; i < 3; i++) {
    const kid = await open(browser, { path: link });
    await kid.page.locator("[data-act=knock]").click();
    kids.push(kid);
  }
  await expect(host.page.locator(".knocks li")).toHaveCount(3);
  await host.page.locator("[data-act=admitAll]").click();
  for (const k of kids) await expect(k.page.locator(".sticker").first()).toBeVisible();

  await hostGame(host.page, "product4");
  await host.page.locator('[data-act=mode][data-v="own-level"]').click();
  await expect(host.page.locator("#why")).toContainText("even");
  await expect(host.page.locator("[data-act=start]")).toBeDisabled();
  await kids[2]?.page.locator("[data-act=leave]").click();
  await expect(host.page.locator("[data-act=start]")).toBeEnabled();
  await host.page.locator("[data-act=start]").click();
  const [a, b] = kids as [Screen, Screen];
  for (const k of [a, b])
    await expect(k.page.locator(".p4-grid .p4-c")).toHaveCount(36, { timeout: 15_000 });
  const gridA = await a.page.locator(".p4-grid .p4-c").allTextContents();
  expect(await b.page.locator(".p4-grid .p4-c").allTextContents()).toEqual(gridA);

  // The round ends under a kid's finger when the table is done: a short wait lets that last click fail fast.
  for (const k of [a, b]) k.page.setDefaultTimeout(2000);
  for (let i = 0; i < 400; i++) {
    if (
      (await a.page.locator(".result").count()) > 0 &&
      (await b.page.locator(".result").count()) > 0
    )
      break;
    const moved = [await move(a.page).catch(() => false), await move(b.page).catch(() => false)];
    if (!moved.some(Boolean)) await a.page.waitForTimeout(150);
  }
  for (const k of [a, b])
    await expect(k.page.locator(".result .bigscore b")).toBeVisible({ timeout: 20_000 });
  const scores = [
    await a.page.locator(".result .bigscore b").textContent(),
    await b.page.locator(".result .bigscore b").textContent(),
  ].sort();
  // A win is 3 and 0; a grid with no line and equal squares is 1 and 1.
  expect(["0,3", "1,1"]).toContain(scores.join());
  for (const d of [host, ...kids]) await d.context.close();
});
