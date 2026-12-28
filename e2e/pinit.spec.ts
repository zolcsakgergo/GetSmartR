import { expect, type Page, test } from "@playwright/test";
import { hostGame, playGame, toHome } from "./support/picker.ts";
import { answer, open, type Screen } from "./support/screens.ts";

/** A score in stars: where the numbers fall is random, so a game can end on exactly one. */
const STARS = "(1 star|(?!1 )\\d+ stars)";

/** Moves the pin with the slider to a thousandths position and drops it. */
const pin = async (page: Page, at: number) => {
  await page.locator("[data-range]").fill(String(at));
  await page.locator("[data-pin-go]").click();
};

/**
 * The end and middle labels sit on their long ticks, apart from each other, and a press on a tick puts the pin on
 * that tick's value. Guards two reported defects: the labels ran together as "05001000" above a narrow
 * browser-default slider, and later the slider's own box moved the pin up to 11px off the ticks near the line's ends.
 */
const expectLineLaidOut = async (page: Page) => {
  const range = page.locator("[data-range]");
  const line = await range.boundingBox();
  if (!line) throw new Error("the number line is not on screen");
  const boxes = (selector: string) =>
    page.locator(selector).evaluateAll((els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        return { left: r.left, right: r.right, centre: r.left + r.width / 2, top: r.top };
      }),
    );
  const ticks = await boxes(".pinline .tk");
  const labels = await boxes(".pinline b");
  expect(ticks).toHaveLength(11);
  expect(labels).toHaveLength(3);
  labels.forEach((label, i) => {
    const tick = ticks[i * 5];
    expect(Math.abs(label.centre - (tick?.centre ?? Number.NaN))).toBeLessThan(1);
    expect(label.top).toBeGreaterThan(tick?.top ?? Number.POSITIVE_INFINITY);
    if (i > 0) expect(label.left).toBeGreaterThan(labels[i - 1]?.right ?? Number.POSITIVE_INFINITY);
  });
  expect((ticks[10]?.centre ?? 0) - (ticks[0]?.centre ?? 0)).toBeGreaterThan(line.width * 0.8);
  // Tick i marks i tenths of the line, 100 * i thousandths; the slider snaps to steps of 5.
  for (const i of [1, 9]) {
    await page.mouse.click(ticks[i]?.centre ?? 0, line.y + line.height / 2);
    expect(Math.abs(Number(await range.inputValue()) - i * 100)).toBeLessThanOrEqual(5);
  }
};

for (const lang of ["en", "hu"] as const) {
  test(`a child plays Pin It alone in ${lang}: ten pins, then the stars`, async ({ browser }) => {
    const kid = await open(browser, { width: 360, height: 740 });
    const { page } = kid;
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await toHome(page, lang);
    await playGame(page, "pinit");
    // The slider steps by 5 thousandths, so one arrow press moves the pin from the middle (500) to 505.
    await page.locator("[data-range]").press("ArrowRight");
    await expect(page.locator("[data-range]")).toHaveValue("505");
    await expectLineLaidOut(page);
    for (let i = 0; i < 10; i++) {
      await expect(page.locator(".pinit .chip").first()).toHaveText(
        lang === "hu" ? `${i + 1}. kitűzés / 10` : `Pin ${i + 1} of 10`,
      );
      await pin(page, 500);
    }
    await expect(page.locator(".result, .bigscore")).toBeVisible();
    await expect(page.locator(".bigscore")).toHaveText(
      new RegExp(lang === "hu" ? "^\\d+ csillag$" : `^${STARS}$`),
    );
    await expect(page.locator(".stamps .stamp.on")).toBeVisible();
    // The status line repeats this sentence 30 ms later for screen readers, so only the page itself is searched.
    await expect(
      page
        .locator("#view")
        .getByText(
          lang === "hu"
            ? /^Mind a\(z\) 10 tű a helyén: \d+ csillag\.$/
            : new RegExp(`^All 10 pins placed: ${STARS}\\.$`),
        ),
    ).toBeVisible();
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
  await hostGame(host.page, "pinit");
  await host.page.locator('[data-act=mode][data-v="own-level"]').click();
  await host.page.locator("[data-act=start]").click();
  for (let i = 0; i < 10; i++) {
    await expect(kid.page.locator(".pinit .chip").first()).toContainText(String(i + 1), {
      timeout: 20_000,
    });
    await pin(kid.page, 500);
  }
  await expect(kid.page.locator(".result .bigscore")).toHaveText(new RegExp(`^${STARS}$`), {
    timeout: 20_000,
  });
  await expect(host.page.locator("[data-act=again]")).toBeVisible({ timeout: 20_000 });
  await host.page.locator("[data-act=close]").click();
  await host.page.locator("dialog button[value=yes]").click();
  await kid.context.close();
  await host.context.close();
});
