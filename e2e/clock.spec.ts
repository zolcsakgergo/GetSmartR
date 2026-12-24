import { type Browser, expect, type Page, test } from "@playwright/test";
import { hostGame } from "./support/picker.ts";
import { answer, open } from "./support/screens.ts";
import { play } from "./support/zoo.ts";

// Source: the ask that a child whose device clock is set after joining still gets questions and the bell at the
// teacher's time, and their answers count.

declare global {
  interface Window {
    clockSet: number;
  }
}

/** A teacher and one child, let in, on a device whose clock the test can set. The page's steady clock is left alone. */
async function arena(browser: Browser) {
  const host = await open(browser, { width: 1280, clipboard: true });
  await host.page.locator("[data-act=host]").click();
  await host.page.locator("[data-act=copy]").click();
  const link = await host.page.evaluate(() => navigator.clipboard.readText());
  const context = await browser.newContext({ viewport: { width: 390, height: 800 } });
  await context.addInitScript(() => {
    const real = Date.now.bind(Date);
    window.clockSet = 0;
    Date.now = () => real() + window.clockSet;
  });
  const kid = await context.newPage();
  await kid.goto(link);
  await kid.locator("[data-act=knock]").click();
  await host.page.locator("[data-act=admitAll]").click();
  const close = async () => {
    await host.context.close();
    await context.close();
  };
  return { host: host.page, kid, close };
}
const setClock = (page: Page, ms: number) => page.evaluate((v) => (window.clockSet = v), ms);

test("a child's Zoo Escape race carries on when their device clock is set forward, then back", async ({
  browser,
}) => {
  const room = await arena(browser);
  await hostGame(room.host, "zoo");
  await room.host.locator("[data-v=same-questions]").click();
  await room.host.locator("[data-act=start]").click();
  await play(room.kid);
  // Having left the full-page race, the child stays out of it however often the clock is measured.
  await room.kid.locator(".zoo-shrink").click();
  for (const minutes of [6, -6]) {
    await setClock(room.kid, minutes * 60_000);
    await play(room.kid);
    await expect(room.kid.locator(".zoo-fill")).toHaveCount(0);
  }
  await room.close();
});

test("a Sprint answer counts on the teacher's board from a child whose clock was set forward", async ({
  browser,
}) => {
  const room = await arena(browser);
  await hostGame(room.host, "sprint");
  await room.host.locator("[data-v=same-questions]").click();
  await expect(room.kid.locator("[data-act=knock]")).toHaveCount(0);
  await setClock(room.kid, 3_000);
  await room.host.locator("[data-act=start]").click();
  await answer(room.kid);
  const board = room.host.locator("section", { hasText: "Live board" }).last();
  await expect(board.getByRole("listitem")).toContainText(/[1-9]\d{2}/);
  await room.close();
});
