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

async function keysWhole(page: Page) {
  const keys = await page.locator(".bal .sea-pad button").all();
  expect(keys).toHaveLength(13);
  for (const key of keys) {
    await expect(key).toBeInViewport({ ratio: 1 });
    // A trial click fails on a key that something else covers, and waits for the answer key to open.
    if (await key.isEnabled()) await key.click({ trial: true });
  }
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
    await keysWhole(page);
    await context.close();
  });

/** A label's left, top, right and bottom, in CSS pixels of the canvas. */
type Edges = [number, number, number, number];

/** From here on `window.labels` holds where each label was last drawn on the scales, by its words. */
const watchLabels = (page: Page) =>
  page.evaluate(() => {
    const at: Record<string, number[]> = {};
    Object.assign(window, { labels: at });
    const words = new WeakMap<object, string>();
    const proto = CanvasRenderingContext2D.prototype;
    const { fillText, drawImage } = proto;
    // A label is painted once on a canvas of its own, off the page, and that canvas is then copied to the scene.
    proto.fillText = function (said, x, y) {
      if (!this.canvas.isConnected) words.set(this.canvas, said);
      fillText.call(this, said, x, y);
    };
    proto.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
      const said = words.get(args[0] as object);
      if (said && this.canvas.isConnected) {
        const [x, y, w, h] = args.slice(1) as [number, number, number, number];
        const m = this.getTransform();
        const dots = this.canvas.width / this.canvas.clientWidth;
        const edges = [m.a * x + m.e, m.d * y + m.f, m.a * (x + w) + m.e, m.d * (y + h) + m.f];
        at[said] = edges.map((v) => v / dots);
      }
      Reflect.apply(drawImage, this, args);
    } as typeof drawImage;
  });

/** The labels of the next two frames, so none is left from a canvas of another size. */
const labels = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<Record<string, Edges>>((done) => {
        const at = (window as unknown as { labels: Record<string, Edges> }).labels;
        for (const said of Object.keys(at)) delete at[said];
        requestAnimationFrame(() => requestAnimationFrame(() => done({ ...at })));
      }),
  );

/** The oldest grade's scales, whose sums are the longest, with their labels watched. */
async function startLongest(page: Page) {
  await watchLabels(page);
  await playGame(page, "balance");
  await page.locator('[data-act=grade][data-v="8"]').click();
  await page.locator("[data-act=go]").click();
  await expect(page.locator(".bal canvas")).toBeVisible();
}

/** Both sums stand under the baskets, whole within the picture and clear of each other. */
async function sumsWhole(page: Page) {
  const canvas = await box(page.locator(".bal canvas"));
  const drawn = await labels(page);
  const sums = await page
    .locator(".bal [data-pan]")
    .evaluateAll((pans) => pans.map((pan) => pan.getAttribute("aria-label")?.split(": ")[1] ?? ""));
  expect(Object.keys(drawn)).toEqual(expect.arrayContaining(sums));
  const [left, right] = sums.map((sum) => drawn[sum]) as [Edges, Edges];
  for (const label of [left, right]) {
    expect(label[0]).toBeGreaterThanOrEqual(0);
    expect(label[1]).toBeGreaterThanOrEqual(0);
    expect(label[2]).toBeLessThanOrEqual(canvas.width);
    expect(label[3]).toBeLessThanOrEqual(canvas.height);
  }
  expect(left[2]).toBeLessThan(right[0]);
}

// Source: a finding on a 390 by 664 phone: with the page given back, the short picture cut off the two sums under the
// baskets.
for (const [width, height] of [
  [390, 664],
  [320, 568],
  [568, 320],
] as const)
  test(`a ${width} by ${height} phone with the page given back shows both sums under the baskets whole`, async ({
    browser,
  }) => {
    const { context, page } = await open(browser, { width, height });
    await toHome(page);
    await startLongest(page);
    await page.locator(".sea-shrink").click();
    await expect(page.getByRole("button", { name: "Fill the page" })).toBeVisible();
    await sumsWhole(page);
    await context.close();
  });

/**
 * The hint's words keep clear of the bar above them and of the answer box below them, which would cover them. A line's
 * box reaches more than 2 px past its letters at both ends, so that much overlap covers none of them.
 */
async function hintWhole(page: Page) {
  const bar = await box(page.locator(".bal .sea-hud"));
  const answer = await box(page.locator(".bal output"));
  const words = await page.locator(".bal .sea-hint").evaluate((hint) => {
    const all = document.createRange();
    all.selectNodeContents(hint);
    const { top, bottom } = all.getBoundingClientRect();
    return { top, bottom };
  });
  expect(words.top).toBeGreaterThanOrEqual(bar.y + bar.height - 2);
  expect(words.bottom).toBeLessThanOrEqual(answer.y + 2);
}

// Sources: a finding on a 568 by 320 phone, where over the whole page the keys left the picture no height, so a child
// saw neither the scale nor a sum; and one on phones 620 px wide or more, where the bar and the answer box covered the
// hint's first and last lines.
for (const [width, height, lang] of [
  [568, 320, "en"],
  [480, 320, "hu"],
  [640, 320, "en"],
  [750, 342, "hu"],
] as const)
  test(`a ${width} by ${height} phone on its side in ${lang} shows the hint, both sums and every key whole`, async ({
    browser,
  }) => {
    const { context, page } = await open(browser, { width, height });
    await toHome(page, lang);
    await startLongest(page);
    await fillsPage(page);
    await expect(page.locator(".bal canvas")).toBeInViewport({ ratio: 1 });
    await hintWhole(page);
    await sumsWhole(page);
    await keysWhole(page);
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
