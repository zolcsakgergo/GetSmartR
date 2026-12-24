// The ask these journeys serve: on a phone the game cards swipe under a finger and the small arrows, which made a
// child zoom by tapping twice, are gone; a laptop keeps its one card and arrows.
import { type Browser, expect, type Page, test } from "@playwright/test";
import { WARMUP_QUESTIONS } from "../packages/core/src/index.ts";
import { answer } from "./support/screens.ts";

async function phone(browser: Browser, width: number, height: number) {
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await page.goto("/");
  await page.waitForSelector(".home");
  return { context, page };
}

async function toCards(page: Page, lang: "en" | "hu"): Promise<void> {
  await page.locator(`[data-lang="${lang}"]`).click();
  await page.locator("[data-act=practise]").click();
  await page.locator("[data-act=warmup]").click();
  for (let i = 0; i < WARMUP_QUESTIONS; i++) {
    await page.waitForSelector(".eq");
    await answer(page, true, lang);
  }
}

const card = (page: Page, game: string) => page.locator(`.pick-card[data-game="${game}"]`);

/** The card sits in the middle of the screen, whole, with a neighbour's edge beside it. */
async function centred(page: Page, game: string): Promise<void> {
  const width = page.viewportSize()?.width ?? 0;
  await expect
    .poll(async () => {
      const box = await card(page, game).boundingBox();
      return box ? Math.abs(box.x + box.width / 2 - width / 2) : width;
    })
    .toBeLessThan(2);
  await expect(page.locator("[data-pick]")).toHaveValue(game);
}

/**
 * A finger dragged across the cards and let go; a negative distance moves on to the next card. The browser reads the
 * finger's speed from the timestamps, so it is the same on a busy machine. These are touch events because Chromium's
 * synthesized scroll gesture moves nothing on headless Linux.
 */
async function flick(page: Page, distance: number, ms = 150): Promise<void> {
  await page.locator("[data-deck]").evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = await page.locator("[data-deck]").boundingBox();
  const x = (page.viewportSize()?.width ?? 0) / 2 - distance / 2;
  const y = (box?.y ?? 0) + (box?.height ?? 0) / 2;
  const start = Date.now() / 1000;
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", part: number) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      timestamp: start + (part * ms) / 1000,
      touchPoints: type === "touchEnd" ? [] : [{ x: x + distance * part, y }],
    });
  await touch("touchStart", 0);
  for (let i = 1; i <= 6; i++) await touch("touchMove", i / 6);
  await touch("touchEnd", 1);
  await cdp.detach();
}

for (const [lang, width, height] of [
  ["en", 390, 664],
  ["hu", 360, 640],
] as const) {
  test(`a child swipes the game cards at ${width} by ${height} in ${lang}`, async ({ browser }) => {
    const { page, context } = await phone(browser, width, height);
    await toCards(page, lang);
    await centred(page, "sprint");
    await expect(page.locator(".pick-arrow:visible")).toHaveCount(0);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).touchAction)).toBe(
      "manipulation",
    );
    const next = await card(page, "race").boundingBox();
    expect(next?.x).toBeLessThan(width);

    // Swiping stops at the first card.
    await flick(page, 200);
    await centred(page, "sprint");
    // A hard flick still moves a single card: short and very fast, because Chromium itself can carry a longer one over
    // two. Without snap stop it overshoots most times but not all, so it is asked three times over.
    for (const game of ["race", "survival", "fortune"]) {
      await flick(page, -130, 16);
      await centred(page, game);
    }
    const games = await page.locator("[data-pick] option").count();
    await expect(page.getByRole("status")).toContainText(
      lang === "en" ? `Maths Fortune, 4 of ${games}` : `Matek Szerencse, 4 / ${games}`,
    );
    await page.locator("[data-pick]").selectOption("race");
    await centred(page, "race");
    await flick(page, 200);
    await centred(page, "sprint");

    // The edge of the next card brings it over and starts nothing.
    await page.locator("[data-deck]").evaluate((el) => el.scrollIntoView({ block: "center" }));
    const edge = await card(page, "race").boundingBox();
    await page.touchscreen.tap(width - 6, (edge?.y ?? 0) + (edge?.height ?? 0) / 2);
    await centred(page, "race");
    await expect(page.locator("[data-picker]")).toBeVisible();
    // Nor does a tap that lands on a neighbour's Play.
    await card(page, "survival").locator("[data-act=useGame]").dispatchEvent("click");
    await centred(page, "survival");
    await expect(page.locator("[data-picker]")).toBeVisible();

    // The list reaches any card, and the last one is where swiping stops.
    await page.locator("[data-pick]").selectOption("zoo");
    await centred(page, "zoo");
    await flick(page, -200);
    await centred(page, "zoo");

    // Keys: Tab walks on to the next card's Play and the arrow keys move from there.
    await page.locator("[data-pick]").selectOption("sprint");
    await card(page, "sprint").locator("[data-act=useGame]").focus();
    await page.keyboard.press("Tab");
    await centred(page, "race");
    await page.keyboard.press("ArrowRight");
    await centred(page, "survival");
    await expect(card(page, "survival").locator("[data-act=useGame]")).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await centred(page, "race");

    // Turning the phone keeps the chosen game, with one card when wide and the deck again upright. A game far along the
    // row, because widening the cards moves such a one furthest before the deck is redrawn.
    await page.locator("[data-pick]").selectOption("product4");
    await centred(page, "product4");
    await page.setViewportSize({ width: height, height: width });
    await expect(page.locator("[data-deck]")).toHaveCount(0);
    await expect(page.locator(".pick-card")).toHaveAttribute("data-game", "product4");
    await page.setViewportSize({ width, height });
    await centred(page, "product4");

    await card(page, "product4").locator("[data-act=useGame]").click();
    await expect(page.locator("[data-picker]")).toBeHidden();
    await context.close();
  });
}

test("a host swipes to a game on a phone and gets the game swiped to", async ({ browser }) => {
  const { page, context } = await phone(browser, 390, 664);
  await page.locator("[data-act=host]").click();
  await page.locator("[data-act=changeGame]").click();
  await centred(page, "sprint");
  await expect(page.locator(".pick-arrow:visible")).toHaveCount(0);
  await flick(page, -200);
  await centred(page, "race");
  await card(page, "race").locator("[data-act=useGame]").click();
  await expect(page.locator(".pick-confirmed h2")).toHaveText("Race to 10");
  await context.close();
});

test("a laptop keeps one game card, its arrows and their wrap", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.goto("/");
  await toCards(page, "en");
  await expect(page.locator("[data-deck]")).toHaveCount(0);
  await expect(page.locator(".pick-card")).toHaveCount(1);
  await page.getByRole("button", { name: "Previous game" }).click();
  await expect(page.locator(".pick-card h2")).toHaveText("Zoo Escape");
  await page.getByRole("button", { name: "Next game" }).click();
  await expect(page.locator(".pick-card h2")).toHaveText("Sprint");
  await context.close();
});
