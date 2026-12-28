import { expect, type Page, test } from "@playwright/test";
import { hostGame, playGame, toHome } from "./support/picker.ts";
import { open, type Screen, solve } from "./support/screens.ts";

// Reef Builder, as the approved plan describes it: a right answer earns the coral shown, the child plants it on a free
// spot, three alike that touch bring a creature and free the other spots, a wrong answer loses that coral and shows the
// answer, the game ends at 4 minutes or a full reef, and it plays alone and in a Brain Arena with a class screen, in
// English and Hungarian, by touch and by keyboard.

const WORDS = {
  en: {
    name: "Reef Builder",
    comes: "Corals come",
    mixed: "All mixed",
    corals: ["anemone", "sea grass", "sponge", "shell"],
    creatures: (n: number) => `${n} ${n === 1 ? "creature" : "creatures"}`,
    tap: /^Tap a glowing spot for (an anemone|sea grass|a sponge|a shell)\.$/,
    took: (s: string, v: number, coral: string) =>
      `${s} = ${v}. The current took ${["an anemone", "sea grass", "a sponge", "a shell"][["anemone", "sea grass", "sponge", "shell"].indexOf(coral)]}.`,
    free: "The other spots are free again.",
    moved: /moved in!$/,
    early: "Answer the sum first, then plant.",
    plant: "Plant it!",
    spot: (row: number, at: number) => `Row ${row}, spot ${at}`,
    empty: "empty",
    full: "Your reef is full.",
    again: "Play again",
  },
  hu: {
    name: "Zátonyépítő",
    comes: "Így jönnek a korallok",
    mixed: "Teljesen vegyesen",
    corals: ["tengeri rózsa", "tengerifű", "szivacs", "kagyló"],
    creatures: (n: number) => `${n} lény`,
    tap: /^Koppints egy világító helyre: (tengeri rózsa|tengerifű|szivacs|kagyló)\.$/,
    took: (s: string, v: number, coral: string) => `${s} = ${v}. Az áramlat elvitte: ${coral}.`,
    free: "A többi hely újra szabad.",
    moved: /^Beköltözött egy (bohóchal|csikóhal|teknős|polip)!$/,
    early: "Előbb felelj, utána ültess.",
    plant: "Ültesd el!",
    spot: (row: number, at: number) => `Sor: ${row}, hely: ${at}`,
    empty: "üres",
    full: "Megtelt a zátonyod.",
    again: "Még egyszer",
  },
};
type Lang = keyof typeof WORDS;

const fact = async (page: Page) => (await page.locator("[data-fact]").textContent()) ?? "";
const coral = async (page: Page) =>
  (await page.locator(".reef-coral").getAttribute("aria-label")) ?? "";
const spot = (page: Page, i: number) => page.locator(`[data-spot="${i}"]`);

/** Answers the sum on the screen, on the number pad or the keyboard. */
async function give(page: Page, right = true, keys = false) {
  await expect(page.locator("[data-fact]")).toContainText("=");
  const asked = (await fact(page)).replace(" =", "");
  const value = solve(`${asked} = ?`) as number;
  const typed = String(value + (right ? 0 : 1));
  const shown = await coral(page);
  if (keys) {
    await page.keyboard.type(typed);
    await page.keyboard.press("Enter");
  } else {
    for (const ch of typed) await page.locator(`.sea [data-key="${ch}"]`).click();
    await page.locator('.sea [data-key="go"]').click();
  }
  // A sum is never asked twice running, so a new line says the answer was taken.
  await expect(page.locator("[data-fact]")).not.toHaveText(`${asked} =`);
  return { sum: asked, value, coral: shown };
}

/** Lets corals go by with wrong answers until the wanted one is next, then earns it and taps it into its spot. */
async function put(page: Page, lang: Lang, kind: number, at: number) {
  const wanted = WORDS[lang].corals[kind] as string;
  for (let i = 0; i < 60; i++) {
    await expect(page.locator("[data-fact]")).toContainText("=");
    if ((await coral(page)) === wanted) break;
    await give(page, false);
  }
  await give(page);
  await spot(page, at).click();
  await expect(page.locator("[data-fact]")).toContainText("=");
}

/**
 * Taps the middle of a bed as the still picture has it painted: a 1600 by 1000 picture that covers the water, so the
 * place comes from the picture and not from the spot laid over it.
 */
async function tapBed(page: Page, at: number) {
  // Bed centres read off public/sea/toy/reef-back.webp, in its own pixels.
  const rows = [
    [308, 495, 698, 902, 1104],
    [523, 489, 698, 905, 1112],
    [732, 481, 696, 906, 1118],
  ];
  const [y, ...xs] = rows[Math.floor(at / 4)] as number[];
  const box = await page.locator(".sea-stage canvas").boundingBox();
  if (!box) throw new Error("No water on the screen.");
  const k = Math.max(box.width / 1600, box.height / 1000);
  await page.mouse.click(
    box.x + box.width / 2 + ((xs[at % 4] as number) - 800) * k,
    box.y + box.height / 2 + ((y as number) - 500) * k,
  );
}

const fits = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);

/** The pad, the sum and every spot of the bed are whole on the screen without scrolling. */
const reachable = async (page: Page) => {
  for (const at of ['.sea [data-key="go"]', "[data-fact]", '[data-spot="0"]', '[data-spot="11"]'])
    await expect(page.locator(at)).toBeInViewport({ ratio: 1 });
};

for (const lang of ["en", "hu"] as const)
  for (const [device, width, height] of [
    ["phone", 360, 640],
    ["laptop", 1280, 800],
  ] as const) {
    test(`a child builds a reef alone on a ${device} in ${lang}`, async ({ browser }) => {
      const say = WORDS[lang];
      const { context, page } = await open(browser, { width, height, clock: true });
      const bad: string[] = [];
      const sockets: string[] = [];
      page.on("pageerror", (e) => bad.push(String(e)));
      page.on("websocket", (w) => sockets.push(w.url()));
      await toHome(page, lang);
      await playGame(page, "reef");
      await expect(page.locator(".sea-over h1")).toHaveText(say.name);
      await expect(page.getByLabel(say.comes)).toHaveValue("calm");
      await expect(page.locator(".sea-over [data-act=start]")).toBeInViewport({ ratio: 1 });
      await page.locator(".sea-over [data-act=start]").click();
      await expect(page.locator(".sea-over")).toBeHidden();
      await reachable(page);
      // Before the answer a tap plants nothing.
      await spot(page, 5).click({ force: true });
      await expect(page.locator(".sea-hint")).toHaveText(say.early);
      const first = await give(page);
      await expect(page.locator("[data-fact]")).toHaveText(say.plant);
      // The pad stays shut until the coral is planted.
      await expect(page.locator('.sea [data-key="go"]')).toBeDisabled();
      await expect(page.locator(".sea-hint")).toHaveText(say.tap);
      await tapBed(page, 5);
      await expect(spot(page, 5)).toHaveAttribute(
        "aria-label",
        `${say.spot(2, 2)}: ${first.coral}`,
      );
      const missed = await give(page, false);
      await expect(page.locator(".sea-hint")).toHaveText(
        say.took(missed.sum, missed.value, missed.coral),
      );
      await expect(spot(page, 5)).toHaveAttribute(
        "aria-label",
        `${say.spot(2, 2)}: ${first.coral}`,
      );
      // Three alike in the back row: the creature moves in where the last one went.
      const kind = say.corals.indexOf(first.coral) === 0 ? 1 : 0;
      for (const at of [0, 1, 2]) await put(page, lang, kind, at);
      await expect(page.locator(".sea-hud strong")).toHaveText(say.creatures(1));
      await expect(page.locator(".sea-big")).toHaveText(say.moved);
      await expect(page.locator(".sea-hint")).toHaveText(say.free);
      for (const at of [0, 1])
        await expect(spot(page, at)).toHaveAttribute(
          "aria-label",
          `${say.spot(1, at + 1)}: ${say.empty}`,
        );
      // By keyboard: the first free spot takes the focus, the arrows move past taken spots and Enter plants.
      const keyed = await give(page, true, true);
      await expect(spot(page, 0)).toBeFocused();
      await page.keyboard.press("ArrowRight");
      await expect(spot(page, 1)).toBeFocused();
      await page.keyboard.press("ArrowRight");
      await expect(spot(page, 3)).toBeFocused();
      await page.keyboard.press("ArrowDown");
      await expect(spot(page, 7)).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(spot(page, 7)).toHaveAttribute(
        "aria-label",
        `${say.spot(2, 4)}: ${keyed.coral}`,
      );
      await give(page, false, true);
      await fits(page);
      await page.clock.fastForward(240_000);
      await expect(page.locator(".sea-over h1")).toHaveText(say.creatures(1));
      await expect(page.locator(".sea-over [data-act=start]")).toHaveText(say.again);
      await page.locator(".sea-over [data-act=start]").click();
      await expect(page.locator(".sea-hud strong")).toHaveText(say.creatures(0));
      expect(sockets).toEqual([]);
      expect(bad).toEqual([]);
      await context.close();
    });
  }

for (const motion of ["reduce", "no-preference"] as const)
  test(`the toy lagoon ${motion === "reduce" ? "holds still with reduced motion" : "drifts and sways"}`, async ({
    browser,
  }) => {
    // A screen this tall would cut off the outer beds if the picture only covered the water.
    const { context, page } = await open(browser, { width: 344, height: 882, clock: true });
    await page.emulateMedia({ reducedMotion: motion });
    const pictures: string[] = [];
    const missing: string[] = [];
    page.on("response", (r) => {
      const path = new URL(r.url()).pathname;
      if (!path.startsWith("/sea/")) return;
      pictures.push(path);
      // A picture that is gone is answered with the page itself.
      if (r.headers()["content-type"] !== "image/webp") missing.push(path);
    });
    await toHome(page);
    await playGame(page, "reef");
    await page.locator(".sea-over [data-act=start]").click();
    await expect(page.locator(".sea-over")).toBeHidden({ timeout: 10_000 });
    await reachable(page);
    for (const at of [3, 8]) await expect(spot(page, at)).toBeInViewport({ ratio: 1 });
    await give(page);
    await spot(page, 5).click();
    // Time for the pictures to be painted and for the planted coral to stand.
    await page.waitForLoadState("networkidle");
    await page.clock.runFor(2000);
    const water = () =>
      page.locator(".sea-stage canvas").evaluate((c: HTMLCanvasElement) => c.toDataURL());
    const before = await water();
    await page.clock.runFor(700);
    expect((await water()) === before).toBe(motion === "reduce");
    for (const name of ["reef-back", "seahorse", "fish-orange"])
      expect(pictures).toContain(`/sea/toy/${name}.webp`);
    expect(missing).toEqual([]);
    await context.close();
  });

test("a full reef ends a game played alone before the time does", async ({ browser }) => {
  const { context, page } = await open(browser, { width: 1280, height: 800, clock: true });
  await toHome(page);
  await playGame(page, "reef");
  await page.getByLabel(WORDS.en.comes).selectOption({ label: WORDS.en.mixed });
  await page.locator(".sea-over [data-act=start]").click();
  await expect(page.locator(".sea-over")).toBeHidden();
  // Neighbours never match, so nothing merges and every spot stays taken.
  const bed = [0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1];
  for (const [at, kind] of bed.entries()) {
    if (at < 11) await put(page, "en", kind, at);
    else {
      for (let i = 0; i < 60 && (await coral(page)) !== WORDS.en.corals[kind]; i++)
        await give(page, false);
      await give(page);
      await spot(page, at).click();
    }
  }
  await expect(page.locator(".sea-over h1 + p")).toHaveText(WORDS.en.full);
  // The approved first screen stamps every finished solo game.
  await expect(page.locator(".sea-over .stamps")).toHaveText("1 of 20 stamps");
  await expect(page.locator(".sea-over h1")).toHaveText("0 creatures");
  await context.close();
});

test("a phone in English and a laptop in Hungarian fill one class reef", async ({ browser }) => {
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
  await hostGame(host.page, "reef");
  await host.page.locator("[data-v=own-level]").click();
  await host.page.getByRole("button", { name: WORDS.en.mixed }).click();
  await host.page.locator("[data-act=start]").click();
  // The first sum waits for the countdown, which takes most of the default timeout.
  for (const p of [phone, laptop])
    await expect(p.locator("[data-fact]")).toContainText("=", { timeout: 10_000 });
  await reachable(phone);
  await reachable(laptop);
  // Where there is room, the other children's places stand below the front beds, clear of them.
  await expect(laptop.locator(".sea-chips span")).toHaveCount(2);
  const low = async (at: string) => (await laptop.locator(at).first().boundingBox())?.y ?? 0;
  expect(await low(".sea-chips span")).toBeGreaterThan(await low('[data-spot="11"]'));
  const big = host.page.locator(".sea-class");
  await expect(big.locator("h1")).toHaveText("Reef Builder");
  await expect(big.locator("header b")).toHaveText("0 creatures");
  await expect(big.locator(".sea-stage p")).toHaveText("Whales: 0");
  for (const at of [0, 1, 2]) await put(phone, "en", 0, at);
  await expect(phone.locator(".sea-hud strong")).toHaveText("1 creature");
  await expect(big.locator("header b")).toHaveText("1 creature");
  for (const at of [4, 5, 6]) await put(laptop, "hu", 1, at);
  await expect(laptop.locator(".sea-hud strong")).toHaveText("1 lény");
  await expect(big.locator("header b")).toHaveText("2 creatures");
  await expect(phone.locator(".sea-chips span")).toHaveCount(2);
  await expect(phone.locator(".sea-chips .me")).toHaveText(/You ?1$/);
  // The cross gives the host their page back, and the button puts the reef over it again.
  await host.page.getByRole("button", { name: "Back to the page" }).click();
  await expect(big).toHaveCount(0);
  await expect(host.page.locator(".scores").first()).toContainText(/1 creature/);
  await host.page.getByRole("button", { name: "Fill the page" }).click();
  await expect(big.locator("header b")).toHaveText("2 creatures");
  for (const p of [phone, laptop, host.page]) await fits(p);
  for (const k of [host, ...kids]) await k.page.clock.fastForward(243_000);
  await expect(big).toHaveCount(0);
  for (const p of [phone, laptop]) await expect(p.locator(".sea")).toHaveCount(0);
  await expect(host.page.locator(".scores li")).toHaveCount(2);
  expect(bad).toEqual([]);
  for (const k of [host, ...kids]) await k.context.close();
});
