import { expect, type Page, test } from "@playwright/test";
import { hostGame, playGame, toHome } from "./support/picker.ts";
import { open, type Screen, solve } from "./support/screens.ts";

// Shark Nap, as the approved plan describes it: a right answer sneaks out and adds a pearl, the nth carried is worth n,
// swimming home banks them, a wrong answer drops one and shows the answer, the shark takes what is still carried, and
// it plays alone and in a Brain Arena with a class screen, in English and Hungarian, by touch and by keyboard. It is
// drawn in the Toy lagoon look picked from the drafts, and with reduced motion nothing on the water moves.

const WORDS = {
  en: {
    name: "Shark Nap",
    speed: "Shark sleeps",
    worth: "Carrying 2. The next pearl is worth 3.",
    swim: "Swim home +3",
    points: (n: number) => `${n} points`,
    slip: "One pearl slips away.",
    caught: "Whoosh! 1 pearl rolled back.",
    again: "Play again",

    fill: "Fill the page",
    shut: "Back to the page",
  },
  hu: {
    name: "Cápaszundi",
    speed: "A cápa alvása",
    worth: "Gyöngy nálad: 2. A következő értéke: 3.",
    swim: "Hazaúszás +3",
    points: (n: number) => `${n} pont`,
    slip: "Egy gyöngy elgurul.",
    caught: "Hú! Elgurult gyöngyök: 1.",
    again: "Még egyszer",

    fill: "Teljes oldal",
    shut: "Vissza az oldalra",
  },
};

const fact = async (page: Page) => (await page.locator("[data-fact]").textContent()) ?? "";
const sum = (text: string) => solve(`${text} ?`) as number;

/** Answers the sum on the screen, on the number pad or the keyboard, and waits for the next one. */
async function give(
  page: Page,
  right = true,
  keys = false,
): Promise<{ sum: string; value: number }> {
  await expect(page.locator("[data-fact]")).toContainText("=");
  const asked = await fact(page);
  const value = sum(asked);
  const typed = String(value + (right ? 0 : 1));
  if (keys) {
    await page.keyboard.type(typed);
    await page.keyboard.press("Enter");
  } else {
    for (const ch of typed) await page.locator(`.sea [data-key="${ch}"]`).click();
    await page.locator('.sea [data-key="go"]').click();
  }
  // A sum is never asked twice running, so a new one says the answer was taken.
  await expect(page.locator("[data-fact]")).not.toHaveText(asked);
  return { sum: asked, value };
}

/** Lets the page's time run, a second at a time, until the shark has caught this fish. */
async function sleepThrough(page: Page, caught: string) {
  await expect
    .poll(
      async () => {
        await page.clock.fastForward(1000);
        return page.locator(".sea-hint").textContent();
      },
      { intervals: [50], timeout: 60_000 },
    )
    .toBe(caught);
}

const fits = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);

/** The pad and the button above it are whole on the screen without scrolling. */
const reachable = async (page: Page) => {
  for (const at of ['.sea [data-key="go"]', ".sea-act", "[data-fact]"])
    await expect(page.locator(at)).toBeInViewport({ ratio: 1 });
};

for (const lang of ["en", "hu"] as const)
  for (const [device, width, height] of [
    ["phone", 360, 640],
    ["laptop", 1280, 800],
  ] as const) {
    test(`a child plays alone on a ${device} in ${lang}`, async ({ browser }) => {
      const say = WORDS[lang];
      const { context, page } = await open(browser, { width, height, clock: true });
      const bad: string[] = [];
      const sockets: string[] = [];
      page.on("pageerror", (e) => bad.push(String(e)));
      page.on("websocket", (w) => sockets.push(w.url()));
      await toHome(page, lang);
      await playGame(page, "nap");
      await expect(page.locator(".sea-over h1")).toHaveText(say.name);
      await page.getByLabel(say.speed).selectOption("short");
      await expect(page.locator(".sea-over [data-act=start]")).toBeInViewport({ ratio: 1 });
      await page.locator(".sea-over [data-act=start]").click();
      await expect(page.locator(".sea-over")).toBeHidden();
      await reachable(page);
      await give(page);
      await give(page);
      await expect(page.locator(".sea-hint")).toHaveText(say.worth);
      await expect(page.locator(".sea-act")).toHaveText(say.swim);
      await page.locator(".sea-act").click();
      await expect(page.locator(".sea-hud strong")).toHaveText(say.points(3));
      await expect(page.locator(".sea-act")).toBeDisabled();
      // By keyboard: two pearls, a miss that drops one and shows the answer, and H to swim home with the other.
      await give(page, true, true);
      await give(page, true, true);
      const missed = await give(page, false, true);
      await expect(page.locator(".sea-hint")).toHaveText(
        `${missed.sum} ${missed.value}. ${say.slip}`,
      );
      await page.keyboard.press("h");
      await expect(page.locator(".sea-hud strong")).toHaveText(say.points(4));
      // A pearl left out when the shark wakes is lost, and what is home stays.
      await give(page);
      await sleepThrough(page, say.caught);
      await expect(page.locator(".sea-hud strong")).toHaveText(say.points(4));
      await fits(page);
      await page.clock.fastForward(180_000);
      await expect(page.locator(".sea-over h1")).toHaveText(say.points(4));
      await expect(page.locator(".sea-over [data-act=start]")).toHaveText(say.again);
      await page.locator(".sea-over [data-act=start]").click();
      await expect(page.locator(".sea-hud strong")).toHaveText(say.points(0));
      expect(sockets).toEqual([]);
      expect(bad).toEqual([]);
      await context.close();
    });
  }

for (const motion of ["reduce", "no-preference"] as const)
  test(`the toy lagoon ${motion === "reduce" ? "holds still with reduced motion" : "drifts and breathes"}`, async ({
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
    await playGame(page, "nap");
    await page.getByLabel(WORDS.en.speed).selectOption("long");
    await page.locator(".sea-over [data-act=start]").click();
    // The count-in, then time for the pictures to be painted.
    await page.clock.runFor(4000);
    await page.waitForLoadState("networkidle");
    await page.clock.runFor(1000);
    const water = () =>
      page.locator(".sea-stage canvas").evaluate((c: HTMLCanvasElement) => c.toDataURL());
    const before = await water();
    await page.clock.runFor(700);
    expect((await water()) === before).toBe(motion === "reduce");
    for (const name of ["nap-back", "shark-nap", "fish-orange", "chest"])
      expect(pictures).toContain(`/sea/toy/${name}.webp`);
    expect(missing).toEqual([]);
    await context.close();
  });

test("a phone in English and a laptop in Hungarian share one shark, with every fish on the class screen", async ({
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
  await hostGame(host.page, "nap");
  await host.page.locator("[data-v=own-level]").click();
  await host.page.getByRole("button", { name: "Short" }).click();
  await host.page.locator("[data-act=start]").click();
  for (const p of [phone, laptop]) await expect(p.locator("[data-fact]")).toContainText("=");
  await reachable(phone);
  await reachable(laptop);
  const big = host.page.locator(".sea-class");
  await expect(big.locator("h1")).toHaveText("Shark Nap");
  await give(phone);
  await give(phone);
  await expect(phone.locator(".sea-hint")).toHaveText(WORDS.en.worth);
  await give(laptop, true, true);
  await give(laptop, true, true);
  await expect(laptop.locator(".sea-hint")).toHaveText(WORDS.hu.worth);
  await expect(big.locator(".sea-stage p")).toHaveText("2 out, 0 hiding");
  await phone.locator(".sea-act").click();
  await expect(phone.locator(".sea-hud strong")).toHaveText("3 points");
  await expect(big.locator("header b")).toHaveText("3 points");
  await expect(big.locator(".sea-stage p")).toHaveText("1 out, 1 hiding");
  await laptop.keyboard.press("h");
  await expect(laptop.locator(".sea-hud strong")).toHaveText("3 pont");
  await expect(big.locator("header b")).toHaveText("6 points");
  await expect(phone.locator(".sea-chips span")).toHaveCount(2);
  await expect(phone.locator(".sea-chips .me")).toHaveText(/You ?3$/);
  // The cross gives the host their page back, and the button puts the reef over it again.
  await host.page.getByRole("button", { name: WORDS.en.shut }).click();
  await expect(big).toHaveCount(0);
  await expect(host.page.locator(".scores").first()).toContainText("3 points");
  await host.page.getByRole("button", { name: WORDS.en.fill }).click();
  await expect(big.locator("header b")).toHaveText("6 points");
  for (const p of [phone, laptop, host.page]) await fits(p);
  for (const k of [host, ...kids]) await k.page.clock.fastForward(183_000);
  await expect(big).toHaveCount(0);
  for (const p of [phone, laptop]) await expect(p.locator(".sea")).toHaveCount(0);
  await expect(host.page.locator(".scores li")).toHaveCount(2);
  expect(bad).toEqual([]);
  for (const k of [host, ...kids]) await k.context.close();
});
