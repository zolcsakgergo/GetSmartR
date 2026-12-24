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

/** A finger dragged across the cards and let go. A negative distance moves on to the next card. */
async function flick(page: Page, distance: number, speed = 1200): Promise<void> {
  await page.locator("[data-deck]").evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = await page.locator("[data-deck]").boundingBox();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.synthesizeScrollGesture", {
    x: (page.viewportSize()?.width ?? 0) / 2 - distance / 2,
    y: (box?.y ?? 0) + (box?.height ?? 0) / 2,
    xDistance: distance,
    speed,
    // Without momentum a simulated finger could never overshoot, and the one-card limit would go unproved.
    preventFling: false,
    gestureSourceType: "touch",
  });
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
    // One hard flick still moves a single card. It stays under half the screen: past that, Chromium itself now and then
    // carries a very hard flick over two cards, snap stop or not.
    await flick(page, -150, 4000);
    await centred(page, "race");
    await expect(page.getByRole("status")).toContainText(
      lang === "en" ? "Race to 10, 2 of 16" : "Versenyfutás 10-ig, 2 / 16",
    );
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

    // Turning the phone keeps the chosen game, with one card when wide and the deck again upright.
    await page.setViewportSize({ width: height, height: width });
    await expect(page.locator("[data-deck]")).toHaveCount(0);
    await expect(page.locator(".pick-card")).toHaveAttribute("data-game", "race");
    await page.setViewportSize({ width, height });
    await centred(page, "race");

    await card(page, "race").locator("[data-act=useGame]").click();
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
