import { expect, type Page, test } from "@playwright/test";
import { WARMUP_QUESTIONS } from "../packages/core/src/index.ts";
import { playGame } from "./support/picker.ts";
import { answer, open, type Screen, solve } from "./support/screens.ts";

// Zoo Escape alone, from the practice menu: the room's rules with no room (the approved solo-practice part).
const STATS = /^(\d+) \/ 10 .* · (\d+) \/ 3 /;

/** Gets to the practice menu through the warm-up, as any new tab does. */
async function toMenu(page: Page, lang: "en" | "hu"): Promise<void> {
  if (lang === "hu") await page.locator('[data-lang="hu"]').click();
  await page.locator("[data-act=practise]").click();
  await page.locator("[data-act=warmup]").click();
  for (let i = 0; i < WARMUP_QUESTIONS; i++) {
    await page.waitForSelector(".eq");
    await answer(page, true, lang);
  }
}

async function stats(page: Page): Promise<[number, number]> {
  const m = STATS.exec(await page.locator("[data-stats]").innerText());
  if (!m) throw new Error("No stats line");
  return [Number(m[1]), Number(m[2])];
}

/** Answers the fact on screen through the form: right, or one off. */
async function move(
  page: Page,
  right: boolean,
  key: "Enter" | "click" | "tap" = "Enter",
): Promise<void> {
  const fact = (await page.locator("[data-fact]").innerText()).trim();
  const value = solve(`${fact} ?`);
  expect(value).not.toBeNull();
  const before = await page.locator("[data-stats]").innerText();
  await page.locator(".zoo input").fill(String(Number(value) + Number(!right)));
  if (key === "Enter") await page.locator(".zoo input").press("Enter");
  else if (key === "click") await page.locator(".zoo form .btn").click();
  else await page.locator(".zoo form .btn").tap();
  await expect(page.locator("[data-stats]")).not.toHaveText(before);
}

async function start(s: Screen, lang: "en" | "hu") {
  await toMenu(s.page, lang);
  await playGame(s.page, "zoo");
  await expect(s.page.locator(".zoo input")).toBeVisible();
}

for (const lang of ["en", "hu"] as const) {
  test(`a child escapes in Zoo Escape alone in ${lang}, and play again clears the trail`, async ({
    browser,
  }) => {
    const kid = await open(browser, { width: 390 });
    const { page } = kid;
    const bad: string[] = [];
    const sockets: string[] = [];
    const zooFiles: string[] = [];
    page.on("pageerror", (e) => bad.push(String(e)));
    page.on("websocket", (w) => sockets.push(w.url()));
    page.on("request", (r) => {
      if (/\/zoo\/|\/assets\/zoo-/.test(r.url())) zooFiles.push(r.url());
    });
    await toMenu(page, lang);
    await page.locator("[data-pick]").selectOption("zoo");
    await expect(page.locator(".pick-card h2")).toHaveText(
      lang === "en" ? "Zoo Escape" : "Szökés az állatkertből",
    );
    expect(zooFiles).toEqual([]);
    await playGame(page, "zoo");
    await expect(page.locator(".zoo input")).toBeVisible();
    expect(zooFiles.some((u) => u.includes("/assets/zoo-solo-"))).toBe(true);
    expect(await stats(page)).toEqual([0, 0]);
    // The solo board names no place: there are no classmates to be placed against.
    await expect(page.locator("[data-name]")).not.toContainText("·");
    for (let n = 1; n <= 10; n++) {
      await move(page, true, n % 2 ? "Enter" : "click");
      if (n < 10) expect((await stats(page))[0]).toBe(n);
    }
    await expect(page.locator("[data-act=again]")).toBeVisible();
    await expect(page.locator(".zoo form")).toBeHidden();
    await expect(page.locator(".zoo progress")).toHaveJSProperty("value", 10);
    await expect(page.locator(".zoo img")).toHaveAttribute("src", "/zoo/waterfall.webp");
    await page.locator("[data-act=again]").click();
    await expect(page.locator(".zoo input")).toBeVisible();
    expect(await stats(page)).toEqual([0, 0]);
    expect(sockets).toEqual([]);
    expect(bad).toEqual([]);
    await kid.context.close();
  });
}

test("the third total miss catches the animal, corrections are private and keep the score, replay resets", async ({
  browser,
}) => {
  const kid = await open(browser, { width: 390 });
  const { page } = kid;
  await start(kid, "en");
  await move(page, true);
  await move(page, false);
  await move(page, true);
  await move(page, false);
  expect(await stats(page)).toEqual([2, 2]);
  await move(page, false);
  await expect(page.locator("[data-stats]")).toHaveText("2 / 10 boosts · 3 / 3 misses");
  await expect(page.locator(".zoo img")).toHaveAttribute("src", "/zoo/buggy.webp");
  await expect(page.locator(".zoo form")).toBeHidden();
  await expect(page.locator("[data-act=again]")).toBeVisible();
  await page.locator("[data-retry]").click();
  for (let n = 0; n < 3; n++) {
    await page.locator(".zoo input").fill("999");
    await page.locator(".zoo input").press("Enter");
    await expect(page.locator(".zoo [role=status]")).toContainText("Try again");
    await expect(page.locator("[data-stats]")).toHaveText("2 / 10 boosts · 3 / 3 misses");
    await page
      .locator(".zoo input")
      .fill(String(solve(`${(await page.locator("[data-fact]").innerText()).trim()} ?`)));
    await page.locator(".zoo input").press("Enter");
    await expect(page.locator(".zoo [role=status]")).toContainText("Your score stays the same");
  }
  await expect(page.locator("[data-stats]")).toHaveText("2 / 10 boosts · 3 / 3 misses");
  await page.locator("[data-act=again]").click();
  await expect(page.locator("[data-stats]")).toHaveText("0 / 10 boosts · 0 / 3 misses");
  await expect(page.locator(".zoo img")).toHaveAttribute("src", "/zoo/gate.webp");
  await kid.context.close();
});

test("after three minutes the round ends without capture or escape and can be replayed", async ({
  browser,
}) => {
  const kid = await open(browser, { width: 390, clock: true });
  const { page } = kid;
  await start(kid, "en");
  await move(page, true);
  await page.clock.fastForward(181_000);
  await expect(page.locator(".zoo form")).toBeHidden();
  await expect(page.locator("[data-retry]")).toBeHidden();
  await expect(page.locator("[data-stats]")).toHaveText("1 / 10 boosts · 0 / 3 misses");
  await expect(page.locator(".zoo [role=status]")).toContainText("Round over");
  await expect(page.locator(".zoo img")).toHaveAttribute("src", "/zoo/gate.webp");
  await page.locator("[data-act=again]").click();
  await expect(page.locator("[data-stats]")).toHaveText("0 / 10 boosts · 0 / 3 misses");
  await expect(page.locator(".zoo input")).toBeVisible();
  await kid.context.close();
});

test("a reload leaves nothing of the run: the tab starts at home and a new run is clean", async ({
  browser,
}) => {
  const kid = await open(browser, { width: 390 });
  const { page } = kid;
  await start(kid, "en");
  const keys = () => page.evaluate(() => Object.keys(sessionStorage).sort());
  const before = await keys();
  await move(page, true);
  await move(page, false);
  expect(await keys()).toEqual(before);
  await page.reload();
  await page.waitForSelector(".home");
  await page.locator("[data-act=practise]").click();
  await playGame(page, "zoo");
  expect(await stats(page)).toEqual([0, 0]);
  await kid.context.close();
});

test("with reduced motion, or without WebGL, the form and still pictures carry the race", async ({
  browser,
}) => {
  const reduced = await open(browser, { width: 390 });
  await reduced.page.emulateMedia({ reducedMotion: "reduce" });
  await start(reduced, "en");
  await expect(reduced.page.locator(".zoo canvas")).toBeHidden();
  await expect(reduced.page.locator(".zoo img")).toBeVisible();
  await move(reduced.page, true);
  expect(await stats(reduced.page)).toEqual([1, 0]);
  await reduced.context.close();

  const plain = await open(browser, { width: 390 });
  await plain.page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await plain.page.reload();
  await start(plain, "en");
  await expect(plain.page.locator(".zoo canvas")).toBeHidden();
  await expect(plain.page.locator(".zoo img")).toBeVisible();
  await move(plain.page, false);
  expect(await stats(plain.page)).toEqual([0, 1]);
  await plain.context.close();
});

test("a touch screen plays with the numeric keyboard's Answer button", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 360, height: 740 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await page.goto("/");
  await page.waitForSelector(".home");
  await start({ context, page }, "en");
  await expect(page.locator(".zoo input")).toHaveAttribute("inputmode", "numeric");
  await move(page, true, "tap");
  await move(page, true, "tap");
  expect(await stats(page)).toEqual([2, 0]);
  await context.close();
});
