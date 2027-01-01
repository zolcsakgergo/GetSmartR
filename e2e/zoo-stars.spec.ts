import { expect, type Page, test } from "@playwright/test";
import { hostGame } from "./support/picker.ts";
import { open } from "./support/screens.ts";
import { card, play } from "./support/zoo.ts";

// The approved class-stars plan shares one goal without changing the race's places.
test("two children and the class screen share stars and light the waterfall", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const host = await open(browser, { width: 1280, height: 800, clipboard: true });
  await host.page.locator("[data-act=host]").click();
  await host.page.locator("[data-act=copy]").click();
  const link = await host.page.evaluate(() => navigator.clipboard.readText());
  const kids = await Promise.all([
    open(browser, { path: link, width: 390, height: 844 }),
    open(browser, { path: link, width: 1024, height: 768 }),
  ]);
  await kids[1].page.locator('[data-lang="hu"]').click();
  for (const k of kids) await k.page.locator("[data-act=knock]").click();
  await expect(host.page.locator(".knocks li")).toHaveCount(2);
  await host.page.locator("[data-act=admitAll]").click();
  await hostGame(host.page, "zoo");
  await host.page.locator("[data-v=own-level]").click();
  await host.page.getByRole("button", { name: "3 minutes" }).click();
  await host.page.locator("[data-act=start]").click();
  await Promise.all(kids.map((k) => card(k.page)));
  for (const k of kids) await expect(k.page.locator(".zoo-stars span")).toHaveText("★ 0 / 1");
  await kids[0].page.emulateMedia({ reducedMotion: "reduce" });
  await kids[0].page.locator(".zoo-mini").click();
  const waterfall = () =>
    kids[0].page.locator(".zoo-stage canvas").evaluate((canvas) => {
      const c = canvas as HTMLCanvasElement;
      return Array.from(
        (c.getContext("2d") as CanvasRenderingContext2D).getImageData(
          0,
          0,
          c.width,
          Math.floor(c.height / 5),
        ).data,
      );
    });
  const before = await waterfall();
  for (let i = 0; i < 3; i++) await play(kids[0].page);
  await kids[0].page.locator('.zoo-fork button[data-boost="1"]').click();
  await play(kids[0].page);
  for (const k of kids) await expect(k.page.locator(".zoo-stars span")).toHaveText("★ 1 / 1");
  await expect(kids[1].page.getByRole("progressbar", { name: "Osztálycsillagok" })).toHaveAttribute(
    "value",
    "1",
  );
  await expect(host.page.locator(".class-stars span")).toHaveText("★ 1 / 1");
  const after = await waterfall();
  expect(after.filter((value, i) => value !== before[i]).length).toBeGreaterThan(20);
  await kids[1].page.locator(".zoo-mini").click();
  const evidence = process.env.GSR_ZOO_STARS_EVIDENCE;
  if (evidence) await kids[0].page.screenshot({ path: `${evidence}/after-waterfall.png` });
  await kids[0].page.locator(".zoo-mini").click();
  if (evidence) {
    await kids[0].page.screenshot({ path: `${evidence}/after-child.png` });
    await kids[1].page.screenshot({ path: `${evidence}/after-laptop.png` });
    await host.page.screenshot({ path: `${evidence}/after-class.png` });
  }
  for (let i = 0; i < 3; i++) await play(kids[0].page);
  await expect(kids[0].page.getByText("Together you lit the waterfall!")).toBeVisible();
  if (evidence) await kids[0].page.screenshot({ path: `${evidence}/after-finish.png` });
  for (const k of kids) await k.context.close();
  await host.context.close();
});

// GETS-174: every knockout result tells a child what they race for next. The class keeps its stars from round to round,
// so once it has reached its goal the words about the waterfall must join that line and not replace it.
// The loading plan adds that the next round, asked for or counted down, starts once the racers' pages are ready.
for (const how of ["Start now", "the countdown"])
  test(`a knockout result still names the next race once the class has lit the waterfall, and ${how} starts it`, async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    const host = await open(browser, { width: 1280, height: 800, clipboard: true, clock: true });
    await host.page.locator("[data-act=host]").click();
    await host.page.locator("[data-act=copy]").click();
    const link = await host.page.evaluate(() => navigator.clipboard.readText());
    const kids = await Promise.all(
      Array.from({ length: 6 }, () => open(browser, { path: link, clock: true })),
    );
    // One child's page can be made to stop answering while its screen keeps hearing the arena.
    let muted = false;
    await kids[0]?.page.routeWebSocket(/./, (ws) => {
      const server = ws.connectToServer();
      ws.onMessage((frame) => {
        if (!muted) server.send(frame);
      });
    });
    for (const k of kids) await k.page.locator("[data-act=knock]").click();
    await expect(host.page.locator(".knocks li")).toHaveCount(6);
    await host.page.locator("[data-act=admitAll]").click();
    await hostGame(host.page, "zoo");
    await host.page.locator("[data-v=same-questions]").click();
    await host.page.getByRole("button", { name: "Knockout" }).click();
    await host.page.locator("[data-act=start]").click();
    // Two cracked crates each are 12 stars, over the 9 that six children need.
    await Promise.all(
      kids.map(async ({ page }) => {
        for (let crate = 0; crate < 2; crate++) {
          for (let n = 0; n < 3; n++) await play(page);
          await page.locator('.zoo-fork button[data-boost="1"]').click();
          await play(page);
        }
      }),
    );
    await expect(host.page.locator(".class-stars span")).toHaveText("★ 12 / 9");
    await Promise.all([host, ...kids].map((k) => k.page.clock.fastForward("05:00")));
    await expect(host.page.locator(".zoo-class .end h2")).toHaveText("3 go through");
    let out = 0;
    for (const { page } of kids) {
      const line = page.locator(".zoo-say small");
      await expect(line).toContainText("Next round: Final.");
      await expect(line).toContainText("Together you lit the waterfall!");
      if ((await page.locator(".zoo-say b").innerText()) === "You are through!") continue;
      out++;
      await expect(line).toContainText("Race for your place.");
    }
    expect(out).toBe(3);
    // A racer who reloads between races comes back still fetching: the next race waits for that page as well.
    const back = kids[1]?.page as Page;
    let release = () => {};
    const held = new Promise<void>((done) => {
      release = done;
    });
    await back.route(/\/assets\/zoo-(?!solo)[^/]+\.js$/, async (route) => {
      await held;
      await route.continue();
    });
    await back.reload();
    await back.locator(".resume").click();
    // Seated again, and shown the old race's result, before the next race is asked for.
    await expect(back.getByRole("heading", { name: "Results", exact: true })).toBeVisible();
    muted = true;
    if (how === "Start now") await host.page.locator(".zoo-class [data-act=cupnext]").click();
    // The reloaded page's clock jumps only once its download is in: a jump before that runs out the 15 s limit.
    else
      await Promise.all(
        [host, ...kids]
          .filter((k) => k.page !== back)
          .map((k) => k.page.clock.fastForward("00:21")),
      );
    await expect(
      host.page.locator(".zoo-class").getByText("Waiting for players: 4/6 ready").first(),
    ).toBeVisible();
    release();
    await expect(
      host.page.locator(".zoo-class").getByText("Waiting for players: 5/6 ready").first(),
    ).toBeVisible();
    // Level with the others again, or its Go would seem 21 s away.
    if (how !== "Start now") await back.clock.fastForward("00:21");
    await host.page.clock.fastForward("00:05");
    await expect(host.page.locator(".zoo-class")).toContainText("No answer yet, try a reload:");
    await host.page.locator(".zoo-class [data-act=without]").click();
    await Promise.all(kids.slice(1).map(({ page }) => card(page)));
    // The child left out keeps the old result, and is told that the next race is on.
    const left = kids[0]?.page as Page;
    await expect(left.getByText("A round is running.")).toBeVisible();
    await expect(left.locator(".zoo-say")).toBeVisible();
    for (const k of kids) await k.context.close();
    await host.context.close();
  });

test("a phone, a laptop and the class screen agree with 40 racers", async ({ browser }) => {
  test.setTimeout(240_000);
  const host = await open(browser, { width: 1280, height: 800, clipboard: true });
  await host.page.locator("[data-act=host]").click();
  await host.page.locator("[data-act=copy]").click();
  const link = await host.page.evaluate(() => navigator.clipboard.readText());
  const kids = [];
  for (let i = 0; i < 40; i++) {
    const kid = await open(browser, { path: link, width: i === 1 ? 1024 : 390, height: 844 });
    if (i >= 2) await kid.page.emulateMedia({ reducedMotion: "reduce" });
    kids.push(kid);
    await kid.page.locator("[data-act=knock]").click();
  }
  await expect(host.page.locator(".knocks li")).toHaveCount(40);
  await host.page.locator("[data-act=admitAll]").click();
  await hostGame(host.page, "zoo");
  await host.page.locator("[data-v=own-level]").click();
  await host.page.locator("[data-act=start]").click();
  const [phone, laptop] = kids;
  if (!phone || !laptop) throw Error("Missing racers");
  const active = [phone, laptop];
  await Promise.all(active.map((k) => card(k.page)));
  await expect(host.page.locator(".zoo-class .trail i")).toHaveCount(40);
  for (const k of active) await expect(k.page.locator(".zoo-stars span")).toHaveText("★ 0 / 60");
  for (let i = 0; i < 3; i++) await Promise.all(active.map((k) => play(k.page)));
  for (const k of active) await k.page.locator('.zoo-fork button[data-boost="1"]').click();
  await Promise.all(active.map((k) => play(k.page)));
  for (const k of active) await expect(k.page.locator(".zoo-stars span")).toHaveText("★ 2 / 60");
  await expect(host.page.locator(".class-stars span")).toHaveText("★ 2 / 60");
  const evidence = process.env.GSR_ZOO_STARS_EVIDENCE;
  if (evidence) {
    await phone.page.screenshot({ path: `${evidence}/40-phone.png` });
    await laptop.page.screenshot({ path: `${evidence}/40-laptop.png` });
    await host.page.screenshot({ path: `${evidence}/40-class.png` });
  }
  for (const kid of kids) await kid.context.close();
  await host.context.close();
});
