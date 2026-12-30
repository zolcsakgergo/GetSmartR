import { type Browser, expect, type Page, test } from "@playwright/test";
import { open } from "./support/screens.ts";

// Source: the whole-app usability findings on two tabs and an absent teacher. Two teacher tabs took the arena from each
// other and showed different children, a child's first tab waited for ever without saying why, and a child who knocked
// while the teacher's page was away was not told.

/** A teacher with one child let in, and the link the class joins by. */
async function arena(browser: Browser) {
  const host = await open(browser, { width: 1280, clipboard: true });
  await host.page.locator("[data-act=host]").click();
  await host.page.locator("[data-act=copy]").click();
  const link = await host.page.evaluate(() => navigator.clipboard.readText());
  const kid = await open(browser, { path: link });
  await kid.page.locator("[data-act=knock]").click();
  await expect(host.page.locator(".knocks li")).toHaveCount(1);
  await host.page.locator("[data-act=admitAll]").click();
  await expect(kid.page.locator(".crowd")).toBeVisible();
  const close = async () => {
    await host.context.close();
    await kid.context.close();
  };
  return { host: host.page, kid: kid.page, link, close };
}

/** A second tab opened from the first, which starts with a copy of what the first one holds. */
async function duplicate(page: Page): Promise<Page> {
  const opened = page.waitForEvent("popup");
  await page.evaluate(() => window.open(location.href));
  const copy = await opened;
  await copy.waitForSelector(".home");
  return copy;
}

test("a child's first tab says the arena is open in another, and can take the seat back", async ({
  browser,
}) => {
  const a = await arena(browser);
  const second = await duplicate(a.kid);
  await second.locator("[data-act=back]").click();
  await expect(second.locator(".crowd")).toBeVisible();
  await expect(a.kid.getByRole("alert")).toHaveText("This arena is open in another tab.");

  await a.kid.locator("[data-act=again]").click();
  await a.kid.locator("[data-act=knock]").click();
  await expect(a.kid.locator(".crowd")).toBeVisible();
  await expect(second.getByRole("alert")).toHaveText("This arena is open in another tab.");
  await expect(a.host.getByText("In the arena (1 of 40)")).toBeVisible();
  await a.close();
});

test("only the newer teacher's tab runs the arena", async ({ browser }) => {
  const a = await arena(browser);
  const second = await duplicate(a.host);
  await second.locator("[data-act=rehost]").click();
  await expect(a.host.getByRole("alert")).toHaveText("This arena is open in another tab.");

  const late = await open(browser, { path: a.link });
  await late.page.locator("[data-act=knock]").click();
  await expect(second.locator(".knocks li")).toHaveCount(1);
  // The older tab offers Home and nothing else that could change the arena.
  await expect(a.host.locator(".host-view [data-act]")).toHaveCount(1);

  await a.host.locator("[data-act=home]").click();
  await a.host.locator("[data-act=rehost]").click();
  await expect(second.getByRole("alert")).toHaveText("This arena is open in another tab.");
  await expect(a.host.locator(".knocks li")).toHaveCount(1);
  await late.context.close();
  await a.close();
});

test("a child knocking while the teacher's page is away is told so, in their language", async ({
  browser,
}) => {
  const a = await arena(browser);
  // The server here keeps the arena four seconds without its teacher.
  await a.host.goto("about:blank");
  const late = await open(browser, { path: a.link });
  await late.page.locator('[data-lang="hu"]').click();
  await late.page.locator("[data-act=knock]").click();
  await expect(late.page.locator(".alert[role=status]")).toHaveText(
    "A házigazda kapcsolata megszakadt. Várunk, amíg visszatér…",
  );

  await a.host.goBack();
  await a.host.locator("[data-act=rehost]").click();
  await expect(a.host.locator(".knocks li")).toHaveCount(1);
  await expect(late.page.locator(".alert[role=status]")).toHaveCount(0);
  await late.context.close();
  await a.close();
});
