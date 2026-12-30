// Intent, from the approved market scales design: Balance Scales takes the whole page as the sea games do, keys beside
// the scene on a laptop and every key whole at 320 px in English and Hungarian, keeps its screen reader text and the
// physical keyboard, and its class screen shows each child's number of level scales.
import { expect, type Locator, type Page, test } from "@playwright/test";
import { hostGame, playGame, toHome } from "./support/picker.ts";
import { open, type Screen } from "./support/screens.ts";

const box = async (el: Locator) => {
  const b = await el.boundingBox();
  if (!b) throw new Error("not on the page");
  return b;
};

async function start(page: Page) {
  await playGame(page, "balance");
  await page.locator("[data-act=go]").click();
  await expect(page.locator(".bal canvas")).toBeVisible();
}

/** The game covers the page from edge to edge. */
async function fillsPage(page: Page) {
  const at = await box(page.locator(".bal"));
  const size = page.viewportSize();
  expect([at.x, at.y, at.width, at.height]).toEqual([0, 0, size?.width, size?.height]);
}

/** The number that levels the scale, worked out from what a screen reader hears of the two pans. */
async function solution(page: Page): Promise<number> {
  const pan = (side: string) =>
    page.getByRole("img", { name: new RegExp(`^${side} pan`) }).getAttribute("aria-label");
  // The next scale comes from the host; until then the left pan still holds the last answer.
  await expect(page.getByRole("img", { name: /^Left pan.*▢/ })).toBeAttached();
  const left = /: (?:(\d+) × )?▢(?: \+ (\d+))?$/.exec((await pan("Left")) ?? "");
  if (!left) throw new Error("no open sum on the left pan");
  const right = Number((await pan("Right"))?.split(": ")[1]);
  return (right - Number(left[2] ?? 0)) / Number(left[1] ?? 1);
}

async function level(page: Page) {
  for (const ch of String(await solution(page))) await page.locator(`[data-key="${ch}"]`).click();
  await page.locator("[data-act=submit]").click();
  await expect(page.getByRole("status").filter({ hasText: "Level!" })).toBeVisible();
}

for (const lang of ["en", "hu"] as const)
  test(`a 320 px phone in ${lang} shows the scales over the whole page with every key whole`, async ({
    browser,
  }) => {
    const { context, page } = await open(browser, { width: 320, height: 568 });
    await toHome(page, lang);
    await start(page);
    await fillsPage(page);
    const keys = await page.locator(".bal .sea-pad button").all();
    expect(keys).toHaveLength(13);
    for (const key of keys) {
      await expect(key).toBeInViewport({ ratio: 1 });
      // A trial click fails on a key that something else covers, and waits for the answer key to open.
      if (await key.isEnabled()) await key.click({ trial: true });
    }
    await context.close();
  });

test("a laptop puts the keys beside the scales, takes a typed number and gives the page back", async ({
  browser,
}) => {
  const { context, page } = await open(browser, { width: 1280, height: 800 });
  await toHome(page);
  await start(page);
  await fillsPage(page);
  const scene = await box(page.locator(".bal .sea-stage"));
  expect((await box(page.locator(".bal .sea-pad"))).x).toBeGreaterThanOrEqual(
    scene.x + scene.width,
  );
  const left = page.getByRole("img", { name: /^Left pan/ });
  const unfilled = (await left.getAttribute("aria-label")) as string;
  await page.keyboard.type("12");
  await expect(left).toHaveAttribute("aria-label", unfilled.replace("▢", "12"));
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Fill the page" })).toBeVisible();
  expect((await box(page.locator(".bal"))).width).toBeLessThan(1280);
  await page.getByRole("button", { name: "Fill the page" }).click();
  await fillsPage(page);
  await context.close();
});

/** The numbers on the class screen's crates in one frame, smallest first. */
const crates = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string[]>((done) => {
        const paint = CanvasRenderingContext2D.prototype.fillText;
        const drawn: string[] = [];
        CanvasRenderingContext2D.prototype.fillText = function (words, x, y) {
          if (/^\d+$/.test(words)) drawn.push(words);
          paint.call(this, words, x, y);
        };
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            CanvasRenderingContext2D.prototype.fillText = paint;
            // Two frames may both have been drawn in that time; one has a number for each of the two children.
            done(drawn.slice(0, 2).sort());
          }),
        );
      }),
  );

test("the class screen shows how many scales each child has made level", async ({ browser }) => {
  const host = await open(browser, { width: 1280, height: 720, clipboard: true });
  await host.page.locator("[data-act=host]").click();
  await host.page.locator("[data-act=copy]").click();
  const link = await host.page.evaluate(() => navigator.clipboard.readText());
  const kids: Screen[] = [];
  for (let i = 0; i < 2; i++) {
    const kid = await open(browser, { path: link });
    await kid.page.locator("[data-act=knock]").click();
    kids.push(kid);
  }
  await expect(host.page.locator(".knocks li")).toHaveCount(2);
  await host.page.locator("[data-act=admitAll]").click();
  await hostGame(host.page, "balance");
  await host.page.locator('[data-act=mode][data-v="own-level"]').click();
  await host.page.locator("[data-act=start]").click();
  await expect(host.page.locator(".sea-class canvas")).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => crates(host.page)).toEqual(["0", "0"]);
  const kid = (kids[0] as Screen).page;
  await expect(kid.locator(".bal")).toBeVisible({ timeout: 15_000 });
  await level(kid);
  await expect.poll(() => crates(host.page)).toEqual(["0", "1"]);
  await kid.locator("[data-act=next]").click();
  await level(kid);
  await expect.poll(() => crates(host.page)).toEqual(["0", "2"]);
  for (const s of [host, ...kids]) await s.context.close();
});
