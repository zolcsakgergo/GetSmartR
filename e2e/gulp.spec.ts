import { expect, type Page, test } from "@playwright/test";
import { hostGame, playGame, toHome } from "./support/picker.ts";
import { open, type Screen, solve } from "./support/screens.ts";

// Big Gulp, as the approved plan describes it: the child is told a number and eats the fish whose sums make it, with
// nothing to type; four bring a new number; a turtle at 4 eaten; a wrong fish shows its real answer and leaves the
// child dizzy; it plays alone and in a Brain Arena with a class screen, in English and Hungarian, by touch, by keyboard
// and with reduced motion, in the Toy lagoon look picked from the drafts.

const WORDS = {
  en: {
    name: "Big Gulp",
    speed: "Fish swim",
    want: /^Eat what makes (\d+)$/,
    eaten: (n: number) => `${n} eaten`,
    turtle: "You're a turtle!",
    dizzy: (sum: string) => `${sum}. Dizzy for 2 seconds.`,
    again: "Play again",
    stamps: "1 of 20 stamps",
    shut: "Back to the page",
    fill: "Fill the page",
  },
  hu: {
    name: "Nagy falás",
    speed: "A halak úszása",
    want: /^Edd meg, ami ennyi: (\d+)$/,
    eaten: (n: number) => `Megevett halak: ${n}`,
    turtle: "Teknős lettél!",
    dizzy: (sum: string) => `${sum}. Szédülés: 2 mp.`,
    again: "Még egyszer",
    stamps: "Pecsét: 1 / 20",
    shut: "Vissza az oldalra",
    fill: "Teljes oldal",
  },
};
type Lang = keyof typeof WORDS;

/** A fish on the screen whose sum makes the number asked for, or one whose sum does not. */
async function pickFish(page: Page, lang: Lang, right: boolean) {
  const goal = page.locator(".gulp-goal b");
  await expect(goal).toHaveText(WORDS[lang].want);
  const want = Number(WORDS[lang].want.exec((await goal.textContent()) ?? "")?.[1]);
  const water = await page.locator(".sea canvas").boundingBox();
  if (!water) throw Error("No water");
  for (const button of await page.locator(".gulp-fish button").all()) {
    const sum = (await button.textContent()) ?? "";
    const box = await button.boundingBox();
    if (!box || (solve(`${sum} = ?`) === want) !== right) continue;
    // The button is centred between its fish and the sum.
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    if (x > water.x + 20 && x < water.x + water.width - 20)
      return { sum, value: solve(`${sum} = ?`) as number, x, y, button, want };
  }
  return undefined;
}

/**
 * Eats by touch or keyboard, waiting for such a fish to be on the water, and returns it. `late` ms pass on the page's
 * clock while the creature is still on its way, as on a slow device.
 */
async function eat(page: Page, lang: Lang, right = true, keys = false, late = 0) {
  // Only one fish in six may be wrong, and a newcomer swims in from a side, so the wait can take many seconds of the
  // round. It is counted on the page's clock: a count of real time would let a slow computer see less of the sea.
  let fish = await pickFish(page, lang, right);
  for (let waited = 0; !fish && waited < 60; waited++) {
    await page.clock.fastForward(1000);
    fish = await pickFish(page, lang, right);
  }
  expect(fish, "no such fish came onto the water").toBeDefined();
  const chosen = fish as NonNullable<typeof fish>;
  const told = page.locator(".sea-stage p.sr");
  // Two fish can carry the same sum, so the last news is wiped: only this fish's can satisfy the wait.
  await told.evaluate((el) => {
    el.textContent = "";
  });
  if (keys) {
    await chosen.button.focus();
    await page.keyboard.press("Enter");
  } else await page.mouse.click(chosen.x, chosen.y);
  if (late) await page.clock.runFor(late);
  // The news is told once the child's creature reaches the fish.
  await expect(told).toContainText(`${chosen.sum} = ${chosen.value}`);
  return chosen;
}

const fits = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);

for (const lang of ["en", "hu"] as const)
  for (const [device, width, height] of [
    ["phone", 360, 640],
    ["laptop", 1280, 800],
  ] as const) {
    test(`a child eats alone on a ${device} in ${lang}`, async ({ browser }) => {
      const say = WORDS[lang];
      const { context, page } = await open(browser, { width, height, clock: true });
      const bad: string[] = [];
      const sockets: string[] = [];
      page.on("pageerror", (e) => bad.push(String(e)));
      page.on("websocket", (w) => sockets.push(w.url()));
      await toHome(page, lang);
      await playGame(page, "gulp");
      await expect(page.locator(".sea-over h1")).toHaveText(say.name);
      await page.getByLabel(say.speed).selectOption("slow");
      await page.locator(".sea-over [data-act=start]").click();
      await expect(page.locator(".sea-over")).toBeHidden();
      // Nothing to type: the water has the whole board.
      await expect(page.locator(".sea [data-key]")).toHaveCount(0);
      await expect(page.locator(".gulp-goal b")).toBeInViewport({ ratio: 1 });
      const first = await eat(page, lang);
      await expect(page.locator(".sea-hud strong")).toHaveText(say.eaten(1));
      // By keyboard, the arrows move from fish to fish and Enter eats the one chosen.
      await page.keyboard.press("ArrowDown");
      await expect(page.locator(".gulp-fish button:focus")).toHaveCount(1);
      await eat(page, lang, true, true);
      await eat(page, lang, true, true);
      await eat(page, lang);
      await expect(page.locator(".sea-hud strong")).toHaveText(say.eaten(4));
      await expect(page.locator(".sea-big")).toHaveText(say.turtle);
      const next = await pickFish(page, lang, true);
      expect(next?.want).not.toBe(first.want);
      // The page's clock is held, so that the dizziness cannot run out while the next tap is still being made.
      await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 100);
      // The news names the whole dizziness, however long the creature took to get there.
      const wrong = await eat(page, lang, false, false, 900);
      await expect(page.locator(".sea-stage p.sr")).toHaveText(
        say.dizzy(`${wrong.sum} = ${wrong.value}`),
      );
      // Nothing is eaten while dizzy.
      const tried = await pickFish(page, lang, true);
      if (tried) await page.mouse.click(tried.x, tried.y);
      await page.clock.fastForward(2500);
      await page.clock.resume();
      await expect(page.locator(".sea-hud strong")).toHaveText(say.eaten(4));
      await eat(page, lang);
      await expect(page.locator(".sea-hud strong")).toHaveText(say.eaten(5));
      await fits(page);
      await page.clock.fastForward(120_000);
      await expect(page.locator(".sea-over h1")).toHaveText(say.eaten(5));
      await expect(page.locator(".sea-over [data-act=start]")).toHaveText(say.again);
      // A finished game earns its stamp and offers the next one.
      await expect(page.locator(".sea-over .stamps")).toHaveText(say.stamps);
      await expect(page.locator(".sea-over [data-next]")).toBeVisible();
      await page.locator(".sea-over [data-act=start]").click();
      await expect(page.locator(".sea-hud strong")).toHaveText(say.eaten(0));
      expect(sockets).toEqual([]);
      expect(bad).toEqual([]);
      await context.close();
    });
  }

// The approved spec: the Toy lagoon look's pictures, and with reduced motion nothing drifts, sways or bobs.
for (const motion of ["reduce", "no-preference"] as const)
  test(`the toy lagoon ${motion === "reduce" ? "holds still with reduced motion" : "drifts and bobs"}`, async ({
    browser,
  }) => {
    const { context, page } = await open(browser, { width: 390, height: 780, clock: true });
    await page.emulateMedia({ reducedMotion: motion });
    const pictures: string[] = [];
    const missing: string[] = [];
    page.on("response", (r) => {
      const path = new URL(r.url()).pathname;
      if (!path.startsWith("/sea/")) return;
      pictures.push(path);
      if (!r.ok()) missing.push(path);
    });
    await toHome(page);
    await playGame(page, "gulp");
    await page.locator(".sea-over [data-act=start]").click();
    // The count-in, then time for the pictures to be painted.
    await page.clock.runFor(4000);
    await page.waitForLoadState("networkidle");
    await page.clock.runFor(1000);
    // The round's time is held, so that no fish swims on, while frames are still drawn.
    await page.clock.setFixedTime(await page.evaluate(() => Date.now()));
    await page.clock.runFor(2000);
    const water = () =>
      page.locator(".sea-stage canvas").evaluate((c: HTMLCanvasElement) => c.toDataURL());
    const before = await water();
    await page.clock.runFor(700);
    expect((await water()) === before).toBe(motion === "reduce");
    for (const name of ["gulp-tall", "fish-orange", "turtle", "shark", "whale"])
      expect(pictures).toContain(`/sea/toy/${name}.webp`);
    expect(missing).toEqual([]);
    await context.close();
  });

// A newcomer swims in from outside the water, and the keyboard can reach its button before it shows: that must not
// scroll the board, or the next tap lands beside the water.
test("the board stays still when the keyboard reaches a fish still outside the water", async ({
  browser,
}) => {
  const { context, page } = await open(browser, { width: 1280, height: 800, clock: true });
  await toHome(page, "en");
  await playGame(page, "gulp");
  await page.getByLabel(WORDS.en.speed).selectOption("slow");
  await page.locator(".sea-over [data-act=start]").click();
  await expect(page.locator(".gulp-goal b")).toHaveText(WORDS.en.want);
  const board = page.locator(".panel.sea");
  const fish = page.locator(".gulp-fish button");
  const edge = (await board.boundingBox()) as { x: number; width: number };
  /** The row of a fish wholly past the right edge, or -1. */
  const outside = async () => {
    for (const [row, button] of (await fish.all()).entries()) {
      const box = await button.boundingBox();
      if (box && box.x > edge.x + edge.width) return row;
    }
    return -1;
  };
  let row = await outside();
  for (let waited = 0; row < 0 && waited < 500; waited++) {
    await page.clock.fastForward(200);
    row = await outside();
  }
  expect(row, "no fish was outside the right edge").toBeGreaterThanOrEqual(0);
  // Held, so that the fish cannot swim in between one key and the next.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 100);
  // The first arrow chooses the top row, and each one after it the row below.
  for (let step = 0; step <= row; step++) await page.keyboard.press("ArrowDown");
  await expect(fish.nth(row)).toBeFocused();
  expect(await board.evaluate((el) => el.scrollLeft)).toBe(0);
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(fish.nth(row)).toBeFocused();
  expect(await board.evaluate((el) => el.scrollLeft)).toBe(0);
  await context.close();
});

test("a phone in English and a laptop in Hungarian eat in their own seas, both on the class screen", async ({
  browser,
}) => {
  const host = await open(browser, { width: 1280, height: 800, clipboard: true, clock: true });
  await host.page.locator("[data-act=host]").click();
  await host.page.locator("[data-act=copy]").click();
  const path = await host.page.evaluate(() => navigator.clipboard.readText());
  const kids: Screen[] = [
    await open(browser, { path, width: 360, height: 640, clock: true }),
    await open(browser, { path, width: 1280, height: 800, clock: true }),
  ];
  const [phone, laptop] = kids.map((k) => k.page) as [Page, Page];
  await laptop.locator('[data-lang="hu"]').click();
  await laptop.emulateMedia({ reducedMotion: "reduce" });
  const bad: string[] = [];
  for (const k of [host, ...kids]) k.page.on("pageerror", (e) => bad.push(e.message));
  for (const k of kids) await k.page.locator("[data-act=knock]").click();
  await expect(host.page.locator(".knocks li")).toHaveCount(2);
  await host.page.locator("[data-act=admitAll]").click();
  await hostGame(host.page, "gulp");
  await host.page.locator("[data-v=own-level]").click();
  await host.page.getByRole("button", { name: "Slow" }).click();
  await host.page.locator("[data-act=start]").click();
  for (const p of [phone, laptop]) await expect(p.locator(".gulp-goal b")).toBeVisible();
  const big = host.page.locator(".sea-class");
  await expect(big.locator("h1")).toHaveText("Big Gulp");
  await expect(big.locator("header b")).toHaveText("0 whales");
  await eat(phone, "en");
  await expect(phone.locator(".sea-hud strong")).toHaveText("1 eaten");
  await eat(laptop, "hu", true, true);
  await eat(laptop, "hu");
  await expect(laptop.locator(".sea-hud strong")).toHaveText("Megevett halak: 2");
  await expect(phone.locator(".sea-chips span")).toHaveCount(2);
  await expect(phone.locator(".sea-chips .me")).toHaveText(/You ?1$/);
  await host.page.getByRole("button", { name: WORDS.en.shut }).click();
  await expect(big).toHaveCount(0);
  await host.page.getByRole("button", { name: WORDS.en.fill }).click();
  await expect(big.locator("header b")).toHaveText("0 whales");
  for (const p of [phone, laptop, host.page]) await fits(p);
  for (const k of [host, ...kids]) await k.page.clock.fastForward(123_000);
  await expect(big).toHaveCount(0);
  for (const p of [phone, laptop]) await expect(p.locator(".sea")).toHaveCount(0);
  await expect(host.page.locator(".scores li")).toHaveCount(2);
  await expect(host.page.locator(".scores li").first()).toContainText("2 points");
  expect(bad).toEqual([]);
  for (const k of [host, ...kids]) await k.context.close();
});
