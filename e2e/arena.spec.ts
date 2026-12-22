import { expect, type Page, test } from "@playwright/test";
import { hostGame, playGame } from "./support/picker.ts";
import { answer, open, type Screen } from "./support/screens.ts";

const tapStart = async (page: Page, lang: "en" | "hu") => {
  if (lang === "hu") await page.locator('[data-lang="hu"]').click();
  await page.locator("[data-act=practise]").click();
};

for (const lang of ["en", "hu"] as const) {
  test(`a child practises alone in ${lang}: warm-up, a Sprint, then the results`, async ({
    browser,
  }) => {
    const kid = await open(browser, { width: 360, height: 740, clock: true });
    const { page } = kid;
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await tapStart(page, lang);
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await page.locator("[data-act=warmup]").click();
    for (let i = 0; i < 8; i++) {
      await page.waitForSelector(".eq");
      await answer(page, true, lang);
    }
    await playGame(page, "sprint");
    for (let i = 0; i < 3; i++) {
      await page.waitForSelector(".eq");
      await answer(page, true, lang);
    }
    // A Sprint lasts a minute: jump the page clock rather than wait it out.
    await page.clock.fastForward(61_000);
    await expect(page.locator(".result .bigscore b")).toBeVisible();
    await expect(page.locator("[data-act=menu]")).toBeVisible();
    await page.locator("[data-act=home]").click();
    await expect(page.locator(".home")).toBeVisible();
    // Progress lives in this tab only.
    expect(await page.evaluate(() => localStorage.length + document.cookie.length)).toBe(0);
    expect(errors).toEqual([]);
    await kid.context.close();
  });
}

test("a host lets three kids in, runs a same-questions Race to 10 and the board ranks them", async ({
  browser,
}) => {
  const host = await open(browser, { width: 1920, height: 1080, clipboard: true });
  await host.page.locator("[data-act=host]").click();
  await host.page.waitForSelector(".bigcode");
  const code = ((await host.page.locator(".bigcode").getAttribute("aria-label")) ?? "")
    .split(": ")[1]
    ?.replace(/ /g, "") as string;
  expect(code).toMatch(/^[A-HJ-KM-NP-RT-TW-Z2-9]{6}$/);
  await host.page.locator("[data-act=copy]").click();
  const link = await host.page.evaluate(() => navigator.clipboard.readText());
  expect(new URL(link).hash).toContain(`#/join/${code}/`);

  await host.page.locator("[data-v=same-questions]").click();
  await host.page.locator("[data-act=changeGame]").click();
  await host.page.locator("[data-pick]").selectOption("product4");
  await host.page.setViewportSize({ width: 360, height: 740 });
  for (const name of ["Previous game", "Next game"]) {
    const bounds = await host.page.getByRole("button", { name }).boundingBox();
    expect(bounds?.width).toBeGreaterThanOrEqual(48);
    expect(bounds?.height).toBeGreaterThanOrEqual(48);
  }
  await host.page.locator('[data-lang="hu"]').click();
  const confirm = host.page.getByRole("button", { name: "Kiválasztom" });
  await expect(confirm).toBeVisible();
  await host.page.evaluate(() => document.fonts.ready.then(() => undefined));
  expect(
    await confirm.evaluate((el) => {
      const text = document.createRange();
      text.selectNodeContents(el);
      return text.getClientRects().length;
    }),
  ).toBe(1);
  await host.page.locator('[data-lang="en"]').click();
  await host.page.setViewportSize({ width: 1920, height: 1080 });
  const kids: Screen[] = [];
  for (let i = 0; i < 3; i++) {
    const kid = await open(browser, { path: i === 0 ? link : "/" });
    if (i > 0) {
      await kid.page.locator("[data-act=join]").click();
      await kid.page.locator("[data-code]").fill(code);
    }
    await kid.page.locator("[data-act=knock]").click();
    kids.push(kid);
  }
  await expect(host.page.locator(".knocks li")).toHaveCount(3);
  await host.page.locator("[data-act=admitAll]").click();
  for (const k of kids) await expect(k.page.locator(".sticker").first()).toBeVisible();

  await expect(host.page.locator("[data-pick]")).toHaveValue("product4");
  await expect(host.page.locator("[data-act=start]")).toBeDisabled();
  await host.page.locator("[data-pick]").press("Escape");
  await expect(host.page.locator("[data-pick]")).toHaveValue("product4");
  await host.page.getByRole("button", { name: "Next game" }).press("Escape");
  await expect(host.page.getByRole("status")).toHaveText("Sprint");
  await expect(host.page.locator("[data-act=changeGame]")).toBeFocused();
  await expect(host.page.locator(".pick-confirmed h2")).toHaveText("Sprint");
  await expect(host.page.locator("[data-v=same-questions]")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const start = host.page.locator("[data-act=start]");
  await expect(start).toBeEnabled();
  await host.page.locator("[data-fid=skills-sum]").press("Tab");
  await expect(start).toBeFocused();
  await hostGame(host.page, "race");
  await expect(host.page.getByRole("status")).toHaveText("Race to 10");
  await host.page.locator('[data-act=mode][data-v="same-questions"]').click();
  await host.page.locator("[data-act=start]").click();
  for (const k of kids) await k.page.waitForSelector(".eq", { timeout: 15_000 });
  // The third child misses their first two, so the first two finish level and ahead of them.
  for (let i = 0; i < 12; i++) {
    for (const [n, k] of kids.entries()) {
      if (n < 2 && i >= 10) continue;
      await answer(k.page, !(n === 2 && i < 2));
    }
  }
  await expect(host.page.locator("[data-act=again]")).toBeVisible({ timeout: 20_000 });
  const ranks = await host.page.locator(".scores .badge").allTextContents();
  expect(ranks).toHaveLength(3);
  expect(ranks[0]).toMatch(/^1/);
  await expect(kids[0]!.page.locator(".result .rank")).toBeVisible({ timeout: 20_000 });
  await host.page.locator("[data-act=close]").click();
  await expect(kids[0]!.page.locator("[data-act=home]")).toBeVisible({ timeout: 20_000 });
  for (const k of kids) await k.context.close();
  await host.context.close();
});
