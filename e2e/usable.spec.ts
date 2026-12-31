import { type Browser, expect, type Page, test, webkit } from "@playwright/test";
import { choose, hostGame, playGame, toHome } from "./support/picker.ts";
import { answer, open } from "./support/screens.ts";

// Source: the findings the teacher asked to have fixed: a game played alone shows a way out without scrolling,
// changing language in a game keeps what is half typed and rewrites its hint, a phone held sideways shows Play and
// Join and opens each screen at its top, and How to play works with the browser's Back and a reload.

const GAMES = [
  "sprint",
  "race",
  "survival",
  "fortune",
  "archipelago",
  "detectives",
  "conquest",
  "tricks",
  "tug",
  "bingo",
  "pinit",
  "balance",
  "pyramid",
  "product4",
  "target",
  "nap",
  "gulp",
  "reef",
  "juggle",
  "zoo",
];
/** What a game's own first screen asks for before it is under way. */
const START: Record<string, string> = {
  bingo: "[data-act=bingo-go]",
  balance: "[data-act=go]",
  product4: "[data-act=p4go][data-v='0']",
  detectives: "[data-act=startTable]",
  nap: "[data-act=start]",
  gulp: "[data-act=start]",
  reef: "[data-act=start]",
  juggle: "[data-act=start]",
  zoo: "[data-act=start]",
};
/** Games that take the whole page once under way, and the button that gives it back. */
const COVERS: Record<string, string> = {
  balance: ".sea-shrink",
  tug: ".sea-shrink",
  nap: ".sea-shrink",
  gulp: ".sea-shrink",
  reef: ".sea-shrink",
  juggle: ".sea-shrink",
  zoo: ".zoo-shrink",
};
const SIDEWAYS = { width: 750, height: 342 };

const atTop = (page: Page) => expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
const toLang = (page: Page, lang: "en" | "hu") => page.locator(`[data-lang="${lang}"]`).click();
const inView = (page: Page, selector: string) =>
  expect(page.locator(selector)).toBeInViewport({ ratio: 1 });

test("every game played alone shows a way out without scrolling", async ({ browser }) => {
  test.setTimeout(150_000);
  const { page, context } = await open(browser, { width: 390, height: 664 });
  await toHome(page);
  // A running round asks before it is left.
  page.on("dialog", (d) => d.accept());
  const leave = '[data-top="leave"]';
  for (const game of GAMES) {
    await test.step(game, async () => {
      await playGame(page, game);
      await inView(page, leave);
      const start = START[game];
      if (start) await page.locator(start).click();
      const cover = COVERS[game];
      // A covering game is left in two presses: its own ✕, then the header's Back.
      if (cover) await page.locator(cover).click();
      await inView(page, leave);
      await page.locator(leave).click();
      await expect(page.locator(".home")).toBeVisible();
      await expect(page.locator(leave)).toHaveCount(0);
    });
  }
  await context.close();
});

test("changing language in a game keeps a half-typed answer and rewrites what the game says", async ({
  browser,
}) => {
  const { page, context } = await open(browser, { width: 390, height: 844 });
  await toHome(page);
  page.on("dialog", (d) => d.accept());

  await playGame(page, "sprint");
  await page.waitForSelector(".eq");
  await answer(page, false);
  await expect(page.locator(".fb")).toContainText("Not quite");
  await toLang(page, "hu");
  await expect(page.locator(".fb")).not.toContainText("Not quite");
  await expect(page.locator(".fb")).not.toBeEmpty();
  await toLang(page, "en");
  // Comparisons have no keypad; answer them until a number is asked for.
  while ((await page.locator("[data-key]").count()) === 0) await answer(page);
  await page.locator('[data-key="7"]').click();
  await toLang(page, "hu");
  await expect(page.locator("[data-bind=typed]")).toHaveText("7");
  await toLang(page, "en");
  await page.locator('[data-top="leave"]').click();

  await playGame(page, "balance");
  await page.locator("[data-act=go]").click();
  await page.locator('[data-key="4"]').click();
  await page.locator(".sea-shrink").click();
  await toLang(page, "hu");
  await expect(page.locator("[data-bind=typed]")).toHaveText("4");
  await toLang(page, "en");
  await page.locator('[data-top="leave"]').click();

  await playGame(page, "pyramid");
  await page.locator(".brick input").first().fill("12");
  await toLang(page, "hu");
  await expect(page.locator(".brick input").first()).toHaveValue("12");
  await toLang(page, "en");
  await page.locator('[data-top="leave"]').click();

  await playGame(page, "target");
  await page.locator("[data-act=tile]").first().click();
  const built = (await page.locator("[data-fid=expr]").textContent()) as string;
  await toLang(page, "hu");
  await expect(page.locator("[data-fid=expr]")).toHaveText(built);
  await toLang(page, "en");
  await page.locator('[data-top="leave"]').click();

  for (const [game, english, hungarian] of [
    ["nap", "Answer to sneak out", "Felelj, és ossonj"],
    ["reef", "Answer to earn", "Felelj, és tiéd"],
    ["juggle", "Answer the lowest ball", "Először a legalsó"],
  ] as const) {
    await playGame(page, game);
    await page.locator("[data-act=start]").click();
    await expect(page.locator(".sea-hint")).toContainText(english);
    await page.locator('.sea-pad [data-key="1"]').click();
    await page.locator(".sea-shrink").click();
    await toLang(page, "hu");
    await expect(page.locator(".sea-hint")).toContainText(hungarian);
    await expect(page.locator(".sea-ask output")).toHaveText("1");
    await toLang(page, "en");
    await page.locator('[data-top="leave"]').click();
  }
  await context.close();
});

/** A teacher and a child who has knocked, the child on a phone of the given size. */
async function arena(browser: Browser, size: { width: number; height: number }) {
  const host = await open(browser, { width: 1280, clipboard: true });
  await host.page.locator("[data-act=host]").click();
  await host.page.locator("[data-act=copy]").click();
  const link = await host.page.evaluate(() => navigator.clipboard.readText());
  const kid = await open(browser, { ...size, path: link });
  const close = async () => {
    await host.context.close();
    await kid.context.close();
  };
  return { host: host.page, kid: kid.page, close };
}

test("a child's half-typed answer in an arena round survives a language change", async ({
  browser,
}) => {
  const room = await arena(browser, { width: 390, height: 844 });
  await room.kid.locator("[data-act=knock]").click();
  await room.host.locator("[data-act=admitAll]").click();
  await hostGame(room.host, "balance");
  await room.host.locator("[data-v=same-questions]").click();
  await room.host.locator("[data-act=start]").click();
  await room.kid.locator('[data-key="4"]').click();
  await room.kid.locator(".sea-shrink").click();
  await toLang(room.kid, "hu");
  await expect(room.kid.locator(".sea-hint")).toContainText("Írj egy számot");
  await expect(room.kid.locator("[data-bind=typed]")).toHaveText("4");
  // The board that stayed is still the live one: what it sends is weighed.
  await room.kid.locator("[data-act=submit]").click();
  await expect(room.kid.locator(".sea-hint")).not.toContainText("Írj egy számot");
  await room.close();
});

test("a phone held sideways shows Play and Join, and opens each screen at its top", async ({
  browser,
}) => {
  const home = await open(browser, SIDEWAYS);
  for (const lang of ["en", "hu"] as const) {
    await toLang(home.page, lang);
    await inView(home.page, "[data-act=join]");
    await inView(home.page, '[data-game="sprint"] [data-act=useGame]');
  }
  await toLang(home.page, "en");
  await toHome(home.page);
  await choose(home.page, "balance");
  await home.page.locator('[data-game="balance"] [data-act=useGame]').click();
  // The click scrolls down to a button below the fold, as a child does.
  await home.page.locator("[data-act=go]").click();
  await atTop(home.page);
  await inView(home.page, '[data-top="leave"]');
  await home.context.close();

  const room = await arena(browser, SIDEWAYS);
  await room.kid.locator("[data-act=knock]").click();
  await room.kid.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await room.host.locator("[data-act=admitAll]").click();
  await expect(room.kid.locator(".crowd")).toBeVisible();
  await atTop(room.kid);
  await room.kid.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await hostGame(room.host, "sprint");
  await room.host.locator("[data-v=same-questions]").click();
  await room.host.locator("[data-act=start]").click();
  await expect(room.kid.locator("[data-play]")).toBeVisible();
  await atTop(room.kid);
  // Home offers the way back to a seat this tab still holds; Join and Play stay on screen beside it.
  room.kid.on("dialog", (d) => d.accept());
  await room.kid.locator('[data-top="home"]').click();
  await inView(room.kid, '[data-fid="resume-back"]');
  await inView(room.kid, "[data-act=join]");
  await inView(room.kid, "[data-act=useGame]:visible");
  await room.close();
});

const jump = async (page: Page, section: string) => {
  await page.locator(`[data-fid="to-${section}"]`).click();
  await expect(page.locator(`#h-${section}`)).toBeInViewport();
};

test("How to play is a page of its own: Back leaves it, Forward and a reload return to the section", async ({
  browser,
}) => {
  const { page, context } = await open(browser, { width: 390, height: 664 });
  await toHome(page);
  await page.locator("[data-act=help]").click();
  await jump(page, "maths");
  await page.goBack();
  await expect(page.locator(".home")).toBeVisible();
  await page.goForward();
  await expect(page.locator("#h-maths")).toBeInViewport();
  await jump(page, "race");
  await page.reload();
  await expect(page.locator("#h-race")).toBeInViewport();
  // The guide's own Back takes the same step, so the browser's Back does not bring the guide back.
  await page.locator('[data-fid="back-top"]').click();
  await expect(page.locator(".home")).toBeVisible();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe("");
  await context.close();
});

// WebKit has no scroll anchoring of its own, so only there does turning the phone lose the place.
test("turning a phone keeps the How to play section being read", async ({ baseURL }) => {
  const safari = await webkit.launch();
  const page = await safari.newPage({
    baseURL: baseURL as string,
    viewport: { width: 390, height: 664 },
  });
  await page.goto("/");
  await page.locator("[data-act=help]").click();
  await jump(page, "balance");
  // Turned only once the smooth jump has come to rest.
  await expect
    .poll(() => page.locator("#h-balance").evaluate((h) => h.getBoundingClientRect().top))
    .toBeLessThan(40);
  await page.setViewportSize(SIDEWAYS);
  await expect(page.locator("#h-balance")).toBeInViewport();
  await safari.close();
});
