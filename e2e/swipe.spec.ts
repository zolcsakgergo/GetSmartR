// The ask these journeys serve: on a phone the game cards swipe under a finger and the small arrows, which made a
// child zoom by tapping twice, are gone; a laptop keeps its one card and arrows.
import { setTimeout } from "node:timers/promises";
import { type Browser, expect, type Page, test, webkit } from "@playwright/test";
import { choose, toHome } from "./support/picker.ts";

async function phone(browser: Browser, width: number, height: number, baseURL?: string) {
  const context = await browser.newContext({
    ...(baseURL ? { baseURL } : {}),
    viewport: { width, height },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await page.goto("/");
  await page.waitForSelector(".home");
  return { context, page };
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
  // The host's deck has the list; Home's has tabs, and the card's kind is the one pressed.
  const list = page.locator("[data-pick]");
  if ((await list.count()) > 0) await expect(list).toHaveValue(game);
  else {
    const kind = /\bk-\w+/.exec(
      (await card(page, game).getAttribute("class")) ?? "",
    )?.[0] as string;
    await expect(page.locator(".kinds [aria-pressed=true]")).toHaveClass(new RegExp(kind));
  }
}

/** Tab skips scrolling to a button already partly on screen, so a tilted neighbour's Play must show nothing. */
async function outOfSight(page: Page, game: string): Promise<void> {
  const width = page.viewportSize()?.width ?? 0;
  await expect(card(page, game)).not.toHaveCSS("rotate", /^(none|0deg)$/);
  const box = await card(page, game).locator("[data-act=useGame]").boundingBox();
  expect(box && (box.x >= width || box.x + box.width <= 0)).toBe(true);
}

/**
 * A finger dragged across the cards and let go; a negative distance moves on to the next card. The touches leave at the
 * finger's own pace, as from a 120 Hz screen: waiting for the page to answer each one holds the finger down for
 * longer than the flick and mostly hides a deck that skips cards. The browser reads the finger's speed from the
 * timestamps, so it is the same on a busy machine. These are touch events because Chromium's synthesized scroll gesture
 * moves nothing on headless Linux.
 */
async function flick(page: Page, distance: number, ms = 150): Promise<void> {
  await page.locator("[data-deck]").evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = await page.locator("[data-deck]").boundingBox();
  const x = (page.viewportSize()?.width ?? 0) / 2 - distance / 2;
  const y = (box?.y ?? 0) + (box?.height ?? 0) / 2;
  const cdp = await page.context().newCDPSession(page);
  const start = Date.now();
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", part: number) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      timestamp: (start + part * ms) / 1000,
      touchPoints: type === "touchEnd" ? [] : [{ x: x + distance * part, y }],
    });
  const steps = Math.round(ms / 8);
  const sent = [touch("touchStart", 0)];
  for (let i = 1; i <= steps; i++) {
    await setTimeout(Math.max(0, start + (i / steps) * ms - Date.now()));
    sent.push(touch("touchMove", i / steps));
  }
  sent.push(touch("touchEnd", 1));
  await Promise.all(sent);
  await cdp.detach();
}

for (const [lang, width, height] of [
  ["en", 390, 664],
  ["hu", 360, 640],
] as const) {
  test(`a child swipes the game cards at ${width} by ${height} in ${lang}`, async ({ browser }) => {
    const { page, context } = await phone(browser, width, height);
    await toHome(page, lang);
    await centred(page, "sprint");
    await expect(page.locator(".pick-arrow:visible")).toHaveCount(0);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).touchAction)).toBe(
      "manipulation",
    );
    const next = await card(page, "race").boundingBox();
    expect(next?.x).toBeLessThan(width);
    await outOfSight(page, "race");

    // Swiping stops at the first card.
    await flick(page, 200);
    await centred(page, "sprint");
    // A hard flick still moves a single card, though the browser alone would carry one this quick and wide over two.
    for (const game of ["race", "survival", "bingo"]) {
      await flick(page, -240, 60);
      await centred(page, game);
    }
    await outOfSight(page, "survival");
    await expect(page.getByRole("status")).toContainText(
      lang === "en" ? "Maths Bingo, Quick · 4 of 6" : "Matek Bingó, Gyors · 4 / 6",
    );
    await choose(page, "race");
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

    // The sheet reaches any card, and the last one is where swiping stops.
    await choose(page, "reef");
    await centred(page, "reef");
    await flick(page, -200);
    await centred(page, "reef");

    // Keys: Tab walks on to the next card's Play and the arrow keys move from there. Two quick Tabs reach the second card
    // over, also straight after a finger that moved nothing.
    await choose(page, "sprint");
    await flick(page, 200);
    await card(page, "sprint").locator("[data-act=useGame]").focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await centred(page, "survival");
    await choose(page, "sprint");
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
    await choose(page, "product4");
    await centred(page, "product4");
    await page.setViewportSize({ width: height, height: width });
    await expect(page.locator("[data-deck]")).toHaveCount(0);
    await expect(page.locator(".pick-card")).toHaveAttribute("data-game", "product4");
    await page.setViewportSize({ width, height });
    // The wide card is centred too until the redraw, so the deck is awaited first.
    await expect(page.locator("[data-deck]")).toHaveCount(1);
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

// The knock ask: a child arriving while the teacher swipes must not send the cards back, and must still show after.
test("a knock during a host's swipe waits for the cards to rest", async ({ browser }) => {
  const { page, context } = await phone(browser, 390, 664);
  await page.locator("[data-act=host]").click();
  const code = (await page.locator(".bigcode").getAttribute("aria-label"))
    ?.split(": ")[1]
    ?.replaceAll(" ", "") as string;
  await page.locator("[data-act=changeGame]").click();
  await centred(page, "sprint");
  const kid = await phone(browser, 390, 664);
  await kid.page.locator("[data-act=join]").click();
  await kid.page.locator("[data-code]").fill(code);

  // The finger stops short of halfway, so the chosen game is still the first one when the knock arrives.
  await page.locator("[data-deck]").evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = await page.locator("[data-deck]").boundingBox();
  const y = (box?.y ?? 0) + (box?.height ?? 0) / 2;
  const cdp = await context.newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x?: number) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x ? [{ x, y }] : [] });
  await touch("touchStart", 300);
  for (let x = 290; x >= 220; x -= 10) await touch("touchMove", x);
  await kid.page.locator("[data-act=knock]").click();
  // Nothing on the screen may change yet, so the arrival is read from what the host's tab saved.
  await page.waitForFunction(() =>
    Object.values(sessionStorage).some((v) => v.includes('"admitted":false')),
  );
  await expect(page.locator("[data-act=admit]")).toHaveCount(0);
  for (let x = 210; x >= 80; x -= 10) await touch("touchMove", x);
  await touch("touchEnd");

  await expect(page.locator("[data-act=admit]")).toHaveCount(1, { timeout: 2000 });
  await centred(page, "race");
  await kid.context.close();
  await context.close();
});

// The bug as reported, on the iPhone's engine: the deck jumped back because a finger's landing took cards off the stop
// list. Playwright's WebKit cannot scroll by touch, so this holds the list whole, which is what the jump needed.
test("a finger on the cards leaves every card a stop in WebKit", async ({ baseURL }) => {
  const safari = await webkit.launch();
  const { page } = await phone(safari, 390, 664, baseURL);
  await page.locator("[data-deck]").evaluate((deck) => {
    deck.addEventListener("touchstart", () => {
      const stops = [...deck.children].filter(
        (c) => getComputedStyle(c).scrollSnapAlign !== "none",
      );
      deck.setAttribute("data-held", `${stops.length} of ${deck.children.length}`);
    });
  });
  const art = await card(page, "sprint").locator(".pick-art").boundingBox();
  await page.touchscreen.tap(195, (art?.y ?? 0) + (art?.height ?? 0) / 2);
  await expect(page.locator("[data-deck]")).toHaveAttribute("data-held", "20 of 20");
  await safari.close();
});

// The Mac ask: a slow trackpad drag in a narrow Safari window must not snap back, and the cards still lean. Playwright
// cannot send a trackpad's drag, so this holds what the fault needed: a scroll that drives a card's transform or opacity.
test("the leaning cards leave transform and opacity alone in WebKit", async ({ baseURL }) => {
  const safari = await webkit.launch();
  const { page } = await phone(safari, 390, 664, baseURL);
  await expect.poll(() => card(page, "race").evaluate((el) => el.getAnimations().length)).toBe(1);
  const driven = await card(page, "race").evaluate((el) =>
    el
      .getAnimations()
      .flatMap((a) => (a.effect as KeyframeEffect).getKeyframes())
      .flatMap((frame) => Object.keys(frame))
      .filter((property) => property === "transform" || property === "opacity"),
  );
  expect(driven).toEqual([]);
  await expect(card(page, "race")).not.toHaveCSS("rotate", /^(none|0deg)$/);
  await safari.close();
});

test("a laptop keeps one game card, its arrows and their wrap", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.goto("/");
  await toHome(page);
  await expect(page.locator("[data-deck]")).toHaveCount(0);
  await expect(page.locator(".pick-card")).toHaveCount(1);
  await page.getByRole("button", { name: "Previous game" }).click();
  await expect(page.locator(".pick-card h2")).toHaveText("Zoo Escape");
  await page.getByRole("button", { name: "Next game" }).click();
  await expect(page.locator(".pick-card h2")).toHaveText("Sprint");
  await context.close();
});
