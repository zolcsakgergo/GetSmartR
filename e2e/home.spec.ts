// The ask these journeys serve: GetSmartR opens on its game cards, as in the approved preview. A phone has a class
// code strip, a greeting with All, four kind tabs, the deck and then the rest; a laptop keeps one card and its arrows.
// The warm-up follows the first choice, results offer the next game, and a finished game earns a star in this tab.
import { type Browser, expect, type Page, test } from "@playwright/test";
import { WARMUP_QUESTIONS } from "../packages/core/src/index.ts";
import { choose, playGame, toHome } from "./support/picker.ts";
import { answer, open } from "./support/screens.ts";

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const pressed = (page: Page) => page.locator(".kinds [aria-pressed=true]");
const playOn = (page: Page, game: string) =>
  page.locator(`[data-game="${game}"] [data-act=useGame]`);

async function phone(browser: Browser, width: number, height: number, lang: "en" | "hu") {
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await page.goto("/");
  await page.waitForSelector(".home");
  await page.locator(`[data-lang="${lang}"]`).click();
  return { context, page };
}

for (const lang of ["en", "hu"] as const) {
  test(`the first screen is the game cards at 390 x 664 and fits 360 px in ${lang}`, async ({
    browser,
  }) => {
    const { page, context } = await phone(browser, 390, 664, lang);
    await expect(playOn(page, "sprint")).toBeInViewport({ ratio: 1 });
    // Top to bottom, in the approved order.
    const order = [
      ".top",
      ".home .joinbar",
      ".greet",
      ".kinds",
      "[data-deck]",
      "[data-me]",
      "[data-act=host]",
      "[data-act=help]",
      "[data-act=forget]",
    ];
    const tops = await Promise.all(
      order.map(async (s) => (await page.locator(s).boundingBox())?.y ?? -1),
    );
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    await page.setViewportSize({ width: 360, height: 640 });
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await page.locator("[data-act=games]").click();
    expect(
      await page.locator(".games").evaluate((e) => e.scrollWidth - e.clientWidth),
    ).toBeLessThanOrEqual(0);
    await context.close();
  });
}

test("the four tabs jump the deck and follow it, and All opens a sheet of every game", async ({
  browser,
}) => {
  const { page, context } = await phone(browser, 390, 664, "en");
  await expect(page.locator(".kinds button")).toHaveText([
    "Quick",
    "Adventure",
    "Versus",
    "Puzzle",
  ]);
  await expect(pressed(page)).toHaveText("Quick");
  for (const [tab, game, total] of [
    ["Versus", "conquest", 4],
    ["Puzzle", "pinit", 5],
    ["Adventure", "zoo", 5],
  ] as const) {
    await page.locator(".kinds button", { hasText: tab }).click();
    await expect(pressed(page)).toHaveText(tab);
    await expect(playOn(page, game)).toBeInViewport({ ratio: 1 });
    await expect(page.locator(`[data-game="${game}"] .pick-count`)).toHaveText(
      `${tab} · 1 of ${total}`,
    );
  }
  // Swiping past the last Adventure card moves the pressed tab on.
  await page
    .locator("[data-deck]")
    .evaluate((d) =>
      d
        .querySelector("[data-game=conquest]")
        ?.scrollIntoView({ inline: "center", block: "nearest" }),
    );
  await expect(pressed(page)).toHaveText("Versus");

  await page.locator("[data-act=games]").click();
  await expect(page.locator(".games h3")).toHaveText(["Quick", "Adventure", "Versus", "Puzzle"]);
  await expect(page.locator(".games .tiles button")).toHaveCount(20);
  await page.keyboard.press("Escape");
  await expect(page.locator(".games")).toBeHidden();
  await choose(page, "balance");
  await expect(page.locator(".games")).toBeHidden();
  await expect(playOn(page, "balance")).toBeInViewport({ ratio: 1 });
  await expect(pressed(page)).toHaveText("Puzzle");
  await expect(page.getByRole("status")).toHaveText("Balance Scales, Puzzle · 2 of 5");
  await context.close();
});

test("the warm-up comes after the first choice and then opens that game", async ({ browser }) => {
  const kid = await open(browser, { width: 390 });
  const { page } = kid;
  await playGame(page, "race");
  await page.locator("[data-act=warmup]").click();
  for (let i = 0; i < WARMUP_QUESTIONS; i++) {
    await page.waitForSelector(".eq");
    await answer(page);
  }
  await expect(page.locator('.play[data-game="race"]')).toBeVisible();
  await kid.context.close();
});

test("a finished game earns a star, its results open the next game, and Forget me takes the stars", async ({
  browser,
}) => {
  const kid = await open(browser, { width: 390, clock: true });
  const { page } = kid;
  await toHome(page);
  await expect(page.locator("[data-me]")).toContainText("0 of 20 stamps");

  // A table game left before its end earns nothing.
  await playGame(page, "fortune");
  await page.locator("[data-act=stopTable]").click();
  await expect(page.locator(".result")).toBeVisible();
  await expect(page.locator(".stamps")).toHaveCount(0);
  await page.locator("[data-act=home]").click();
  await expect(page.locator("[data-game=fortune] [data-act=useGame]")).toBeInViewport();

  // Three wrong answers end Survival.
  await playGame(page, "survival");
  for (let i = 0; i < 3; i++) {
    await page.waitForSelector(".eq");
    await answer(page, false);
  }
  await expect(page.locator(".stamps")).toHaveText("1 of 20 stamps");
  // The next card of the phone's deck, with its drawing.
  const next = page.locator("[data-next]");
  await expect(next).toContainText("Maths Bingo");
  await expect(next.locator("svg").first()).toBeVisible();
  await next.click();
  // Bingo, a game with a screen of its own, ends when its three minutes are up.
  await page.locator("[data-act=bingo-go]").click();
  await page.clock.fastForward(181_000);
  await expect(page.locator(".stamps")).toHaveText("2 of 20 stamps");

  await page.locator("[data-top=home]").click();
  await expect(page.locator("[data-me]")).toContainText("2 of 20 stamps");
  await expect(page.locator(".pick-card .stamp.on")).toHaveCount(2);
  await expect(page.locator("[data-game=survival] .stamp.on")).toBeAttached();
  await page.locator("[data-act=games]").click();
  await expect(page.locator(".games .stamp:visible")).toHaveCount(2);
  await page.keyboard.press("Escape");

  await page.locator("[data-act=forget]").click();
  await page.locator("[data-act=forgetYes]").click();
  await expect(page.locator("[data-me]")).toContainText("0 of 20 stamps");
  await expect(page.locator(".stamp.on")).toHaveCount(0);
  await expect(pressed(page)).toHaveText("Quick");
  await kid.context.close();
});

test("Shark Nap sits with the green Adventure games and a finished dive earns its star", async ({
  browser,
}) => {
  const kid = await open(browser, { width: 390, clock: true });
  const { page } = kid;
  await toHome(page);
  await choose(page, "nap");
  const card = page.locator(".pick-card[data-game=nap]");
  await expect(card.locator(".pick-count")).toHaveText("Adventure · 2 of 5");
  await expect(card).toHaveCSS("background-color", "rgb(127, 227, 189)");
  await playGame(page, "nap");
  await page.locator(".sea-over [data-act=start]").click();
  // The count-in and the three-minute dive.
  await page.clock.fastForward(190_000);
  await expect(page.locator(".sea-over .stamps")).toHaveText("1 of 20 stamps");
  await expect(page.locator(".sea-over [data-next]")).toContainText("Archipelago");
  await page.locator(".sea-over [data-next]").click();
  await expect(page.locator(".sea-over")).toHaveCount(0);
  await kid.context.close();
});

test("a laptop sets the coloured card beside the name, joining and hosting, and the host sees its picture", async ({
  browser,
}) => {
  const kid = await open(browser, { width: 1280, height: 800 });
  const { page } = kid;
  await expect(page.locator(".kinds, .games")).toHaveCount(0);
  const card = await page.locator(".pick-card").boundingBox();
  const side = [];
  for (const s of ["[data-me]", ".joinbar", "[data-act=host]", "[data-act=help]"])
    side.push((await page.locator(s).boundingBox()) as { x: number; y: number });
  for (const b of side) expect(b.x).toBeGreaterThan((card?.x ?? 0) + (card?.width ?? 0));
  expect(side.map((b) => b.y)).toEqual(side.map((b) => b.y).sort((a, b) => a - b));
  // Sprint is a Quick game, and Quick's colour is the preview's blue.
  await expect(page.locator(".pick-card")).toHaveCSS("background-color", "rgb(143, 224, 242)");

  await page.locator("[data-act=host]").click();
  await page.locator("[data-act=changeGame]").click();
  await playGame(page, "tug");
  await expect(page.locator(".pick-confirmed h2")).toHaveText("Tug of War");
  await expect(page.locator(".pick-confirmed .pick-art svg")).toBeVisible();
  await kid.context.close();
});

test("with reduced motion the cards neither lean nor glide", async ({ browser }) => {
  const { page, context } = await phone(browser, 390, 664, "en");
  const motion = () =>
    page.evaluate(() => [
      getComputedStyle(document.querySelector("[data-deck] .pick-card") as Element).animationName,
      getComputedStyle(document.querySelector("[data-deck]") as Element).scrollBehavior,
    ]);
  expect(await motion()).toEqual(["tilt", "smooth"]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await motion()).toEqual(["none", "auto"]);
  await context.close();
});
