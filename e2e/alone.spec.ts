// Source: the findings of the whole-app test on playing alone: Forget me wiped every stamp in one press and could
// leave a class in an arena its teacher could not reopen; the chosen game and the warm-up's place were lost; a game
// finished alone said to wait for others; and Archipelago's die filled the screen.
import { expect, type Page, test } from "@playwright/test";
import { playGame, toHome } from "./support/picker.ts";
import { answer, open } from "./support/screens.ts";

const card = (page: Page) => page.locator("[data-pick]");
const stampLine = (page: Page) => page.locator("[data-me] small").last();

test("Forget me asks first: Cancel keeps the stamps and only the second press wipes them", async ({
  browser,
}) => {
  const { context, page } = await open(browser, { width: 1280, height: 800, clock: true });
  await toHome(page);
  await playGame(page, "bingo");
  await page.locator("[data-act=bingo-go]").click();
  await page.clock.fastForward(181_000);
  await page.locator("[data-top=home]").click();
  await expect(stampLine(page)).toHaveText("1 of 20 stamps");

  await page.locator("[data-act=forget]").click();
  await expect(stampLine(page)).toHaveText("1 of 20 stamps");
  // Announced sentences are repeated in the status line 30 ms later, so only the page itself is searched.
  await expect(
    page.locator("#view").getByText("Forget your name, stamps and progress?"),
  ).toBeVisible();
  const cancel = page.locator("[data-act=forgetNo]");
  await expect(cancel).toBeFocused();
  await cancel.click();
  await expect(stampLine(page)).toHaveText("1 of 20 stamps");
  await expect(page.locator("[data-act=forget]")).toBeFocused();

  await page.locator("[data-act=forget]").click();
  await page.locator("[data-act=forgetYes]").click();
  await expect(stampLine(page)).toHaveText("0 of 20 stamps");
  await context.close();
});

test("Forget me with an arena open says so and closes it, so nobody is left waiting inside", async ({
  browser,
}) => {
  const teacher = await open(browser, { width: 1280, height: 800 });
  await teacher.page.locator("[data-act=host]").click();
  const label = await teacher.page.locator(".bigcode").getAttribute("aria-label");
  const code = (label?.split(": ")[1] ?? "").replace(/ /g, "");
  const kid = await open(browser);
  await kid.page.locator("[data-act=join]").click();
  await kid.page.locator("[data-code]").fill(code);
  await kid.page.locator("[data-act=knock]").click();
  await teacher.page.locator("[data-act=admitAll]").click();
  await expect(kid.page.locator("#view").getByText("You are in!")).toBeVisible();

  await teacher.page.locator("[data-top=home]").click();
  await teacher.page.locator("[data-act=forget]").click();
  await expect(teacher.page.locator("#view").getByText("Your arena is still open.")).toBeVisible();
  await teacher.page.locator("[data-act=forgetYes]").click();
  await expect(kid.page.getByText("The host closed the arena.")).toBeVisible();
  await expect(teacher.page.locator("[data-act=forget]")).toBeVisible();
  expect(await teacher.page.evaluate(() => sessionStorage.getItem("gsr:v1:hostSnapshot"))).toBe(
    null,
  );
  await teacher.context.close();
  await kid.context.close();
});

test("the chosen game survives How to play and Back, and the warm-up resumes its count", async ({
  browser,
}) => {
  const { context, page } = await open(browser, { width: 1280, height: 800 });
  await card(page).selectOption("tug");
  await page.locator("[data-act=help]").click();
  await page.locator("[data-act=back]").first().click();
  await expect(card(page)).toHaveValue("tug");

  await page.locator('[data-game="tug"] [data-act=useGame]').click();
  await page.locator("[data-act=home]").click();
  await expect(card(page)).toHaveValue("tug");

  await page.locator('[data-game="tug"] [data-act=useGame]').click();
  await page.locator("[data-act=warmup]").click();
  for (let i = 0; i < 4; i++) await answer(page, true);
  await expect(page.locator(".kind")).toContainText("Question 5 of 8");
  await page.locator("[data-top=home]").click();
  await expect(card(page)).toHaveValue("tug");
  await page.locator('[data-game="tug"] [data-act=useGame]').click();
  await page.locator("[data-act=warmup]").click();
  await expect(page.locator(".kind")).toContainText("Question 5 of 8");
  await context.close();
});

test("Maths Fortune finished alone offers its results without waiting for anyone", async ({
  browser,
}) => {
  const { context, page } = await open(browser, { width: 1280, height: 800 });
  await toHome(page);
  await playGame(page, "fortune");
  const done = page.getByRole("heading", { name: "All 10 rounds played." });
  const low = page.locator('[data-risk="low"]');
  const tile = page.locator(".tiles button").first();
  const one = page.locator('[data-key="1"]');
  for (let i = 0; i < 40; i++) {
    await expect(done.or(low).or(tile).or(one)).toBeVisible();
    if (await done.isVisible()) break;
    if (await low.isVisible()) await low.click();
    else if (await tile.isVisible()) await tile.click();
    else {
      await one.click();
      await page.locator("[data-act=submit]").click();
    }
  }
  await expect(done).toBeVisible();
  await expect(page.locator(".play")).not.toContainText("Waiting");
  await expect(page.locator("[data-act=stopTable]")).toHaveText("See results");
  await context.close();
});

test("Archipelago's first turn shows Roll the die without scrolling", async ({ browser }) => {
  const { context, page } = await open(browser, { width: 1366, height: 768 });
  await toHome(page);
  await playGame(page, "archipelago");
  const roll = page.locator("[data-act='g:roll']");
  await expect(roll).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 390, height: 664 });
  await expect(roll).toBeInViewport({ ratio: 1 });
  await context.close();
});

// Source: the ask to free page room with nothing on screen changing. Some screens' style lists name the page's own
// sheet; linked a second time, its rules would come after a later screen's and win over them.
test("playing alone links no stylesheet a second time", async ({ browser }) => {
  const { context, page } = await open(browser, { width: 1280, height: 800 });
  await toHome(page);
  await playGame(page, "fortune");
  await expect(page.getByRole("heading", { name: "How much do you risk?" })).toBeVisible();
  const links = await page
    .locator('link[rel="stylesheet"]')
    .evaluateAll((all) => all.map((el) => el.getAttribute("href")));
  expect(links).toEqual([...new Set(links)]);
  await context.close();
});
