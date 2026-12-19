import { expect, type Page, test } from "@playwright/test";
import { answer, open, type Screen } from "./support/screens.ts";

/** Moves the pin with the slider to a thousandths position and drops it. */
const pin = async (page: Page, at: number) => {
  await page.locator("[data-range]").fill(String(at));
  await page.locator("[data-pin-go]").click();
};

/**
 * The line fills its card and each end and middle label sits centred on its long tick, apart from the others.
 * Guards a reported defect: with the Pin It rules lost from the stylesheet, the labels ran together as "05001000"
 * above a narrow browser-default slider.
 */
const expectLineLaidOut = async (page: Page) => {
  const box = async (selector: string) => {
    const b = await page.locator(selector).boundingBox();
    if (!b) throw new Error(`${selector} is not on screen`);
    return b;
  };
  const line = await box(".pinline");
  const range = await box("[data-range]");
  expect(Math.abs(range.x - line.x)).toBeLessThan(1);
  expect(Math.abs(range.width - line.width)).toBeLessThan(1);
  const centres = (selector: string) =>
    page.locator(selector).evaluateAll((els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        return { left: r.left, right: r.right, centre: r.left + r.width / 2, top: r.top };
      }),
    );
  const ticks = await centres(".pinline .tk.big");
  const labels = await centres(".pinline b");
  expect(labels).toHaveLength(3);
  expect(ticks).toHaveLength(3);
  labels.forEach((label, i) => {
    expect(Math.abs(label.centre - (ticks[i]?.centre ?? Number.NaN))).toBeLessThan(1);
    expect(label.top).toBeGreaterThan(ticks[i]?.top ?? Number.POSITIVE_INFINITY);
    if (i > 0) expect(label.left).toBeGreaterThan(labels[i - 1]?.right ?? Number.POSITIVE_INFINITY);
  });
  expect((ticks[2]?.centre ?? 0) - (ticks[0]?.centre ?? 0)).toBeGreaterThan(line.width * 0.8);
};

for (const lang of ["en", "hu"] as const) {
  test(`a child plays Pin It alone in ${lang}: ten pins, then the stars`, async ({ browser }) => {
    const kid = await open(browser, { width: 360, height: 740 });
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
    await page.locator("[data-act=pinit]").click();
    await expect(page.locator("[data-range]")).toBeVisible();
    await expectLineLaidOut(page);
    // The slider steps by 5 thousandths, so one arrow press moves the pin from the middle (500) to 505.
    await page.locator("[data-range]").press("ArrowRight");
    await expect(page.locator("[data-range]")).toHaveValue("505");
    for (let i = 0; i < 10; i++) {
      await expect(page.locator(".pinit .chip").first()).toContainText(String(i + 1));
      await pin(page, 500);
    }
    await expect(page.locator(".result, .bigscore")).toBeVisible();
    await expect(page.locator(".bigscore")).toContainText(lang === "hu" ? "csillag" : "stars");
    await page.locator("[data-act=again]").click();
    await expect(page.locator("[data-range]")).toBeVisible();
    expect(errors).toEqual([]);
    await kid.context.close();
  });
}

test("a host runs Pin It for a kid, who pins ten times and sees stars on the results", async ({
  browser,
}) => {
  const host = await open(browser, { width: 1280, height: 800, clipboard: true });
  await host.page.locator("[data-act=host]").click();
  await host.page.waitForSelector(".bigcode");
  const code = ((await host.page.locator(".bigcode").getAttribute("aria-label")) ?? "")
    .split(": ")[1]
    ?.replace(/ /g, "") as string;
  const kid: Screen = await open(browser, { width: 390, height: 800 });
  await kid.page.locator("[data-act=join]").click();
  await kid.page.locator("[data-code]").fill(code);
  await kid.page.locator("[data-act=knock]").click();
  await expect(host.page.locator(".knocks li")).toHaveCount(1);
  await host.page.locator("[data-act=admitAll]").click();
  await host.page.locator('[data-act=game][data-v="pinit"]').click();
  await host.page.locator('[data-act=mode][data-v="own-level"]').click();
  await host.page.locator("[data-act=start]").click();
  for (let i = 0; i < 10; i++) {
    await expect(kid.page.locator(".pinit .chip").first()).toContainText(String(i + 1), {
      timeout: 20_000,
    });
    await pin(kid.page, 500);
  }
  await expect(kid.page.locator(".result .bigscore")).toContainText("stars", { timeout: 20_000 });
  await expect(host.page.locator("[data-act=again]")).toBeVisible({ timeout: 20_000 });
  await host.page.locator("[data-act=close]").click();
  await kid.context.close();
  await host.context.close();
});
