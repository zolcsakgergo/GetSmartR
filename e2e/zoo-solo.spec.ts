import { expect, type Page, test } from "@playwright/test";
import { choose, playGame, toHome } from "./support/picker.ts";
import { open } from "./support/screens.ts";
import { answerTo, card, doing, paces, picture, play, solved } from "./support/zoo.ts";

// Zoo Escape alone, from Home: the class race's rules with no room and no rivals (approved plan).

/** Gets to the game cards through the warm-up, as any new tab does. */
async function toMenu(page: Page, lang: "en" | "hu" = "en"): Promise<void> {
  await toHome(page, lang);
}

/** The 3-minute race, 24 paces to the waterfall; solo offers the 5-minute one of 56 first. */
const short = (page: Page, lang: "en" | "hu" = "en") =>
  page.getByLabel(lang === "en" ? "Race length" : "A verseny hossza").selectOption("3");

async function start(page: Page, lang: "en" | "hu" = "en", minutes: 3 | 5 = 5) {
  await toMenu(page, lang);
  await playGame(page, "zoo");
  if (minutes === 3) await short(page, lang);
  await page.locator("[data-act=start]").click();
  await card(page);
}

/** Nothing on the page is wider than the screen. */
const fits = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);

/** GETS-174: whole on screen without scrolling and with nothing over it, as the full-page race once lay over the rewards. */
const atHand = async (page: Page, part: string) => {
  await expect(page.locator(part)).toBeInViewport({ ratio: 1 });
  await page.locator(part).click({ trial: true });
};

for (const lang of ["en", "hu"] as const) {
  test(`a child reaches the waterfall alone in ${lang} with quick answers, and plays again from the gate`, async ({
    browser,
  }) => {
    const kid = await open(browser, { width: 360 });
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
    await choose(page, "zoo");
    await expect(page.locator('[data-game="zoo"] h2')).toHaveText(
      lang === "en" ? "Zoo Escape" : "Szökés az állatkertből",
    );
    expect(zooFiles).toEqual([]);
    await playGame(page, "zoo");
    await short(page, lang);
    await page.locator("[data-act=start]").click();
    await card(page);
    expect(zooFiles.some((u) => u.includes("/assets/zoo-solo-"))).toBe(true);
    await paces(page, 0);
    // No classmates: one dot on the corner map, and no rival to measure against.
    await expect(page.locator(".zoo-mini i")).toHaveCount(1);
    await expect(page.locator(".zoo-say b")).toHaveText(
      lang === "en" ? "24 to the waterfall" : "Még 24 lépés a vízesésig",
    );
    await fits(page);
    // The word on the submit key keeps clear of its border, and makes no other key too small for a finger.
    const pad = await page.locator(".zoo-pad").evaluate((el) => {
      const keys = [...el.querySelectorAll("button")];
      const submit = keys.at(-1) as HTMLElement;
      const word = document.createRange();
      word.selectNodeContents(submit);
      const [key, text] = [submit.getBoundingClientRect(), word.getBoundingClientRect()];
      const border = Number.parseFloat(getComputedStyle(submit).borderLeftWidth);
      return {
        room: Math.min(text.left - key.left, key.right - text.right) - border,
        narrowest: Math.min(...keys.map((k) => k.getBoundingClientRect().width)),
      };
    });
    expect(pad.room).toBeGreaterThanOrEqual(4);
    expect(pad.narrowest).toBeGreaterThanOrEqual(44);
    // Eight answers, each inside the first third of its card's time, run 3 paces each.
    for (let n = 1; n <= 8; n++) {
      await play(page);
      await paces(page, n * 3);
      // A boost dashes the animal along its stones.
      if (n === 1) await doing(page, "dash");
    }
    await expect(page.locator(".zoo-say b")).toHaveText(
      lang === "en" ? "You reached the waterfall!" : "Elérted a vízesést!",
    );
    await expect(page.locator(".zoo-stage")).toHaveClass(/escaped/);
    await expect(page.locator(".zoo form")).toBeHidden();
    // The finished race earns its star and offers the next game; a new race clears both.
    for (const part of [".stamps .stamp.on", "[data-next]", "[data-act=again]", "[data-act=home]"])
      await atHand(page, part);
    // GETS-174: the result heading receives focus and the phone deck offers the next game immediately.
    await expect(page.locator(".zoo-say b")).toBeFocused();
    await expect(page.locator("[data-next]")).toHaveAttribute("data-next", "nap");
    await fits(page);
    await page.locator("[data-act=again]").click();
    await card(page);
    await paces(page, 0);
    await expect(page.locator("[data-next]")).toHaveCount(0);
    expect(sockets).toEqual([]);
    expect(bad).toEqual([]);
    await kid.context.close();
  });
}

test("missed sums return, and three unsolved hold the child until a right answer that earns nothing", async ({
  browser,
}) => {
  const kid = await open(browser, { width: 390 });
  const { page } = kid;
  await start(page);
  const stage = page.locator(".zoo-stage");
  const missed = await play(page, false);
  // Without a leaf shield a miss trips the runner.
  await doing(page, "trip");
  await expect(page.locator(".zoo-say b")).toHaveText(solved(missed));
  await expect(page.locator(".zoo-say small")).toHaveText("It will come back.");
  await expect(stage).toHaveAttribute("data-cart", "1");
  await play(page);
  await play(page);
  expect(await card(page)).toBe(missed);
  await play(page);
  // The third right answer in a row also lights a crate, which takes the words under the stage.
  await expect(page.locator(".zoo-say b")).toHaveText("Crack the crate!");
  await expect(stage).toHaveAttribute("data-cart", "0");
  await paces(page, 9);
  await play(page, false);
  await play(page, false);
  await play(page, false);
  await expect(stage).toHaveAttribute("data-cart", "3");
  await expect(page.locator(".zoo-say small")).toHaveText("Solve a harder sum to swing free.");
  // The miss that brings the buggy puts the vine on offer; left alone, the usual card frees the child as before.
  await expect(page.locator(".zoo-fork button:visible b")).toHaveText([
    "Vine swing",
    "My usual sum",
  ]);
  await play(page);
  await expect(page.locator(".zoo-say b")).toHaveText("You are free!");
  await expect(stage).toHaveAttribute("data-cart", "0");
  await paces(page, 9);
  await kid.context.close();
});

// Reported bug: the runner stood still from the end of one step to the next right answer.
test("the animal keeps hopping while the child thinks", async ({ browser }) => {
  const kid = await open(browser, { width: 390 });
  const { page } = kid;
  await start(page);
  await play(page);
  // The next card is up, so the step, at most 1.5 s, and the 3 s pause are over.
  await card(page);
  const was = await picture(page);
  await expect.poll(() => picture(page), { intervals: [100] }).not.toBe(was);
  await kid.context.close();
});

// Reported bug: in the 5-minute race the runner crossed the drawn finish line with two answers still to give.
test("the finish line is crossed only on the answer that ends the race", async ({ browser }) => {
  test.setTimeout(150_000);
  const kid = await open(browser, { width: 1366, height: 768, clock: true });
  const { page } = kid;
  // Poses jump, so each look is at where things end up and not part way through a step.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await toMenu(page);
  await playGame(page, "zoo");
  await page.locator("[data-act=start]").click();
  await page.clock.runFor(3_500);
  /** The pace the animal is drawn at; the board's painted line lies at the course's last. */
  const drawnAt = async () => Number(await page.locator(".zoo-stage").getAttribute("data-at"));
  const home = page.locator(".zoo-stage.escaped");
  // 56 paces at up to 3 an answer, and the crates and stones nobody takes.
  for (let n = 0; n < 24 && !(await home.count()); n++) {
    expect(await drawnAt(), `before answer ${n + 1}`).toBeLessThan(56);
    await play(page);
    await page.clock.runFor(3_200);
    if (await page.locator(".zoo-fork").isVisible()) await page.clock.runFor(5_100);
  }
  await expect(home).toHaveCount(1);
  await expect.poll(drawnAt).toBe(56);
  await kid.context.close();
});

test("after five minutes the round ends short of the waterfall and can be replayed", async ({
  browser,
}) => {
  const kid = await open(browser, { width: 320, height: 568, clock: true });
  const { page } = kid;
  await toMenu(page);
  await playGame(page, "zoo");
  await page.locator("[data-act=start]").click();
  await page.clock.fastForward(3_500);
  // Three sums and a cracked crate, so the finish has a harder sum to list.
  for (let n = 0; n < 3; n++) await play(page);
  await page.locator(".zoo-fork button").first().click();
  await play(page);
  // Past three minutes the race is still on.
  await page.clock.fastForward(181_000);
  await expect(page.locator(".zoo form")).toBeVisible();
  await page.clock.fastForward(120_000);
  await expect(page.locator(".zoo form")).toBeHidden();
  await expect(page.locator(".zoo-say b")).toHaveText("Round over.");
  await expect(page.locator(".zoo-say b")).toBeFocused();
  await atHand(page, ".stamps .stamp.on");
  await atHand(page, "[data-next]");
  const top = (part: string) =>
    page.locator(part).evaluate((el) => Math.round(el.getBoundingClientRect().top));
  await expect(page.locator(".zoo-cracked li")).toHaveCount(1);
  expect(await top(".zoo-cracked")).toBeGreaterThan(await top("[data-act=home]"));
  // On its side the results are a column of their own, as tall as the screen.
  await page.setViewportSize({ width: 844, height: 390 });
  expect((await page.locator(".zoo-dock").boundingBox())?.height).toBe(390);
  await atHand(page, ".stamps .stamp.on");
  await atHand(page, "[data-next]");
  await page.setViewportSize({ width: 320, height: 568 });
  const stamp = await page.locator(".stamps").innerText();
  await paces(page, 15);
  await page.locator("[data-act=again]").click();
  await page.clock.fastForward(3_500);
  await card(page);
  await paces(page, 0);
  await page.clock.fastForward(301_000);
  await expect(page.locator(".stamps")).toHaveText(stamp);
  await kid.context.close();
});

test("a reload leaves nothing of the run: the tab starts at home and a new run is clean", async ({
  browser,
}) => {
  const kid = await open(browser, { width: 390 });
  const { page } = kid;
  await start(page);
  const keys = () => page.evaluate(() => Object.keys(sessionStorage).sort());
  const before = await keys();
  await play(page);
  expect(await keys()).toEqual(before);
  await page.reload();
  await page.waitForSelector(".home");
  await playGame(page, "zoo");
  await paces(page, 0);
  await kid.context.close();
});

// Approved plan: a child alone races their last race of the same length, kept in the page's memory only.
test("a child alone races a pale copy of their last race, which runs as they ran then", async ({
  browser,
}) => {
  const kid = await open(browser, { width: 390, clock: true });
  const { page } = kid;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await toMenu(page);
  await playGame(page, "zoo");
  await short(page);
  // Only the test moves the page's time from here, so the moment of every pace is exact.
  await page.clock.pauseAt(Date.now() + 60_000);
  const now = () => page.evaluate(() => Date.now());
  const copy = page.locator(".zoo-mini .ghost");
  const spot = (dot: string) =>
    page.locator(`.zoo-mini .${dot}`).evaluate((el) => (el as HTMLElement).style.cssText);
  const line = page.locator(".zoo-say b");
  /** Presses `act` and answers how far the race's Go is after it, on the page's clock. */
  const race = async (act: "start" | "again") => {
    const go = (await now()) + 3_000;
    await page.locator(`[data-act=${act}]`).click();
    await page.clock.runFor(3_000);
    return go;
  };

  let go = await race("start");
  await expect(copy).toHaveCount(0);
  /** When each answer of the first race ran, in ms after Go, and how far the child then was. */
  const ran: { ms: number; paces: number; spot: string }[] = [];
  const gate = await spot("you");
  for (let n = 0; n < 12 && !(await page.locator(".zoo-stage.escaped").count()); n++) {
    // The pause between cards, then an offer left to run out.
    if (n) await page.clock.runFor(3_100);
    if (await page.locator(".zoo-fork").isVisible()) await page.clock.runFor(5_100);
    await page.clock.runFor(2_000);
    await play(page);
    const trail = (await page.locator(".zoo-mini").getAttribute("aria-label")) as string;
    ran.push({
      ms: (await now()) - go,
      paces: Number(/You are (\d+)/.exec(trail)?.[1]),
      spot: await spot("you"),
    });
  }
  const [first, home] = [ran[0], ran.at(-1)] as [(typeof ran)[number], (typeof ran)[number]];
  expect(home.paces).toBe(24);
  await expect(copy).toHaveCount(0);

  go = await race("again");
  // The child's own animal, pale, on the corner map and in no count of racers.
  const animal = (await page.locator(".zoo-mini .you").getAttribute("class"))?.split(" ")[0];
  await expect(copy).toHaveClass(`${animal} ghost`);
  await expect(copy).toHaveCSS("opacity", "0.55");
  await paces(page, 0);
  await expect(line).toHaveText("Level with your last race");
  const until = async (ms: number) => page.clock.runFor(go + ms - (await now()));
  await until(first.ms - 300);
  expect(await spot("ghost")).toBe(gate);
  await until(first.ms + 300);
  expect(await spot("ghost")).toBe(first.spot);
  await expect(line).toHaveText(`${first.paces} paces behind your last race`);
  await until(home.ms - 300);
  expect(await spot("ghost")).not.toBe(home.spot);
  await until(home.ms + 300);
  expect(await spot("ghost")).toBe(home.spot);
  await expect(line).toHaveText("24 paces behind your last race");

  await until(180_300);
  await expect(line).toHaveText("Round over.");
  const seconds = Math.ceil(home.ms / 1000);
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  await expect(page.locator(".zoo-say small")).toHaveText(
    `This time: 0 paces. Your last race: waterfall in ${clock}.`,
  );

  // Another length has no race to run against, and a reload forgets the one there was.
  await page.getByLabel("Race length").selectOption("5");
  await race("again");
  await card(page);
  await expect(copy).toHaveCount(0);
  await page.clock.resume();
  await page.reload();
  await page.waitForSelector(".home");
  await playGame(page, "zoo");
  await short(page);
  await page.locator("[data-act=start]").click();
  await card(page);
  await expect(copy).toHaveCount(0);
  await kid.context.close();
});

test("with reduced motion nothing animates and the race still moves", async ({ browser }) => {
  const kid = await open(browser, { width: 390 });
  const { page } = kid;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await start(page);
  await play(page);
  await paces(page, 3);
  expect(
    await page.evaluate(
      () => document.querySelector(".zoo")?.getAnimations({ subtree: true }).length,
    ),
  ).toBe(0);
  // The board too stands still until the race changes it.
  await card(page);
  const was = await picture(page);
  await page.waitForTimeout(500);
  expect(await picture(page)).toBe(was);
  await kid.context.close();
});

test("a 360 px touch screen plays on the number pad without opening a keyboard", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 360, height: 740 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await page.goto("/");
  await page.waitForSelector(".home");
  await start(page);
  await expect(page.locator(".zoo input")).toHaveAttribute("inputmode", "none");
  // A screen reader hears the sum on the focused box.
  await expect(page.locator(".zoo input")).toHaveAccessibleName(await card(page));
  const value = String(answerTo(await card(page)));
  const key = (name: string) => page.locator(".zoo-pad button", { hasText: name });
  // A wrong digit taken back with the delete key still sends the right number.
  await key("9").tap();
  await page.getByRole("button", { name: "Delete" }).tap();
  for (const digit of value) await key(digit).tap();
  await expect(page.locator(".zoo input")).toHaveValue(value);
  // The next sum is read out too: the box, focused all along, takes the focus afresh for it.
  await page.locator(".zoo input").evaluate((input) => {
    input.addEventListener("focus", () => input.setAttribute("data-heard", ""));
  });
  await key("Go").tap();
  await paces(page, 3);
  await expect(page.locator(".zoo input")).toHaveAccessibleName(await card(page));
  await expect(page.locator(".zoo input")).toHaveAttribute("data-heard");
  await expect(page.locator(".zoo input")).toBeFocused();
  await fits(page);
  // Keys stay at least 44 px for a child's finger.
  for (const box of await page
    .locator(".zoo-pad button")
    .evaluateAll((all) => all.map((b) => b.getBoundingClientRect().toJSON()))) {
    expect(box.width).toBeGreaterThanOrEqual(44);
    // The approved toy-map plan: keys at least 56 px tall on a phone.
    expect(box.height).toBeGreaterThanOrEqual(56);
  }
  await context.close();
});

// Approved plan: solo asks for a starting level, "sums to 20" unless the child picks another.
for (const lang of ["en", "hu"] as const) {
  test(`solo starts at the level the child picks, with doubles and halves in ${lang}`, async ({
    browser,
  }) => {
    const kid = await open(browser, { width: 360 });
    const { page } = kid;
    await toMenu(page, lang);
    await playGame(page, "zoo");
    const chooser = page.getByLabel(lang === "en" ? "Start at" : "Kezdő szint");
    await expect(chooser).toHaveValue("2");
    await expect(chooser.locator("option")).toHaveText(
      lang === "en"
        ? [
            "Sums to 10",
            "Doubles and halves",
            "Sums to 20",
            "Easy tables",
            "All tables",
            "Hard tables",
          ]
        : [
            "Számolás 10-ig",
            "Duplázás és felezés",
            "Számolás 20-ig",
            "Könnyű szorzótáblák",
            "Minden szorzótábla",
            "Nehéz szorzótáblák",
          ],
    );
    await chooser.selectOption("1");
    await page.locator("[data-act=start]").click();
    const first = await card(page);
    expect(first).toMatch(lang === "en" ? /^(Double|Half of) \d+ =$/ : /^\d+ (kétszerese|fele) =$/);
    await expect(chooser).toBeHidden();
    await fits(page);
    await play(page);
    await paces(page, 3);
    await expect(page.locator(".zoo-say small")).toHaveText(solved(first));
    await kid.context.close();
  });
}

// Approved plan: usable at 200% zoom, which gives a 1280 × 720 window half as many CSS pixels each way.
test("at 200% zoom the race fits across and every key can be reached", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 640, height: 360 },
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  await page.goto("/");
  await page.waitForSelector(".home");
  await start(page);
  await fits(page);
  const value = String(answerTo(await card(page)));
  for (const digit of value) await page.locator(".zoo-pad button", { hasText: digit }).click();
  await page.locator(".zoo-pad button", { hasText: "Go" }).click();
  await paces(page, 3);
  await fits(page);
  await context.close();
});

// The approved cracked-crates plan: three right answers in a row light a crate that offers two boosts in one fixed
// order for 8 seconds. A pick brings a harder sum, which pays 3 extra paces and starts the boost by itself.
test("a child alone cracks a crate for the leaf shield, passes the next one up and keeps the usual sum", async ({
  browser,
}) => {
  const kid = await open(browser, { width: 360 });
  const { page } = kid;
  const bad: string[] = [];
  page.on("pageerror", (e) => bad.push(String(e)));
  await start(page);
  const lights = page.locator(".zoo-item");
  const offer = page.locator(".zoo-fork");
  const boosts = offer.locator("button:visible b");
  const say = page.locator(".zoo-say b");
  await expect(lights).toHaveAccessibleName("Lights: 0 of 3");
  await play(page);
  await expect(lights).toHaveAccessibleName("Lights: 1 of 3");
  await play(page);
  await play(page);
  await expect(boosts).toHaveText(["Leaf shield", "Tortoise time", "My usual sum"]);
  await expect(say).toHaveText("Crack the crate!");
  await expect(page.locator("[data-fact]")).toBeHidden();
  await fits(page);
  // No boost has the focus, so a habit of pressing Enter after a sum takes nothing.
  await page.keyboard.press("Enter");
  await expect(offer).toBeVisible();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(offer).toBeHidden();
  await expect(say).toHaveText("Harder sum!");
  await expect(page.locator(".zoo-say small")).toHaveText("Get it right for Leaf shield.");
  await play(page);
  // 9 paces, then 3 for the speed and 3 for the harder sum.
  await paces(page, 15);
  await expect(page.locator(".zoo-work")).toHaveText("Leaf shield");
  await card(page);
  await play(page, false);
  // The leaf takes the fall: it is drawn round the runner, who neither trips nor stops.
  await doing(page, "guard");
  await expect(page.locator(".zoo-say small")).toHaveText("The leaf took the fall: no buggy.");
  await expect(page.locator(".zoo-stage")).toHaveAttribute("data-cart", "0");
  // Three more, the missed sum among them, light the next crate: the next two boosts in the list.
  for (let n = 0; n < 3; n++) await play(page);
  await expect(boosts).toHaveText(["Wise owl", "Golden acorn", "My usual sum"]);
  await offer.getByRole("button", { name: "My usual sum" }).click();
  await expect(offer).toBeHidden();
  await play(page, true);
  expect(bad).toEqual([]);
  await kid.context.close();
});

test("a crate nobody cracks gives the usual card after eight seconds, in Hungarian and without motion", async ({
  browser,
}) => {
  const kid = await open(browser, { width: 390, clock: true });
  const { page } = kid;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await start(page, "hu", 3);
  for (let n = 0; n < 3; n++) await play(page);
  const offer = page.locator(".zoo-fork");
  await expect(offer).toBeVisible();
  // A second short of the eight the offer is still there; the assertions below take the rest.
  await page.clock.runFor(7_000);
  await expect(offer.locator("button:visible b")).toHaveText([
    "Levélpajzs",
    "Teknősidő",
    "Sima feladat",
  ]);
  await expect(page.locator(".zoo-say b")).toHaveText("Törd fel a ládát!");
  expect(
    await page.evaluate(
      () => document.querySelector(".zoo")?.getAnimations({ subtree: true }).length,
    ),
  ).toBe(0);
  await page.clock.runFor(1_500);
  await expect(offer).toBeHidden({ timeout: 500 });
  await play(page);
  await paces(page, 12);
  await kid.context.close();
});

// The approved full-page race plan: from the countdown the race takes the page, with every key, the sum and the race
// on screen without scrolling at these five sizes, and the cross gives the page back.
test("the race fills the page without scrolling on phones, tablets and laptops", async ({
  browser,
}) => {
  const kid = await open(browser, { width: 390 });
  const { page } = kid;
  await start(page);
  for (const [width, height] of [
    [360, 640],
    [390, 844],
    [844, 390],
    [1366, 768],
    [1920, 1080],
  ] as const) {
    await page.setViewportSize({ width, height });
    const outside = await page.evaluate(() => {
      const parts = [
        ...document.querySelectorAll(".zoo-stage, .zoo [data-fact], .zoo-pad button"),
      ].filter((el) => {
        const r = el.getBoundingClientRect();
        return (
          !r.height || r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth
        );
      });
      return {
        parts: parts.map((el) => el.outerHTML.slice(0, 60)),
        scroll: document.documentElement.scrollHeight - innerHeight,
      };
    });
    expect(outside, `${width} × ${height}`).toEqual({ parts: [], scroll: 0 });
  }
  // Leaving mid-race: the cross first, then Back, which waits under the race.
  const back = page.locator("[data-act=home]");
  await expect(back).toBeHidden();
  await page.getByRole("button", { name: "Back to the page" }).click();
  await expect(page.locator(".zoo-fill")).toHaveCount(0);
  await back.click({ trial: true });
  await expect(page.locator(".wordmark")).toBeVisible();
  await page.getByRole("button", { name: "Fill the page" }).click();
  await expect(page.locator(".zoo-fill")).toHaveCount(1);
  await kid.context.close();
});

// Source: after a click on the race, typed digits and Enter still reach the answer box, so a child need not refocus it.
test("typing after a click elsewhere on the race still answers the card", async ({ browser }) => {
  const kid = await open(browser, { width: 390 });
  const { page } = kid;
  await start(page);
  const shown = await card(page);
  await page.locator(".zoo-stage").click({ position: { x: 4, y: 4 } });
  const digits = String(answerTo(shown));
  await page.keyboard.type(digits);
  await expect(page.locator(".zoo input")).toHaveValue(digits);
  await page.keyboard.press("Backspace");
  await expect(page.locator(".zoo input")).toHaveValue(digits.slice(0, -1));
  await page.keyboard.type(digits.slice(-1));
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-fact]")).not.toHaveText(shown);
  await kid.context.close();
});

// The approved toy-map plan: a corner map shows the racers, and a press opens the whole board.
test("the corner map opens the whole board and Escape closes it, leaving the race filled", async ({
  browser,
}) => {
  const kid = await open(browser, { width: 390 });
  const { page } = kid;
  await start(page);
  const map = page.locator(".zoo-mini");
  const close = await picture(page);
  await map.click();
  await expect(map).toHaveAttribute("aria-pressed", "true");
  expect(await picture(page)).not.toBe(close);
  await page.keyboard.press("Escape");
  await expect(map).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".zoo-fill")).toHaveCount(1);
  await kid.context.close();
});

// Source: a golden acorn picked from a crate shows its name and its note on the child's screen, and the next right
// answer counts double: its paces are twice those of an ordinary quick right answer.
test("a golden acorn shows its name and note, and the next right answer's paces double", async ({
  browser,
}) => {
  const kid = await open(browser, { width: 360 });
  const { page } = kid;
  const bad: string[] = [];
  page.on("pageerror", (e) => bad.push(String(e)));
  await start(page);
  const offer = page.locator(".zoo-fork");
  const boosts = offer.locator("button:visible b");
  const pace = async () =>
    Number(
      (await page.locator(".zoo-mini").getAttribute("aria-label"))?.match(/You are (\d+) of/)?.[1],
    );
  for (let n = 0; n < 3; n++) await play(page);
  await expect(boosts).toHaveText(["Leaf shield", "Tortoise time", "My usual sum"]);
  await offer.getByRole("button", { name: "My usual sum" }).click();
  await expect(offer).toBeHidden();
  // Three quick answers light the next crate before the stones at 20 are offered; the first one is an ordinary run.
  let ordinary = 0;
  for (let n = 0; n < 3; n++) {
    const was = await pace();
    await play(page);
    if (n === 0) ordinary = (await pace()) - was;
  }
  expect(ordinary).toBeGreaterThan(0);
  await expect(boosts).toHaveText(["Wise owl", "Golden acorn", "My usual sum"]);
  await offer.getByRole("button", { name: "Golden acorn" }).click();
  await expect(offer).toBeHidden();
  await expect(page.locator(".zoo-say small")).toHaveText("Get it right for Golden acorn.");
  // The first answer after the pick is the harder sum the acorn asks for; the right answer after it is the doubled one.
  await play(page);
  const doubled = await pace();
  await play(page);
  expect((await pace()) - doubled).toBe(2 * ordinary);
  expect(bad).toEqual([]);
  await kid.context.close();
});

// Source: a missed stepping stone gains no paces; the paces already landed stay on screen.
test("a missed stepping stone gains no paces", async ({ browser }) => {
  test.setTimeout(180_000);
  const kid = await open(browser, { width: 360 });
  const { page } = kid;
  const bad: string[] = [];
  page.on("pageerror", (e) => bad.push(String(e)));
  await start(page);
  const offer = page.locator(".zoo-fork");
  const pace = async () =>
    Number(
      (await page.locator(".zoo-mini").getAttribute("aria-label"))?.match(/You are (\d+) of/)?.[1],
    );
  // Quick answers to the first stones at 20; each crate on the way is left with its usual sum.
  while ((await pace()) < 20) {
    await play(page);
    if (await offer.isVisible()) await offer.getByRole("button", { name: "My usual sum" }).click();
  }
  await expect(offer.getByRole("button", { name: "2 stones +5" })).toBeVisible();
  await offer.getByRole("button", { name: "2 stones +5" }).click();
  await expect(offer).toBeHidden();
  const before = await pace();
  await play(page, false);
  await expect.poll(pace).toBe(before);
  expect(bad).toEqual([]);
  await kid.context.close();
});
