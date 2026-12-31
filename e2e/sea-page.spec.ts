// Intent, from the approved plan for the sea games' pages: a round takes the whole page as Zoo Escape's race does, its
// keys three across on a phone and beside the water on a laptop, every key whole and tappable at 320 px in English and
// Hungarian, a button that gives the page back, and fewer dots drawn when frames come late.
import { expect, type Locator, type Page, test } from "@playwright/test";
import { playGame, toHome } from "./support/picker.ts";
import { open } from "./support/screens.ts";

const box = async (el: Locator) => {
  const b = await el.boundingBox();
  if (!b) throw new Error("not on the page");
  return b;
};

async function start(page: Page, game: string) {
  await playGame(page, game);
  await page.locator(".sea-over [data-act=start]").click();
  await expect(page.locator(".sea-over")).toBeHidden();
}

/** The game covers the page from edge to edge. */
async function fillsPage(page: Page) {
  const at = await box(page.locator(".sea"));
  const size = page.viewportSize();
  expect([at.x, at.y, at.width, at.height]).toEqual([0, 0, size?.width, size?.height]);
}

async function keysWhole(page: Page) {
  const keys = await page.locator(".sea-pad button").all();
  expect(keys).toHaveLength(12);
  for (const key of keys) {
    await expect(key).toBeInViewport({ ratio: 1 });
    // A trial click fails on a key that something else covers.
    await key.click({ trial: true });
  }
  return keys;
}

for (const lang of ["en", "hu"] as const)
  for (const game of ["nap", "reef", "juggle"]) {
    test(`${game} on a 320 px phone in ${lang} shows every key whole, three across`, async ({
      browser,
    }) => {
      const { context, page } = await open(browser, { width: 320, height: 568 });
      await toHome(page, lang);
      await start(page, game);
      await fillsPage(page);
      const keys = await keysWhole(page);
      const tops = await Promise.all(keys.map(async (k) => Math.round((await box(k)).y)));
      expect(tops).toEqual(tops.map((_, i) => tops[i - (i % 3)]));
      expect(new Set(tops).size).toBe(4);
      // The sum comes before the keys.
      expect((await box(page.locator(".sea-ask"))).y).toBeLessThan(tops[0] as number);
      await context.close();
    });
  }

type Edges = { left: number; top: number; right: number; bottom: number };

/** From here on `window.drawn` holds where each picture was last drawn on the water, by its file's name. */
const watchPictures = (page: Page) =>
  page.evaluate(() => {
    const drawn: Record<string, Edges> = {};
    Object.assign(window, { drawn });
    const proto = CanvasRenderingContext2D.prototype;
    const { drawImage } = proto;
    proto.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
      const [from] = args;
      if (from instanceof HTMLImageElement && this.canvas.isConnected) {
        // Every form of the call ends in the place and size on the canvas.
        const [x, y, w, h] = args.slice(-4) as [number, number, number, number];
        const m = this.getTransform();
        const dots = this.canvas.width / this.canvas.clientWidth;
        const xs = [m.a * x + m.e, m.a * (x + w) + m.e].map((v) => v / dots);
        const ys = [m.d * y + m.f, m.d * (y + h) + m.f].map((v) => v / dots);
        drawn[from.src.replace(/^.*\/|\.webp$/g, "")] = {
          left: Math.min(...xs),
          top: Math.min(...ys),
          right: Math.max(...xs),
          bottom: Math.max(...ys),
        };
      }
      Reflect.apply(drawImage, this, args);
    } as typeof drawImage;
  });

/** What a child plays with on each game's water: pictures, or Reef Builder's beds, which are painted into its back. */
const PARTS = {
  nap: ["shark-nap", "fish-orange", "chest"],
  juggle: ["octopus"],
  reef: [],
};

async function pictureWhole(page: Page, game: keyof typeof PARTS) {
  const water = await box(page.locator(".sea-stage canvas"));
  const names = PARTS[game];
  const drawn = () =>
    page.evaluate(() => (window as unknown as { drawn: Record<string, Edges> }).drawn);
  await expect.poll(async () => Object.keys(await drawn())).toEqual(expect.arrayContaining(names));
  const parts = names.length
    ? Object.values(await drawn().then((all) => names.map((name) => all[name] as Edges)))
    : await Promise.all(
        (await page.locator("[data-spot]").all()).map(async (bed) => {
          const { x, y, width, height } = await box(bed);
          const [left, top] = [x - water.x, y - water.y];
          return { left, top, right: left + width, bottom: top + height };
        }),
      );
  expect(parts).toHaveLength(names.length || 12);
  for (const part of parts) {
    // The octopus' frame has a blank edge, which may pass the water's by a pixel or two.
    expect(part.left).toBeGreaterThanOrEqual(-2);
    expect(part.top).toBeGreaterThanOrEqual(-2);
    expect(part.right).toBeLessThanOrEqual(water.width + 2);
    expect(part.bottom).toBeLessThanOrEqual(water.height + 2);
  }
}

// Source: a finding on a 568 by 320 phone: over the whole page the keys left Shark Nap's water no height and the other
// two games' 31 px, so a child saw no shark, no bed to plant a coral in and no ball to answer.
for (const [width, height, lang] of [
  [568, 320, "en"],
  [480, 320, "hu"],
] as const)
  for (const game of ["nap", "reef", "juggle"] as const)
    test(`${game} on a ${width} by ${height} phone on its side in ${lang} shows its whole picture beside the keys`, async ({
      browser,
    }) => {
      const { context, page } = await open(browser, { width, height });
      await toHome(page, lang);
      await watchPictures(page);
      await start(page, game);
      await fillsPage(page);
      await pictureWhole(page, game);
      await keysWhole(page);
      const water = await box(page.locator(".sea-stage"));
      for (const at of ["[data-fact]", ".sea-ask output", ".sea-pad"]) {
        const beside = await box(page.locator(at));
        expect(beside.x).toBeGreaterThanOrEqual(water.x + water.width);
        expect(beside.x + beside.width).toBeLessThanOrEqual(width);
      }
      await expect(page.locator(".sea-hint")).toBeInViewport({ ratio: 1 });
      await context.close();
    });

test("a laptop puts the sum and the keys beside the water, and ✕ gives the page back", async ({
  browser,
}) => {
  const { context, page } = await open(browser, { width: 1280, height: 800 });
  await toHome(page);
  await start(page, "nap");
  await fillsPage(page);
  const water = await box(page.locator(".sea-stage"));
  for (const at of [".sea-ask", ".sea-pad"])
    expect((await box(page.locator(at))).x).toBeGreaterThanOrEqual(water.x + water.width);
  const back = page.locator("[data-act=home]");
  await page.getByRole("button", { name: "Back to the page" }).click();
  await expect(page.getByRole("button", { name: "Fill the page" })).toBeVisible();
  expect((await box(page.locator(".sea"))).width).toBeLessThan(1280);
  await page.getByRole("button", { name: "Fill the page" }).click();
  await fillsPage(page);
  await page.keyboard.press("Escape");
  await back.click();
  await expect(page.locator(".home")).toBeVisible();
  await context.close();
});

test("Big Gulp's water takes the whole page under the bar", async ({ browser }) => {
  const { context, page } = await open(browser, { width: 390, height: 780 });
  await toHome(page);
  await start(page, "gulp");
  await fillsPage(page);
  const [bar, water] = [await box(page.locator(".sea-hud")), await box(page.locator(".sea-stage"))];
  expect([water.x, water.y, water.width, water.y + water.height]).toEqual([
    0,
    bar.height,
    390,
    780,
  ]);
  await context.close();
});

test("frames that keep coming late are drawn with fewer dots", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 780 },
    deviceScaleFactor: 2,
  });
  // Twenty frames a second, as a slow tablet would give them.
  await context.addInitScript(() => {
    window.requestAnimationFrame = (draw) => window.setTimeout(() => draw(performance.now()), 50);
    window.cancelAnimationFrame = (id) => clearTimeout(id);
  });
  const page = await context.newPage();
  await page.goto("/");
  await page.waitForSelector(".home");
  await toHome(page);
  await start(page, "nap");
  const dots = () =>
    page
      .locator(".sea canvas")
      .evaluate((c: HTMLCanvasElement) => c.width / c.getBoundingClientRect().width);
  // Never below one dot for each CSS pixel: half of this screen's two.
  await expect.poll(dots, { timeout: 20_000 }).toBe(1);
  await context.close();
});
