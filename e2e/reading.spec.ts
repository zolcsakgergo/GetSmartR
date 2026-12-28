// The asks these journeys serve, from a walk through the whole app: the live board reads well on a projector, drops
// children who left and promises no award it never gives; children see something before the start instead of a blank
// page; Conquest's owners are visible on a laptop; and the keyboard position, Escape and high contrast work.
import { type Browser, expect, type Page, test } from "@playwright/test";
import { hostGame } from "./support/picker.ts";
import { open, type Screen } from "./support/screens.ts";

async function arena(browser: Browser, width = 1366, height = 768) {
  const host = await open(browser, { width, height, clipboard: true });
  await host.page.locator("[data-act=host]").click();
  await host.page.locator("[data-act=copy]").click();
  const link = await host.page.evaluate(() => navigator.clipboard.readText());
  return { host, link };
}

async function knock(browser: Browser, link: string): Promise<Screen> {
  const kid = await open(browser, { path: link });
  await kid.page.locator("[data-act=knock]").click();
  return kid;
}

async function room(browser: Browser, size: number, width?: number, height?: number) {
  const { host, link } = await arena(browser, width, height);
  const kids: Screen[] = [];
  for (let i = 0; i < size; i++) kids.push(await knock(browser, link));
  await expect(host.page.locator(".knocks li")).toHaveCount(size);
  await host.page.locator("[data-act=admitAll]").click();
  await expect(host.page.locator(".crowd li")).toHaveCount(size);
  const close = async () => {
    for (const s of [host, ...kids]) await s.context.close();
  };
  return { host: host.page, kids, close };
}

async function start(host: Page, game: string) {
  await hostGame(host, game);
  await host.locator('[data-act=mode][data-v="own-level"]').click();
  await host.locator("[data-act=start]").click();
}

const AWARDS_PROMISE = "Awards appear as players answer.";

test("the live board on a projector is large, shows the whole class on request and drops a child who left", async ({
  browser,
}) => {
  const r = await room(browser, 10, 1920, 1080);
  const gone = await (r.kids[0] as Screen).page.locator(".who .name").innerText();
  await start(r.host, "target");
  const rows = r.host.locator("[data-board] li");
  await expect(rows).toHaveCount(8, { timeout: 15_000 });
  await expect(r.host.getByText(AWARDS_PROMISE)).toHaveCount(0);
  const size = await rows
    .first()
    .locator(".name")
    .evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
  // A 40th of the screen's height, readable from the back of a classroom.
  expect(size).toBeGreaterThanOrEqual(1080 / 40);

  await r.host.locator("[data-act=showall]").click();
  await expect(rows).toHaveCount(10);
  // In columns, so the class does not run off the bottom of the screen.
  await expect(rows.last()).toBeInViewport();

  await (r.kids[0] as Screen).context.close();
  await expect(rows).toHaveCount(9);
  await expect(r.host.locator("[data-board]").getByText(gone, { exact: true })).toHaveCount(0);
  await expect(r.host.getByText("1 away")).toBeVisible();
  await r.close();
});

test("a game that gives awards still says they are coming", async ({ browser }) => {
  const r = await room(browser, 1);
  await start(r.host, "sprint");
  await expect(r.host.getByText(AWARDS_PROMISE)).toBeVisible({ timeout: 15_000 });
  await r.close();
});

for (const game of ["balance", "pyramid", "product4", "target"]) {
  test(`${game}: a child sees the count-in before the start`, async ({ browser }) => {
    const r = await room(browser, 2);
    await start(r.host, game);
    const kid = (r.kids[0] as Screen).page;
    await expect(kid.getByRole("heading", { name: "Get ready!" })).toBeVisible();
    await expect(kid.locator(".count")).toBeVisible();
    await expect(kid.locator(".count")).toHaveCount(0, { timeout: 15_000 });
    await expect(kid.locator("[data-play]")).not.toBeEmpty();
    await r.close();
  });
}

test("a sea game's class screen counts in, and hands the keyboard to its cross and back", async ({
  browser,
}) => {
  const r = await room(browser, 1);
  await start(r.host, "nap");
  await expect(r.host.locator(".sea-class .count")).toHaveText(/^[123]$/);
  await expect(r.host.locator(".sea-class .shut")).toBeFocused();
  await expect(r.host.locator(".sea-class .count")).toBeHidden({ timeout: 10_000 });
  await r.host.keyboard.press("Enter");
  await expect(r.host.locator("[data-act=classfull]")).toBeFocused();
  await r.close();
});

test("Conquest's owners are visible on a laptop", async ({ browser }) => {
  const r = await room(browser, 2);
  await start(r.host, "conquest");
  const owner = r.host.locator(".hex.owned .sticker").first();
  await expect(owner).toBeVisible({ timeout: 15_000 });
  // Half of the smallest field a laptop draws.
  expect((await owner.boundingBox())?.width).toBeGreaterThanOrEqual(30);
  await r.close();
});

test("the keyboard keeps its place when the screen redraws", async ({ browser }) => {
  const { host, link } = await arena(browser);
  const lets = host.page.locator("[data-act=admit]");
  const kids: Screen[] = [];
  for (let i = 0; i < 2; i++) {
    kids.push(await knock(browser, link));
    await expect(lets).toHaveCount(i + 1);
  }
  await lets.first().focus();
  await host.page.keyboard.press("Enter");
  await expect(lets).toHaveCount(1);
  await expect(lets).toBeFocused();

  const first = (kids[0] as Screen).page;
  await first.locator("[data-act=leave]").focus();
  // The teacher lets the second child in, which redraws the first child's page under its focused button.
  await host.page.keyboard.press("Enter");
  await expect(first.locator(".crowd li")).toHaveCount(2);
  await expect(first.locator("[data-act=leave]")).toBeFocused();
  // Nobody is left to let in, so the place moves on to the next control rather than to the top of the page.
  await expect(host.page.locator("[data-act=lock]")).toBeFocused();
  for (const s of [host, ...kids]) await s.context.close();
});

test("Escape closes the game list the moment it opens", async ({ browser }) => {
  const { host } = await arena(browser);
  await host.page.locator("[data-act=changeGame]").click();
  await expect(host.page.locator("[data-pick]")).toBeFocused();
  await host.page.keyboard.press("Escape");
  await expect(host.page.locator("[data-picker]")).toHaveCount(0);
  await expect(host.page.locator("[data-act=changeGame]")).toBeFocused();
  await host.context.close();
});

test("high contrast still shows which language is on", async ({ browser }) => {
  const context = await browser.newContext({ forcedColors: "active" });
  const page = await context.newPage();
  await page.goto("/");
  const fill = (lang: string) =>
    page
      .locator(`.top [data-lang="${lang}"]`)
      .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await fill("en")).not.toBe(await fill("hu"));
  await context.close();
});
