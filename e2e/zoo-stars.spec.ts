import { expect, test } from "@playwright/test";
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
  for (const k of kids) await expect(k.page.locator(".zoo-stars span")).toHaveText("★ 0 / 2");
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
  for (let i = 0; i < 3; i++) await Promise.all(kids.map((k) => play(k.page)));
  for (const k of kids) await k.page.locator('.zoo-fork button[data-boost="1"]').click();
  await Promise.all(kids.map((k) => play(k.page)));
  for (const k of kids) await expect(k.page.locator(".zoo-stars span")).toHaveText("★ 2 / 2");
  await expect(kids[1].page.getByRole("progressbar", { name: "Osztálycsillagok" })).toHaveAttribute(
    "value",
    "2",
  );
  await expect(host.page.locator(".class-stars span")).toHaveText("★ 2 / 2");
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
